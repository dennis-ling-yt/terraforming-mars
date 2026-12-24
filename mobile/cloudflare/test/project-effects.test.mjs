import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {test} from 'node:test';
import {fileURLToPath} from 'node:url';
import {emptyPayment} from '../../src/game.ts';
import {group} from './qa-group.mjs';

// The upstream test engine uses the root TypeScript path aliases.
const require = createRequire(import.meta.url);
process.env.TSX_TSCONFIG_PATH = fileURLToPath(new URL('../../../tsconfig.json', import.meta.url));
require('tsx/cjs');
const {newCard, options, project, view, submit, branch} = require('../../tests/qa-cards-engine.cjs');
const {testGame, addCity, maxOutOceans, setOxygenLevel, setTemperature} = require('../../../tests/TestingUtils.ts');
const {explainHand} = require('../explain-hand.mjs');
const {explainCards} = require('../card-values.mjs');

const picker = model => model.waitingFor?.options?.find(o => o.title === 'Play project card');
const find = (cards, name) => cards.find(c => c.name === name);
const steps = (track, requested, guaranteed) => ({track, requested, guaranteed});

function offered(model, name) {
  const hand = find(model.cardsInHand, name);
  const choice = find(picker(model).cards, name);
  assert.equal(hand.playCheck.playable, true, name);
  assert.ok(choice && !choice.isDisabled, name);
  assert.equal(choice.calculatedCost, hand.calculatedCost);
  assert.deepEqual(choice.savings, hand.savings);
  assert.deepEqual(choice.facts, hand.facts);
  assert.deepEqual(choice.increases, hand.increases);
  return hand;
}

test('workerd pays gross Media Archives earnings across seats after the Teractor discount', async t => {
  const {api} = await group(t, ['sol', 'luna'], 'test/project-effects-worker.mjs');
  const choose = (...cards) => ({type: 'card', cards});
  const name = 'Media Archives';
  for (const events of [0, 1, 3]) await t.test(events + ' events', async () => {
    const {id} = await api(0, 'create', {title: 'Events ' + events, friends: ['luna']});
    await api(1, 'join', {id});
    const read = seat => api(seat, 'view', {id});
    async function move(seat, response, title) {
      const {requestId, waitingFor} = await read(seat);
      const index = title && waitingFor.options.findIndex(o => o.title === title);
      if (title) assert.ok(index >= 0, title);
      const action = title ? {type: 'or', index, response} : response;
      await api(seat, 'move', {id, requestId, action});
    }
    const play = (seat, card, megacredits) => move(seat,
      {type: 'projectCard', card, payment: {...emptyPayment(), megacredits}}, 'Play project card');
    for (const seat of [0, 1]) {
      const {options} = (await read(seat)).waitingFor;
      const responses = options.map((o, i) => choose(...o.cards.slice(0, [1, 2, seat ? 2 : 4][i]).map(c => c.name)));
      await move(seat, {type: 'initialCards', responses});
    }
    for (const seat of [0, 1]) {
      const {preludeCardsInHand} = await read(seat);
      for (const card of preludeCardsInHand) await move(seat, choose(card.name));
    }
    if (events) {
      await play(0, 'Mine', 4);
      if (events === 3) await play(0, 'Mineral Deposit', 5);
      else await move(0, {type: 'option'}, 'End Turn');
      await play(1, 'Release of Inert Gases', 14);
      const waiting = await read(0);
      assert.equal(find(waiting.cardsInHand, name).playCheck, undefined);
      assert.equal(find(waiting.cardsInHand, 'Ice Asteroid').increases, undefined);
      if (events === 3) await play(1, 'Import of Advanced GHG', 9);
      else await move(1, {type: 'option'}, 'End Turn');
    }
    const before = await read(0);
    const card = offered(before, name);
    assert.equal(card.calculatedCost, 5);
    assert.deepEqual(card.savings, [{name: 'Teractor', amount: 3}]);
    assert.deepEqual(card.facts.result, {
      when: 'play', unit: 'megacredits', production: false, amount: events, count: events, basis: 'events played',
    });
    // The other seat can see Giant Ice Asteroid in its own deal.
    assert.doesNotMatch(JSON.stringify(await read(1)), /Media Archives|(?<!Giant )Ice Asteroid|"increases"/);
    const activity = await api(1, 'activity', {id, generation: 1});
    assert.doesNotMatch(JSON.stringify(activity), /Media Archives|Ice Asteroid/);
    await play(0, name, card.calculatedCost);
    const after = (await read(0)).thisPlayer;
    assert.equal(after.megacredits, before.thisPlayer.megacredits - 5 + events);
    assert.deepEqual(find(after.tableau, name).facts.result, {...card.facts.result, when: 'played'});
    assert.deepEqual(offered(before, 'Ice Asteroid').increases, [steps('oceans', 2, 2)]);
  });
});

