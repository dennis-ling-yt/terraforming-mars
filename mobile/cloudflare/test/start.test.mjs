import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdtemp, readFile, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {test} from 'node:test';
import {setTimeout as delay} from 'node:timers/promises';
import {bundle} from '../build.mjs';
import {group} from './qa-group.mjs';

test('signing in, the list of games and a check for changes do not wait for the rules to load', async t => {
  const {api, stack, users} = await group(t, ['west', 'east'], 'test/start-worker.mjs');
  const ready = async () => (await api(null, 'ready')).ready;
  await api(0, 'home');
  assert.equal(await ready(), false);
  const {id} = await api(0, 'create', {title: 'Start', friends: ['east']});
  assert.equal(await ready(), true);
  const {marker} = await api(0, 'view', {id});
  await stack.restart();
  await api(null, 'ready', {held: true});
  await api(null, 'login', users[0]);
  assert.equal((await api(0, 'home')).games[0].title, 'Start');
  await api(1, 'join', {id});
  assert.deepEqual(await api(0, 'changes', {id, marker}), {changed: true});
  assert.equal(await ready(), false);
  await api(0, 'view', {id});
  assert.equal(await ready(), true);
});

test('the first look at a game after a quiet period shows the finished view on disk', async t => {
  const {api, stack} = await group(t, ['west', 'east'], 'test/start-worker.mjs');
  const {id} = await api(0, 'create', {title: 'Quiet', friends: ['east']});
  await api(1, 'join', {id});
  const views = await Promise.all([0, 1].map(seat => api(seat, 'view', {id})));
  await delay(500);
  await stack.restart();
  await api(null, 'ready', {held: true});
  for (const seat of [0, 1]) {
    assert.deepEqual(await api(seat, 'view', {id}), views[seat]);
    assert.deepEqual(await api(seat, 'changes', {id, marker: 'any', view: true}), {changed: true, view: views[seat]});
  }
  assert.equal((await api(null, 'ready')).ready, false);
  await api(0, 'activity', {id, generation: 1});
  assert.equal((await api(null, 'ready')).ready, true);
});

test('each Worker is built with the hash of its own code', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'mars-build-'));
  t.after(() => rm(dir, {recursive: true, force: true}));
  const ids = [];
  for (const entry of ['worker.mjs', 'test/start-worker.mjs', 'worker.mjs']) {
    await bundle(dir, entry);
    const code = await readFile(join(dir, 'worker.mjs'), 'utf8');
    const own = id => createHash('sha256').update(code.replace(id, 'MARS_BUILD_ID')).digest('hex') === id;
    ids.push(code.match(/(?<=["'`])[0-9a-f]{64}(?=["'`])/g).find(own));
  }
  assert.ok(ids[0]);
  assert.equal(ids[2], ids[0]);
  assert.notEqual(ids[1], ids[0]);
});
