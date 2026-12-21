import assert from 'node:assert/strict';
import {test} from 'node:test';
import {EXPIRED, restoreSession} from '../src/startup.ts';
import type {Home} from '../src/client.ts';

const home: Home = {
  name: 'Ari',
  games: [],
  pushAvailable: false,
  enabled: false,
  reminder: 24,
  sleep: true,
};

function fixture() {
  let saved: string | null = 'test';
  const calls: string[] = [];
  const access = {
    read: async () => {
      calls.push('read');
      return saved;
    },
    load: async (session: string): Promise<Home | typeof EXPIRED> => {
      calls.push('load');
      assert.equal(session, saved);
      return home;
    },
    forget: async () => {
      calls.push('forget');
      saved = null;
    },
  };
  return {access, calls};
}

test('cold launch stays out of signup during outages and retries using the saved session', async () => {
  const {access, calls} = fixture();
  const load = access.load;
  access.load = async () => {
    calls.push('offline');
    throw new Error('Offline');
  };
  assert.deepEqual(await restoreSession(access), {state: 'offline'});
  assert.deepEqual(await restoreSession(access), {state: 'offline'});
  access.load = load;
  assert.deepEqual(await restoreSession(access), {state: 'ready', session: 'test', home});
  assert.deepEqual(calls, ['read', 'offline', 'read', 'offline', 'read', 'load']);
});

test('a locked store does not count as a new install', async () => {
  const {access, calls} = fixture();
  const read = access.read;
  access.read = async () => {
    throw new Error('Locked');
  };
  assert.deepEqual(await restoreSession(access), {state: 'storage'});
  assert.deepEqual(calls, []);
  access.read = read;
  assert.equal((await restoreSession(access)).state, 'ready');
});

test('only explicit expiration clears the session and prompts sign-in', async () => {
  const {access, calls} = fixture();
  access.load = async () => EXPIRED;
  assert.deepEqual(await restoreSession(access), {state: 'expired'});
  assert.deepEqual(calls, ['read', 'forget']);
  assert.deepEqual(await restoreSession(access), {state: 'new'});
  assert.deepEqual(calls, ['read', 'forget', 'read']);
});

test('a failed deletion can be retried without showing signup', async () => {
  const {access} = fixture();
  access.load = async () => EXPIRED;
  const forget = access.forget;
  access.forget = async () => {
    throw new Error('Locked');
  };
  assert.deepEqual(await restoreSession(access), {state: 'storage'});
  access.forget = forget;
  assert.deepEqual(await restoreSession(access), {state: 'expired'});
});

test('an unexpected response cannot invalidate a saved session', async () => {
  const {access, calls} = fixture();
  access.load = async () => 'expired' as unknown as Home;
  assert.deepEqual(await restoreSession(access), {state: 'offline'});
  assert.deepEqual(calls, ['read']);
});
