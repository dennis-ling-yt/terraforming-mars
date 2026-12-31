// Local development only. Both this service and the upstream game server
// must remain on loopback. Use synthetic accounts and throwaway passwords.
import {createServer} from 'node:http';
import {DatabaseSync} from 'node:sqlite';
import {randomBytes, randomUUID, createHash, timingSafeEqual, scrypt} from 'node:crypto';
import {promisify} from 'node:util';
import {pathToFileURL} from 'node:url';
import {createGame, getPlayer, submit, GameError} from '../src/game.ts';
import {historyEntry, recapAllowed, recapPreview, recapRow, turnWindow} from './log.mjs';
import {needsAction, nextAlert, quiet, payload, phonePrompt, seatOrder} from './turns.mjs';
import {configuredAPNs, validDevice} from './apns.mjs';

const hash = (value) => createHash('sha256').update(value).digest('hex');
const derive = (value, salt) =>
  promisify(scrypt)(value, salt, 64, {N: 131072, r: 8, p: 1, maxmem: 256 * 1024 * 1024});
class Problem extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}
function check(ok, message, status = 400) {
  if (!ok) throw new Problem(status, message);
}
function handle(name) {
  check(
    typeof name === 'string' && /^[a-z0-9_]{3,20}$/i.test(name.trim()),
    'Use 3–20 letters, numbers or underscores.',
  );
  return name.trim().toLowerCase();
}
function sanitized(view) {
  const {id, game, players, thisPlayer, ...rest} = view;
  phonePrompt(rest.waitingFor);
  const {spectatorId, ...publicGame} = game;
  const strip = ({id, discordId, ...player}) => player;
  return {...rest, game: publicGame, players: players.map(strip), thisPlayer: strip(thisPlayer)};
}

async function logs(engine, view, generation, signal = AbortSignal.timeout(10000)) {
  const query = new URLSearchParams({id: view.id, generation: String(generation)});
  const response = await fetch(engine + '/api/game/logs?' + query, {signal, redirect: 'error'});
  check(response.ok, 'The game log is unavailable.', 502);
  return (await response.json()).filter(item => item.playerId === undefined || item.playerId === view.id);
}

export async function phoneView(engine, view) {
  const result = sanitized(view);
  if (!recapAllowed(view)) return result;

  // HTTP history is not atomic with a move. Share one deadline and keep the accepted view on failure.
  const signal = AbortSignal.timeout(1500);
  const pages = await Promise.allSettled(Array.from({length: view.game.generation},
    (_, i) => logs(engine, view, i + 1, signal)));
  try {
    const rows = pages.flatMap(page => page.status === 'fulfilled' ? page.value : []).filter(recapRow);
    result.turnWindow = turnWindow(view.players, rows, 'history');
    if (pages.some(page => page.status === 'rejected')) result.turnWindow.incomplete = true;
    if (view.waitingFor) result.recap = recapPreview(result.turnWindow);
  } catch {
    result.turnWindow = {scope: 'history', incomplete: true, entries: [], actions: {}};
  }
  return result;
}

