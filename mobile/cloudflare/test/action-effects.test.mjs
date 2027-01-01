import assert from 'node:assert/strict';
import {mkdtemp, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {after, before, test} from 'node:test';
import {actionRows, splitEffects} from '../../src/activityGroups.ts';
import {emptyPayment} from '../../src/game.ts';
import {historyEntry} from '../../server/log.mjs';
import {deal, dealProjects, projectStep, projectTable} from '../../tests/native/projects.mjs';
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
const started = row => row.history.action?.split(':').length === 3;
const measured = log => log.filter(row => row.history?.effects && !started(row));
const effects = state => measured(read(state).log).map(row => row.history.effects);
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
  misplaced.history.collecting.index = read(start).log.findIndex(row => row.history?.effects && !started(row));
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
  const placed = play(final, choose(0, {type: 'space', spaceId}));
  const result = effects(placed).at(-1);
  assert.ok(result.some(e => e.kind === 'tile' && e.space === spaceId));

  // The ocean bonus carries the numbers of the greenery, whose totals already hold it.
  const {log} = read(placed);
  const bonus = log.find(line => line.message.endsWith('ocean(s)'));
  const greenery = log.find(line => line.history?.tile?.id === spaceId);
  assert.ok(greenery.history.turn);
  assert.equal(bonus.history.turn, greenery.history.turn);
  assert.equal(bonus.history.action, greenery.history.action);
  assert.ok(result.some(e => e.kind === 'payment' && e.unit === 'plants' && e.amount === -8));

  // An earlier release saved the totals without an action and nothing for the bonus.
  const older = cold(placed);
  for (const [index, row] of Object.entries(older.history.rows)) {
    if (row.action !== greenery.history.action) continue;
    if (row.outcomes) older.history.rows[index] = {...row, turn: undefined, action: undefined};
    else delete older.history.rows[index];
  }
  const rows = read(older).log;
  const {history} = rows.find(line => line.history?.tile?.id === spaceId);
  assert.deepEqual(history.effects, greenery.history.effects);
  assert.ok(history.action && history.turn);
  const income = rows.find(line => line.message.endsWith('ocean(s)')).history;
  assert.ok(income.counted);
  assert.equal(income.action, history.action);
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
  const draw = log.find(row => row.message === '${0} ${1} ${2} card(s)' && row.data[1].value === 'drew');
  assert.equal(draw.history.counted, true);
  assert.equal(draw.history.role, undefined);
  const gains = log.filter(row => row.message === '${0} gained ${1}${2}' && row.history?.action);
  assert.ok(gains.some(row => row.data[1].value === '21'));
  assert.ok(gains.some(row => row.data[2].type === 16));
  assert.ok(gains.every(row => row.history.counted && !row.history.role));
  for (const view of views) {
    const rows = engine.turnWindowFor(view, log, next).entries;
    const result = rows.find(row => row.text.includes('played Research')).history.effects;
    assert.deepEqual(result, [
      {kind: 'payment', player: 'red', unit: 'megacredits', amount: -11},
      {kind: 'draw', player: 'red', amount: 2},
    ]);
  }
  const index = log.findIndex(row => row.history?.effects?.some(e => e.kind === 'draw'));
  next.history.rows[index].outcomes.push(['draw', 0, 'private', 2]);
  assert.equal(read(next).log[log.indexOf(draw)].history.counted, undefined);
});

test('Eccentric Sponsor and its fizzle share one action and show the compensation only in the sentence', () => {
  let state = engine.create(['sol', 'luna']);
  const pack = [[['Helion'], ['CrediCor']], [['Eccentric Sponsor', 'Donation'], ['Biofuels', 'Power Generation']], [[], []]];
  ['Corporation', 'Prelude', 'Project'].forEach((kind, i) => deal(state.saved, kind, pack[i]));
  for (const i of [0, 1]) state = play(state, {type: 'initialCards', responses: pack.map(h => card(...h[i]))}, i);
  state = play(state, card('Eccentric Sponsor'));
  const {log, views} = read(state);
  const {entries, actions} = engine.turnWindowFor(views[1], log, state);
  const played = entries.find(e => e.text === 'sol played Eccentric Sponsor');
  const fizzle = entries.find(e => e.text === 'Eccentric Sponsor fizzled. sol gains 15 M€');
  assert.ok(played.history.action && played.history.turn);
  assert.deepEqual(played.history.effects, []);
  assert.deepEqual(fizzle.history, {actor: 'red', action: played.history.action, turn: played.history.turn});
  assert.equal(actions.red, undefined);
});