function setup(name, {temperature = 6, oxygen = 13, oceans = 8} = {}) {
  const [game, p, q] = testGame(2, {...options, skipInitialShuffling: true});
  game.phase = 'action';
  setTemperature(game, temperature);
  setOxygenLevel(game, oxygen);
  maxOutOceans(q, oceans);
  q.plants = 0;
  p.megaCredits = 60;
  p.cardsInHand = [newCard(name), newCard('Mine')];
  return [game, p, q];
}

function inspect(p) {
  p.takeAction();
  const before = view(p);
  const model = view(p);
  explainHand(p, model);
  explainCards(p, model, {});
  assert.deepEqual(view(p), before);
  return model;
}

for (const [name, state, expected] of [
  ['Flooding', {}, [steps('oceans', 1, 1)]],
  ['Flooding', {oceans: 9}, [steps('oceans', 1, 0)]],
  ['Ice Asteroid', {oceans: 7}, [steps('oceans', 2, 2)]],
  ['Ice Asteroid', {}, [steps('oceans', 2, 1)]],
  ['Giant Ice Asteroid', {}, [steps('temperature', 2, 1), steps('oceans', 2, 1)]],
  ['Giant Ice Asteroid', {temperature: 8}, [steps('temperature', 2, 0), steps('oceans', 2, 1)]],
  ['Strip Mine', {}, [steps('oxygen', 2, 1)]],
  ['Strip Mine', {oxygen: 14}, [steps('oxygen', 2, 0)]],
  ['Deimos Down', {temperature: 8}, [steps('temperature', 3, 0)]],
  ['Towing A Comet', {oxygen: 14, oceans: 9}, [steps('oxygen', 1, 0), steps('oceans', 1, 0)]],
  ['Artificial Lake', {}, [steps('oceans', 1, 1)]],
]) {
  test(name + ' resolves the quoted direct steps at ' + JSON.stringify(state), () => {
    const [game, p, q] = setup(name, state);
    p.production.energy = 2;
    const before = inspect(p);
    assert.deepEqual(offered(before, name).increases, expected);
    const rivalCash = q.megaCredits;
    project(p, name);
    const actual = {
      temperature: (game.getTemperature() - before.game.temperature) / 2,
      oxygen: game.getOxygenLevel() - before.game.oxygenLevel,
      oceans: game.board.getOceanSpaces().length - before.game.oceans,
    };
    for (const {track, guaranteed} of expected) assert.equal(actual[track], guaranteed);
    if (name === 'Strip Mine') assert.equal(p.production.energy, 0);
    if (name === 'Towing A Comet') assert.equal(p.plants, 2);
    if (name === 'Flooding' && state.oceans === 9) {
      assert.equal(q.megaCredits, rivalCash);
      assert.equal(p.playedCards.get(name).getVictoryPoints(p), -1);
    }
  });
}

for (const [name, state, expected] of [
  ['Giant Ice Asteroid', {temperature: -4}, steps('temperature', 2, 2)],
  ['Comet', {temperature: -2}, steps('temperature', 1, 1)],
  ['Towing A Comet', {oxygen: 7, temperature: -2}, steps('oxygen', 1, 1)],
]) {
  test(name + ' excludes the ocean competing with a track bonus', () => {
    const [game, p] = setup(name, state);
    assert.deepEqual(offered(inspect(p), name).increases, [expected]);
    project(p, name);
    assert.equal(game.board.getOceanSpaces().length, 9);
  });
}

test('the printed ocean limit cannot guarantee a placement without an available space', () => {
  const [game, p, q] = setup('Ice Asteroid', {oceans: 7});
  for (const space of game.board.getAvailableSpacesForOcean(p).slice(1)) space.player = q;
  assert.equal(game.board.getAvailableSpacesForOcean(p).length, 1);
  assert.equal(offered(inspect(p), 'Ice Asteroid').increases, undefined);
});

