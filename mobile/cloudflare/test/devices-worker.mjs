// A test-only Durable Object with an injected APNs endpoint. No listener or
// external service is bound. The real Worker never imports this module.
import {DurableObject} from 'cloudflare:workers';
import {configuredAPNs} from '../apns.mjs';
import {createDevices} from '../devices.mjs';

function expect(condition, message) {
  if (!condition) throw Error(message);
}

const device = token => ({token, environment: 'development', bundleId: 'test.app'});
const turn = {name: 'alex', table: 'test', requestId: 'first', kind: 'turn'};
const start = Date.UTC(2026, 0, 1);

async function fakeAPNs(fetch, now, environment = 'development') {
  const keys = await crypto.subtle.generateKey({name: 'ECDSA', namedCurve: 'P-256'}, true, ['sign', 'verify']);
  const key = new Uint8Array(await crypto.subtle.exportKey('pkcs8', keys.privateKey));
  const pem = '-----BEGIN PRIVATE KEY-----\n' + btoa(String.fromCharCode(...key)) + '\n-----END PRIVATE KEY-----';
  return configuredAPNs({
    MARS_ENABLE_APNS: 'yes',
    MARS_APNS_ENVIRONMENT: environment,
    MARS_APNS_BUNDLE_ID: 'test.app',
    MARS_APNS_TEAM_ID: 'A'.repeat(10),
    MARS_APNS_KEY_ID: 'B'.repeat(10),
    MARS_APNS_PRIVATE_KEY: pem,
  }, {fetch, now});
}