test('Project Eden fizzles publicly before Great Aquifer totals both oceans without changing the prior save', () => {
  let state = engine.create(['sol', 'luna']);
  const pack = [[['CrediCor'], ['Helion']], [['Project Eden', 'Great Aquifer'], ['Biofuels', 'Power Generation']], [[], []]];
  ['Corporation', 'Prelude', 'Project'].forEach((kind, i) => deal(state.saved, kind, pack[i]));
  for (const i of [0, 1]) state = play(state, {type: 'initialCards', responses: pack.map(h => card(...h[i]))}, i);
  state = play(state, card('Project Eden'));
  const {log, views} = read(state);
  const {entries, actions} = engine.turnWindowFor(views[1], log, state);
  const fizzle = entries.find(e => e.text === 'Project Eden fizzled. sol gains 15 M€');
  assert.equal(fizzle.actor, 'red');
  assert.ok(fizzle.history.action && fizzle.history.turn);
  assert.equal(actions.red, undefined);
  assert.equal(fizzle.change, undefined);
  assert.equal(fizzle.history?.effects, undefined);

  state = play(state, card('Great Aquifer'));
  const first = prompt(state).spaces[0];
  state = play(state, {type: 'space', spaceId: first});
  const prior = cold(state.history.collecting.values);
  const second = prompt(state).spaces[0];
  const result = effects(play(state, {type: 'space', spaceId: second})).at(-1);
  assert.deepEqual(state.history.collecting.values, prior);
  assert.deepEqual(result.filter(e => e.kind === 'tr' || e.kind === 'global'), [
    {kind: 'tr', player: 'red', amount: 2},
    {kind: 'global', unit: 'oceans', amount: 2},
  ]);
  assert.deepEqual(result.filter(e => e.kind === 'tile').map(e => e.space), [first, second]);
  const loss = cold(state);
  loss.history.collecting.values.find(v => v[0] === 'tr')[3] = -1;
  const balanced = effects(play(loss, {type: 'space', spaceId: second})).at(-1);
  assert.ok(!balanced.some(e => e.kind === 'tr'));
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
    const rows = read(next).log.slice(read(state).log.length).filter(r => !r.playerId && r.data[0]?.value === 'red');
    const {turn, action} = rows[0].history;
    assert.ok(turn && action && rows.length >= (id ? 3 : 2));
    assert.ok(rows.every(r => r.history?.turn === turn && r.history.action === action && r.history.actor === 'red'));
    if (id) {
      assert.equal(rows.find(r => r.history.tile)?.history.tile.id, id);
      const legacy = cold(pending);
      delete legacy.history.collecting.turn;
      const old = play(legacy, choose(i, {type: 'space', spaceId: id}));
      assert.deepEqual(effects(old), effects(next));
      assert.equal(read(old).log.find(r => r.history?.tile?.id === id).history.action, undefined);
      const stale = cold(pending);
      stale.history.collecting.revision--;
      const rejected = play(stale, choose(i, {type: 'space', spaceId: id}));
      assert.equal(read(rejected).log.find(r => r.history?.tile?.id === id).history.action, undefined);
    }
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
  assert.equal(measured(log).length, checked);
  t.diagnostic(checked + ' actions reconciled');
});

