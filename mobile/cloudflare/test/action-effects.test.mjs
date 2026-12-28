import assert from 'node:assert/strict';
import {mkdtemp, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {after, before, test} from 'node:test';
import {emptyPayment} from '../../src/game.ts';
import {deal, projectStep, projectTable} from '../../tests/native/projects.mjs';
import {bundle} from '../build.mjs';
import {group} from './qa-group.mjs';

let engine, dir;
before(async () => {
  dir = await mkdtemp(join(tmpdir(), 'mars-effects-'));
  await bundle(dir, 'test/computer-game.mjs');
  engine = await import(join(dir, 'worker.mjs'));
});
after(() => rm(dir, {recursive: true, force: true}));

const cold = value => JSON.parse(JSON.stringify(value));
const card = (...cards) => ({type: 'card', cards});
const choose = (index, response = {type: 'option'}) => ({type: 'or', index, response});
const read = state => engine.inspect(cold(state), true);
const effects = state => read(state).log.filter(row => row.history?.effects).map(row => row.history.effects);
const play = (state, action, seat = 0) => cold(engine.play(state, seat, action));
const prompt = state => read(state).views[0].waitingFor;
const project = (state, name, megacredits) => choose(prompt(state).options.findIndex(o => o.title === 'Play project card'),
  {type: 'projectCard', card: name, payment: {...emptyPayment(), megacredits}});

function opening(first = 'Donation', rival = 'Helion', corp = 'CrediCor', state = engine.create(['sol', 'luna'])) {
  const pack = [
    [[corp], [rival]],
    [[first, 'Supply Drop'], ['Biofuels', 'Power Generation']],
    [['Investment Loan', 'Research Outpost', 'Research', 'Mine'], []],
  ];
  ['Corporation', 'Prelude', 'Project'].forEach((kind, i) => deal(state.saved, kind, pack[i]));
  for (const i of [0, 1]) state = play(state, {type: 'initialCards', responses: pack.map(h => card(...h[i]))}, i);
  for (const i of [0, 1]) for (const name of pack[1][i]) state = play(state, card(name), i);
  return state;
}

test('payment and gain of the same resource stay distinct across replay and a different choice', () => {
  const start = opening();
  const next = play(start, project(start, 'Investment Loan', 3));
  const expected = [
    {kind: 'payment', player: 'red', unit: 'megacredits', amount: -3},
    {kind: 'stock', player: 'red', unit: 'megacredits', amount: 10},
    {kind: 'production', player: 'red', unit: 'megacredits', amount: -1},
  ];
  assert.deepEqual(effects(next).at(-1), expected);
  assert.equal(effects(start).length, 4);
  assert.equal(effects(play(start, project(start, 'Mine', 4))).length, 5);
  const {log, views} = read(next);
  const entry = engine.turnWindowFor(views[1], log, next).entries.find(e => e.text.includes('Investment Loan'));
  assert.deepEqual(entry.history.effects, expected);
  assert.ok(next.saved.gameLog.every(row => !row.history));
  assert.ok(engine.inspect(next).log.every(row => !row.history));
  const root = log.findIndex(row => row.history?.effects?.some(e => e.amount === 10));
  next.history.rows[root].outcomes.push(['stock', 0, 'secret', 5]);
  assert.equal(read(next).log[root].history.effects, undefined);
});

test('a city and the rival production it triggers settle once, with no partial or legacy result', () => {
  const start = opening('Donation', 'Tharsis Republic');
  const pending = play(start, project(start, 'Research Outpost', 18));
  const spaceId = prompt(pending).spaces[0];
  const place = {type: 'space', spaceId};
  assert.deepEqual(effects(pending), effects(start));
  assert.throws(() => play(pending, {...place, spaceId: 'invalid'}), {status: 400});
  const completed = play(pending, place);
  const result = effects(completed).at(-1);
  assert.ok(result.some(e => e.kind === 'tile' && e.space === spaceId && e.tileType === 2));
  assert.ok(result.some(e => e.kind === 'production' && e.player === 'green' && e.unit === 'megacredits' && e.amount === 1));
  assert.equal(effects(completed).length, 5);
  assert.deepEqual(effects(play(start, {type: 'staged', actions: [project(start, 'Research Outpost', 18), place]})), effects(completed));
  const missing = cold(pending);
  delete missing.history.collecting;
  assert.deepEqual(effects(play(missing, place)), effects(start));
  const wrong = cold(pending);
  wrong.history.collecting.index = 1;
  assert.deepEqual(effects(play(wrong, place)), effects(start));
  const misplaced = cold(pending);
  misplaced.history.collecting.index = read(start).log.findIndex(row => row.history?.effects);
  assert.deepEqual(effects(play(misplaced, place)), effects(start));
  pending.history.collecting.revision--;
  assert.deepEqual(effects(play(pending, place)), effects(start));
});

test('the mandatory first action and final greenery each have their own placement', () => {
  const pending = play(opening('Donation', 'Helion', 'Tharsis Republic'), choose(0));
  const id = prompt(pending).spaces[0];
  const city = read(play(pending, {type: 'space', spaceId: id})).log.find(e => e.message.includes('took the first action'));
  assert.ok(city.history.effects.some(e => e.kind === 'tile' && e.space === id && e.player === 'red'));

  const final = opening();
  Object.assign(final.saved, {phase: 'production', oxygenLevel: 14, temperature: 8});
  final.saved.players[0].plants = 8;
  for (const space of final.saved.board.spaces.filter(s => s.spaceType === 'ocean').slice(0, 9)) {
    space.tile = {tileType: 1};
  }
  final.version = 1;
  delete final.rules;
  delete final.resume;
  const spaceId = prompt(final).options[0].spaces[0];
  const result = effects(play(final, choose(0, {type: 'space', spaceId}))).at(-1);
  assert.ok(result.some(e => e.kind === 'tile' && e.space === spaceId));
  assert.ok(result.some(e => e.kind === 'payment' && e.unit === 'plants' && e.amount === -8));
});

test('claiming a milestone and funding an award keep their separate automatic payments', () => {
  const initial = engine.create(['sol', 'luna']);
  initial.saved.players[0].terraformRating = 35;
  let state = opening('Donation', 'Helion', 'CrediCor', initial);
  for (const name of ['Terraformer', 'Miner']) {
    const menu = prompt(state).options;
    const index = menu.findIndex(o => o.options?.some(choice => choice.title === name));
    state = play(state, choose(index, choose(menu[index].options.findIndex(o => o.title === name))));
    const row = read(state).log.find(e => e.data[1]?.value === name);
    assert.deepEqual(row.history.effects, [{kind: 'payment', player: 'red', unit: 'megacredits', amount: -8}]);
  }
});

test('draws expose only a public count and never decorate private rows', () => {
  const state = opening();
  const next = play(state, project(state, 'Research', 11));
  const {log, views} = read(next);
  assert.ok(log.some(row => row.playerId));
  assert.ok(log.filter(row => row.playerId).every(row => !row.history));
  for (const view of views) {
    const rows = engine.turnWindowFor(view, log, next).entries;
    const result = rows.find(row => row.text.includes('played Research')).history.effects;
    assert.deepEqual(result, [
      {kind: 'payment', player: 'red', unit: 'megacredits', amount: -11},
      {kind: 'draw', player: 'red', amount: 2},
    ]);
  }
});

test('a temporary solar phase keeps the action across all three world government choices', () => {
  const state = opening('World Government Advisor');
  const pending = play(state, choose(prompt(state).options.findIndex(o => o.selectBlueCardAction), card('World Government Advisor')));
  assert.equal(read(pending).views[0].game.phase, 'solar');
  assert.deepEqual(effects(pending), effects(state));
  for (const [i, unit] of ['temperature', 'oxygen', 'oceans'].entries()) {
    const id = prompt(pending).options[i].spaces?.[0];
    const next = play(pending, choose(i, id ? {type: 'space', spaceId: id} : undefined));
    const list = effects(next).at(-1);
    assert.ok(list.some(e => e.kind === 'global' && e.unit === unit && e.amount === (i ? 1 : 2)));
    if (id) assert.ok(list.some(e => e.kind === 'tile' && e.space === id));
    assert.equal(effects(next).length, 5);
  }
});

test('an answer by another seat still completes the original action', t => {
  const state = opening();
  const log = engine.Game.prototype.log;
  t.mock.method(engine.Game.prototype, 'log', function(...args) {
    log.apply(this, args);
    if (this.gameLog.at(-1).data[1]?.value === 'Mine') {
      this.players[1].defer(this.worldGovernmentTerraformingInput(this.players[1]));
    }
  });
  const pending = play(state, project(state, 'Mine', 4));
  assert.deepEqual(effects(pending), effects(state));
  const row = read(play(pending, choose(0), 1)).log.find(r => r.data[1]?.value === 'Mine');
  assert.equal(row.history.actor, 'red');
  assert.ok(row.history.effects.some(e => e.kind === 'global' && e.unit === 'temperature'));
});

test('a lost reply and restart expose one mixed payment and the actual rival plant loss in both feeds', async t => {
  const {api, stack} = await group(t, ['sol', 'luna']);
  const {id} = await api(0, 'create', {title: projectTable, friends: ['luna']});
  await api(1, 'join', {id});
  const views = () => Promise.all([0, 1].map(i => api(i, 'view', {id})));
  for (let i = 0; i < 8; i++) {
    const v = await views();
    const {seat, response} = projectStep(v, i);
    const body = {id, requestId: v[seat].requestId, action: response};
    if (i === 7) {
      await api(seat, 'move', body, 504);
      await stack.restart();
      await api(seat, 'move', body, 409);
    } else await api(seat, 'move', body);
  }
  const history = await api(1, 'activity', {id, generation: 1});
  const records = rows => rows.filter(e => e.text.includes('played Asteroid')).map(e => e.history.effects);
  const [result] = records(history);
  assert.equal(records(history).length, 1);
  assert.deepEqual(records((await views())[1].turnWindow.entries), [result]);
  assert.deepEqual(Object.fromEntries(result.filter(e => e.kind === 'payment').map(e => [e.unit, e.amount])),
    {megacredits: -9, titanium: -1, heat: -2});
  assert.ok(result.some(e => e.player === 'green' && e.kind === 'stock' && e.unit === 'plants' && e.amount === -2));
});

const units = ['megacredits', 'steel', 'titanium', 'plants', 'energy', 'heat'];
function publicState(view) {
  const {temperature, oxygenLevel, oceans, spaces} = view.game;
  const totals = {temperature, oxygen: oxygenLevel, oceans};
  for (const p of view.players) {
    totals[p.color + '.tr'] = p.terraformRating;
    for (const unit of units) {
      totals[p.color + '.stock.' + unit] = p[unit];
      totals[p.color + '.production.' + unit] = p[unit.replace(/s$/, '') + 'Production'];
    }
  }
  for (const space of spaces) if (space.tileType !== undefined) totals['space.' + space.id] = space.tileType;
  return totals;
}

test('every resolved action in a full computer game balances against the public board', t => {
  let state = engine.create(['sol', 'luna']);

  // Use a stable deal while letting the computers make every choice, including the opening.
  for (const kind of ['Corporation', 'Prelude', 'Project']) {
    const deck = state.saved[kind.toLowerCase() + 'Deck'].drawPile;
    const hands = state.saved.players.map(p => p['dealt' + kind + 'Cards']);
    const all = [...deck, ...hands.flat()].sort();
    for (const hand of hands) hand.splice(0, hand.length, ...all.splice(0, hand.length));
    deck.splice(0, deck.length, ...all);
  }
  let {views, log} = read(state);
  let checked = 0;
  let start;
  for (let i = 0; i < 1000 && views[0].game.phase !== 'end'; i++) {
    const seat = views.findIndex(v => v.waitingFor && !v.waitingFor.optional);
    const input = views[seat].waitingFor;
    const [cmd] = engine.choices(engine.computerViews(state, [seat])[0], 'normal');
    const choice = input.options?.[cmd.index]?.title;
    const turn = input.title === 'Take your first action' || input.title === 'Take your next action';
    if (turn && !['End Turn', 'Pass for this generation'].includes(choice) ||
        choice?.message === 'Take first action of ${0} corporation' ||
        views[0].game.phase === 'preludes' && !state.tail.length && input.type === 'card' ||
        input.title === 'Place any final greenery from plants' && cmd.index === 0) {
      assert.equal(start, undefined);
      start = {totals: publicState(views[0]), offset: log.length};
    }
    state = play(state, cmd, seat);
    ({views, log} = read(state));
    if (state.tail.length || !start) continue;
    const rows = log.slice(start.offset).filter(e => !e.playerId);
    const label = rows.map(row => row.message + ' ' + (row.data[1]?.value ?? '')).join(', ');
    const lists = rows.flatMap(e => e.history?.effects ? [e.history.effects] : []);
    assert.equal(lists.length, 1, label);
    const totals = start.totals;
    for (const e of lists[0]) {
      if (e.kind === 'tile') totals['space.' + e.space] = e.tileType;
      if (e.kind === 'global') totals[e.unit] += e.amount;
      if (e.kind === 'tr') totals[e.player + '.tr'] += e.amount;
      if (e.kind === 'production') totals[e.player + '.production.' + e.unit] += e.amount;
      if (['stock', 'payment'].includes(e.kind) && units.includes(e.unit)) totals[e.player + '.stock.' + e.unit] += e.amount;
    }
    assert.ok(Object.values(totals).every(Number.isFinite));
    assert.deepEqual(totals, publicState(views[0]), label);
    const draws = rows.filter(r => r.message === '${0} drew ${1}' || (r.message === '${0} ${1} ${2} card(s)' && r.data[1].value === 'drew'));
    for (const p of views[0].players) {
      const count = draws.filter(r => r.data[0].value === p.color)
        .reduce((n, r) => n + (Array.isArray(r.data[1].value) ? r.data[1].value.length : Number(r.data[2].value)), 0);
      assert.equal(lists[0].filter(e => e.kind === 'draw' && e.player === p.color).reduce((n, e) => n + e.amount, 0), count, label);
    }
    checked++;
    start = undefined;
  }
  assert.equal(views[0].game.phase, 'end');
  assert.equal(start, undefined);
  assert.ok(checked > 20);
  assert.equal(log.filter(e => e.history?.effects).length, checked);
  t.diagnostic(checked + ' actions reconciled');
});

test('Ecology Experts leaves the nested project payment and production with Cloud Seeding', () => {
  let state = engine.create(['sol', 'luna']);
  const pack = [
    [['Helion'], ['CrediCor']],
    [['Ecology Experts', 'Donation'], ['Business Empire', 'Power Generation']],
    [['Cloud Seeding', 'AI Central', 'Toll Station'], []],
  ];
  ['Corporation', 'Prelude', 'Project'].forEach((kind, i) => deal(state.saved, kind, pack[i]));
  for (const i of [0, 1]) state = play(state, {type: 'initialCards', responses: pack.map(h => card(...h[i]))}, i);
  const next = play(state, {type: 'staged', actions: [
    card('Ecology Experts'),
    {type: 'projectCard', card: 'Cloud Seeding', payment: {...emptyPayment(), megacredits: 11}},
    {type: 'player', player: read(state).views[0].color},
  ]});
  const plays = read(next).log.filter(line => line.history?.role === 'action');
  const [prelude, project] = plays.slice(-2).map(line => line.history.effects);
  assert.deepEqual(prelude, [{kind: 'production', unit: 'plants', amount: 1, player: 'red'}]);
  assert.deepEqual(project, [
    {kind: 'payment', unit: 'megacredits', amount: -11, player: 'red'},
    {kind: 'production', unit: 'megacredits', amount: -1, player: 'red'},
    {kind: 'production', unit: 'plants', amount: 2, player: 'red'},
    {kind: 'production', unit: 'heat', amount: -1, player: 'red'},
  ]);
  const partial = play(play(state, card('Ecology Experts')),
    {type: 'projectCard', card: 'Cloud Seeding', payment: {...emptyPayment(), megacredits: 11}});
  assert.deepEqual(effects(partial), []);
  assert.deepEqual(effects(play(partial, {type: 'player', player: 'red'})), [prelude, project]);
});
