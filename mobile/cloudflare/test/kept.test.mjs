import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {test} from 'node:test';
import {setTimeout as delay} from 'node:timers/promises';
import {group, opening} from './qa-group.mjs';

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

  // The first Prelude of whoever is next.
  const prelude = async () => {
    const seat = (await view(0)).requestId ? 0 : 1;
    const [action] = await api(null, 'fixture', {choices: await view(seat)});
    await move(seat, 200, action);
  };

  // Every answer comes from the stored game.
  async function check() {
    const {seats} = await fixture({fresh: true});
    for (const [seat, name] of names.entries()) {
      const {version, ...answer} = await view(seat);
      const expected = seats.find(p => p.name === name);
      assert.deepEqual(answer, expected.view);
      assert.equal(answer.thisPlayer.name, name);
      assert.deepEqual(await api(seat, 'activity', {id, generation: 1}), expected.pages[0]);
    }
  }

  async function whenHeld() {
    for (let i = 0; i < 100 && !(await fixture({count: true})).held; i++) await delay(20);
    assert.ok((await fixture({count: true})).held);
  }
  return {api, id, fixture, view, move, prelude, check, whenHeld};
}

for (const restarted of [false, true]) {
  test('a save put back by hand is shown, also one with the same revision' + (restarted ? ', after a restart' : ''), async t => {
    const {fixture, view, move, check} = await start(t);
    const put = async save => {
      await fixture({step: true});
      await fixture({replace: save});
      if (restarted) await fixture({restart: true});
    };
    const before = await fixture({row: true});
    await move(0);
    const west = await fixture({row: true});
    const [first] = await Promise.all([view(0), check()]);
    await put(before);
    await check();
    assert.ok((await view(0)).waitingFor);
    await move(1);
    const second = await view(0);
    await check();
    assert.equal(second.marker, first.marker);
    assert.notEqual(second.version, first.version);
    await put(west);
    await check();
    assert.deepEqual(await view(0), first);
    await put(before);
    await check();
    const {data} = await fixture({seat: ['/changes', 'west', undefined, {marker: '0:2'}]});
    assert.deepEqual(data, {changed: false});
  });
}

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
  await fixture({lost: {game: true}});
  await move(0, 500);
  assert.deepEqual(await fixture({row: true}), before);
  await check();
  await move(1);
  assert.equal(JSON.parse((await fixture({row: true})).state).revision, 1);
  await check();
});