for (const corp of ['CrediCor', 'Helion']) test(corp + ' buying Donation through Board of Directors shows the gain once', () => {
  let state = engine.create(['sol', 'luna']);
  const pack = [[[corp], ['PhoboLog']], [['Board of Directors', 'Mohole'], ['Biofuels', 'Power Generation']], [[], []]];
  deal(state.saved, 'Corporation', pack[0]);
  deal(state.saved, 'Prelude', [pack[1][0], [...pack[1][1], 'Donation']]);
  const cards = state.saved.players[1].dealtPreludeCards;
  const pile = state.saved.preludeDeck.drawPile;
  [cards[2], pile[pile.length - 1]] = [pile.at(-1), cards[2]];
  for (const i of [0, 1]) state = play(state, {type: 'initialCards', responses: pack.map(h => card(...h[i]))}, i);
  for (const i of [0, 1]) for (const name of pack[1][i]) state = play(state, card(name), i);
  const before = effects(state);
  const index = prompt(state).options.findIndex(o => o.selectBlueCardAction);
  state = play(state, choose(index, card('Board of Directors')));
  state = play(state, card('Donation'));
  const heat = corp === 'Helion' ? 3 : 0;
  if (heat) {
    assert.equal(prompt(state).type, 'payment');
    assert.deepEqual(effects(state), before);
    const payment = {type: 'payment', payment: {...emptyPayment(), megacredits: 9, heat}};
    const interrupted = cold(state);
    delete interrupted.history.collecting;
    const legacy = play(interrupted, payment);
    assert.deepEqual(effects(legacy), before);
    const {log, views} = read(legacy);
    const {entries} = engine.turnWindowFor(views[1], log, legacy);
    const gain = entries.find(e => e.text === 'sol gained 21 M€');
    assert.equal(gain.history.counted, undefined);
    assert.ok(actionRows(entries).rows.includes(gain));
    state = play(state, payment);
  }
  const {log, views} = read(state);
  const {entries} = engine.turnWindowFor(views[1], log, state);
  const director = entries.find(e => e.text === 'sol used Board of Directors action');
  const donation = entries.find(e => e.text === 'sol played Donation');
  const gain = entries.find(e => e.text === 'sol gained 21 M€');
  assert.deepEqual(director.history.effects, [
    {kind: 'payment', player: 'red', unit: 'megacredits', amount: heat - 12},
    ...(heat ? [{kind: 'payment', player: 'red', unit: 'heat', amount: -heat}] : []),
    {kind: 'stock', player: 'red', unit: 'megacredits', amount: 21},
  ]);
  assert.deepEqual(donation.history.effects, []);
  assert.equal(gain.history.counted, true);
  const {rows} = actionRows(entries);
  assert.ok(rows.includes(director) && rows.includes(donation) && !rows.includes(gain));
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
  delete partial.history.collecting;
  const legacy = play(partial, {type: 'player', player: 'red'});
  assert.deepEqual(effects(legacy), [prelude]);
  const {log, views} = read(legacy);
  const {entries} = engine.turnWindowFor(views[1], log, legacy);
  for (const text of ['sol lost 1 M€ production', 'sol gained 2 plants production']) {
    const line = entries.find(e => e.text === text);
    assert.equal(line.history.action, plays.at(-1).history.action);
    assert.equal(line.history.counted, undefined);
  }
});

test('a rival gain is counted in the city that caused it, also in a game saved before the reply', () => {
  const start = opening('Donation', 'Tharsis Republic');
  const build = project(start, 'Research Outpost', 18);
  const pending = play(start, build);
  const place = {type: 'space', spaceId: prompt(pending).spaces[0]};
  const next = play(pending, place);
  const line = next.saved.gameLog.findLastIndex(row => row.message === '${0} gained ${1}${2}' && row.data[0].value === 'green');
  for (const state of [next, play(start, {type: 'staged', actions: [build, place]})]) {
    const {log, views} = read(state);
    const root = log.find(row => row.history?.effects?.some(e => e.kind === 'tile' && e.space === place.spaceId));
    const {action, turn} = root.history;
    assert.deepEqual(log[line].history, {turn, action, actor: 'red', counted: true});
    assert.equal(state.history.rows[line], undefined);
    const window = engine.turnWindowFor(views[1], log, state);
    assert.equal(window.entries.find(e => e.history?.counted && e.actor === 'green').change.production, true);
    assert.equal(window.actions.green, undefined);
  }
  const index = read(next).log.findIndex(row => row.history?.effects?.some(e => e.kind === 'tile'));
  for (const damage of [
    state => delete state.history.rows[index].outcomes,
    state => {state.saved.gameLog[line].playerId = state.saved.players[1].id;},
    state => {state.saved.gameLog[index].playerId = state.saved.players[0].id;},
  ]) {
    const damaged = cold(next);
    damage(damaged);
    assert.equal(read(damaged).log[line].history?.counted, undefined);
  }
});

