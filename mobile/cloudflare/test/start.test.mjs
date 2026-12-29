import assert from 'node:assert/strict';
import {test} from 'node:test';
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
  await api(null, 'login', users[0]);
  assert.equal((await api(0, 'home')).games[0].title, 'Start');
  await api(1, 'join', {id});
  assert.deepEqual(await api(0, 'changes', {id, marker}), {changed: true});
  assert.equal(await ready(), false);
  await api(0, 'view', {id});
  assert.equal(await ready(), true);
});
