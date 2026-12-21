import {deliveryFailure} from './monitor.mjs';
import {payload} from '../server/turns.mjs';
import {validDevice} from './apns.mjs';
import {check} from './protocol.mjs';

// A repeatedly failing installation must eventually stop delaying reminders
// for another installation that already received the initial notification.
const maxAttempts = 8;

// Sessions are installations. Only the directory holds device tokens. Receipts
// live until opt-out, logout or expiry, including across directory restarts.
export function createDevices(sql, provider, now = Date.now) {
  sql.exec(`
    CREATE TABLE IF NOT EXISTS push_devices (
      session TEXT PRIMARY KEY REFERENCES sessions(digest) ON DELETE CASCADE,
      token TEXT NOT NULL, environment TEXT NOT NULL, bundle TEXT NOT NULL,
      registered INTEGER NOT NULL, version TEXT NOT NULL, UNIQUE(token, environment, bundle)
    );
    CREATE TABLE IF NOT EXISTS push_receipts (
      session TEXT NOT NULL REFERENCES push_devices(session) ON DELETE CASCADE,
      game TEXT NOT NULL, decision TEXT NOT NULL, kind TEXT NOT NULL,
      attempt TEXT NOT NULL, tries INTEGER NOT NULL, due INTEGER, accepted INTEGER,
      PRIMARY KEY(session, game, decision, kind)
    );
  `);
  const first = (...args) => sql.exec(...args).toArray()[0];
  const providers = (Array.isArray(provider) ? provider : [provider]).filter(Boolean);
  const available = providers.length > 0;
  const matches = providers.map(() => '(d.environment=? AND d.bundle=?)').join(' OR ') || '0';
  const active = `FROM push_devices d JOIN sessions s ON s.digest=d.session
    WHERE s.expires>? AND (${matches})`;
  const scope = () => [now(), ...providers.flatMap(p => [p.environment, p.bundleId])];
  const enabled = key => available && !!first('SELECT 1 ' + active + ' AND d.session=?', ...scope(), key);
  const any = name => available && !!first('SELECT 1 ' + active + ' AND s.name=?', ...scope(), name);

  const pending = new Map();
  function cancel(key) {
    for (const controller of pending.get(key) ?? []) controller.abort();
    pending.delete(key);
  }
  function remove(key) {
    cancel(key);
    sql.exec('DELETE FROM push_devices WHERE session=?', key);
  }

  function register(key, {device, refresh = false}) {
    if (device === null) {
      remove(key);
      return {};
    }
    const target = providers.find(p => validDevice(device, p));
    check(target, 'This build does not match the notification server.');
    check(first('SELECT 1 FROM sessions WHERE digest=? AND expires>?', key, now()), 'Sign in again to continue.', 401);
    const token = device.token.toLowerCase();
    const {environment, bundleId} = target;
    const current = first('SELECT d.token,d.environment,d.bundle ' + active + ' AND d.session=?', ...scope(), key);
    const owner = first('SELECT session FROM push_devices WHERE token=? AND environment=? AND bundle=?',
      token, environment, bundleId);
    // A delayed refresh cannot opt back in or take over another installation.
    if (refresh && (!current || (owner && owner.session !== key))) return {};
    if (current?.token === token && current.environment === environment && current.bundle === bundleId) {
      sql.exec('UPDATE push_devices SET registered=? WHERE session=?', now(), key);
      return {};
    }
    if (owner) remove(owner.session);
    cancel(key);
    // A token rotation preserves successful deliveries to this installation.
    sql.exec('DELETE FROM push_receipts WHERE session=? AND accepted IS NULL', key);
    sql.exec(`INSERT INTO push_devices VALUES (?,?,?,?,?,?)
      ON CONFLICT(session) DO UPDATE SET token=excluded.token, environment=excluded.environment,
        bundle=excluded.bundle, registered=excluded.registered, version=excluded.version`,
    key, token, environment, bundleId, now(), crypto.randomUUID());
    return {};
  }

  async function deliver({name, table, requestId, kind, valid}) {
    const empty = {accepted: 0, acceptedAt: null, retryAt: null};
    if (!available) return empty;
    const devices = sql.exec('SELECT d.session,d.token,d.version,d.environment,d.bundle ' + active + ' AND s.name=?',
      ...scope(), name).toArray();
    for (const {session, token, version, environment, bundle} of devices) {
      const target = providers.find(p => p.environment === environment && p.bundleId === bundle);
      const id = [session, table, requestId, kind];
      const match = 'session=? AND game=? AND decision=? AND kind=?';
      const device = () => first('SELECT d.registered ' + active + ' AND d.session=? AND d.version=?',
        ...scope(), session, version);
      if (!device()) continue;

      // Persist a lease before yielding. A crashed worker leaves a bounded
      // retry window. Apple can still accept a request whose response was lost.
      const attempt = crypto.randomUUID();
      const claim = first(`INSERT INTO push_receipts VALUES (?,?,?,?,?,1,?,NULL)
        ON CONFLICT(session,game,decision,kind) DO UPDATE SET
          attempt=excluded.attempt, tries=tries+1, due=excluded.due
        WHERE due<=? RETURNING tries`, ...id, attempt, now() + 30000, now());
      if (!claim) continue;
      const current = () => first('SELECT 1 FROM push_receipts WHERE ' + match + ' AND attempt=?',
        ...id, attempt) && device();
      const controller = new AbortController();
      const group = pending.get(session) ?? new Set();
      group.add(controller);
      pending.set(session, group);
      let outcome;
      try {
        const send = await target.prepare();
        if (valid && !await valid()) {
          sql.exec('DELETE FROM push_receipts WHERE ' + match + ' AND attempt=?', ...id, attempt);
          return empty;
        }
        if (!current()) continue;
        outcome = await send(payload(token, table, kind), controller.signal);
      } catch {
        outcome = {result: 'retry'};
      } finally {
        group.delete(controller);
        if (!group.size && pending.get(session) === group) pending.delete(session);
      }
      const registration = current();
      if (!registration) continue;
      if (outcome.result === 'remove') {
        if (outcome.timestamp == null || outcome.timestamp >= registration.registered) {
          deliveryFailure(table, kind, outcome.result, claim.tries, maxAttempts);
          remove(session);
          continue;
        }
        // A 410 can refer to the same token before its latest registration.
        outcome = {result: 'retry', delay: 900000};
      }
      deliveryFailure(table, kind, outcome.result, claim.tries, maxAttempts);
      const delay = Math.max(outcome.delay ?? 0, Math.min(3600000, 30000 * 2 ** (claim.tries - 1)));
      sql.exec('UPDATE push_receipts SET due=?, accepted=? WHERE ' + match + ' AND attempt=?',
        outcome.result === 'retry' && claim.tries < maxAttempts ? now() + delay : null,
        outcome.result === 'accepted' ? now() : null, ...id, attempt);
    }
    // Account for a new installation or rotation during an earlier fetch.
    return first(`SELECT COUNT(r.accepted) AS accepted, MAX(r.accepted) AS acceptedAt,
        MIN(CASE WHEN r.session IS NULL THEN ? ELSE r.due END) AS retryAt
      FROM push_devices d JOIN sessions s ON s.digest=d.session
      LEFT JOIN push_receipts r ON r.session=d.session AND r.game=? AND r.decision=? AND r.kind=?
      WHERE s.expires>? AND (${matches}) AND s.name=?`,
    now(), table, requestId, kind, ...scope(), name);
  }

  return {available, enabled, any, register, remove, deliver};
}