test('a rival line repeats an action only while its total still holds that change', () => {
  const start = opening('Donation', 'Tharsis Republic');
  const pending = play(start, project(start, 'Research Outpost', 18));
  const next = play(pending, {type: 'space', spaceId: prompt(pending).spaces[0]});
  const at = next.saved.gameLog.findLastIndex(row => row.message === '${0} gained ${1}${2}' && row.data[0].value === 'green');
  const generation = {message: 'Generation ${0}', data: [{type: 1, value: '2'}]};
  const passed = {message: '${0} passed', data: [next.saved.gameLog[at].data[0]]};
  for (const {name, before, change = {}, expected} of [
    {name: 'the same change', expected: true},
    {name: 'a turn that ended before it', before: passed},
    {name: 'a generation that began before it', before: generation},
    {name: 'a larger amount', change: {amount: '2'}},
    {name: 'the opposite change', change: {message: '${0} lost ${1}${2}'}},
    {name: 'the actor of the action', change: {player: 'red'}},
  ]) {
    const state = cold(next);
    const {gameLog} = state.saved;
    const line = cold(gameLog[at]);
    gameLog[at].message = 'Good luck!';
    if (before) gameLog.push({...cold(line), ...cold(before)});
    if (change.message) line.message = change.message;
    if (change.amount) line.data[1].value = change.amount;
    if (change.player) line.data[0].value = change.player;
    gameLog.push(line);
    for (const {outcomes} of Object.values(state.history.rows)) {
      if (outcomes?.some(o => o[0] === 'production' && o[1] === 1)) outcomes.push(['production', 0, 'megacredits', 1]);
    }
    assert.equal(read(state).log.at(-1).history?.counted, expected, name);
  }
});

test('Arctic Algae counts in the ocean that fed it, also when the same action removed plants', () => {
  const start = opening('Donation', 'Helion');
  start.saved.players[1].playedCards.push({name: 'Arctic Algae'});
  start.saved.players[1].plants = 5;
  for (const [name, cost, expected] of [['Ice Asteroid', 23, 4], ['Comet', 21, -1]]) {
    const state = cold(start);
    state.saved.players[0].cardsInHand = [name];
    let next = play(state, project(state, name, cost));
    while (next.tail.length) {
      const input = prompt(next);
      next = play(next, input.type === 'space' ? {type: 'space', spaceId: input.spaces[0]} :
        choose(input.options.findIndex(o => /plants/.test(JSON.stringify(o)))));
    }
    const log = read(next).log.slice(start.saved.gameLog.length);
    const lines = log.filter(row => row.data[0]?.value === 'green' && /plants/.test(JSON.stringify(row)));
    assert.deepEqual(log.flatMap(row => row.history?.effects ?? []).filter(e => e.player === 'green'),
      [{kind: 'stock', player: 'green', unit: 'plants', amount: expected}], name);
    assert.equal(lines.length, 2, name);
    assert.ok(lines.every(row => row.history?.counted), name);
  }
});

test('a rival line during an unfinished action never counts in the action before it', () => {
  const start = opening('Donation', 'Tharsis Republic');
  const mine = play(start, project(start, 'Mine', 4));
  const pending = play(mine, project(mine, 'Research Outpost', 18));
  const next = play(pending, {type: 'space', spaceId: prompt(pending).spaces[0]});
  const {rows} = next.history;
  const at = name => next.saved.gameLog.findLastIndex(row => row.data[1]?.value === name);
  rows[at('Mine')].outcomes.push(['production', 1, 'megacredits', 1]);
  assert.ok(read(next).log.at(-1).history.counted);
  next.history.pending = {action: rows[at('Research Outpost')].action};
  assert.equal(read(next).log.at(-1).history?.counted, undefined);
});

