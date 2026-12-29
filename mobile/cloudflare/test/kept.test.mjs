import assert from 'node:assert/strict';
import {test} from 'node:test';
import {setTimeout as delay} from 'node:timers/promises';
import {group} from './qa-group.mjs';

const opening = ({waitingFor}) => ({type: 'initialCards', responses:
  waitingFor.options.map(o => ({type: 'card', cards: o.cards.slice(0, o.min).map(c => c.name)}))});

const names = ['west', 'east'];

// Two people who owe their first choice, one with a Prelude that asks for nothing more, in a service that prepares nothing unless asked.
async function start(t) {
  const {api} = await group(t, names, 'test/speed-worker.mjs');
  await api(null, 'fixture', {timers: false, seed: 0.6});
  const {id} = await api(0, 'create', {title: 'Kept', friends: ['east']});
  await api(1, 'join', {id});
  const fixture = data => api(null, 'fixture', {id, ...data});
  const view = seat => api(seat, 'view', {id});
  const move = async (seat, status, action) => {
    const current = await view(seat);
    return api(seat, 'move', {id, requestId: current.requestId, action: action ?? opening(current)}, status);
  };

  // Every answer comes from the stored game.
  async function check() {
    const {seats} = await fixture({fresh: true});
    for (const [seat, name] of names.entries()) {
      const {version, ...answer} = await view(seat);
      const expected = seats.find(p => p.name === name);
      assert.deepEqual(answer, expected.view);
      assert.deepEqual(await api(seat, 'activity', {id, generation: 1}), expected.pages[0]);
    }
  }
  return {api, id, fixture, view, move, check};
}

test('a save put back by hand is shown, also one with the same revision', async t => {
  const {fixture, view, move, check} = await start(t);
  const before = await fixture({row: true});
  await move(0);
  const west = await fixture({row: true});
  const [first] = await Promise.all([view(0), check()]);
  await fixture({replace: before});
  await check();
  assert.ok((await view(0)).waitingFor);
  await move(1);
  const second = await view(0);
  await check();
  assert.equal(second.marker, first.marker);
  assert.notEqual(second.version, first.version);
  await fixture({replace: west});
  await check();
  assert.deepEqual(await view(0), first);
  await fixture({step: true, replace: before});
  await check();
  const {data} = await fixture({seat: ['/changes', 'west', undefined, {marker: '0:2'}]});
  assert.deepEqual(data, {changed: false});
});

test('a save that seats other people than its metadata is refused', async t => {
  const {id, api, fixture, check} = await start(t);
  const {requestId} = await api(0, 'view', {id});
  const {meta} = await fixture({row: true});
  const table = JSON.parse(meta);
  table.players.reverse();
  await fixture({replace: {meta: JSON.stringify(table)}});
  await api(0, 'view', {id}, 503);
  await api(0, 'activity', {id, generation: 1}, 503);
  await api(0, 'move', {id, requestId, action: {type: 'option'}}, 503);
  assert.equal(typeof (await api(0, 'changes', {id, marker: 'old'})).changed, 'boolean');
  await fixture({replace: {meta}});
  await check();
});

test('a move whose write fails changes nothing, and another one takes its place', async t => {
  const {fixture, move, check} = await start(t);
  const before = await fixture({row: true});
  await fixture({lost: {write: true}});
  await move(0, 500);
  assert.deepEqual(await fixture({row: true}), before);
  await check();
  await move(1);
  assert.equal(JSON.parse((await fixture({row: true})).state).revision, 1);
  await check();
});

test('work after an answer that fails is reported without the game, and is not tried again', async t => {
  const {id, api, fixture, move, check} = await start(t);
  const before = await fixture({row: true});
  await move(0);
  const after = await fixture({row: true});
  assert.notDeepEqual(after, before);
  await fixture({lost: {build: true}, step: true});
  assert.deepEqual(await fixture({row: true}), after);
  const {logs} = await fixture({count: true});
  assert.deepEqual(logs, [[{service: 'mars-table', event: 'prepare_failed', game: id}]]);
  await check();

  // The timer now does nothing.
  await api(null, 'fixture', {timers: true});
  await move(1);
  const {restores} = await fixture({count: true});
  await delay(60);
  assert.equal((await fixture({count: true})).restores, restores);
  await api(0, 'view', {id});
  await check();
});

test('work after an answer uses the game as it is by then', async t => {
  const {api, fixture, move, check, view} = await start(t);
  await api(null, 'fixture', {timers: true});
  await Promise.all([view(0), view(1), move(0)]);
  await move(1);
  await delay(60);
  await check();
});

