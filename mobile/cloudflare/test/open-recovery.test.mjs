import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {test} from 'node:test';
import {group} from './qa-group.mjs';

const setup = () => ({title: 'Mars C123', friends: [], open: 1, requestId: randomUUID()});

test('an open game stays cancelled when a host retries a lost reply', async t => {
  const {api} = await group(t, ['sol'], 'test/open-worker.mjs', {pilot: true});
  const form = setup();
  const game = await api(0, 'open', form);
  await api(0, 'cancel-open', game);
  assert.deepEqual(await api(0, 'open', form), {state: 'cancelled'});
  assert.deepEqual((await api(0, 'home')).pending, []);
});

test('only one share can issue or replace the same link', async t => {
  const {api, post} = await group(t, ['sol', 'lea'], 'test/open-worker.mjs', {pilot: true});
  const {id} = await api(0, 'open', setup());
  async function race(expectedExpires) {
    const issue = () => post(0, 'link', {id, expectedExpires});
    const replies = await Promise.all([issue(), issue()]);
    assert.deepEqual(replies.map(r => r.status).sort(), [200, 409]);
    return replies.find(r => r.ok).json();
  }
  const first = await race(null);
  const next = await race(first.expires);
  await api(1, 'claim', {link: first.link}, 404);
  await api(1, 'claim', {link: next.link});
});

test('a stopped alarm resumes after publication and alerts the host once, excluding the last claimant', async t => {
  const {api, stack} = await group(t, ['sol', 'lea'], 'test/open-recovery-worker.mjs');
  for (const seat of [0, 1]) {
    await api(seat, 'device', {device: {token: seat ? 'aa' : 'bb', environment: 'development', bundleId: 'test.app'}});
    await api(seat, 'preferences', {sleep: false, reminder: 0, zone: 'UTC'});
  }
  const {id} = await api(0, 'open', setup());
  const {link} = await api(0, 'link', {id});
  await fetch(stack.url + '/after');
  await api(1, 'claim', {link}, 500);
  const tick = () => api(0, 'tick/' + id);
  for (let attempt = 1; attempt <= 7; attempt++) {
    const job = await tick();
    assert.equal(job.unpublished, attempt);
    assert.equal(!!job.stoppedVersion, attempt === 7);
    assert.equal(job.retryAt > Date.now(), attempt < 7);
  }
  await stack.restart();
  assert.equal((await tick()).unpublished, 7);
  assert.deepEqual(await api(0, 'receipts'), []);
  await api(1, 'finish-open', {id});
  const job = await tick();
  assert.ok(job.notifiedAt);
  assert.equal(job.unpublished, undefined);
  await tick();
  assert.deepEqual(await api(0, 'receipts'), [{name: 'sol', kind: 'turn'}]);
});

test('a replay after publication leaves the host lobby current', async t => {
  const {api} = await group(t, ['sol', 'lea'], 'test/open-worker.mjs', {pilot: true});
  const {id} = await api(0, 'open', setup());
  const {link} = await api(0, 'link', {id});
  await api(1, 'claim', {link});
  const {marker} = await api(0, 'home');
  await api(1, 'claim', {link});
  await api(0, 'finish-open', {id});
  assert.equal((await api(0, 'home')).marker, marker);
});
