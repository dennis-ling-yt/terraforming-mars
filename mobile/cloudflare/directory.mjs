import {setupOpenGames, pendingGames, updateRoster} from './open-games.mjs';
import {computerName, difficulties} from '../src/computers.ts';
import {tableFailure} from './monitor.mjs';
import {derive, resetKey, resetLifetime, validPassword} from './passwords.mjs';
import {DurableObject} from 'cloudflare:workers';
import {configuredProviders} from './apns.mjs';
import {createDevices} from './devices.mjs';
import {check, respond, unwrap} from './protocol.mjs';

const rules = () => require('./rules.mjs');
const encoder = new TextEncoder();
const waitMs = 18000;
const random = size => crypto.getRandomValues(new Uint8Array(size)).toHex();
const digest = async token => new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(token))).toHex();

function activeSession(sql, key) {
  return sql.exec('SELECT name FROM sessions WHERE digest=? AND expires>?', key, Date.now()).toArray()[0];
}

function member(sql, name, id) {
  return typeof id === 'string' && sql.exec('SELECT 1 FROM memberships WHERE name=? AND game=?', name, id).toArray().length;
}

function updateMember(name, users) {
  return users === '*' || users?.split(',').includes(name) === true;
}

function handle(input) {
  check(typeof input === 'string' && /^[a-z0-9_]{3,20}$/i.test(input.trim()),
    'Use 3–20 letters, numbers or underscores.');
  return input.trim().toLowerCase();
}

// One private directory for the group. Only the gateway can call this
// binding. Session tokens and password material never go to table objects.
export class Directory extends DurableObject {
  lobbies = new Map();
  waits = new Map();

  // The games that each session read since the service started. An app that sends no version of its view reads it again after an update of
  // the service, which can tell the same game differently.
  reads = new Set();
  grants = new Map();

  // Tables whose last move or computer retry was lost. The next one runs in small batches.
  careful = new Set();