test('an answer held after its write is whole, and the next one shows the later move', async t => {
  const {api, id, fixture, view, move, check} = await start(t);
  const seat = (path, name, body, version) => fixture({seat: [path, name, {enabled: false, reminder: 0, sleep: false, zone: 'UTC', version}, {id, ...body}]});
  const held = async call => {
    const {seats} = await fixture({fresh: true, lost: {hold: true}});
    const answer = call();
    await delay(100);
    return {seats, answer, release: () => fixture({release: true})};
  };
  const own = (seats, name) => seats.find(p => p.name === name);

  const read = await held(() => seat('/view', 'west', {}, 100));
  await move(1);
  await read.release();
  const {data: {version, ...answer}} = await read.answer;
  assert.deepEqual(answer, own(read.seats, 'west').view);
  assert.notEqual((await view(0)).version, version);
  await check();

  const history = await held(() => seat('/activity', 'east', {generation: 1}, 100));
  const {requestId, waitingFor} = await view(0);
  const action = opening({waitingFor});
  const first = api(0, 'move', {id, requestId, action});
  await first;
  await history.release();
  assert.deepEqual((await history.answer).data, own(history.seats, 'east').pages[0]);
  await check();
});

test('a prepared table restores the game once for a move, to prove its save', async t => {
  const {api, id, fixture, view, move} = await start(t);
  await move(0);
  await move(1);
  const restores = async call => {
    const {restores: from} = await fixture({count: true});
    await call();
    return (await fixture({count: true})).restores - from;
  };
  const views = [await view(0), await view(1)];
  const seat = views.findIndex(v => v.requestId);
  const {requestId, waitingFor} = views[seat];
  let actions;
  for (const {name} of waitingFor.cards) {
    const played = [{type: 'card', cards: [name]}];
    const {status, data} = await fixture({seat: ['/preview', names[seat], undefined, {requestId, actions: played}]});
    if (status === 200 && !data.prompt) actions = played;
  }
  const before = await fixture({row: true});
  const calls = {
    preview: {run: () => api(seat, 'preview', {id, requestId, actions}), expected: 0},
    move: {run: () => api(seat, 'move', {id, requestId, action: actions[0]}), expected: 1},
    staged: {run: () => api(seat, 'move', {id, requestId, action: {type: 'staged', actions}}), expected: 2},
  };
  for (const [name, {run, expected}] of Object.entries(calls)) {
    for (const prepared of [true, false]) {
      await fixture({replace: before});
      await view(seat);
      if (prepared) await fixture({step: true});
      else await fixture({restart: true});
      assert.equal(await restores(run), expected + !prepared, name + (prepared ? ' prepared' : ''));
    }
  }
});

test('only a whole views row, made by this service for this game, is ever shown', async t => {
  const {api, id, fixture, view, move, check} = await start(t);
  const read = async () => (await fixture({sql: ['SELECT row FROM views']}))[0].row;
  const write = row => fixture({sql: ['INSERT OR REPLACE INTO views VALUES (1,?)', row]});
  const restart = () => fixture({restart: true});
  await fixture({step: true});
  const older = await read();
  await move(0);
  await fixture({step: true});
  const row = await read();
  const views = [await view(0), await view(1)];
  const at = row.lastIndexOf('\n') + 1;
  const [key, texts] = [row.slice(0, at), JSON.parse(row.slice(at))];
  const [build] = key.split('\n');
  assert.match(build, /^[0-9a-f]{64}$/);
  const without = texts.map(text => JSON.stringify({...JSON.parse(text), waitingFor: undefined, requestId: undefined}));
  const damaged = {
    'an older save': older,
    empty: '',
    null: null,
    'half a row': row.slice(0, row.length / 2),
    'half the views': row.slice(0, at + 1000),
    'the views of an older save, made by another build': '0'.repeat(64) + key.slice(64) + older.slice(older.lastIndexOf('\n') + 1),
    'a missing seat': key + JSON.stringify(texts.slice(1)),
    'two seats swapped': key + JSON.stringify([...texts].reverse()),
    'an empty view': key + JSON.stringify(['{}', texts[1]]),
    'a view without its decision': key + JSON.stringify(without),
    'an object': key + '{"length":2}',
  };
  for (const [name, bad] of Object.entries(damaged)) {
    assert.ok(bad !== row, name);
    await write(bad);
    await restart();
    await check();
  }
  await write(row);
  await restart();
  const {restores} = await fixture({count: true});
  assert.deepEqual([await view(0), await view(1)], views);
  const {written, ...after} = await fixture({count: true});
  assert.equal(after.restores, restores);

  // History restores the game, but the row on disk still holds every view.
  await api(0, 'activity', {id, generation: 1});
  await fixture({step: true});
  assert.deepEqual((await fixture({count: true})).written, written);

  // The older row stays if it cannot be replaced, and the game goes on without it.
  await move(1);
  const game = await fixture({row: true});
  await fixture({lost: {views: true}, step: true});
  assert.ok(await read() === row);
  assert.deepEqual(await fixture({row: true}), game);
  await check();
  await fixture({sql: ['DROP TABLE views']});
  await check();
  await restart();
  await check();
  await api(0, 'mute', {id, muted: true});
});

test('a game opens when the table for finished views cannot be made', async t => {
  const {fixture, move, check} = await start(t);
  await fixture({sql: ['DROP TABLE views']});
  await fixture({sql: ['CREATE VIEW views AS SELECT 1 AS id, NULL AS row']});
  await fixture({restart: true});
  await check();
  await fixture({step: true});
  await move(0);
  await check();
});