test('the hand excludes greenery, repeat actions, blocked projects and unrelated prompts', () => {
  const [, p] = setup('Mangrove');
  p.cardsInHand.push(newCard('Steelworks'), newCard('Strip Mine'), newCard('Flooding'));
  const model = inspect(p);
  assert.equal(offered(model, 'Mangrove').increases, undefined);
  assert.equal(offered(model, 'Steelworks').increases, undefined);
  assert.equal(find(model.cardsInHand, 'Strip Mine').playCheck.playable, false);
  assert.equal(find(picker(model).cards, 'Strip Mine').isDisabled, true);
  assert.equal(find(model.cardsInHand, 'Strip Mine').increases, undefined);
  assert.equal(find(picker(model).cards, 'Strip Mine').increases, undefined);
  for (const change of [
    v => { delete v.game.globalTracks; },
    v => { delete v.game.globalTracks.oceans; },
    v => { v.game.globalTracks.oceans.steps.pop(); },
    v => { v.game.globalTracks.oceans.steps = {}; },
    v => { v.game.oceans = 1; },
    v => { v.thisPlayer.isActive = false; },
    v => { v.color = 'red'; },
    v => { v.game.phase = 'drafting'; },
    v => { v.waitingFor.title = 'Select a card'; },
    v => { picker(v).title = 'Standard projects'; },
    v => { find(picker(v).cards, 'Flooding').calculatedCost++; },
    v => {
      find(v.cardsInHand, 'Flooding').calculatedCost++;
      find(picker(v).cards, 'Flooding').calculatedCost++;
    },
    v => { find(picker(v).cards, 'Flooding').isDisabled = true; },
    v => { delete find(v.cardsInHand, 'Flooding').playCheck; },
  ]) {
    const current = view(p);
    explainHand(p, current);
    change(current);
    explainCards(p, current, {});
    assert.doesNotMatch(JSON.stringify(current), /"increases"/, change.toString());
  }
});

test('a different rule set cannot use the Tharsis offer guarantees', () => {
  const [game, p] = setup('Flooding');
  game.gameOptions.expansions.ares = true;
  assert.equal(offered(inspect(p), 'Flooding').increases, undefined);
});

for (const [name, unit, count, net] of [
  ['Fish', 'plants', 1, -1],
  ['Birds', 'plants', 2, -2],
  ['Small Animals', 'plants', 1, -1],
  ['Herbivores', 'plants', 1, -1],
  ['Biomass Combustors', 'plants', 1, -1],
  ['Heat Trappers', 'heat', 2, -2],
  ['Cloud Seeding', 'heat', 1, -1],
  ['Asteroid Mining Consortium', 'titanium', 1, 0],
  ['Great Escarpment Consortium', 'steel', 1, 0],
  ['Energy Tapping', 'energy', 1, 0],
  ['Power Supply Consortium', 'energy', 1, 0],
]) {
  test(name + ' resolves the mandatory self target', () => {
    const [, p] = setup(name);
    if (name === 'Power Supply Consortium') p.playedCards.push(newCard('Power Plant'), newCard('Solar Power'));
    p.production[unit] = 2;
    const card = offered(inspect(p), name);
    assert.deepEqual(card.facts.targets, {unit, count, eligible: 1, onlySelf: true});
    project(p, name);
    assert.equal(p.production[unit], 2 + net);
  });
}

test('gain first cancels a transfer, an eligible rival can lose production, and a missing target blocks play', () => {
  const [, owner] = setup('Energy Tapping');
  assert.equal(offered(inspect(owner), 'Energy Tapping').facts.targets.gainFirst, true);
  project(owner, 'Energy Tapping');
  assert.equal(owner.production.energy, 0);

  const [, p, q] = setup('Fish');
  p.production.plants = q.production.plants = 1;
  assert.deepEqual(offered(inspect(p), 'Fish').facts.targets, {unit: 'plants', count: 1, eligible: 2, onlySelf: false});
  project(p, 'Fish');
  assert.deepEqual([p.production.plants, q.production.plants], [1, 0]);
  for (const name of ['Fish', 'Birds']) {
    const [, seat] = setup(name);
    seat.production.plants = name === 'Birds' ? 1 : 0;
    const card = find(inspect(seat).cardsInHand, name);
    assert.equal(card.playCheck.playable, false);
    assert.equal(card.facts.targets.eligible, 0);
  }
});

test('Mining Expedition can skip plant removal even with a full oxygen track', () => {
  const [, p, q] = setup('Mining Expedition', {oxygen: 14});
  p.plants = q.plants = 2;
  const model = inspect(p);
  const card = offered(model, 'Mining Expedition');
  assert.equal(card.facts?.targets, undefined);
  assert.deepEqual(card.increases, [steps('oxygen', 1, 0)]);
  submit(p, branch(model.waitingFor.options.indexOf(picker(model)), {cards: [card.name]}));
  const skip = view(p).waitingFor.options.findIndex(o => o.title === 'Skip removing plants');
  submit(p, branch(skip, {}));
  assert.deepEqual([p.plants, q.plants], [2, 2]);
  assert.equal(p.steel, 2);
});

for (const cities of [0, 1]) {
  test('Greenhouses pays plants for ' + cities + ' cities in play', () => {
    const [, p, q] = setup('Greenhouses');
    if (cities) addCity(q);
    const card = offered(inspect(p), 'Greenhouses');
    assert.deepEqual(card.facts.result, {
      when: 'play', unit: 'plants', production: false, amount: cities, count: cities, basis: 'cities in play',
    });
    project(p, card.name);
    assert.equal(p.plants, cities);
  });
}