  // Finished games that still need a ranking for the list.
  unranked = new Set();

  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS users (
        name TEXT PRIMARY KEY, salt TEXT NOT NULL, verifier TEXT NOT NULL,
        profile TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS password_resets (
        name TEXT PRIMARY KEY REFERENCES users, digest TEXT UNIQUE NOT NULL, expires INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS sessions (
        digest TEXT PRIMARY KEY, name TEXT NOT NULL REFERENCES users, expires INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS memberships (
        name TEXT NOT NULL REFERENCES users, game TEXT NOT NULL, title TEXT NOT NULL,
        created INTEGER NOT NULL, PRIMARY KEY(name, game)
      );
      CREATE TABLE IF NOT EXISTS creations (
        host TEXT NOT NULL REFERENCES users, request TEXT NOT NULL, payload TEXT NOT NULL,
        game TEXT NOT NULL UNIQUE, published INTEGER NOT NULL DEFAULT 0, PRIMARY KEY(host, request)
      );
      CREATE TABLE IF NOT EXISTS registrations (digest TEXT PRIMARY KEY);
      CREATE TABLE IF NOT EXISTS attempts (bucket TEXT PRIMARY KEY, count INTEGER, expires INTEGER);
      CREATE INDEX IF NOT EXISTS cleanup_attempts ON attempts(expires);
    `);
    setupOpenGames(this.sql);
    this.beta = env.MARS_LOCAL !== 'pilot';
    this.devices = createDevices(this.sql, this.beta ? configuredProviders(env) : null);
  }

  // Keep only short-lived counters. Derive the address from the gateway, never the JSON.
  limit(bucket, maximum) {
    const now = Date.now();
    this.sql.exec('DELETE FROM attempts WHERE expires<=?', now);
    const {count} = this.sql.exec(`INSERT INTO attempts VALUES (?,1,?)
      ON CONFLICT(bucket) DO UPDATE SET count=count+1 RETURNING count`, bucket, now + 60000).one();
    check(count <= maximum, 'Too many tries. Please wait a minute.', 429);
  }

  supportsLinks() {
    return !this.beta || !!this.env.MARS_APP_ID;
  }

  table(id) {
    return this.env.TABLE.getByName(id);
  }

  profile(name) {
    const row = this.sql.exec('SELECT profile FROM users WHERE name=?', name).toArray()[0];
    check(row, 'Ask @' + name + ' to create an account first.');
    const profile = JSON.parse(row.profile);
    if (this.beta) profile.enabled = this.devices.any(name);
    return profile;
  }

  async signIn(path, body, address, invite) {
    if (this.beta) {
      this.limit('address:' + await digest(address), 20);
      if (path === '/signup') {
        check(invite?.kind === 'word' || (invite?.kind === 'single' &&
          !this.sql.exec('SELECT 1 FROM registrations WHERE digest=?', invite.hash).toArray().length),
        'Check the invite word with your friend.', 403);
      }
    }
    const name = handle(body.name);
    check(validPassword(body.password),
      'Use a password of 12–128 characters.');
    if (this.beta) {
      this.limit('user:' + name, 10);
      this.limit('total', 120);
    }
    const account = this.sql.exec('SELECT salt, verifier FROM users WHERE name=?', name).toArray()[0];
    const salt = account?.salt ?? random(16);
    const verifier = await derive(body.password, salt);
    const token = random(32);
    const key = await digest(token);
    this.ctx.storage.transactionSync(() => {
      if (path === '/signup') {
        if (invite?.kind === 'single') {
          const consumed = this.sql.exec('INSERT OR IGNORE INTO registrations VALUES (?) RETURNING digest', invite.hash);
          check(consumed.toArray().length === 1, 'Ask the host for a new invite code.', 403);
        }
        const profile = {version: 1, enabled: false, reminder: 24, sleep: true, zone: 'UTC'};
        const insert = this.sql.exec('INSERT OR IGNORE INTO users VALUES (?,?,?,?) RETURNING name',
          name, salt, verifier.toHex(), JSON.stringify(profile));
        check(insert.toArray().length === 1, 'That username is taken.', 409);
      } else {
        // A password reset may have finished while this login was deriving its verifier.
        check(account && this.sql.exec('SELECT 1 FROM users WHERE name=? AND salt=?', name, salt).toArray().length &&
          crypto.subtle.timingSafeEqual(Uint8Array.fromHex(account.verifier), verifier),
          'Check your username and password.', 401);
      }
      this.sql.exec('DELETE FROM sessions WHERE expires<=?', Date.now());
      this.sql.exec('INSERT INTO sessions VALUES (?,?,?)', key, name, Date.now() + 30 * 86400000);
    });
    return {token};
  }

  async create(name, body, linked) {
    const open = linked ? body.open : 0;
    check(linked ? Number.isInteger(open) && open > 0 && body.requestId : !body.open, 'Choose open seats.');
    check(body.automatic === undefined || typeof body.automatic === 'boolean', 'Invalid title mode.');
    check(typeof body.title === 'string' && body.title.trim().length > 0 && body.title.trim().length <= 42,
      'Give your table a name.');
    const {computers = []} = body;
    check(Array.isArray(body.friends) && Array.isArray(computers) &&
      body.friends.length + computers.length + open >= 1 && body.friends.length + computers.length + open <= 4,
      'Add 1–4 friends or computers.');
    check(computers.every(level => typeof level === 'string' && Object.hasOwn(difficulties, level)),
      'Choose a difficulty for each computer.');
    check(body.draft === undefined || typeof body.draft === 'boolean' || body.draft === 'stack', 'Choose whether to draft.');
    const names = [name, ...body.friends.map(handle)];
    check(new Set(names).size === names.length, 'Each seat needs a different account.');
    const title = body.title.trim();
    const draft = body.draft ?? false;
    const {showVP = 'yours'} = body;
    check(showVP === 'all' || showVP === 'yours', 'Choose who can see scores.');
    const {fastMode = false} = body;
    check(typeof fastMode === 'boolean', 'Choose whether to use Fast mode.');
    check(body.requestId === undefined || (typeof body.requestId === 'string' &&
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(body.requestId)),
    'Invalid creation request ID.');
    const request = body.requestId?.toLowerCase();
    // Retain the original shape for a retry sent by a previous client.
    const payload = JSON.stringify(linked || fastMode ? {title, names, computers, open, draft, showVP, ...(fastMode && {fastMode})} :
      computers.length ? [title, names, draft, showVP, computers] :
      showVP === 'all' ? [title, names, draft, showVP] : [title, names, draft]);
    const prior = request && this.sql.exec('SELECT c.*,o.state FROM creations c LEFT JOIN open_games o USING(game) WHERE c.host=? AND request=?',
      name, request).toArray()[0];
    check(!prior || prior.payload === payload, 'This request belongs to a different game.', 409);
    const automatic = Number(body.automatic === true);
    if (prior) {
      const mode = this.sql.exec('SELECT automatic FROM game_options WHERE game=?', prior.game).toArray()[0];
      check(!mode || mode.automatic === automatic, 'This request belongs to a different game.', 409);
      if (prior.state === 'cancelled') return {state: 'cancelled'};
      if (prior.published || linked) return {id: prior.game};
    }
    const id = prior?.game ?? crypto.randomUUID();
    for (const n of names) this.profile(n);
    if (!prior) this.ctx.storage.transactionSync(() => {
      if (request) this.sql.exec('INSERT INTO creations(host,request,payload,game) VALUES (?,?,?,?)', name, request, payload, id);
      if (request || automatic) this.sql.exec('INSERT INTO game_options VALUES (?,?)', id, automatic);
      if (linked) this.sql.exec("INSERT INTO open_games(game,host,created,capacity,state) VALUES (?,?,?,?,'open')", id, name, Date.now(), open);
    });
    if (linked) {
      this.notify(id, [name]);
      return {id};
    }
    return this.publish(id, {names, title, computers, draft, showVP, fastMode}, !!request);
  }

  async publish(id, {names, title, computers, draft, showVP, fastMode, claims, actor}, hasRequest) {
    const name = names[0];
    const players = names.map(n => ({name: n, profile: this.profile(n)}));
    computers.forEach((computer, i) => players.push({
      name: computerName(i, computer), computer, strategyVersion: rules().newStrategyVersion(computer),
    }));
    const table = this.table(id);
    const result = await table.initialize(id, title, players, draft, showVP, claims, actor, fastMode);
    if (hasRequest && result.status === 409) {
      // Initialization may have finished before its response was lost.
      const {game} = unwrap(await table.seat('/summary', name, players[0].profile, {publishing:true}));
      check(game.id === id && game.title === title && game.host === name && game.names.length === players.length &&
        game.names.every((p, i) => p.name === players[i].name && p.computer === players[i].computer), 'Could not confirm the original table.', 409);
    } else {
      unwrap(result);
    }
    // Publish all seats together, only once the new table is recoverable.
    this.ctx.storage.transactionSync(() => {
      if (hasRequest && !this.sql.exec('UPDATE creations SET published=1 WHERE game=? AND published=0 RETURNING game',
        id).toArray().length) return;
      if (claims) this.sql.exec("UPDATE open_games SET state='published' WHERE game=?", id);
      const created = Date.now();
      for (const n of names) this.sql.exec('INSERT INTO memberships VALUES (?,?,?,?)', n, id, title, created);
    });
    this.notify(id, names);
    return {id};
  }

  async deliver({name, table, requestId, kind, version, attempts = 0}) {
    if (!this.beta || !member(this.sql, name, table)) {
      // A table alarm may beat publication, including after a lost initialize response.
      const pending = this.beta && this.sql.exec('SELECT 1 FROM creations WHERE game=? AND published=0', table).toArray().length;
      return {accepted: 0, acceptedAt: null, unpublished: !!pending,
        retryAt: pending && attempts < 6 ? Date.now() + 60000 * 2 ** attempts : null};
    }
    const valid = async () => {
      if (!await this.table(table).isPending(name, requestId, kind, version)) return false;
      const profile = this.profile(name);
      return profile.enabled && profile.version === version;
    };
    const result = await this.devices.deliver({name, table, requestId, kind, valid});
    const profile = this.profile(name);
    return profile.version === version ? result : {...result, profile};
  }

  async canDownload(grant, users) {
    const record = this.grants.get(await digest(grant));
    if (!record || record.expires <= Date.now()) return false;
    const session = activeSession(this.sql, record.key);
    return !!session && updateMember(session.name, users);
  }

  // The gateway authenticates the host before this private RPC. No player
  // session or shared signup word can authorize issuing a reset.
  manageReset(action, input, hash) {
    return respond(() => {
      const name = handle(input);
      check(this.sql.exec('SELECT 1 FROM users WHERE name=?', name).toArray().length, 'Unknown player.', 404);
      if (action === 'revoke') {
        this.sql.exec('DELETE FROM password_resets WHERE name=?', name);
        return {name};
      }
      check(action === 'issue' && resetKey(hash), 'Invalid reset request.');
      const expires = Date.now() + resetLifetime;
      this.sql.exec(`INSERT INTO password_resets VALUES (?,?,?)
        ON CONFLICT(name) DO UPDATE SET digest=excluded.digest, expires=excluded.expires`, name, hash, expires);
      return {name, expires};
    });
  }

  async resetPassword(path, body, address) {
    const invalid = 'This link has expired or was already used. Ask your host for another one.';
    this.limit('reset:' + await digest(address), 20);
    check(resetKey(body.code), invalid, 410);
    const hash = await digest(body.code);
    const row = this.sql.exec('SELECT name, expires FROM password_resets WHERE digest=? AND expires>?',
      hash, Date.now()).toArray()[0];
    check(row, invalid, 410);
    if (path === '/reset/details') return row;
    check(validPassword(body.password), 'Use a password of 12–128 characters.');
    this.limit('reset-user:' + row.name, 5);
    const salt = random(16);
    const verifier = await derive(body.password, salt);
    const revoked = this.ctx.storage.transactionSync(() => {
      // Recheck after the asynchronous work. Only one concurrent save can win.
      const consumed = this.sql.exec('DELETE FROM password_resets WHERE name=? AND digest=? AND expires>? RETURNING name',
        row.name, hash, Date.now()).toArray();
      check(consumed.length === 1, invalid, 410);
      this.sql.exec('UPDATE users SET salt=?, verifier=? WHERE name=?', salt, verifier.toHex(), row.name);
      const sessions = this.sql.exec('SELECT digest FROM sessions WHERE name=?', row.name).toArray();
      for (const session of sessions) this.devices.remove(session.digest);
      this.sql.exec('DELETE FROM sessions WHERE name=?', row.name);
      return new Set(sessions.map(session => session.digest));
    });
    for (const key of revoked) this.waits.get(key)?.wake();
    for (const [id, grant] of this.grants) if (revoked.has(grant.key)) this.grants.delete(id);
    this.lobbies.delete(row.name);
    return {};
  }

  async route(path, token, body, address, invite, users) {
    if (path === '/reset/details' || path === '/reset/save') return this.resetPassword(path, body, address);
    if (path === '/signup' || path === '/login') return this.signIn(path, body, address, invite);
    const key = await digest(token);
    const session = activeSession(this.sql, key);
    check(session, 'Sign in again to continue.', 401);
    const {name} = session;
    if (path === '/ios/grant') {
      check(this.beta && updateMember(name, users),
        'Updates unavailable.', 403);
      const grant = random(32);
      const id = await digest(grant);
      const now = Date.now();
      for (const [old, record] of this.grants) {
        if (record.expires <= now || record.key === key) this.grants.delete(old);
      }
      this.grants.set(id, {key, expires: now + 600000});
      return {grant};
    }
    if (path === '/changes') return this.changes(key, name, body);
    if (path === '/logout') this.waits.get(key)?.wake();
    if (path === '/logout' && !this.devices.enabled(key)) {
      this.sql.exec('DELETE FROM sessions WHERE digest=?', key);
      return {};
    }
    if (path === '/create') return this.create(name, body, false);
    const supportsLinks = this.supportsLinks();
    if (path === '/create-status') {
      check(typeof body.requestId === 'string', 'Invalid request.');
      const prior = this.sql.exec('SELECT game,published,state FROM creations LEFT JOIN open_games USING(game) WHERE creations.host=? AND request=?',
        name,body.requestId.toLowerCase()).toArray()[0];
      if (!prior) return {};
      if (prior.published) return {id:prior.game,state:'published'};
      if (prior.state === 'cancelled') return {state:'cancelled'};
      if (prior.state && supportsLinks) return {id:prior.game,state:prior.state};
      return {state:prior.state ? 'unavailable' : 'unpublished'};
    }
    if (supportsLinks && path === '/open') return this.create(name, body, true);
    if (supportsLinks && ['/link', '/claim', '/revoke', '/cancel-open', '/leave-open', '/finish-open'].includes(path)) {
      const link = path === '/link' ? random(32) : undefined;
      if (path === '/claim') {
        this.limit('link:' + name, 30);
        check(typeof body.link === 'string' && /^[0-9a-f]{64}$/.test(body.link), 'Invalid game link.');
      }
      const hash = link || path === '/claim' ? await digest(link ?? body.link) : undefined;
      check(activeSession(this.sql, key), 'Sign in again to continue.', 401);
      const {id, members, expires, deal} = this.ctx.storage.transactionSync(() =>
        updateRoster(this.sql, name, path, body.id, hash, body.expectedExpires, body.supportsStackRanking));
      if (members) this.notify(id, members);
      if (deal) return this.publish(id, deal, true);
      return {id, link, expires};
    }
    if (path === '/home') return this.home(key, name);
    const profile = this.profile(name);
    if (this.beta && ['/device', '/logout'].includes(path)) {
      if (path === '/logout') {
        this.devices.remove(key);
        this.sql.exec('DELETE FROM sessions WHERE digest=?', key);
      } else {
        this.devices.register(key, body);
      }
      profile.enabled = this.devices.any(name);
    } else if (path === '/preferences' || (!this.beta && path === '/simulation')) {
      check(typeof body.zone === 'string' && body.zone.length > 0 && body.zone.length < 100, 'Choose a time zone.');
      try { new Intl.DateTimeFormat('en-US', {timeZone: body.zone}); }
      catch { check(false, 'Choose a valid time zone.'); }
      if (path === '/simulation') {
        check(typeof body.enabled === 'boolean', 'Choose whether to simulate alerts.');
        profile.enabled = body.enabled;
      } else {
        check([0, 12, 24, 48].includes(body.reminder) && typeof body.sleep === 'boolean', 'Invalid settings.');
        profile.sleep = body.sleep;
        profile.reminder = body.reminder;
      }
      profile.zone = body.zone;
    }
    if (['/device', '/logout', '/preferences', '/simulation'].includes(path)) {
      check(this.beta ? path !== '/simulation' : path !== '/device', 'Unknown route.', 404);
      profile.version++;
      this.sql.exec('UPDATE users SET profile=? WHERE name=?', JSON.stringify(profile), name);
      // Only user settings fan out. Home and the next seat request also repair
      // a missed update using the version, without a background scan.
      const tables = this.sql.exec('SELECT game FROM memberships WHERE name=?', name).toArray();
      await Promise.all(tables.map(async ({game}) => unwrap(await this.table(game).seat('/summary', name, profile, {}))));
      return {};
    }
    check(['/join', '/mute', '/close', '/view', '/preview', '/move', '/retry-computer', '/activity', '/record'].includes(path),
      'Unknown route.', 404);
    check(member(this.sql, name, body.id), 'Table unavailable.', 404);
    let result;
    try {
      result = await this.table(body.id).seat(path, name, profile, body, this.careful.has(body.id));
    } catch (error) {
      tableFailure(body.id, path, 500);
      throw error;
    } finally {
      // A table can commit even when its RPC reply is lost.
      if (!result || result.status === 200 || result.status >= 500) {
        if (path === '/join' || path === '/close') {
          this.notify(body.id, this.sql.exec('SELECT name FROM memberships WHERE game=?', body.id).toArray().map(p => p.name));
        } else if (path === '/move' || path === '/retry-computer') {
          if (result?.status === 200) {
            this.careful.delete(body.id);
            this.notify(body.id, result.data.players.filter(p => !p.computer).map(p => p.name).filter(n => !result.data.invitedNames.includes(n)));
          } else {
            this.careful.add(body.id);
            const names = [];
            for (const {name} of this.sql.exec('SELECT name FROM memberships WHERE game=?', body.id)) {
              const lobby = this.lobbies.get(name);
              if (lobby?.joined.has(body.id)) names.push(name);
              else lobby?.uncertain.add(body.id);
            }
            this.notify(body.id, names);
          }
        }
      }
    }
    if (result.status !== 200) tableFailure(body.id, path, result.status);
    else if (['/view', '/move', '/retry-computer'].includes(path)) this.reads.add(key + ':' + body.id);
    return unwrap(result);
  }

  async home(key, name) {
    const profile = this.profile(name);
    const supportsLinks = this.supportsLinks();
    // Capture before fan-out. A racing move invalidates even a partially read lobby.
    const lobby = this.lobby(name);
    const tables = this.sql.exec('SELECT game,title,created,automatic FROM memberships LEFT JOIN game_options USING(game) WHERE name=? ORDER BY created DESC', name).toArray();
    const pending = pendingGames(this.sql, name).map(game => supportsLinks ? game :
      {id:game.id, host:game.host, createdAt:game.createdAt, count:game.count, open:game.open, frozen:game.frozen, unavailable:true});
    const items = await Promise.all(tables.map(async ({game, title, created, automatic}) => {
      try {
        const item = unwrap(await this.table(game).seat('/summary', name, profile, {}));
        if (automatic) Object.assign(item.game, {automatic:true, createdAt:created});
        return item;
      } catch {
        tableFailure(game, '/summary', 500);
        return {game: {id: game, title, names: [], joined: true, offline: true, muted: false}, alerts: []};
      }
    }));
    const games = items.map(item => item.game);
    this.rank(items.filter(item => item.unranked).map(item => item.game.id));
    for (const game of games) {
      if (!game.joined || game.offline) continue;
      lobby.joined.add(game.id);
      // A lost reply might predate our first confirmation of the joined seat.
      if (lobby.uncertain.has(game.id) && this.lobbies.get(name) === lobby) this.lobbies.delete(name);
    }
    return {
      name, games, pending, supportsLinks, supportsClose: true, automaticTitles: true, supportsComputers: true, supportsStackRanking: true, supportsFastMode: true, marker: games.some(g => g.offline) ? undefined : lobby.marker,
      pilot: !this.beta, beta: this.beta, pushAvailable: this.devices.available,
      enabled: this.beta ? this.devices.enabled(key) : profile.enabled, sleep: profile.sleep, reminder: profile.reminder,
      simulatedAlerts: items.flatMap(item => item.alerts).sort((a,b) => b.at - a.at).slice(0, 30),
    };
  }

  request(path, token, body, address, invite, users) {
    return respond(() => this.route(path, token, body, address, invite, users));
  }

  async changes(key, name, {id, marker, base, view, home, supportsStackRanking}) {
    check(typeof marker === 'string' && marker.length > 0 && marker.length <= 64, 'Invalid marker.');
    const game = id !== undefined;
    if (game) {
      check(member(this.sql, name, id), 'Table unavailable.', 404);
    }
    const latest = async () => game
      ? unwrap(await this.table(id).seat('/changes', name, undefined, {marker, base, view, supportsStackRanking}))
      : {changed: this.lobbies.get(name)?.marker !== marker};

    // A canceled request can lose its timeout callback. Never retain it past the next sweep.
    const now = Date.now();
    for (const [session, wait] of this.waits) {
      if (session === key || wait.until <= now) {
        this.waits.delete(session);
        wait.wake();
      }
    }
    check(this.waits.size < 256, 'Try again shortly.', 429);
    const {promise, resolve} = Promise.withResolvers();
    const wait = {name, id, wake: resolve, until: now + waitMs};
    this.waits.set(key, wait);
    const timer = setTimeout(resolve, waitMs);
    try {
      let update = await latest();
      if (game && view !== true && !this.reads.has(key + ':' + id)) return {changed: true};
      if (!update.changed) {
        await promise;
        update = await latest();
      }
      if (update.changed && !game && home === true) update.home = await this.home(key, name);
      check(this.sql.exec('SELECT 1 FROM sessions WHERE digest=? AND expires>?', key, Date.now()).toArray().length,
        'Sign in again to continue.', 401);
      return update;
    } finally {
      clearTimeout(timer);
      if (this.waits.get(key) === wait) this.waits.delete(key);
    }
  }

  lobby(name) {
    const now = Date.now();
    for (const [account, entry] of this.lobbies) {
      if (entry.expires <= now) this.lobbies.delete(account);
    }
    const lobby = this.lobbies.get(name) ?? {marker: crypto.randomUUID(), joined: new Set(), uncertain: new Set()};
    lobby.expires = now + 120000;
    this.lobbies.set(name, lobby);
    return lobby;
  }

  // Ranks games that ended before the list showed results, after the list was answered.
  // One at a time, because reading a game takes the rules engine and a player can have many.
  rank(ids) {
    for (const id of ids) this.unranked.add(id);
    if (this.unranked.size) this.ranking ??= this.rankAll().finally(() => {this.ranking = undefined;});
  }

  async rankAll() {
    const ranked = [];
    for (const id of this.unranked) {
      try {
        if (await this.table(id).rank()) ranked.push(id);
      } catch { /* The next list asks again. */ }
      this.unranked.delete(id);
    }
    for (const id of ranked) this.computerChanged(id);
  }

  computerChanged(id) {
    this.notify(id, this.sql.exec('SELECT name FROM memberships WHERE game=?', id).toArray().map(p => p.name));
  }

  notify(id, names) {
    for (const name of names) this.lobbies.delete(name);
    for (const wait of this.waits.values()) {
      if (wait.id === id || (wait.id === undefined && names.includes(wait.name))) wait.wake();
    }
  }
}