test('a single city counts both the stock and the production it gave a rival, each once', () => {
  const start = opening('Donation', 'Tharsis Republic');
  start.saved.players[1].playedCards.push({name: 'Rover Construction', resourceCount: 0});
  const pending = play(start, project(start, 'Research Outpost', 18));
  const place = {type: 'space', spaceId: prompt(pending).spaces[0]};
  const next = play(pending, place);
  const {log, views} = read(next);
  const source = log.findIndex(row => row.history?.effects?.some(e => e.kind === 'tile'));
  const linked = log.filter(line => line.history?.action === log[source].history.action && line.data[0].value === 'green');
  assert.equal(linked.length, 2);
  const own = engine.turnWindowFor(views[0], log, next).entries.filter(e => e.actor === 'green').slice(-2);
  assert.deepEqual(own.map(e => [e.change.amount, e.history]), [[1, undefined], [2, undefined]], 'your own Recap leaves the city out');
  const {entries, actions} = engine.turnWindowFor(views[1], log, next);
  assert.equal(actions.green, undefined);
  assert.deepEqual(entries.filter(e => e.history?.action === log[source].history.action && e.actor === 'green').map(e => e.text).sort(),
    ['luna gained 1 M€ production', 'luna gained 2 M€']);

  // An extra unmeasured sentence cannot consume the same credit a second time.
  const repeat = log.indexOf(linked[1]);
  next.saved.gameLog.push(cold(next.saved.gameLog[repeat]));
  const again = read(next).log;
  assert.ok(again[repeat].history.counted);
  assert.equal(again.at(-1).history?.counted, undefined);

  // A total can hold more than the log says.
  pending.history.collecting.values.push(['stock', 1, 'megacredits', 2]);
  const combined = read(play(pending, place)).log.slice(repeat - 1).filter(line => line.history?.counted && line.data[0].value === 'green');
  assert.equal(combined.length, 2);
});

test('a rival line stays with the totals of its action beside a play that has none', () => {
  const player = value => ({type: 2, value});
  const played = value => ({message: '${0} played ${1}', data: [player('red'), {type: 3, value}]});
  const gained = {message: '${0} gained ${1}${2}', data: [player('green'),
    {type: 1, value: '1'}, {type: 15, value: 'plants'}]};
  const game = {players: [{color: 'red'}, {color: 'green'}], board: {spaces: []},
    gameLog: [played('Ecology Experts'), played('Cloud Seeding'), gained]};
  const row = {turn: 't', action: 'a', actor: 'red'};
  const counted = outcomes => engine.phoneLog(game,
    {rows: {0: {...row, outcomes: [['stock', 1, 'plants', 1]]}, 1: {...row, outcomes}}})[2].history?.counted;
  assert.equal(counted([]), true);
  assert.equal(counted(undefined), undefined, 'a play without totals leaves the action incomplete');
});

for (const {name, corp, cost, pick, line, change} of [
  {name: 'Sabotage', cost: 1, pick: 'titanium', line: 'luna lost 3 titanium because of sol',
    change: {kind: 'stock', player: 'green', unit: 'titanium', amount: -3}},
  {name: 'Hackers', cost: 3, line: 'sol stole 2 M€ production from luna',
    change: {kind: 'production', player: 'green', unit: 'megacredits', amount: -2}},
  // The thief also earns 2 M€ for playing an event.
  {name: 'Hired Raiders', corp: 'Interplanetary Cinematics', cost: 1, pick: 'M€', line: 'sol stole 3 M€ from luna',
    change: {kind: 'stock', player: 'green', unit: 'megacredits', amount: -3}},
]) {
  test('what ' + name + ' takes from a rival is counted in the action that shows it', () => {
    const start = opening('Donation', 'Helion', corp);
    Object.assign(start.saved.players[1], {titanium: 3, steel: 0, megaCreditProduction: 2});
    start.saved.players[0].energyProduction = 1;
    start.saved.players[0].cardsInHand.push(name);
    let state = play(start, project(start, name, cost));
    while (prompt(state).title !== 'Take your next action') {
      const {type, options} = prompt(state);
      state = play(state, type === 'player' ? {type, player: 'green'} :
        choose(options.findIndex(o => JSON.stringify(o.title).includes(pick))));
    }
    const {log, views} = read(state);
    const {entries} = engine.turnWindowFor(views[1], log, state);
    const root = entries.find(e => e.text.startsWith('sol played ' + name));
    assert.ok(root.history.effects.some(e => JSON.stringify(e) === JSON.stringify(change)));
    const {action, turn} = root.history;
    assert.deepEqual(entries.find(e => e.text === line).history, {turn, action, actor: 'red', counted: true});

    // Without the same amount in the totals, the line is the only record.
    const index = log.findIndex(row => row.history?.action === action && row.history.effects);
    const damaged = cold(state);
    const row = damaged.history.rows[index];
    row.outcomes = row.outcomes.filter(([,,, amount]) => amount !== change.amount);
    assert.equal(row.outcomes.length, state.history.rows[index].outcomes.length - 1);
    const at = entries.findIndex(e => e.text === line);
    const again = read(damaged);
    assert.equal(engine.turnWindowFor(again.views[1], again.log, damaged).entries[at].history, undefined);
  });
}

