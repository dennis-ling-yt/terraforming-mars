import assert from 'node:assert/strict';
import {mkdtemp, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {after, before, test} from 'node:test';
import {pathToFileURL} from 'node:url';
import {recapPreview} from '../../server/log.mjs';
import {bundle} from '../build.mjs';

let engine, directory;
before(async () => {
  directory = await mkdtemp(join(tmpdir(), 'mars-engine-'));
  await bundle(directory, 'engine.mjs');
  engine = await import(pathToFileURL(join(directory, 'worker.mjs')).href);
});
after(async () => {
  if (directory) await rm(directory, {recursive: true, force: true});
});

const cold = (state) => JSON.parse(JSON.stringify(state));
const card = (...cards) => ({type: 'card', cards});
const move = (state, seat, command) => cold(engine.play(cold(state), seat, command));
const views = (state) => engine.inspect(cold(state)).views;

test('recap limits visible entries per seat and handles legacy or invalid cursors', () => {
  const log = ['Earlier', 'First', 'Second', 'Private draw', 'Other draw'].map((message, timestamp) =>
    ({message, data: [], timestamp, playerId: [undefined, undefined, undefined, 'a', 'b'][timestamp]}));
  const entries = [
    {text: 'First', private: false, timestamp: 1},
    {text: 'Second', private: false, timestamp: 2},
    {text: 'Private draw', private: true, timestamp: 3},
  ];
  function preview(id, length) {
    const view = {id, color: 'red', players: [{tableau: [{}]}], game: {generation: 1}};
    const cut = {length, generation: 1, boundary: crypto.randomUUID()};
    return recapPreview(engine.turnWindowFor(view, log, {turnCuts: {red: cut}, tail: []}));
  }
  for (const cursor of [undefined, -1, 0, 10, null, 1.5]) {
    assert.deepEqual(preview('a', cursor), {sinceMove: false, entries});
  }
  assert.deepEqual(preview('a', 1), {sinceMove: true, entries});
  assert.deepEqual(preview('a', 2), {sinceMove: true, entries: entries.slice(1)});
  assert.equal(preview('a', 4), undefined);
  assert.deepEqual(preview('b', 3), {sinceMove: true,
    entries: [{text: 'Other draw', private: true, timestamp: 4}]});
});

// Arrange known opening choices without duplicating cards in the shuffled deck.
function arrange(saved, field, deck, choices) {
  const hands = saved.players.map((p) => p[field]);
  const piles = [...hands, saved[deck].drawPile];
  choices.forEach((names, seat) => names.forEach((name, slot) => {
    const pile = piles.find((cards) => cards.includes(name));
    const index = pile.indexOf(name);
    pile[index] = hands[seat][slot];
    hands[seat][slot] = name;
  }));
}

function opening(draft) {
  const state = cold(engine.create(['Alex', 'Blair'], draft));
  arrange(state.saved, 'dealtCorporationCards', 'corporationDeck', [['CrediCor'], ['Helion']]);
  arrange(state.saved, 'dealtPreludeCards', 'preludeDeck', [
    ['Donation', 'Great Aquifer'], ['Mining Operations', 'Power Generation'],
  ]);
  return state;
}

function confirm(state, seat) {
  const {options} = views(state)[seat].waitingFor;
  const responses = options.map((o) => card(...o.cards.slice(0, o.min).map((c) => c.name)));
  return move(state, seat, {type: 'initialCards', responses});
}

test('independent opening hands retain request IDs and failed input leaves state untouched', () => {
  const state = opening(false);
  const initial = views(state);
  assert.deepEqual(initial.map((v) => v.thisPlayer.name), ['Alex', 'Blair']);
  assert.equal(new Set(initial.map((v) => v.id)).size, 2);
  for (const view of initial) {
    assert.equal(view.id.startsWith('p'), true);
    assert.equal(view.id.includes(view.thisPlayer.name), false);
  }
  assert.deepEqual(initial[0].waitingFor.options.map((o) => o.cards.length), [2, 4, 10]);
  const original = cold(state);
  for (const invalid of [null, 'pass', true, 1, [], card(), {
    type: 'initialCards', responses: [card('CrediCor'), card('Donation', 'Great Aquifer'), {type: 'card', cards: ''}],
  }]) {
    assert.throws(() => engine.play(state, 0, invalid), {status: 400});
  }
  assert.deepEqual(state, original);
  const next = confirm(state, 0);
  const [done, pending] = views(next);
  assert.equal(done.waitingFor, undefined);
  assert.equal(done.requestId, undefined);
  assert.equal(pending.requestId, initial[1].requestId);
  assert.throws(() => engine.play(next, 0, card()), {status: 409});
  assert.deepEqual(views(state), initial);
});

test('views carry the global parameter tracks and saved games never do', () => {
  const before = opening(false);
  const state = confirm(before, 0);
  for (const {game} of [...views(before), ...views(state)]) {
    const {temperature, oxygen, oceans} = game.globalTracks;
    assert.deepEqual([temperature, oxygen, oceans].map(({steps}) => [steps[0], steps.at(-1), steps.length]),
      [[-30, 8, 20], [0, 14, 15], [0, 9, 10]]);
    assert.deepEqual(temperature.bonuses, [{value: -24, bonus: 'heatproduction'}, {value: -20, bonus: 'heatproduction'},
      {value: 0, bonus: 'ocean'}]);
    assert.deepEqual([oxygen.bonuses, oceans.bonuses], [[{value: 8, bonus: 'temperature'}], []]);
  }
  for (const saved of [before, state]) assert.equal(JSON.stringify(saved).includes('globalTracks'), false);
});

test('Great Aquifer replays the pending second ocean before handing off', () => {
  let state = confirm(confirm(opening(false), 0), 1);
  state = move(state, 0, card('Donation'));
  state = move(state, 0, card('Great Aquifer'));
  const first = views(state)[0];
  assert.equal(first.waitingFor.type, 'space');
  state = move(state, 0, {type: 'space', spaceId: first.waitingFor.spaces[0]});
  const read = engine.inspect(state);
  const second = read.views[0];
  assert.equal(second.game.oceans, 1);
  assert.equal(second.waitingFor.type, 'space');
  assert.notEqual(second.requestId, first.requestId);
  assert.deepEqual(engine.inspect(cold(state)), read);
  state = move(state, 0, {type: 'space', spaceId: second.waitingFor.spaces[0]});
  assert.equal(state.tail.length, 0);
  const [done, next] = views(state);
  assert.equal(done.game.oceans, 2);
  assert.equal(done.waitingFor, undefined);
  assert.equal(next.waitingFor.type, 'card');
});

test('a repick rotates only the acting ID until the draft advances', () => {
  let state = confirm(confirm(opening(true), 0), 1);
  for (const seat of [0, 0, 1, 1]) {
    state = move(state, seat, card(views(state)[seat].waitingFor.cards[0].name));
    while (views(state)[seat].waitingFor?.type === 'space') {
      state = move(state, seat, {type: 'space', spaceId: views(state)[seat].waitingFor.spaces[0]});
    }
  }
  for (const seat of [0, 1]) {
    const index = views(state)[seat].waitingFor.options.findIndex((o) => o.buttonLabel === 'Pass');
    state = move(state, seat, {type: 'or', index, response: {type: 'option'}});
  }
  const first = views(state);
  assert.equal(first[0].game.phase, 'drafting');
  const [pick, replacement] = first[0].waitingFor.cards;
  state = move(state, 0, card(pick.name));
  const selected = views(state);
  assert.equal(selected[0].waitingFor.optional, true);
  assert.notEqual(selected[0].requestId, first[0].requestId);
  state = move(state, 0, card(replacement.name));
  const changed = views(state);
  assert.deepEqual(changed[0].draftedCards.map((c) => c.name), [replacement.name]);
  assert.notEqual(changed[0].requestId, selected[0].requestId);
  assert.equal(changed[1].requestId, first[1].requestId);
  state = move(state, 1, card(first[1].waitingFor.cards[0].name));
  const next = views(state);
  assert.notEqual(next[0].requestId, changed[0].requestId);
  assert.notEqual(next[1].requestId, changed[1].requestId);
});
