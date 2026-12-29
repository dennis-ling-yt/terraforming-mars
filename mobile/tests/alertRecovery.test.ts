import {test} from 'node:test';
import assert from 'node:assert/strict';
import {alertRecovery, changeAlerts} from '../src/alertRecovery.ts';
import type {Home} from '../src/client.ts';

const home: Home = {name: 'sol', games: [], enabled: false, beta: true,
  reminder: 48, sleep: true, pushAvailable: true};

function installation() {
  let previous: string | null = null;
  return alertRecovery({
    read: async () => previous,
    write: async name => { previous = name; },
  });
}

test('returning alert recovery is limited to the same player and installation after opt-in', async () => {
  const phone = installation();
  assert.equal(await phone.matches(home), false);
  await phone.remember(home.name);
  assert.equal(await phone.matches(home), true);
  assert.equal(await installation().matches(home), false);
  for (const update of [{name: 'luna'}, {beta: false}, {enabled: true}, {pushAvailable: false}])
    assert.equal(await phone.matches({...home, ...update}), false);
  await phone.remember(null);
  assert.equal(await phone.matches(home), false);
});

test('the Settings toggle registers the phone and keeps current reminder and quiet hours', async () => {
  const phone = installation();
  const calls: string[] = [];
  const register = async () => { calls.push('register'); return {simulated: true}; };
  const send = async (path: string, body: object) => {
    calls.push(path);
    if (path === '/preferences') assert.deepEqual(body, {reminder: 48, sleep: true,
      zone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'});
    else assert.deepEqual(body, {device: {simulated: true}});
  };
  await phone.remember(home.name);
  assert.equal(await phone.matches(home), true);
  assert.deepEqual(calls, []);
  await changeAlerts(home, true, register, send, phone.remember);
  assert.deepEqual(calls, ['register', '/preferences', '/device']);
  await changeAlerts(home, false, register, async (path, body) => {
    assert.equal(path, '/device');
    assert.deepEqual(body, {device: null});
  }, phone.remember);
  assert.equal(await phone.matches(home), false);
  assert.equal(calls.length, 3);
});

test('permissions and registration failures never manufacture a new opt-in', async () => {
  const phone = installation();
  for (const fail of ['register', '/device', '/preferences']) {
    const calls: string[] = [];
    const attempt = async (name: string) => {
      calls.push(name);
      if (name === fail) throw Error('Unavailable');
      return {};
    };
    await assert.rejects(changeAlerts(home, true, () => attempt('register'), attempt, phone.remember));
    assert.equal(calls.at(-1), fail);
    assert.equal(await phone.matches(home), false);
  }
});

test('storage problems cannot block sign-in and a queued opt-out wins', async () => {
  const unavailable = async () => { throw Error('Locked'); };
  const locked = alertRecovery({read: unavailable, write: unavailable});
  await locked.remember(home.name);
  assert.equal(await locked.matches(home), false);
  const phone = installation();
  void phone.remember(home.name);
  void phone.remember(null);
  assert.equal(await phone.matches(home), false);
});

test('automatic restoration uses an authorized device once and respects a changed account or cancellation', async () => {
  const phone = installation();
  await phone.remember(home.name);
  const calls: string[] = [];
  const authorize = async () => { calls.push('permissions'); return {test: true}; };
  const send = async (device: unknown) => {
    assert.deepEqual(device, {test: true});
    calls.push('device');
  };
  for (const other of [{...home, name: 'luna'}, {...home, enabled: true}, {...home, pushAvailable: false}])
    assert.equal(await phone.restore(other, authorize, send, () => true), false);
  assert.deepEqual(calls, []);
  let current = true;
  assert.equal(await phone.restore(home, async () => {
    current = false;
    return authorize();
  }, send, () => current), false);
  assert.deepEqual(calls, ['permissions']);
  assert.equal(await phone.restore(home, authorize, send, () => true), true);
  assert.deepEqual(calls, ['permissions', 'permissions', 'device']);
});

test('a transient failure or a revoked OS permission keeps the opt-in for later', async () => {
  const phone = installation();
  await phone.remember(home.name);
  const unexpected = async () => { assert.fail('Unexpected registration'); };
  await assert.rejects(phone.restore(home, async () => { throw Error('Offline'); }, unexpected, () => true));
  assert.equal(await phone.matches(home), true);
  assert.equal(await phone.restore(home, async () => null, unexpected, () => true), false);
  assert.equal(await phone.matches(home), true);
  assert.equal(await phone.restore(home, async () => ({test: true}), async () => {}, () => true), true);
});

test('a lost opt-out response cannot cause registration on the next sign-in', async () => {
  const phone = installation();
  await phone.remember(home.name);
  await assert.rejects(changeAlerts(home, false, async () => assert.fail('Unexpected prompt'),
    async () => { throw Error('Lost receipt'); }, phone.remember), /Lost receipt/);
  assert.equal(await phone.matches(home), false);
});

test('a failed local deletion cannot authorize restoration using the stale record', async () => {
  const phone = alertRecovery({
    read: async () => home.name,
    write: async () => { throw Error('Locked'); },
  });
  await phone.remember(null);
  assert.equal(await phone.matches(home), false);
});