test('an animal that a rival adds for a new city is linked to that city', () => {
  const start = opening('Donation', 'Tharsis Republic');
  start.saved.players[1].playedCards.push({name: 'Pets', resourceCount: 0});
  const pending = play(start, project(start, 'Research Outpost', 18));
  const {log} = read(play(pending, {type: 'space', spaceId: prompt(pending).spaces[0]}));
  const city = log.find(line => line.data[1]?.value === 'Research Outpost');
  assert.deepEqual(log.find(line => line.message === '${0} added ${1}${2} to ${3}').history, {of: city.history.action});
});

for (const {name, cost, message, set} of [
  {name: 'Colonizer Training Camp', cost: 8, message: '${0} gained ${1}${2} because of ${3}',
    set: saved => saved.players[1].playedCards.push({name: 'Saturn Systems'})},
  {name: 'Release of Inert Gases', cost: 14, message: '${0} for ${1} is blocking 1:i:tr:',
    set: saved => (saved.players[0].preservationProgram = true)},
]) {
  test('the line that ' + name + ' causes elsewhere is linked to it', () => {
    const start = opening();
    set(start.saved);
    start.saved.players[0].cardsInHand.push(name);
    const {log} = read(play(start, project(start, name, cost)));
    const {action} = log.findLast(line => line.data[1]?.value === name).history;
    const {history} = log.findLast(line => line.message === message);
    assert.equal(history.counted ? history.action : history.of, action);
  });
}

test('cards that a search discards in the open are linked to its action', () => {
  const message = 'Discarded ${0} cards ${1}';
  let state;

  // The search discards nothing when the first cards of the deck are the ones it looks for.
  for (let deals = 0; deals < 20 && !state?.saved.gameLog.some(line => line.message === message); deals++) {
    state = opening('Acquired Space Agency');
  }
  const {log} = read(state);
  const root = log.find(line => line.data[1]?.value === 'Acquired Space Agency');
  assert.deepEqual(log.find(line => line.message === message).history, {of: root.history.action});
});

test('the cards that a search reveals keep their names beside the count of its action', () => {
  const state = opening('Acquired Space Agency');
  const {log} = read(state);
  const root = log.find(line => line.data[1]?.value === 'Acquired Space Agency');
  const draw = log.find(line => line.message === '${0} drew ${1}' && line.playerId === undefined);
  assert.equal(draw.data[1].value.length, 2);
  assert.ok(root.history.effects.some(e => e.kind === 'draw' && e.amount === 2));
  assert.equal(draw.history.action, root.history.action);
  assert.equal(draw.history.counted, undefined);
});

