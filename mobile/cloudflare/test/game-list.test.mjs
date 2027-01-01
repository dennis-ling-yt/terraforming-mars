import assert from 'node:assert/strict';
import {test} from 'node:test';
import {group, opening} from './qa-group.mjs';
import {projectStep, projectTable} from '../../tests/native/projects.mjs';

const start = Date.UTC(2099, 0, 1);

async function setup(t, names = ['sol', 'luna', 'max']) {
  const {api, stack} = await group(t, names, 'test/response-time-worker.mjs', {pilot: true});
  const fixture = (id, data = {}) => api(null, 'fixture', {id, ...data});
  const row = async (seat, id) => (await api(seat, 'home')).games.find(g => g.id === id);

  // The list answers before old results are filled in, so look again until there is one.
  async function filled(seat, id) {
    for (let i = 0; i < 100; i++) {
      const game = await row(seat, id);
      if (game.result) return game;
      await new Promise(resolve => setTimeout(resolve, 50));
    }
    assert.fail('No result');
  }
  return {api, stack, fixture, row, filled};
}

async function finish({api, fixture}) {
  const {id} = await api(0, 'create', {title: projectTable, friends: ['luna']});
  await api(1, 'join', {id});
  for (let i = 0; i < 6; i++) {
    const views = [await api(0, 'view', {id}), await api(1, 'view', {id})];
    const {seat, response} = projectStep(views, i);
    await api(seat, 'move', {id, requestId: views[seat].requestId, action: response});
  }
  await fixture(id, {at: start + 120, final: true});
  const {requestId} = await api(0, 'view', {id});
  const end = await api(0, 'move', {id, requestId, action: {type: 'or', index: 1, response: {type: 'option'}}});
  assert.equal(end.game.phase, 'end');

  // Both have the same points, so the M€ left decide.
  const ranked = [...end.players].sort((a, b) => b.megacredits - a.megacredits);
  assert.deepEqual(ranked.map(p => p.victoryPointsBreakdown.total), [20, 20]);
  assert.ok(ranked[0].megacredits > ranked[1].megacredits);
  const result = ranked.map(({name}, i) => ({name, label: name === 'you' ? 'Player “you”' : name, rank: i + 1, points: 20}));
  return {id, result};
}

test('the list names everyone a game waits for, and nothing about the decision', async t => {
  const {api, row} = await setup(t);
  const {id} = await api(0, 'create', {title: 'Three', friends: ['luna', 'max']});
  assert.equal((await row(0, id)).turn, true);
  assert.equal((await row(1, id)).waits, undefined);
  const view = await api(0, 'view', {id});
  await api(0, 'move', {id, requestId: view.requestId, action: opening(view)});
  const waiting = await row(0, id);
  assert.deepEqual([waiting.turn, waiting.waits], [false, [{name: 'luna', label: 'luna'}, {name: 'max', label: 'max'}]]);
  assert.doesNotMatch(JSON.stringify(waiting), /pending|requestId|title":"Select/);
  await api(1, 'join', {id});
  const rival = await api(1, 'view', {id});
  await api(1, 'move', {id, requestId: rival.requestId, action: opening(rival)});
  assert.deepEqual((await row(1, id)).waits, [{name: 'max', label: 'max'}]);
});

test('a computer that owes a choice is not waited for like a person', async t => {
  const {api, fixture, row} = await setup(t, ['sol']);
  const {id} = await api(0, 'create', {title: 'Paused', friends: [], computers: ['easy']});
  const view = await api(0, 'view', {id});
  await api(0, 'move', {id, requestId: view.requestId, action: opening(view)});
  const {turn, waits, computerStatus} = await row(0, id);
  assert.deepEqual({turn, waits, computerStatus}, {turn: false, waits: [], computerStatus: 'paused'});

  // One that is only thinking owes the same choice.
  const meta = await fixture(id);
  assert.ok(meta.players[1].pending);
  await fixture(id, {meta: {...meta, computerStatus: 'playing'}});
  const thinking = await row(0, id);
  assert.deepEqual([thinking.turn, thinking.waits, thinking.computerStatus], [false, [], 'playing']);
});

test('a player whose name is like a computer’s has the color that the game gives them', async t => {
  const {api, row} = await setup(t, ['sol', 'atlas']);
  const {id} = await api(0, 'create', {title: 'Alike', friends: ['atlas'], computers: ['easy']});
  const view = await api(0, 'view', {id});
  await api(0, 'move', {id, requestId: view.requestId, action: opening(view)});
  const {color} = view.players.find(p => p.name === 'atlas');
  assert.deepEqual(view.players.map(p => p.name), ['Atlas · Easy CPU', 'atlas', 'sol']);
  assert.deepEqual((await row(0, id)).waits, [{name: 'atlas', label: 'atlas (' + color + ')'}]);
});

test('a game that ends shows its ranking at once, to its players only', async t => {
  const tools = await setup(t);
  const {id, result} = await finish(tools);
  for (const seat of [0, 1]) {
    const game = await tools.row(seat, id);
    assert.deepEqual(game.result, result);
    assert.equal(game.waits, undefined);
  }
  assert.equal(await tools.row(2, id), undefined);
});

test('a result names an account called you to everyone else, also from the first seat', async t => {
  const tools = await setup(t, ['you', 'luna']);
  const {id, result} = await finish(tools);
  assert.ok(result.some(row => row.label === 'Player “you”'));
  for (const seat of [0, 1]) assert.deepEqual((await tools.row(seat, id)).result, result);
});

test('a game that ended before results were kept gets one without a change to its save', async t => {
  const tools = await setup(t);
  const {id, result} = await finish(tools);
  const {stack, fixture, row, filled, api} = tools;
  const saved = await fixture(id, {forget: true, row: true});
  await stack.restart();
  const marker = (await api(0, 'home')).marker;
  const open = api(0, 'changes', {marker, home: true});
  assert.deepEqual((await filled(1, id)).result, result);

  // A list that is open learns of it by itself.
  const update = await open;
  assert.equal(update.changed, true);
  assert.deepEqual(update.home.games[0].result, result);
  assert.deepEqual(await fixture(id, {row: true}), saved);
  assert.deepEqual((await row(0, id)).result, result);
});

test('a ranking of another save is not shown and is worked out again', async t => {
  const tools = await setup(t);
  const {id, result} = await finish(tools);
  const {kept} = await tools.fixture(id, {kept: true});
  await tools.fixture(id, {other: true});
  assert.equal((await tools.row(0, id)).result, undefined);
  assert.deepEqual((await tools.filled(0, id)).result, result);
  assert.notEqual((await tools.fixture(id, {kept: true})).kept, kept);
});

test('a finished game that cannot be read has no result and is tried once', async t => {
  const tools = await setup(t);
  const {id} = await finish(tools);
  const {fixture, row} = tools;
  const broken = await fixture(id, {forget: true, spoil: true, row: true});
  for (let i = 0; i < 20 && !(await fixture(id, {kept: true})).kept; i++) {
    assert.equal((await row(0, id)).result, undefined);
    await new Promise(resolve => setTimeout(resolve, 50));
  }
  const {kept, ranks} = await fixture(id, {kept: true});
  assert.ok(kept);
  assert.equal(ranks, 1);
  assert.equal(JSON.parse(kept).rows, undefined);
  assert.equal((await row(0, id)).result, undefined);
  await new Promise(resolve => setTimeout(resolve, 100));
  assert.equal((await fixture(id, {kept: true})).ranks, 1);
  assert.deepEqual(await fixture(id, {row: true}), broken);
});
