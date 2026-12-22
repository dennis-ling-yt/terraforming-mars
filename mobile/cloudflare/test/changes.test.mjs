import assert from 'node:assert/strict';
import {test} from 'node:test';
import {setTimeout as delay} from 'node:timers/promises';
import {group} from './qa-group.mjs';

function opening(id, view) {
  return {id, requestId: view.requestId, action: {
    type: 'initialCards',
    responses: view.waitingFor.options.map(option => ({
      type: 'card', cards: option.cards.slice(0, option.min).map(card => card.name),
    })),
  }};
}

test('an invitation, join and simultaneous opening choices wake the correct screens', async t => {
  const {api, stack} = await group(t, ['sol', 'luna', 'terra']);
  const home = await api(1, 'home');
  assert.ok(home.marker);
  const invitation = api(1, 'changes', {marker: home.marker});
  await delay(80);
  const sent = Date.now();
  const {id} = await api(0, 'create', {title: 'First', friends: ['luna']});
  assert.deepEqual(await invitation, {changed: true});
  assert.ok(Date.now() - sent < 2000, 'Invitation did not wake the held check');
  const first = await api(0, 'view', {id});
  assert.equal(first.marker, '0:1');
  await api(2, 'changes', {id, marker: first.marker}, 404);
  await api(1, 'changes', {id, marker: first.marker}, 403);
  await api(0, 'changes', {id, marker: {}}, 400);
  await api(0, 'changes', {id: null, marker: first.marker}, 404);
  await api(null, 'changes', {marker: home.marker}, 401);
  const join = api(0, 'changes', {id, marker: first.marker});
  await api(1, 'join', {id});
  assert.deepEqual(await join, {changed: true});
  const second = await api(1, 'view', {id});
  assert.equal(second.marker, '0:2');
  const wait = api(1, 'changes', {id, marker: second.marker});
  await delay(80);
  const submitted = Date.now();
  const host = await api(0, 'move', opening(id, first));
  assert.deepEqual(await wait, {changed: true});
  assert.ok(Date.now() - submitted < 2000, 'Move did not wake the held check');
  const current = await api(1, 'view', {id});
  assert.equal(current.requestId, second.requestId);
  assert.equal(current.marker, host.marker);
  assert.notEqual(current.marker, second.marker);
  const lobby = await api(0, 'home');
  const turn = api(0, 'changes', {marker: lobby.marker});
  const move = opening(id, second);
  await api(1, 'move', move, 504);
  await api(1, 'move', move, 409);
  assert.deepEqual(await turn, {changed: true});
  assert.equal((await api(0, 'home')).games[0].turn, true);
  await stack.restart();
  assert.deepEqual(await api(0, 'changes', {id, marker: host.marker}), {changed: true});
  const ready = await api(0, 'view', {id});
  assert.ok(ready.waitingFor);
  assert.equal(ready.marker, '2:2');
  assert.deepEqual(await api(0, 'changes', {marker: lobby.marker}), {changed: true});
});

test('multiple sessions share a lobby marker, replace abandoned waits and honor revocation', async t => {
  const {api, users, tokens} = await group(t, ['sol', 'luna', 'terra']);
  tokens.push((await api(null, 'login', users[1])).token);
  const {id} = await api(0, 'create', {title: 'Private', friends: ['luna']});
  const {marker} = await api(1, 'home');
  assert.equal((await api(3, 'home')).marker, marker);
  const old = api(1, 'changes', {marker});
  await delay(100);
  const live = api(1, 'changes', {marker});
  assert.deepEqual(await old, {changed: false});
  const other = api(3, 'changes', {marker}, 401);
  await api(0, 'move', opening(id, await api(0, 'view', {id})));
  assert.equal((await api(1, 'home')).marker, marker);
  await api(3, 'logout');
  await other;
  await api(0, 'create', {title: 'Second', friends: ['luna']});
  assert.deepEqual(await live, {changed: true});
});

test('idle game checks ignore unrelated tables and return only a flag after a bounded wait', async t => {
  const {api} = await group(t, ['sol', 'luna']);
  const {id} = await api(0, 'create', {title: 'First', friends: ['luna']});
  const {marker} = await api(0, 'view', {id});
  const start = Date.now();
  const waiting = api(0, 'changes', {id, marker});
  await api(0, 'create', {title: 'Another', friends: ['luna']});
  assert.deepEqual(await waiting, {changed: false});
  const elapsed = Date.now() - start;
  assert.ok(elapsed >= 17500 && elapsed < 25000, 'Idle wait took ' + elapsed + ' ms');
});

test('a move during view and lobby reads invalidates both snapshots even if the RPC reply is lost', async t => {
  const {api} = await group(t, ['sol', 'luna'], 'test/qa-changes-worker.mjs');
  const {id} = await api(0, 'create', {title: 'First', friends: ['luna']});
  await api(1, 'join', {id});
  const old = api(1, 'view', {id, hold: true});
  const lobby = api(1, 'home');
  let host;
  for (let i = 0; i < 20; i++) {
    host = await api(0, 'view', {id, probe: true});
    if (host.held === 2) break;
    await delay(20);
  }
  assert.equal(host.held, 2);
  await api(0, 'move', opening(id, host), 500);
  assert.deepEqual(await api(1, 'changes', {id, marker: (await old).marker}), {changed: true});
  assert.deepEqual(await api(1, 'changes', {marker: (await lobby).marker}), {changed: true});
  await api(0, 'create', {title: 'Unavailable', friends: ['luna']});
  const partial = await api(1, 'home');
  assert.ok(partial.games.some(game => game.offline));
  assert.equal(partial.marker, undefined);
});