export class Directory extends DurableObject {
  async run() {
    const sql = this.ctx.storage.sql;
    sql.exec('CREATE TABLE IF NOT EXISTS sessions(digest TEXT PRIMARY KEY, name TEXT NOT NULL, expires INTEGER NOT NULL)');
    let time = start;
    const now = () => time;
    const sent = [];
    let respond = () => new Response(null, {status: 200});
    const provider = await fakeAPNs((url, {signal}) => {
      const token = url.split('/').at(-1);
      sent.push(token);
      return respond(token, signal);
    }, now);
    const devices = createDevices(sql, provider, now);
    const {register, enabled, any, deliver} = devices;
    if (this.env.STEP === 'prepare') {
      const off = createDevices(sql, null, now);
      expect(!off.available && !off.any('alex') && !off.enabled('one'), 'Disabled server enabled alerts');
      expect(!(await off.deliver(turn)).accepted && !sent.length, 'Disabled server attempted delivery');
      for (const [key, name] of [['one','alex'], ['two','alex'], ['other','blair']])
        sql.exec('INSERT INTO sessions VALUES (?,?,?)', key, name, start + 86400000);
      register('one', {device: device('AA'), refresh: true});
      expect(!any('alex'), 'Refresh opted in a new session');
      let rejected = false;
      try { register('one', {device: {...device('aa'), environment: 'production'}}); }
      catch (e) { rejected = e.status === 400; }
      expect(rejected && !enabled('one'), 'Accepted a mismatched app build');
      register('one', {device: device('AA')});
      expect(enabled('one') && !enabled('two') && any('alex'), 'Opt-in leaked across sessions');
      register('two', {device: device('bb')});
      register('other', {device: device('cc')});
      respond = token => token === 'bb' ? Response.json({}, {status: 503}) : new Response();
      const result = await deliver(turn);
      expect(sent.sort().join() === 'aa,bb', 'Expected one request for each opted-in installation');
      expect(result.accepted === 1 && result.acceptedAt === start && result.retryAt === start + 900000,
        'Failed to record acceptance and retry separately');
      return;
    }
    const pending = await deliver(turn);
    expect(!sent.length && pending.accepted === 1 && pending.retryAt === start + 900000,
      'Lost receipt or retry delay after restart');
    time += 900000;
    const success = await deliver(turn);
    expect(sent.join() === 'bb' && success.accepted === 2 && success.acceptedAt === time && success.retryAt === null,
      'Wrong installation retried or missing acceptance');
    register('one', {device: device('dd'), refresh: true});
    await deliver(turn);
    expect(sent.join() === 'bb', 'Rotation lost a successful receipt');
    let checks = 0;
    const reminder = {...turn, kind: 'reminder'};
    await deliver({...reminder, valid: async () => ++checks === 1});
    expect(checks === 2 && sent.length === 2, 'Failed to revalidate each installation');
    await deliver(reminder);
    expect(sent.length === 3, 'Sent a duplicate reminder or suppressed the canceled attempt');

    const outage = {...turn, requestId: 'outage'};
    let failures = 0;
    respond = token => {
      if (token === 'dd') return new Response();
      failures++;
      throw Error('Simulated network outage');
    };
    for (let attempt = 1; attempt <= 8; attempt++) {
      const result = await deliver(outage);
      expect(result.accepted === 1 && failures === attempt, 'Retry repeated a successful installation');
      if (attempt < 8) {
        expect(result.retryAt === time + 30000 * 2 ** (attempt - 1), 'Wrong backoff');
        time = result.retryAt;
      } else {
        expect(result.retryAt === null, 'Outage indefinitely blocks other reminders');
      }
    }
    await deliver(outage);
    expect(failures === 8 && sent.length === 12, 'Exhausted installation was retried');
    register('other', {device: device('bb')});
    register('two', {device: device('bb'), refresh: true});
    expect(!enabled('two') && enabled('other'), 'A stale refresh stole another registration');

    // A concurrent delivery sees a lease. Even a late response from a provider
    // ignoring abort cannot revoke a newer token or confirm the wrong delivery.
    const job = {...turn, requestId: 'second'};
    const started = Promise.withResolvers();
    const reply = Promise.withResolvers();
    const before = sent.length;
    respond = (_, signal) => {
      started.resolve(signal);
      return reply.promise;
    };
    const delivery = deliver(job);
    const signal = await started.promise;
    const duplicate = await deliver(job);
    expect(duplicate.retryAt === time + 30000 && sent.length === before + 1, 'Concurrent delivery ignored lease');
    register('one', {device: device('ee'), refresh: true});
    expect(signal.aborted, 'Rotation did not abort the old request');
    reply.resolve(Response.json({timestamp: time}, {status: 410}));
    expect((await delivery).retryAt === time && enabled('one'), 'Late invalidation removed rotated token');
    respond = () => Response.json({timestamp: time - 1}, {status: 410});
    expect((await deliver(job)).retryAt === time + 900000 && enabled('one'), 'Ignored registration timestamp');
    time += 900000;
    respond = () => Response.json({timestamp: time}, {status: 410});
    expect((await deliver(job)).retryAt === null && !any('alex'), 'Invalid token was not retired');

    register('one', {device: device('ff')});
    register('one', {device: null});
    register('one', {device: device('ff'), refresh: true});
    expect(!enabled('one'), 'Background refresh reversed opt-out');
    register('one', {device: device('ff')});
    const logout = Promise.withResolvers();
    const afterLogout = Promise.withResolvers();
    respond = (_, signal) => {
      logout.resolve(signal);
      return afterLogout.promise;
    };
    const active = deliver(job);
    const inFlight = await logout.promise;
    devices.remove('one');
    sql.exec('DELETE FROM sessions WHERE digest=?', 'one');
    afterLogout.resolve(new Response());
    expect(inFlight.aborted && (await active).accepted === 0 && !any('alex'), 'Logout left an active delivery');
    time = start + 86400000;
    const count = sent.length;
    await deliver({...turn, name: 'blair'});
    expect(sent.length === count && !any('blair'), 'Expired session received a notification');
    sql.exec('DELETE FROM sessions');
    expect(!sql.exec('SELECT 1 FROM push_devices').toArray().length, 'Orphaned installation');
    expect(!sql.exec('SELECT 1 FROM push_receipts').toArray().length, 'Orphaned receipt');

    const distribution = [];
    const production = await fakeAPNs(url => {
      distribution.push(url);
      return new Response();
    }, now, 'production');
    const both = createDevices(sql, [provider, production], now);
    const prod = token => ({...device(token), environment: 'production'});
    sql.exec("INSERT INTO sessions VALUES ('dev','alex',?), ('beta','alex',?)", time + 5000, time + 5000);
    both.register('dev', {device: device('aa')});
    both.register('beta', {device: prod('bb')});
    sent.length = 0;
    respond = () => new Response();
    expect((await both.deliver(turn)).accepted === 2 && sent.join() === 'aa' &&
      distribution.join() === 'https://api.push.apple.com/3/device/bb', 'Routed to wrong push environment');
    both.register('dev', {device: prod('aa'), refresh: true});
    expect(!enabled('dev') && both.enabled('dev'), 'Same-token build switch kept sandbox registration');
    expect((await both.deliver(turn)).accepted === 2 && distribution.length === 1, 'Replayed a delivered alert');
    both.register('beta', {device: null});
    expect(!both.enabled('beta') && both.any('alex'), 'Opt-out removed another installation');
    expect((await both.deliver(reminder)).accepted === 1 && sent.length === 1 &&
      distribution.at(-1) === 'https://api.push.apple.com/3/device/aa', 'Reminder used old provider');
    both.register('dev', {device: null});
    expect(!both.any('alex'), 'Opt-out left alerts enabled');
  }
}

export class Table extends DurableObject {}

export default {
  async test(ctrl, env) {
    await env.DIRECTORY.getByName('test').run();
  },
};
