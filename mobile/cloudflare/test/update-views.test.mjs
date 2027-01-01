import assert from 'node:assert/strict';
import {test} from 'node:test';
import {setTimeout as delay} from 'node:timers/promises';
import {group, opening} from './qa-group.mjs';

const names = ['west', 'east'];

async function start(t, draft) {
  const {api} = await group(t, names, 'test/speed-worker.mjs');
  const {id} = await api(0, 'create', {title: 'Updates', friends: ['east'], draft});
  const {view: joined} = await api(1, 'join', {id, view: true, supportsStackRanking: true});
  const view = seat => api(seat, 'view', {id, supportsStackRanking: true});
  const fixture = data => api(null, 'fixture', {id, ...data});
  return {api, id, view, joined, fixture};
}

// How a check is answered at once, or that it waits.
async function soon(answer, ms = 300) {
  return Promise.race([answer, delay(ms, 'waits', {ref: false})]);
}

// The answer to a check that something ended before its full wait of 18 seconds.
async function ended(answer) {
  return soon(answer, 10000);
}

test('a rival\'s move brings the new view of the seat that waits, and of no other', async t => {
  const {api, id, view, joined} = await start(t);
  const [west, east] = [await view(0), await view(1)];
  assert.deepEqual(joined, east);
  assert.notEqual(west.version, east.version);
  const changes = (seat, body) => api(seat, 'changes', {id, marker: east.marker, view: true, ...body});

  // Whatever is not the version of the caller's own view brings that view.
  for (const base of [undefined, null, '', 'x', {}, west.version]) {
    assert.deepEqual(await changes(1, {base}), {changed: true, view: east});
    assert.deepEqual(await api(1, 'view', {id, base}), east);
  }
  assert.deepEqual(await api(1, 'view', {id, base: east.version}), {version: east.version});

  // A marker that says otherwise does not count.
  const wait = changes(1, {base: east.version, marker: 'old'});
  assert.equal(await soon(wait), 'waits');
  const moved = await api(0, 'move', {id, requestId: west.requestId, action: opening(west), base: west.version});
  assert.deepEqual(await wait, {changed: true, view: await view(1)});
  assert.deepEqual(moved, await view(0));
  const next = changes(0, {base: moved.version});
  assert.equal(await soon(next), 'waits');

  // The next check by the same phone ends the one before.
  await changes(0);
  assert.deepEqual(await ended(next), {changed: false});
});

test('a phone that does not ask for views is answered as before', async t => {
  const {api, id, view} = await start(t);
  const {marker, version, requestId, waitingFor} = await view(0);
  assert.deepEqual(await api(0, 'changes', {id, marker: 'old', base: version}), {changed: true});

  // It read the game before the service started again, which can tell the same game differently now.
  assert.deepEqual(await api(1, 'changes', {id, marker}), {changed: true});
  await view(1);
  const wait = api(1, 'changes', {id, marker, base: 'old'});
  assert.equal(await soon(wait), 'waits');
  await api(0, 'move', {id, requestId, action: opening({waitingFor})});
  assert.deepEqual(await wait, {changed: true});

  // A visit to another game does not make it read this one again.
  const {id: other} = await api(1, 'create', {title: 'Another', friends: ['west']});
  await api(1, 'view', {id: other});
  assert.equal(await soon(api(1, 'changes', {id, marker: (await api(0, 'view', {id})).marker})), 'waits');
  assert.deepEqual(await api(1, 'join', {id}), {});
  assert.deepEqual(await api(0, 'changes', {marker: 'old'}), {changed: true});
});

test('a save put back with the marker on the phone brings its view', async t => {
  const {api, id, view, fixture} = await start(t);
  const before = await fixture({row: true});
  const move = async seat => {
    const {requestId, waitingFor} = await view(seat);
    return api(seat, 'move', {id, requestId, action: opening({waitingFor})});
  };
  await move(0);
  const branch = await fixture({row: true});
  await fixture({replace: before});
  await move(1);
  const held = await view(0);
  await fixture({replace: branch});
  const update = body => fixture({seat: ['/changes', 'west', undefined, {marker: held.marker, ...body}]});
  assert.deepEqual((await update({})).data, {changed: false});
  const {data} = await update({view: true, base: held.version});
  assert.deepEqual(data, {changed: true, view: await view(0)});
  assert.ok(held.waitingFor && !data.view.waitingFor);
});

test('a change that nobody announced is found when the wait ends', async t => {
  const {api, id, view, fixture} = await start(t);
  const before = await fixture({row: true});
  const {requestId, waitingFor} = await view(0);
  await api(0, 'move', {id, requestId, action: opening({waitingFor})});
  const after = await fixture({row: true});
  const moved = await view(1);
  await fixture({replace: before});
  const {marker, version} = await view(1);
  const wait = api(1, 'changes', {id, marker, view: true, base: version});
  assert.equal(await soon(wait), 'waits');
  await fixture({replace: after});
  assert.deepEqual(await wait, {changed: true, view: moved});
});

test('a Stack Ranking view goes only to an app that can show it', async t => {
  const {api, id, view} = await start(t, 'stack');
  const {marker} = await view(0);
  const body = {id, marker: 'old', view: true};
  assert.deepEqual(await api(0, 'changes', body), {changed: true});
  assert.equal(await soon(api(0, 'changes', {...body, marker})), 'waits');
  assert.deepEqual(await api(0, 'changes', {...body, supportsStackRanking: true}), {changed: true, view: await view(0)});
});

test('a game that cannot be shown is still checked by its marker', async t => {
  const {api, id, view, fixture} = await start(t);
  const {marker} = await view(0);
  const {state} = await fixture({row: true});
  await fixture({replace: {state: JSON.stringify({...JSON.parse(state), rules: 'other'})}});
  await api(0, 'view', {id}, 503);
  assert.deepEqual(await api(0, 'changes', {id, marker: 'old', view: true}), {changed: true});
  assert.equal(await soon(api(0, 'changes', {id, marker, view: true})), 'waits');
  assert.deepEqual(await api(1, 'join', {id, view: true}), {});
});

test('a change in the list of games brings the list, but not after signing out', async t => {
  const {api, view, id} = await start(t);
  const home = await api(1, 'home');
  assert.deepEqual(await api(1, 'changes', {marker: 'old', home: true}), {changed: true, home});
  const wait = api(1, 'changes', {marker: home.marker, home: true});
  assert.equal(await soon(wait), 'waits');
  const {requestId, waitingFor} = await view(0);
  await api(0, 'move', {id, requestId, action: opening({waitingFor})});
  assert.deepEqual(await wait, {changed: true, home: await api(1, 'home')});

  // Signing out ends both kinds of check without an answer.
  const {marker} = await api(0, 'home');
  const {version} = await view(1);
  const checks = [api(0, 'changes', {marker, home: true}, 401), api(1, 'changes', {id, marker, view: true, base: version}, 401)];
  assert.equal(await soon(Promise.race(checks)), 'waits');
  for (const seat of [0, 1]) await api(seat, 'logout');
  for (const check of checks) assert.equal((await ended(check)).message, 'Sign in again to continue.');
});