export function service({
  filename,
  engine,
  deliver = null,
  now = Date.now,
  origin = 'http://127.0.0.1:8090',
}) {
  const db = new DatabaseSync(filename);
  db.exec(`
    PRAGMA foreign_keys=ON;
    PRAGMA journal_mode=WAL;
    CREATE TABLE IF NOT EXISTS accounts (
      name TEXT PRIMARY KEY, salt TEXT, digest BLOB, reminder INTEGER DEFAULT 24,
      sleep INTEGER DEFAULT 1, zone TEXT DEFAULT 'UTC');
    CREATE TABLE IF NOT EXISTS sessions (
      key TEXT PRIMARY KEY, name TEXT REFERENCES accounts, expires INTEGER);
    CREATE TABLE IF NOT EXISTS push_devices (
      session TEXT PRIMARY KEY REFERENCES sessions(key) ON DELETE CASCADE,
      token TEXT NOT NULL, environment TEXT NOT NULL, bundle TEXT NOT NULL, registered INTEGER NOT NULL,
      UNIQUE(token,environment,bundle));
    CREATE TABLE IF NOT EXISTS tables (id TEXT PRIMARY KEY, title TEXT, host TEXT, created INTEGER);
    CREATE TABLE IF NOT EXISTS auto_titles (id TEXT PRIMARY KEY REFERENCES tables);
    CREATE TABLE IF NOT EXISTS fast_mode (id TEXT PRIMARY KEY REFERENCES tables);
    CREATE TABLE IF NOT EXISTS seats (
      id TEXT REFERENCES tables, name TEXT REFERENCES accounts, seat TEXT UNIQUE,
      joined INTEGER DEFAULT 0, muted INTEGER DEFAULT 0, since INTEGER, stage INTEGER DEFAULT 0,
      PRIMARY KEY(id,name));
    CREATE TABLE IF NOT EXISTS push_progress (
      session TEXT REFERENCES push_devices(session) ON DELETE CASCADE,
      seat TEXT REFERENCES seats(seat) ON DELETE CASCADE,
      since INTEGER NOT NULL, stage INTEGER NOT NULL, retries INTEGER NOT NULL, due INTEGER NOT NULL,
      alerted INTEGER,
      PRIMARY KEY(session,seat));
  `);
  // Preserve existing registrations and delivery progress across the upgrade.
  if (!db.prepare("SELECT 1 FROM pragma_table_info('push_progress') WHERE name='alerted'").get())
    db.exec('ALTER TABLE push_progress ADD COLUMN alerted INTEGER');
  const get = (sql, ...values) => db.prepare(sql).get(...values);
  const all = (sql, ...values) => db.prepare(sql).all(...values);
  const run = (sql, ...values) => db.prepare(sql).run(...values);
  const seatFor = (id, name) => get('SELECT * FROM seats WHERE id=? AND name=?', id, name);
  async function refresh(seat) {
    const view = await getPlayer(engine, seat.seat);
    if (needsAction(view))
      run('UPDATE seats SET since=coalesce(since,?) WHERE seat=?', now(), seat.seat);
    else run('UPDATE seats SET since=NULL,stage=0 WHERE seat=?', seat.seat);
    return view;
  }
  async function alertTick() {
    run('DELETE FROM sessions WHERE expires<=?', now());
    if (!deliver) return;
    const seats = all(
      `SELECT seats.*,accounts.reminder,accounts.zone,accounts.sleep FROM seats
      JOIN accounts USING(name) WHERE joined=1 AND muted=0
      AND name IN (SELECT name FROM sessions JOIN push_devices ON key=session
        WHERE environment=? AND bundle=?)`,
      deliver.environment,
      deliver.bundleId,
    );
    for (const row of seats) {
      try {
        if (!needsAction(await refresh(row))) continue;
        const s = seatFor(row.id, row.name);
        if (s.muted || (row.sleep && quiet(now(), row.zone))) continue;
        // Each installation advances independently. One acceptance must never
        // cancel a retry on another phone, or cause a duplicate on this one.
        const devices = all(
          `SELECT d.*,p.stage,p.retries,p.due,p.alerted FROM push_devices d
            JOIN sessions ON sessions.key=d.session
            LEFT JOIN push_progress p ON p.session=d.session AND p.seat=? AND p.since=?
            WHERE name=? AND expires>? AND environment=? AND bundle=?`,
          s.seat,
          s.since,
          row.name,
          now(),
          deliver.environment,
          deliver.bundleId,
        );
        for (const d of devices) {
          const stage = Math.max(s.stage, d.stage ?? 0);
          const kind = nextAlert(s.since, stage, now(), row.reminder, d.alerted);
          if (!kind || d.due > now()) continue;
          // A previous network request may have yielded to a move, mute or logout.
          if (
            !get(
              `SELECT 1 FROM seats, push_devices WHERE seat=? AND since=? AND muted=0
            AND session=? AND token=? AND registered=?`,
              s.seat,
              s.since,
              d.session,
              d.token,
              d.registered,
            )
          )
            continue;
          let outcome = await deliver.send(payload(d.token, row.id, kind));
          if (outcome.result === 'remove') {
            // A 410 can describe a registration older than the one on file.
            if (outcome.timestamp == null || outcome.timestamp >= d.registered) {
              run(
                'DELETE FROM push_devices WHERE session=? AND token=? AND registered=?',
                d.session,
                d.token,
                d.registered,
              );
              continue;
            }
            outcome = {result: 'retry', delay: 900000};
          }
          const retry = outcome.result === 'retry';
          const retries = d.retries ?? 0;
          const delay = Math.max(outcome.delay ?? 0, Math.min(3600000, 30000 * 2 ** retries));
          const next = outcome.result === 'rejected' ? 2 : retry ? stage : stage + 1;
          const alerted = outcome.result === 'accepted' && kind === 'turn' ? now() : d.alerted;
          run(
            `INSERT INTO push_progress(session,seat,since,stage,retries,due,alerted)
            SELECT session,?,?,?,?,?,? FROM push_devices WHERE session=? AND token=?
            ON CONFLICT(session,seat) DO UPDATE SET since=excluded.since,stage=excluded.stage,
              retries=excluded.retries,due=excluded.due,alerted=excluded.alerted`,
            s.seat,
            s.since,
            next,
            retry ? retries + 1 : 0,
            retry ? now() + delay : 0,
            alerted,
            d.session,
            d.token,
          );
        }
      } catch {
        /* retry on the next poll without exposing session data */
      }
    }
  }
  let ticking = false;
  const tick = async () => {
    if (ticking) return;
    ticking = true;
    try {
      await alertTick();
    } finally {
      ticking = false;
    }
  };
  const timer = setInterval(() => void tick().catch(() => console.warn('Alert check failed.')), 30000);
  async function route(path, key, b) {
    if (path === '/signup' || path === '/login') {
      const name = handle(b.name);
      check(
        typeof b.password === 'string' && b.password.length >= 12 && b.password.length <= 128,
        'Use a password of 12–128 characters.',
      );
      const account = get('SELECT salt,digest FROM accounts WHERE name=?', name);
      const salt = account?.salt || randomBytes(16).toString('hex');
      const digest = await derive(b.password, salt);
      if (path === '/signup') {
        check(
          run('INSERT OR IGNORE INTO accounts(name,salt,digest) VALUES(?,?,?)', name, salt, digest)
            .changes,
          'That username is taken.',
          409,
        );
      } else
        check(
          account && timingSafeEqual(account.digest, digest),
          'Check your username and password.',
          401,
        );
      const token = randomBytes(32).toString('hex');
      run(
        'INSERT INTO sessions(key,name,expires) VALUES(?,?,?)',
        hash(token),
        name,
        now() + 30 * 86400000,
      );
      return {token};
    }
    const user = get(
      `SELECT s.name,a.reminder,a.sleep,a.zone FROM sessions s JOIN accounts a USING(name)
      WHERE s.key=? AND s.expires>?`,
      key,
      now(),
    );
    check(user, 'Sign in again to continue.', 401);
    const {name} = user;
    if (path === '/logout') {
      run('DELETE FROM sessions WHERE key=?', key);
      return {};
    }
    if (path === '/preferences') {
      check(
        [0, 12, 24, 48].includes(b.reminder) &&
          typeof b.sleep === 'boolean' &&
          typeof b.zone === 'string',
        'Invalid settings.',
      );
      try {
        quiet(now(), b.zone);
      } catch {
        throw new Problem(400, 'Choose a valid time zone.');
      }
      run(
        'UPDATE accounts SET reminder=?,sleep=?,zone=? WHERE name=?',
        b.reminder,
        Number(b.sleep),
        b.zone,
        name,
      );
      return {};
    }
    if (path === '/device') {
      if (b.device === null) {
        run('DELETE FROM push_devices WHERE session=?', key);
        return {};
      }
      check(validDevice(b.device, deliver), 'This build does not match the notification server.');
      const token = b.device.token.toLowerCase();
      const {environment, bundleId} = deliver;
      // An in-flight token refresh cannot turn alerts back on after opt-out.
      if (b.refresh && !get('SELECT 1 FROM push_devices WHERE session=?', key)) return {};
      run(
        'DELETE FROM push_devices WHERE token=? AND environment=? AND bundle=? AND session<>?',
        token,
        environment,
        bundleId,
        key,
      );
      run(
        `INSERT INTO push_devices(session,token,environment,bundle,registered) VALUES(?,?,?,?,?)
        ON CONFLICT(session) DO UPDATE SET token=excluded.token,environment=excluded.environment,
          bundle=excluded.bundle,registered=excluded.registered`,
        key,
        token,
        environment,
        bundleId,
        now(),
      );
      return {};
    }
    if (path === '/home') {
      const rows = all(
        `SELECT s.*,t.title,t.host,t.created,a.id AS automatic,f.id AS fastMode FROM seats s JOIN tables t USING(id)
        LEFT JOIN auto_titles a USING(id) LEFT JOIN fast_mode f USING(id)
        WHERE s.name=? ORDER BY t.created DESC`,
        name,
      );
      const games = await Promise.all(
        rows.map(async (row) => {
          const game = {
            id: row.id,
            title: row.title,
            ...(row.automatic ? {automatic:true, createdAt:row.created} : {}),
            ...(row.fastMode ? {fastMode: true} : {}),
            host: row.host,
            joined: !!row.joined,
            muted: !!row.muted,
            names: all('SELECT name,joined FROM seats WHERE id=? ORDER BY rowid', row.id),
          };
          if (!row.joined) return game;
          try {
            const v = await refresh(row);
            return {...game, turn: needsAction(v), generation: v.game.generation, phase: v.game.phase};
          } catch {
            return {...game, offline: true};
          }
        }),
      );
      return {
        name,
        games,
        automaticTitles: true,
        supportsFastMode: true,
        pushAvailable: !!deliver,
        enabled:
          !!deliver &&
          !!get(
            'SELECT 1 FROM push_devices WHERE session=? AND environment=? AND bundle=?',
            key,
            deliver.environment,
            deliver.bundleId,
          ),
        reminder: user.reminder,
        sleep: !!user.sleep,
      };
    }
    if (path === '/create') {
      check(
        typeof b.title === 'string' && b.title.trim().length > 0 && b.title.length <= 42,
        'Give your table a name.',
      );
      check(
        Array.isArray(b.friends) && b.friends.length >= 1 && b.friends.length <= 4,
        'Invite 1–4 friends.',
      );
      const names = [name, ...b.friends.map(handle)];
      check(new Set(names).size === names.length, 'Each seat needs a different account.');
      for (const n of names)
        check(
          get('SELECT 1 FROM accounts WHERE name=?', n),
          'Ask @' + n + ' to create an account first.',
        );
      const created = await createGame(engine, seatOrder(names), !!b.draft, b.showVP, b.fastMode);
      const id = randomUUID();
      db.exec('BEGIN');
      try {
        run('INSERT INTO tables VALUES(?,?,?,?)', id, b.title.trim(), name, now());
        if (b.automatic === true) run('INSERT INTO auto_titles VALUES(?)', id);
        if (b.fastMode) run('INSERT INTO fast_mode VALUES(?)', id);
        for (const n of names) {
          const player = created.players.find((p) => p.name === n);
          check(player, 'A seat could not be assigned.', 502);
          run(
            'INSERT INTO seats(id,name,seat,joined) VALUES(?,?,?,?)',
            id,
            n,
            player.id,
            Number(n === name),
          );
        }
        db.exec('COMMIT');
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
      return {id};
    }
    check(typeof b.id === 'string', 'Table missing.');
    const seat = seatFor(b.id, name);
    check(seat, 'Table unavailable.', 404);
    if (path === '/join') {
      run('UPDATE seats SET joined=1 WHERE seat=?', seat.seat);
      return {};
    }
    check(seat.joined, 'Accept the invitation first.', 403);
    if (path === '/mute') {
      run('UPDATE seats SET muted=? WHERE seat=?', Number(!!b.muted), seat.seat);
      return {};
    }
    if (path === '/activity') {
      const view = await getPlayer(engine, seat.seat);
      check(
        Number.isInteger(b.generation) && b.generation >= 1 && b.generation <= view.game.generation,
        'Unknown generation.',
      );
      return (await logs(engine, view, b.generation)).map(item => historyEntry(item, view.players, view.color)).reverse();
    }
    if (path === '/view') return phoneView(engine, await refresh(seat));
    if (path === '/move') {
      const latest = await refresh(seat);
      check(
        latest.waitingFor && latest.requestId && latest.requestId === b.requestId,
        'This turn has changed. Refresh to continue.',
        409,
      );
      check(b.action && typeof b.action.type === 'string', 'Choose an action.');
      const view = await submit(engine, latest, b.action);
      // Reading the response already tells this player about any follow-up.
      run(
        'UPDATE seats SET since=?,stage=? WHERE seat=?',
        needsAction(view) ? now() : null,
        needsAction(view) ? 1 : 0,
        seat.seat,
      );
      return phoneView(engine, view);
    }
    throw new Problem(404, 'Unknown route.');
  }
  const server = createServer(async (req, res) => {
    const send = (status, body) => {
      res.writeHead(status, {'Content-Type': 'application/json', 'Cache-Control': 'no-store'});
      res.end(JSON.stringify(body));
    };
    if (req.headers.origin === origin) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Access-Control-Allow-Headers', 'authorization,content-type');
      res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
    }
    if (req.method === 'OPTIONS') {
      res.writeHead(204);
      res.end();
      return;
    }
    try {
      check(
        req.method === 'POST' && req.headers['content-type']?.startsWith('application/json'),
        'JSON POST required.',
      );
      let raw = '';
      req.setEncoding('utf8');
      for await (const chunk of req) {
        raw += chunk;
        check(raw.length <= 64000, 'Request too large.', 413);
      }
      let data;
      try {
        data = JSON.parse(raw);
      } catch {
        throw new Problem(400, 'Invalid body.');
      }
      check(data && typeof data === 'object', 'Invalid body.');
      send(
        200,
        await route(req.url, hash((req.headers.authorization || '').replace(/^Bearer /, '')), data),
      );
    } catch (error) {
      if (error instanceof Problem || error instanceof GameError)
        send(error.status || 400, {message: error.message});
      else send(500, {message: 'The table service could not complete your request.'});
    }
  });
  server.on('close', () => {
    clearInterval(timer);
    deliver?.close?.();
    db.close();
  });
  return {server, tick};
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.umask(0o077);
  const {server} = service({
    filename: process.env.MARS_DB || 'mobile.sqlite',
    engine: 'http://127.0.0.1:' + (process.env.ENGINE_PORT || 8080),
    deliver: configuredAPNs(),
    origin: process.env.MARS_WEB_ORIGIN,
  });
  server.listen(Number(process.env.PORT || 38787), '127.0.0.1', () =>
    console.log('Local table service ready.'),
  );
}
