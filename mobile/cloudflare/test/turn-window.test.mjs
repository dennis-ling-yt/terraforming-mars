import assert from 'node:assert/strict';
import {mkdtemp, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {after, before, test} from 'node:test';
import {recapPreview} from '../../server/log.mjs';
import {phoneView} from '../../server/index.mjs';
import {emptyPayment} from '../../src/game.ts';
import {deal, projectStep, projectTable} from '../../tests/native/projects.mjs';
import {bundle} from '../build.mjs';
import {group} from './qa-group.mjs';

let engine, dir;
before(async () => {
  dir = await mkdtemp(join(tmpdir(), 'mars-recap-'));
  await bundle(dir, 'test/computer-game.mjs');
  engine = await import(join(dir, 'worker.mjs'));
});
after(() => rm(dir, {recursive: true, force: true}));

const cold = value => JSON.parse(JSON.stringify(value));
const card = (...cards) => ({type: 'card', cards});
const choose = (index, response = {type: 'option'}) => ({type: 'or', index, response});

function game(draft = false, first = 'Donation') {
  let state = engine.create(['sol', 'luna'], draft);
  const pack = [
    [['CrediCor'], ['Helion']],
    [[first, 'Supply Drop'], ['Biofuels', 'Power Generation']],
    [['Research', 'Research Outpost', 'Mine'], ['Hired Raiders', 'Release of Inert Gases']],
  ];
  ['Corporation', 'Prelude', 'Project'].forEach((kind, i) => deal(state.saved, kind, pack[i]));
  const play = (seat, action) => {
    state = cold(engine.play(state, seat, action));
  };
  const read = () => engine.inspect(state, true);
  const prompt = seat => read().views[seat].waitingFor;
  const option = (seat, title, response) => choose(prompt(seat).options.findIndex(o => o.title === title), response);
  const project = (seat, name, megacredits) => option(seat, 'Play project card',
    {type: 'projectCard', card: name, payment: {...emptyPayment(), megacredits}});
  const window = seat => {
    const {views, log} = read();
    const view = views[seat];
    return engine.turnWindowFor(view, log, state);
  };
  for (const seat of [0, 1]) play(seat, {type: 'initialCards', responses: pack.map(hand => card(...hand[seat]))});
  for (const seat of [0, 1]) for (const name of pack[1][seat]) play(seat, card(name));
  return {get state() {return state;}, play, read, prompt, window, project, option,
    pass: seat => play(seat, option(seat, 'Pass for this generation'))};
}

test('a lost reply, a pending target and a staged response keep the complete public turn in order', async t => {
  const {api, stack} = await group(t, ['sol', 'luna']);
  const {id} = await api(0, 'create', {title: projectTable, friends: ['luna']});
  await api(1, 'join', {id});
  const read = () => Promise.all([0, 1].map(i => api(i, 'view', {id})));
  let views = await read();
  let boundary;
  for (let i = 0; i < 12; i++) {
    const {seat, response} = projectStep(views, i);
    if (i < 2) assert.ok(views.every(v => !v.turnWindow && !v.recap));
    if (i === 2) assert.ok(views.every(v => v.turnWindow?.scope === 'start'));
    if (i === 7) {
      assert.equal(views[0].turnWindow.scope, 'start');
      assert.equal(views[1].turnWindow.entries.find(e => e.history?.paid)?.history.action, undefined);
    }
    if (i === 9) {
      assert.equal(views[0].waitingFor, undefined);
      assert.deepEqual(views[0].turnWindow.entries, []);
      boundary = views[0].turnWindow.boundary;
      assert.match(boundary, /^[a-f0-9-]{36}$/);
      const preview = await api(seat, 'preview', {id, requestId: views[seat].requestId, actions: [response]});
      const index = preview.prompt.options.findIndex(o => o.loss?.resource === 'steel');
      const actions = [response, choose(index)];
      assert.deepEqual((await read())[0].turnWindow, views[0].turnWindow);
      const body = {id, requestId: views[seat].requestId, action: {type: 'staged', actions}};
      await api(seat, 'move', body, 504);
      await stack.restart();
      await api(seat, 'move', body, 409);
      i++;
    } else {
      const moved = await api(seat, 'move', {id, requestId: views[seat].requestId, action: response});
      assert.deepEqual(moved.turnWindow, (await api(seat, 'view', {id})).turnWindow);
    }
    views = await read();
  }
  const [sol, luna] = views;
  const {entries, actions} = sol.turnWindow;
  assert.equal(sol.turnWindow.boundary, boundary);
  assert.equal(sol.turnWindow.scope, 'turn');
  assert.deepEqual(actions, {green: 2});
  assert.equal(entries.length, 4);
  const history = (await api(0, 'activity', {id, generation: 1})).slice(0, 4).reverse();
  assert.deepEqual(entries.map(e => e.text), history.map(e => e.text));
  assert.ok(history.every(e => e.actor === 'green'));
  assert.deepEqual(sol.recap, {sinceMove: true, entries: history.slice(1).map(({actor, ...entry}) => entry)});
  assert.equal(entries[0].history.cost, 1);
  assert.ok(entries[0].parts.some(p => p.card === 'Hired Raiders'));
  assert.equal(entries[1].actor, 'green');
  assert.deepEqual(entries[1].change, {unit: 'steel', amount: 2, from: 'red'});
  assert.deepEqual(entries[3].change, {unit: 'megacredits', amount: 4});
  assert.deepEqual(luna.turnWindow.entries, []);
  assert.notEqual(luna.turnWindow.boundary, boundary);
  assert.doesNotMatch(JSON.stringify(sol.turnWindow), /playerId|logLength|turnCuts|offset|requestId/);
});

test('opening Preludes keep their links and history groups without counting as actions', () => {
  const g = game();
  const opening = g.window(1);
  assert.deepEqual(opening.actions, {});
  assert.ok(opening.entries.some(e => e.history?.action && e.parts?.some(p => p.card === 'Supply Drop')));
  g.play(0, g.project(0, 'Mine', 4));
  assert.deepEqual(g.window(1).actions, {red: 1});
  delete g.state.turnCuts;
  assert.deepEqual(g.window(1).actions, {});
});

test('private draws and pending placement survive replay until the second action hands off', () => {
  const g = game();
  g.play(0, g.project(0, 'Research', 11));
  const owner = g.window(0);
  const other = g.window(1);
  assert.equal(owner.scope, 'start');
  const drawn = owner.entries.filter(e => e.private && e.parts?.some(p => p.card));
  assert.ok(drawn.length);
  assert.ok(drawn.every(e => !e.history && !other.entries.some(row => row.text === e.text)));
  assert.deepEqual(owner.actions, other.actions);
  g.play(0, g.project(0, 'Research Outpost', 18));
  assert.ok(g.state.tail.length);
  assert.deepEqual(g.window(1).actions, other.actions);
  const spaceId = g.prompt(0).spaces[0];
  g.play(0, {type: 'space', spaceId});
  assert.equal(g.state.tail.length, 0);
  assert.equal(g.window(0).scope, 'turn');
  assert.deepEqual(g.window(0).entries, []);
  const result = g.window(1);
  assert.equal(result.actions.red, other.actions.red + 1);
  const tile = result.entries.find(e => e.history?.tile?.id === spaceId);
  assert.equal(tile.history.tile.event, g.read().views[1].game.spaces.find(s => s.id === spaceId).placement.event);
  assert.equal(tile.history.action, result.entries.find(e => e.history?.cost === 18).history.action);
  assert.ok(g.state.saved.gameLog.every(e => !e.history && !e.change));
});

function checkPendingPreview(g, seat) {
  const window = g.window(seat);
  const preview = recapPreview(window);
  assert.deepEqual(preview.entries.map(row => row.history), window.entries.slice(-3).map(row => row.history));
  assert.ok(preview.entries.every(row => !('ordinal' in row) && !('actor' in row)));
}

test('a different seat resolving an effect ends the original active turn only', t => {
  const g = game();
  g.play(0, g.project(0, 'Research', 11));

  const actions = g.window(0).actions;

  // Inject an opponent choice into a real second action and its replay.
  const log = engine.Game.prototype.log;
  t.mock.method(engine.Game.prototype, 'log', function(...args) {
    log.apply(this, args);
    if (this.gameLog.at(-1).data[1]?.value === 'Mine') {
      this.players[1].defer(this.worldGovernmentTerraformingInput(this.players[1]));
    }
  });
  g.play(0, g.project(0, 'Mine', 4));
  assert.equal(g.prompt(1).title, 'Select action for World Government Terraforming');
  checkPendingPreview(g, 1);
  assert.equal(g.window(0).scope, 'start');
  assert.deepEqual(g.window(0).actions, actions);
  g.play(1, choose(0));
  assert.deepEqual(g.window(0).entries, []);
  assert.equal(g.window(1).scope, 'start');
  assert.match(g.window(1).entries.at(-1).text, /World Government/);
});

test('a second action using World Government Advisor finishes after the temporary solar phase', () => {
  const g = game(false, 'World Government Advisor');
  g.play(0, g.project(0, 'Mine', 4));
  const actions = g.window(1).actions;
  const index = g.prompt(0).options.findIndex(o => o.selectBlueCardAction);
  g.play(0, choose(index, card('World Government Advisor')));
  assert.equal(g.read().views[0].game.phase, 'solar');
  checkPendingPreview(g, 0);
  assert.deepEqual(g.window(1).actions, actions);
  g.play(0, choose(0));
  assert.equal(g.window(0).scope, 'turn');
  assert.deepEqual(g.window(0).entries, []);
  assert.equal(g.window(1).actions.red, actions.red + 1);
});

test('split action IDs count once and private, unknown or unused data never supplies a summary', () => {
  const {state, read} = game();
  const {views: [owner, other]} = read();
  const row = {message: '${0} lost ${1}${2}', timestamp: 7,
    data: [{type: 2, value: 'red'}, {type: 1, value: '3'}, {type: 16, value: 'energy'}]};
  const history = {actor: 'red', action: '1:2', turn: '1:2'};
  const log = [
    {...row, history},
    {...row, playerId: owner.id, history: {...history, action: 'private'}},
    {...row, history: {...history, turn: '1:2:1'}},
    {...row, message: 'sol gained 3 energy'},
    {...row, message: '${0} passed', playerId: other.id},
  ];
  for (const view of [owner, other]) {
    const {entries, actions} = engine.turnWindowFor(view, log, state);
    assert.deepEqual(actions, {red: 1});
    assert.deepEqual(entries[0].change, {unit: 'energy', production: true, amount: -3});
    assert.equal(entries.length, 4);
    assert.deepEqual(entries.map(e => e.ordinal), [1, 2, 3, 4]);
    const hidden = entries.find(e => e.private);
    assert.ok(!hidden.history && !hidden.actor && !hidden.kind && !hidden.change);
    const unknown = entries.find(e => e.text === 'sol gained 3 energy');
    assert.ok(!unknown.actor && !unknown.kind && !unknown.change);
  }
});

test('legacy seats remain independent through an explicit end, including invalid stored cuts', () => {
  const g = game();
  delete g.state.turnCuts;
  g.state.lastMoveLogLength = g.state.saved.gameLog.length;
  g.play(0, g.project(0, 'Mine', 4));
  assert.equal(g.window(0).scope, 'history');
  g.play(0, g.option(0, 'End Turn'));
  assert.equal(g.window(0).scope, 'turn');
  assert.deepEqual(g.window(0).entries, []);
  const legacy = g.window(1);
  assert.equal(legacy.scope, 'history');
  assert.equal(legacy.entries.at(-1).kind, 'end');
  assert.equal(legacy.entries.at(-1).actor, 'red');
  assert.ok(legacy.entries.some(e => e.text.includes('Generation 1')));
  g.state.turnCuts.red.length = 999999;
  assert.equal(g.window(0).scope, 'history');
  assert.ok(g.window(0).entries.length > 1);
});

test('the last pass retains production and generation, draft and research never advance either cut', t => {
  const g = game(true);
  g.state.saved.players[1].megaCredits = 650;
  g.pass(0);
  const first = g.window(0).boundary;
  g.play(1, g.project(1, 'Hired Raiders', 1));
  g.play(1, choose(0));
  g.play(1, g.project(1, 'Release of Inert Gases', 14));
  assert.equal(g.window(1).scope, 'start');
  assert.equal(g.window(0).actions.green, 2);
  for (let i = 0; i < 51; i++) {
    g.play(1, g.option(1, 'Standard projects',
      {type: 'projectCard', card: 'Power Plant:SP', payment: {...emptyPayment(), megacredits: 11}}));
  }
  assert.equal(g.window(1).scope, 'start');
  const {gameLog} = g.state.saved;
  for (let i = 0; i < 3; i++) {
    gameLog.push({message: 'Visible ' + i, data: [], timestamp: 11});
    gameLog.push({message: 'Secret ' + i, data: [], timestamp: 11, playerId: g.state.saved.players[1].id});
  }
  gameLog.push({message: 'This game id was ${0}', data: [{type: 1, value: 'hidden-id'}], timestamp: 11});
  g.pass(1);
  const last = g.window(1);
  assert.equal(last.scope, 'turn');
  assert.ok(last.entries.some(e => e.generation === 2));
  assert.ok(!last.entries.some(e => e.kind === 'pass'));
  const waiting = g.window(0);
  assert.equal(waiting.boundary, first);
  assert.deepEqual(waiting.actions, {green: 53});
  assert.equal(waiting.entries.filter(e => e.kind === 'standard').length, 51);
  assert.equal(waiting.entries.filter(e => e.kind === 'card').length, 2);
  assert.equal(waiting.entries.find(e => e.kind === 'pass').actor, 'green');
  assert.deepEqual(waiting.entries.filter(e => e.timestamp === 11).map(e => e.text),
    ['Visible 0', 'Visible 1', 'Visible 2']);
  assert.doesNotMatch(JSON.stringify(waiting), /Secret|hidden-id/);
  t.diagnostic(waiting.entries.length + ' rows, ' + Buffer.byteLength(JSON.stringify(waiting)) + ' bytes');
  const cuts = cold(g.state.turnCuts);
  for (let round = 0; round < 3; round++) {
    for (const seat of [0, 1]) g.play(seat, card(g.prompt(seat).cards[0].name));
  }
  for (const seat of [0, 1]) g.play(seat, card());
  assert.equal(g.read().views[0].game.phase, 'action');
  assert.deepEqual(g.state.turnCuts, cuts);
  assert.deepEqual(g.window(0).entries.slice(0, waiting.entries.length), waiting.entries);
});

test('locked packs and the settled draft keep both turn boundaries and the recap', () => {
  const g = game('stack');
  g.pass(0);
  g.pass(1);
  assert.ok(g.state.ballot);
  const cuts = cold(g.state.turnCuts);
  const entries = cold(g.window(0).entries);
  for (const seat of [1, 0]) {
    for (let index = 0; index < 2; index++) {
      const {generation, cards} = g.prompt(seat);
      g.play(seat, {type: 'rankPack', generation, index, cards: cards.map(c => c.name)});
      assert.deepEqual(g.state.turnCuts, cuts);
    }
  }
  assert.equal(g.state.ballot, undefined);
  assert.equal(g.read().views[0].game.phase, 'research');
  assert.deepEqual(g.window(0).entries.slice(0, entries.length), entries);
  for (const seat of [0, 1]) g.play(seat, card());
  assert.equal(g.read().views[0].game.phase, 'action');
  assert.deepEqual(g.state.turnCuts, cuts);
});

test('computer play preserves the human boundary and records its own handoff', () => {
  const g = game();
  g.pass(0);
  const human = cold(g.state.turnCuts.red);
  const {state, status} = engine.advance(g.state, [{}, {computer: 'normal', strategyVersion: 1}], 40);
  assert.equal(status, undefined);
  assert.deepEqual(state.turnCuts.red, human);
  assert.ok(state.turnCuts.green.length > human.length);
  const {views, log} = engine.inspect(cold(state), true);
  const recap = engine.turnWindowFor(views[0], log, state);
  assert.ok(recap.entries.some(e => e.kind === 'pass' && e.actor === 'green'));
  assert.ok(!recap.entries.some(e => e.private && e.text.includes('luna')));
});

test('the HTTP fallback requests every generation, labels gaps and preserves accepted moves', async t => {
  const {views: [view]} = game().read();
  delete view.waitingFor;
  view.game.generation = 3;
  const requests = [];
  t.mock.method(globalThis, 'fetch', async url => {
    const generation = Number(new URL(url).searchParams.get('generation'));
    requests.push(generation);
    if (generation === 2) throw Error('offline');
    return Response.json([{message: 'Row ' + generation, data: [], timestamp: 1},
      {message: 'Secret', data: [], playerId: 'other'}, {message: 'This game id was ${0}', data: [{type: 1, value: 'secret'}]}]);
  });
  const result = await phoneView('http://127.0.0.1', view);
  assert.deepEqual(requests, [1, 2, 3]);
  assert.equal(result.turnWindow.scope, 'history');
  assert.equal(result.turnWindow.incomplete, true);
  assert.deepEqual(result.turnWindow.entries.map(e => e.text), ['Row 1', 'Row 3']);
  view.game.phase = 'end';
  assert.equal((await phoneView('http://127.0.0.1', view)).turnWindow, undefined);
  assert.equal(requests.length, 3);
});
