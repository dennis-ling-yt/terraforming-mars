import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {emptyPayment} from '../../src/game.ts';
import {deal} from '../../tests/native/projects.mjs';
import {bundle} from '../build.mjs';
import {activityEntry} from '../../server/log.mjs';

test('visible references survive normalization, plain text and unused placeholders never create links', () => {
  const entry = (message, data) => activityEntry({message, data, timestamp: 10}, []);
  assert.equal(entry('Private card', [{type: 3, value: 'Fish'}]).parts, undefined);
  assert.equal(entry('Played Fish', []).parts, undefined);
  const row = entry('Drew ${0} and ${1}', [
    {type: 14, value: ['Fish', 'Birds']},
    {type: 3, value: 'Comet'},
  ]);
  assert.deepEqual(
    row.parts.filter(p => p.card).map(p => p.card),
    ['Fish', 'Birds', 'Comet']
  );
  assert.equal(row.parts.map(p => p.text).join(''), row.text);
});

test('owner quotes and action records survive a full engine restore without revealing a hand', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'mars-history-'));
  t.after(() => rm(dir, {recursive: true, force: true}));
  await bundle(dir, 'engine.mjs');
  const engine = await import(join(dir, 'worker.mjs'));
  let state = engine.create(['Sol', 'Luna']);
  const pack = [
    [['CrediCor'], ['PhoboLog']],
    [
      ['Donation', 'Supply Drop'],
      ['Biofuels', 'Power Generation'],
    ],
    [['Earth Catapult', 'Research Outpost', 'AI Central', 'Mine'], ['Satellites']],
  ];
  const card = (...cards) => ({type: 'card', cards});
  const play = (seat, cmd) => {
    state = JSON.parse(JSON.stringify(engine.play(state, seat, cmd)));
  };
  const view = () => engine.inspect(state).views[0];
  function project(name, megacredits) {
    const index = view().waitingFor.options.findIndex(o => o.title === 'Play project card');
    play(0, {
      type: 'or',
      index,
      response: {type: 'projectCard', card: name, payment: {...emptyPayment(), megacredits}},
    });
  }
  ['Corporation', 'Prelude', 'Project'].forEach((type, i) => deal(state.saved, type, pack[i]));
  for (const seat of [0, 1]) play(seat, {type: 'initialCards', responses: pack.map(h => card(...h[seat]))});
  for (const seat of [0, 1]) for (const name of pack[1][seat]) play(seat, card(name));
  project('Earth Catapult', 23);
  project('Research Outpost', 16);
  const unresolved = engine.inspect(state, true).log.find(e => e.history?.cost === 16);
  assert.equal(unresolved.history.action, undefined);
  const spaceId = view().waitingFor.spaces[0];
  play(0, {type: 'space', spaceId});
  assert.ok(engine.inspect(state).views[0].game.spaces.every(s => !s.placement));
  assert.ok(engine.inspect(state).log.every(line => !line.history));
  const {
    views: [own, other],
    log,
  } = engine.inspect(state, true);
  const ai = own.cardsInHand.find(c => c.name === 'AI Central');
  assert.equal(ai.calculatedCost, 18);
  assert.deepEqual(ai.savings, [
    {name: 'Earth Catapult', amount: 2},
    {name: 'Research Outpost', amount: 1},
  ]);
  assert.equal(JSON.stringify(other).includes('AI Central'), false);
  for (const player of [own.thisPlayer, other.players.find(p => p.name === 'Sol')]) {
    assert.equal(player.tableau.find(c => c.name === 'Earth Catapult').comparison, 20);
  }
  const placed = own.game.spaces.find(s => s.id === spaceId).placement;
  assert.equal(placed.source, 'Research Outpost');
  const action = log.find(e => e.history?.tile?.id === spaceId).history;
  assert.equal(action.tile.event, placed.event);
  const cost = log.find(e => e.history?.cost === 16).history;
  assert.equal(cost.action, action.action);
  assert.equal(cost.turn, log.find(e => e.history?.cost === 23).history.turn);
  assert.ok(state.saved.gameLog.every(e => !e.history));
  const pass = engine.inspect(state).views[1].waitingFor.options.findIndex(o => o.title === 'Pass for this generation');
  play(1, {type: 'or', index: pass, response: {type: 'option'}});
  assert.equal(engine.inspect(state, true).log.find(e => e.message === '${0} passed').history, undefined);
  const index = view().waitingFor.options.findIndex(o => o.title === 'Play project card');
  play(0, {
    type: 'or',
    index,
    response: {type: 'projectCard', card: 'Mine', payment: {...emptyPayment(), megacredits: 1, steel: 1}},
  });
  const mixed = engine.inspect(state, true).log.find(e => e.data[1]?.value === 'Mine' && e.message.includes('played'));
  assert.equal(mixed.history.cost, undefined);
  assert.ok(mixed.data[2].value.includes('steel'));
});

test('ThorGate lowers the amount due for Power Plant while Standard Technology pays out afterwards', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'mars-standard-'));
  t.after(() => rm(dir, {recursive: true, force: true}));
  await bundle(dir, 'engine.mjs');
  const engine = await import(join(dir, 'worker.mjs'));
  let state = engine.create(['sol', 'luna']);
  const pack = [
    [['ThorGate'], ['PhoboLog']],
    [
      ['Donation', 'Supply Drop'],
      ['Power Generation', 'Biofuels'],
    ],
    [['Standard Technology'], ['Mine']],
  ];
  const card = (...cards) => ({type: 'card', cards});
  const play = (seat, action) => {
    state = engine.play(state, seat, action);
  };
  const view = () => engine.inspect(state, true).views[0];
  ['Corporation', 'Prelude', 'Project'].forEach((type, i) => deal(state.saved, type, pack[i]));
  for (const seat of [0, 1]) play(seat, {type: 'initialCards', responses: pack.map(h => card(...h[seat]))});
  for (const seat of [0, 1]) for (const name of pack[1][seat]) play(seat, card(name));
  const offer = name =>
    view()
      .waitingFor.options.find(o => o.title === 'Standard projects')
      .cards.find(c => c.name === name);
  const buy = (title, card, megacredits) =>
    play(0, {
      type: 'or',
      index: view().waitingFor.options.findIndex(o => o.title === title),
      response: {type: 'projectCard', card, payment: {...emptyPayment(), megacredits}},
    });
  assert.equal(offer('Power Plant:SP').calculatedCost, 8);
  assert.equal(offer('Power Plant:SP').rebates, undefined);
  buy('Play project card', 'Standard Technology', 6);
  assert.equal(offer('City').calculatedCost, 25);
  assert.equal(offer('Power Plant:SP').calculatedCost, 8);
  assert.deepEqual(offer('Power Plant:SP').rebates, [{name: 'Standard Technology', amount: 3}]);
  const balance = view().thisPlayer.megacredits;
  buy('Standard projects', 'Power Plant:SP', 8);
  assert.equal(view().thisPlayer.megacredits, balance - 8 + 3);
  const paid = engine.inspect(state, true).log.find(item => item.data[1]?.value === 'Power Plant:SP');
  assert.equal(paid.history.cost, 8);
});