test('a move after which the other player could not open the game is refused', async t => {
  const {api, fixture, move, check} = await start(t);
  const before = await fixture({row: true});
  await api(null, 'fixture', {unshown: 'east'});
  await move(0, 500);
  await api(null, 'fixture', {unshown: null});
  assert.deepEqual(await fixture({row: true}), before);
  await move(0);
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

test('a timer that is lost holds up no other, and does nothing if it comes after a failure', async t => {
  const {api, fixture, move, view, check} = await start(t);
  const rows = async () => (await fixture({query: ['SELECT id FROM views']})).length;
  await move(0);
  await api(null, 'fixture', {timers: true});
  await fixture({lost: {timer: true}});
  await Promise.all([view(0), view(1)]);
  await delay(100);
  assert.equal(await rows(), 0);
  await delay(1000);
  await fixture({lost: {views: true}});
  await view(0);
  for (let i = 0; i < 100 && !(await fixture({count: true})).logs.length; i++) await delay(20);
  assert.equal((await fixture({count: true})).logs.length, 1);
  await fixture({late: true});
  assert.equal(await rows(), 0);
  await check();
});

test('views are finished once the computers stop, without a request', async t => {
  const {api, fixture, move} = await start(t);
  const rows = async () => (await fixture({query: ['SELECT id FROM views']})).length;
  await move(0);
  const {meta} = await fixture({row: true});
  await fixture({replace: {meta: JSON.stringify({...JSON.parse(meta), computerStatus: 'playing'})}});
  await fixture({step: true});
  assert.equal(await rows(), 0);
  await api(null, 'fixture', {timers: true});
  await fixture({batch: true});
  for (let i = 0; i < 100 && !await rows(); i++) await delay(20);
  assert.equal(await rows(), 1);
});

test('joining shows the game as it is after the join is saved, to a seat that is still in it', async t => {
  const {fixture, view, move, check, whenHeld} = await start(t);
  const before = await fixture({row: true});
  const state = JSON.parse(before.state);
  const table = JSON.parse(before.meta);
  const joined = async replace => {
    await fixture({lost: {hold: true}});
    const answer = fixture({seat: ['/join', 'east', undefined, {view: true}]});
    await whenHeld();
    await fixture({replace});
    await fixture({release: true});
    return (await answer).data;
  };

  // The same game in which the two people have changed places.
  state.saved.players.forEach((p, i, {length}) => {p.name = table.players[length - 1 - i].name;});
  const players = table.players.toReversed();
  const {view: shown} = await joined({state: JSON.stringify(state), meta: JSON.stringify({...table, players})});
  assert.equal(shown.thisPlayer.name, 'east');
  assert.deepEqual(shown, await view(1));

  players.find(p => p.name === 'east').joined = false;
  assert.deepEqual(await joined({meta: JSON.stringify({...table, players})}), {});
  await fixture({replace: before});
  await move(1);
  await check();
});

test('work after an answer uses the game as it is by then', async t => {
  const {api, fixture, move, check, view} = await start(t);
  await api(null, 'fixture', {timers: true});
  await Promise.all([view(0), view(1), move(0)]);
  await move(1);
  await delay(500);
  const {state} = await fixture({row: true});
  const [{row}] = await fixture({query: ['SELECT row FROM views']});
  assert.ok(row.includes('\n' + state + '\n'));
  const {restores} = await fixture({count: true});
  await Promise.all([view(0), view(1)]);
  assert.equal((await fixture({count: true})).restores, restores);
  await check();
});

test('an answer held after its write is whole, and the next one shows the later move', async t => {
  const {id, fixture, view, move, check, whenHeld} = await start(t);
  const seat = (path, name, body, version) => fixture({seat: [path, name, {enabled: false, reminder: 0, sleep: false, zone: 'UTC', version}, {id, ...body}]});
  const held = async call => {
    const {seats} = await fixture({fresh: true, lost: {hold: true}});
    const answer = call();
    await whenHeld();

    // Another move, and a request that starts from it, before the held one goes on.
    return {seats, answer, release: async () => {
      await view(0);
      await fixture({release: true});
    }};
  };
  const own = (seats, name) => seats.find(p => p.name === name);

  const read = await held(() => seat('/view', 'west', {}, 100));
  await move(1);
  await read.release();
  const {data: {version, ...answer}} = await read.answer;
  assert.deepEqual(answer, own(read.seats, 'west').view);
  const changes = async base => (await fixture({seat: ['/changes', 'west', undefined, {marker: 'any', view: true, base}]})).data;
  assert.deepEqual(await changes(version), {changed: true, view: await view(0)});
  await check();

  const history = await held(() => seat('/activity', 'east', {generation: 1}, 100));
  await move(0);
  await history.release();
  assert.deepEqual((await history.answer).data, own(history.seats, 'east').pages[0]);
  await check();
});

test('a move held after its write answers with its own save, and the next check with the later one', async t => {
  const {api, id, fixture, view, move, check, whenHeld} = await start(t);
  const {requestId, waitingFor} = await view(0);
  await fixture({lost: {hold: true}});
  const held = api(0, 'move', {id, requestId, action: opening({waitingFor})});
  await whenHeld();
  const {seats} = await fixture({fresh: true});
  await move(1);
  await view(0);
  await fixture({release: true});
  const {version, ...answer} = await held;
  assert.deepEqual(answer, seats.find(p => p.name === 'west').view);
  const {data} = await fixture({seat: ['/changes', 'west', undefined, {marker: 'any', view: true, base: version}]});
  assert.deepEqual(data, {changed: true, view: await view(0)});
  await check();
});

test('the proof of a move is what everyone then reads, with nothing restored again', async t => {
  const {id, api, fixture, view, move, check} = await start(t);
  await move(0);
  const {restores} = await fixture({count: true});
  const answers = [await view(0), await view(1), await api(1, 'activity', {id, generation: 1})];
  assert.equal((await fixture({count: true})).restores, restores);
  await check();
  await fixture({restart: true});
  assert.deepEqual([await view(0), await view(1), await api(1, 'activity', {id, generation: 1})], answers);

  // The proof goes with its save.
  const before = await fixture({row: true});
  await move(1);
  await fixture({replace: before});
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

  // After a lost move, nothing prepared is trusted.
  await fixture({replace: before});
  await fixture({step: true});
  const body = {requestId, action: {type: 'staged', actions}};
  assert.equal(await restores(() => fixture({seat: ['/move', names[seat], undefined, body, true]})), 3);
});

test('only a whole views row, made by this service for this game, is ever shown', async t => {
  const {api, id, fixture, view, move, prelude, check} = await start(t);
  const read = async () => (await fixture({query: ['SELECT row FROM views']}))[0].row;
  const write = row => fixture({query: ['INSERT OR REPLACE INTO views VALUES (1,?)', row]});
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
  const hash = text => createHash('sha256').update(text).digest('hex');
  for (const [i, {version, ...answer}] of views.entries()) {
    assert.equal(version, hash(build).slice(0, 8) + hash([build, names[i], JSON.stringify(answer)].join('\n')).slice(8));
  }
  const without = texts.map(text => JSON.stringify({...JSON.parse(text), waitingFor: undefined, requestId: undefined}));
  const [, facts, save] = key.split('\n');
  const [, olderFacts, olderSave, olderViews] = older.split('\n');
  const damaged = {
    'an older save': older,
    'an older save with the facts of this one': [build, facts, olderSave, olderViews].join('\n'),
    'the facts of an older save with this one': [build, olderFacts, save, olderViews].join('\n'),
    empty: '',
    null: null,
    'half a row': row.slice(0, row.length / 2),
    'half the views': row.slice(0, at + 1000),
    'the views of an older save, made by another build': '0'.repeat(64) + key.slice(64) + olderViews,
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
  await prelude();
  assert.equal(JSON.parse((await fixture({row: true})).state).revision, JSON.parse(game.state).revision + 1);
  await check();
  await fixture({query: ['DROP TABLE views']});
  await check();
  await restart();
  await check();
  await api(0, 'mute', {id, muted: true});
});

test('a game opens when the table for finished views cannot be made', async t => {
  const {fixture, move, check} = await start(t);
  await fixture({query: ['DROP TABLE views']});
  await fixture({query: ['CREATE INDEX views ON game (id)']});
  await fixture({restart: true});
  await check();
  await fixture({step: true});
  await move(0);
  await check();
});