for (const {corp, fee, heat} of [
  {corp: 'CrediCor', fee: 3},
  {corp: 'Teractor', fee: 5},
  {corp: 'Helion', fee: 3, heat: 2},
]) {
  test('research records what ' + corp + ' paid for its cards at ' + fee + ' M€ each', () => {
    let state = opening('Donation', 'Ecoline', corp);

    // Some corporations change the price of a card.
    state.saved.players[0].cardCost = fee;
    for (const seat of [0, 1]) {
      const pass = read(state).views[seat].waitingFor.options.findIndex(o => o.title === 'Pass for this generation');
      state = play(state, choose(pass), seat);
    }
    while (read(state).views[0].game.phase === 'drafting') {
      const {waitingFor} = read(state).views[state.requestIds[0] ? 0 : 1];
      state = play(state, card(waitingFor.cards[0].name), state.requestIds[0] ? 0 : 1);
    }
    const {waitingFor} = read(state).views[0];
    state = play(state, card(...waitingFor.cards.slice(0, 2).map(c => c.name)));
    if (heat) state = play(state, {type: 'payment', payment: {...emptyPayment(), heat, megacredits: 2 * fee - heat}});
    const {log, views} = read(state);
    const line = log.findLast(row => row.history?.paid && row.message === '${0} ${1} ${2} card(s)');
    const paid = {megacredits: 2 * fee - (heat ?? 0), ...(heat && {heat})};
    assert.deepEqual(line.history, {actor: 'red', paid});
    const seen = engine.turnWindowFor(views[1], log, state).entries.find(e => / bought 2 card/.test(e.text));
    assert.deepEqual(cold(seen.history), {actor: 'red', paid});
  });
}
test('the opening gives each corporation its own gains and each purchase its own price', () => {
  let state = engine.create(['sol', 'luna']);
  const pack = [
    [['Interplanetary Cinematics'], ['Saturn Systems']],
    [['Donation', 'Supply Drop'], ['Biofuels', 'Power Generation']],
    [['Mine', 'Research'], []],
  ];
  ['Corporation', 'Prelude', 'Project'].forEach((kind, i) => deal(state.saved, kind, pack[i]));
  const choices = [0, 1].map(i => ({type: 'initialCards', responses: pack.map(h => card(...h[i]))}));
  state = play(state, choices[0]);
  assert.ok(read(state).log.every(row => !row.history));
  state = play(state, choices[1], 1);
  const {log, views} = read(state);
  const rows = log.filter(row => row.history?.effects);
  assert.deepEqual(rows.map(row => historyEntry(row, views[0].players, 'red')).map(({text, actor, history}) => [text, actor, history.effects]), [
    ['sol played Interplanetary Cinematics', 'red', [
      {kind: 'stock', player: 'red', unit: 'megacredits', amount: 30},
      {kind: 'stock', player: 'red', unit: 'steel', amount: 20},
    ]],
    ['sol kept 2 project cards', 'red', [{kind: 'payment', player: 'red', unit: 'megacredits', amount: -6}]],
    ['luna played Saturn Systems', 'green', [
      {kind: 'stock', player: 'green', unit: 'megacredits', amount: 42},
      {kind: 'production', player: 'green', unit: 'megacredits', amount: 1},
      {kind: 'production', player: 'green', unit: 'titanium', amount: 1},
    ]],
  ]);
  assert.ok(log.find(row => row.message === '${0} gained ${1}${2}' && row.data[2].value === 'steel').history.counted);
  assert.deepEqual(engine.turnWindowFor(views[0], log, state).actions, {});
});

test('every change that the totals of a play hold is counted, whatever its line says', () => {
  const start = opening('Donation', 'Helion');
  start.saved.players[0].playedCards.push({name: 'Viral Enhancers'});
  start.saved.players[0].plants = 2;
  start.saved.players[0].cardsInHand = ['Nitrophilic Moss'];
  start.saved.board.spaces.filter(space => space.spaceType === 'ocean').slice(0, 3).forEach(space => (space.tile = {tileType: 1}));
  const next = play(start, project(start, 'Nitrophilic Moss', 8));
  const {log} = read(next);
  const root = log.find(line => line.data[1]?.value === 'Nitrophilic Moss');
  assert.deepEqual(root.history.effects.filter(e => e.unit === 'plants'), [
    {kind: 'stock', player: 'red', unit: 'plants', amount: -1},
    {kind: 'production', player: 'red', unit: 'plants', amount: 2},
  ]);
  const lines = log.slice(start.saved.gameLog.length).filter(line => line !== root && /plants/.test(JSON.stringify(line)));
  assert.ok(lines.length >= 2);
  assert.ok(lines.every(line => line.history.counted && line.history.action === root.history.action));
});

