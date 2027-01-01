import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
import test from 'node:test';
import {serviceClock} from '../src/serviceClock.ts';

// Load the Expo client as separate builds in this test process. The fake store
// returns the key it was asked for, without reading a device or storing a session.
const hooks = registerHooks({
  resolve(specifier, context, next) {
    if (specifier === 'react-native')
      return {shortCircuit: true, url: 'data:text/javascript,export const Platform={OS:"ios"}'};
    if (specifier === 'expo-secure-store')
      return {shortCircuit: true, url: 'data:text/javascript,export const getItemAsync=async key=>key'};
    return next(specifier, context);
  },
});
test.after(() => hooks.deregister());

let build = 0;
async function client(endpoint: string, flag: string): Promise<typeof import('../src/client.ts')> {
  process.env.EXPO_PUBLIC_TABLE_URL = endpoint;
  process.env.EXPO_PUBLIC_MARS_BETA = flag;
  return import('../src/client.ts?build=' + ++build);
}

test('the beta flag requires HTTPS and keeps existing account stores intact', async () => {
  const local = await client('http://127.0.0.1:38787', '1');
  const pilot = await client('http://localhost:38789/', '1');
  const other = await client('https://table.example.invalid', '0');
  assert.equal(local.beta, false);
  assert.equal(pilot.beta, false);
  assert.equal(other.beta, false);
  assert.equal(await local.recall(), 'mars.table.session.v1');
  assert.equal(await pilot.recall(), 'mars.table.pilot.session.v1');
  assert.equal(await other.recall(), 'mars.table.session.v1');
});

test('beta sessions are isolated by service and use valid SecureStore keys', async () => {
  const service = await client('https://table.example.invalid:8080/v1', '1');
  const same = await client('https://table.example.invalid:8080/v1/', '1');
  const different = await client('https://table.example.invalid:8080/v2', '1');
  assert.equal(service.beta, true);
  const key = await service.recall();
  assert.match(key!, /^mars\.table\.beta\.session\.v1\.[a-zA-Z0-9._-]+$/);
  assert.equal(key, await same.recall());
  assert.notEqual(key, await different.recall());
});

test('invite codes accept 32 hex characters with optional spaces and dashes', async () => {
  const {normalizeInvite} = await client('https://table.example.invalid', '1');
  const code = 'aB90'.repeat(8);
  assert.equal(normalizeInvite(code), code.toLowerCase());
  assert.equal(normalizeInvite('  ' + code.match(/.{4}/g)!.join(' - ') + '  '), code.toLowerCase());
  for (const invalid of ['', code.slice(1), code + '0', 'G' + code.slice(1), code + '!']) {
    assert.equal(normalizeInvite(invalid), '');
  }
});

test('friends can say a four- or five-letter invite word without spelling out capitalization', async () => {
  const {normalizeInvite} = await client('https://table.example.invalid', '1');
  assert.equal(normalizeInvite('  TrEe '), 'tree');
  assert.equal(normalizeInvite('NORTH'), 'north');
  for (const invalid of ['sky', 'clouds', 'tr ee', 'nor-th', 'tree!', 'e4rth', 'Kite']) {
    assert.equal(normalizeInvite(invalid), '');
  }
});

test('uncertain moves need a fresh view while validation and authentication errors keep their own recovery', async () => {
  const service = await client('https://table.example.invalid', '1');
  assert.ok(service.moveNeedsRefresh(new Error('Offline')));
  for (const status of [408, 409, 500, 502, 503, 504]) {
    assert.ok(service.moveNeedsRefresh(new service.RequestFailure(status, 'Unknown outcome')));
  }
  for (const status of [400, 401, 403, 422, 429]) {
    assert.equal(service.moveNeedsRefresh(new service.RequestFailure(status, 'Rejected')), false);
  }
});

test('an interrupted move tells the player to refresh and never auto-submits twice', async t => {
  const service = await client('https://table.example.invalid', '1');
  const calls: string[] = [];
  t.mock.method(globalThis, 'fetch', async (url: string) => {
    const path = new URL(url).pathname;
    calls.push(path);
    if (path === '/move') return new Response('{"waitingFor":', {status: 200});
    return Response.json({requestId: 'next'});
  });
  await assert.rejects(service.request('', '/move', {requestId: 'first'}), /Refresh before repeating a move/);
  assert.deepEqual(calls, ['/move']);
  assert.deepEqual(await service.request('', '/view'), {requestId: 'next'});
  assert.deepEqual(calls, ['/move', '/view']);
});

test('joining, claiming and reading a game say that this app can rank packs', async t => {
  const service = await client('https://table.example.invalid', '1');
  const bodies: unknown[] = [];
  t.mock.method(globalThis, 'fetch', async (_url: string, init: RequestInit) => {
    bodies.push(JSON.parse(String(init.body)));
    return Response.json({});
  });
  for (const path of ['/join', '/claim', '/view', '/move']) await service.request('', path, {id: 'one'});
  assert.deepEqual(bodies, [...Array(3).fill({id: 'one', supportsStackRanking: true}), {id: 'one'}]);
});

test('an answer that arrived before the caller gave up does not set the clock', async t => {
  const service = await client('https://table.invalid', '1');
  const now = Date.UTC(2027, 0, 1);
  t.mock.timers.enable({apis: ['Date'], now});
  let send = (_: Response) => {};
  t.mock.method(globalThis, 'fetch', () => new Promise<Response>(resolve => {send = resolve;}));
  for (const [stop, expected] of [[true, 0], [false, -60000]] as const) {
    const gone = new AbortController();
    const read = service.request('', '/changes', {}, gone.signal);
    send(Response.json({}, {headers: {Date: new Date(now - 60000).toUTCString()}}));
    if (stop) gone.abort();
    await (stop ? assert.rejects(read) : read);
    assert.equal(serviceClock.correction(), expected);
  }
});

test('timed out moves cancel the pending request and a stale retry preserves the conflict status', async t => {
  const service = await client('https://table.example.invalid', '1');
  t.mock.timers.enable({apis: ['setTimeout']});
  let attempts = 0;
  let aborted = false;
  t.mock.method(globalThis, 'fetch', async (_url: string, init: RequestInit) => {
    if (++attempts === 1) {
      return new Promise((_resolve, reject) => {
        init.signal!.addEventListener('abort', () => {
          aborted = true;
          reject(new Error('Interrupted'));
        });
      });
    }
    return Response.json({message: 'This turn has changed. Refresh to continue.'}, {status: 409});
  });
  const action = {requestId: 'old'};
  const pending = service.request('', '/move', action);
  t.mock.timers.tick(25000);
  await assert.rejects(pending, /Refresh before repeating a move/);
  assert.equal(aborted, true);
  assert.equal(attempts, 1);
  await assert.rejects(service.request('', '/move', action),
    e => e instanceof service.RequestFailure && e.status === 409 && e.message.includes('Refresh'));
  assert.equal(attempts, 2);
});