test('final greeneries of an earlier release keep what Mining Guild made of them', () => {
  const start = opening('Donation', 'Helion', 'Mining Guild');
  Object.assign(start.saved, {phase: 'production', oxygenLevel: 14, temperature: 8});
  start.saved.players[0].plants = 17;
  start.saved.board.spaces.filter(space => space.spaceType === 'ocean').slice(0, 9).forEach(space => (space.tile = {tileType: 1}));
  start.version = 1;
  delete start.rules;
  delete start.resume;
  let state = start;
  for (let i = 0; i < 2; i++) {
    const [view] = read(state).views;
    const metal = view.game.spaces.filter(space => space.bonus.some(bonus => bonus <= 1)).map(space => space.id);
    state = play(state, choose(0, {type: 'space', spaceId: view.waitingFor.options[0].spaces.find(id => metal.includes(id))}));
  }
  for (const [index, row] of Object.entries(state.history.rows)) {
    if (index < start.saved.gameLog.length) continue;
    if (row.outcomes) state.history.rows[index] = {...row, turn: undefined, action: undefined};
    else delete state.history.rows[index];
  }
  const log = read(state).log.slice(start.saved.gameLog.length);
  const roots = log.filter(line => line.history?.effects);
  const steel = log.filter(line => line.data[2]?.type === 16 && line.data[0].value === 'red');
  assert.equal(roots.length, 2);
  assert.deepEqual(steel.map(line => [line.history.counted, line.history.action]), roots.map(line => [true, line.history.action]));
});

const stock = (unit, amount) => ({kind: 'stock', unit, amount});
for (const {hexes, expected} of [
  {hexes: ['04', '13'], expected: [[stock('steel', 2)], [{kind: 'draw', amount: 2}]]},
  {hexes: ['33', '34'], expected: [[stock('plants', 2)], [stock('plants', 2), stock('megacredits', 2)]]},
]) {
  test('each ocean keeps its own bonus at ' + hexes.join(' and '), () => {
    let state = engine.create(['sol', 'luna']);
    const pack = [[['CrediCor'], ['Helion']], [['Great Aquifer', 'Donation'], ['Biofuels', 'Power Generation']], [[], []]];
    ['Corporation', 'Prelude'].forEach((kind, i) => deal(state.saved, kind, pack[i]));
    for (const i of [0, 1]) state = play(state, {type: 'initialCards', responses: pack.map(h => card(...h[i]))}, i);
    state = play(state, card('Great Aquifer'));
    for (const spaceId of hexes) state = play(state, {type: 'space', spaceId});
    const {costs, gains, tiles, others} = splitEffects(effects(state).at(-1), 'red');
    assert.deepEqual(tiles.map(e => [e.space, e.gains]), hexes.map((hex, i) => [hex, expected[i]]));
    assert.deepEqual(gains, [
      {kind: 'tr', player: 'red', amount: 2},
      {kind: 'global', unit: 'oceans', amount: 2},
    ]);
    assert.deepEqual([costs, others], [[], []]);
    const {log} = read(state);
    const {rows} = actionRows(log.filter(row => !row.playerId).map(row => historyEntry(row, [], 'red')));
    assert.ok(!rows.some(row => row.history?.action === rows.at(-1).history.action && !row.history.effects));
  });
}

test('a loss that an action already reports for a rival is counted once, in the action', () => {
  let state = engine.create(['sol', 'luna']);
  dealProjects(state.saved);
  for (let i = 0; i < 12; i++) {
    const {seat, response} = projectStep(read(state).views, i);
    state = play(state, response, seat);
  }
  const {log, views} = read(state);
  const entries = log.filter(row => !row.playerId).map(row => historyEntry(row, views[0].players, 'red'));
  const loss = entries.find(e => e.text === 'luna lost 2 plants because of sol');
  const theft = entries.find(e => e.text.startsWith('luna stole 2 steel from sol'));
  assert.equal(loss.actor, 'green');
  assert.equal(theft.actor, 'green');
  const {rows} = actionRows(entries);
  for (const [line, name, player, unit] of [[loss, 'Asteroid', 'green', 'plants'], [theft, 'Hired Raiders', 'red', 'steel']]) {
    const root = entries.find(e => e.parts?.[1]?.card === name && e.history.role === 'action');
    assert.equal(line.history.action, root.history.action);
    assert.ok(rows.includes(root) && !rows.includes(line));
    assert.ok(root.history.effects.some(e => e.kind === 'stock' && e.player === player && e.unit === unit && e.amount === -2));
  }

  // Without a matching total, the log line is the only record of the loss.
  const root = Object.values(state.history.rows).find(r => r.outcomes?.some(o => o[0] === 'stock' && o[1] === 1 && o[3] === -2));
  root.outcomes = root.outcomes.filter(o => o[1] !== 1);
  assert.ok(!read(state).log.find(row => row.message === '${0} lost ${1}${2} because of ${3}').history?.counted);
});
