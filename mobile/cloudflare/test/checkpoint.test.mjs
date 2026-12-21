import assert from 'node:assert/strict';
import {mkdtemp, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {after, before, test} from 'node:test';
import {pathToFileURL} from 'node:url';
import {bundle} from '../build.mjs';

let first, restarted, directory;
before(async () => {
  directory = await mkdtemp(join(tmpdir(), 'mars-checkpoint-'));
  await bundle(directory, 'engine.mjs');
  const url = pathToFileURL(join(directory, 'worker.mjs')).href;
  first = await import(url);
  restarted = await import(url + '?restart');
});
after(async () => {
  if (directory) await rm(directory, {recursive: true, force: true});
});

const cold = state => JSON.parse(JSON.stringify(state));
const card = (...cards) => ({type: 'card', cards});
const space = spaceId => ({type: 'space', spaceId});

// The original local pilot stored these six fields, including unfinished
// commands. It had neither a rules release ID nor an expected replay result.
function pilot({saved, warnings, tail, requestIds, revision}) {
  return cold({version: 1, saved, warnings, tail, requestIds, revision});
}

function arrange(state, field, deck, seat, slot, name) {
  const hand = state.saved.players[seat][field];
  const pile = [...state.saved.players.map(p => p[field]), state.saved[deck].drawPile]
    .find(cards => cards.includes(name));
  pile[pile.indexOf(name)] = hand[slot];
  hand[slot] = name;
}

function setup(draft = false) {
  const state = cold(first.create(['Aster', 'Birch'], draft));
  arrange(state, 'dealtCorporationCards', 'corporationDeck', 0, 0, 'CrediCor');
  arrange(state, 'dealtCorporationCards', 'corporationDeck', 1, 0, 'Helion');
  arrange(state, 'dealtPreludeCards', 'preludeDeck', 0, 0, 'Great Aquifer');
  arrange(state, 'dealtPreludeCards', 'preludeDeck', 0, 1, 'Donation');
  return state;
}

function opening(state, seat) {
  const p = state.saved.players[seat];
  return {type: 'initialCards', responses: [
    card(p.dealtCorporationCards[0]), card(...p.dealtPreludeCards.slice(0, 2)), card(p.dealtProjectCards[0]),
  ]};
}

function aquifer() {
  let state = setup();
  for (const seat of [0, 1]) state = cold(first.play(state, seat, opening(state, seat)));
  return cold(first.play(state, 0, card('Great Aquifer')));
}

test('opening a pilot table is read-only, and only a valid move upgrades it', () => {
  const state = setup(true);
  const legacy = pilot(first.play(state, 0, opening(state, 0)));
  const original = cold(legacy);
  const read = restarted.inspect(legacy);
  assert.equal(read.views[0].waitingFor, undefined);
  assert.equal(read.views[1].requestId, legacy.requestIds[1]);
  assert.equal(read.views[1].game.gameOptions.draftVariant, true);
  assert.throws(() => restarted.play(legacy, 1, card()), {status: 400});
  assert.deepEqual(legacy, original);
  const next = restarted.play(legacy, 1, opening(legacy, 1));
  assert.equal(next.version, 2);
  assert.equal(next.rules, 'tharsis-55ccc3b25-mobile-1');
  assert.equal(next.revision, legacy.revision + 1);
  assert.deepEqual(first.inspect(cold(next)), restarted.inspect(next));
  assert.deepEqual(legacy, original);
});

test('a pilot replay tail survives an upgrade and a second cold restart between oceans', () => {
  const state = aquifer();
  const legacy = pilot(state);
  assert.ok(legacy.tail.length > 0);
  const start = first.inspect(state);
  assert.deepEqual(restarted.inspect(legacy), start);
  const initial = start.views[0].waitingFor;
  const next = cold(restarted.play(legacy, 0, space(initial.spaces[0])));
  assert.equal(next.version, 2);
  assert.equal(next.tail.length, legacy.tail.length + 1);
  const resumed = first.inspect(next);
  assert.deepEqual(resumed, restarted.inspect(cold(next)));
  assert.equal(resumed.views[0].game.oceans, 1);
  assert.notEqual(resumed.views[0].requestId, start.views[0].requestId);
  const done = first.play(next, 0, space(resumed.views[0].waitingFor.spaces[0]));
  assert.equal(done.tail.length, 0);
  const view = restarted.inspect(cold(done)).views[0];
  assert.equal(view.game.oceans, 2);
  assert.deepEqual(view.waitingFor.cards.map(c => c.name), ['Donation']);
});

function rejectWithoutWriting(state) {
  const original = cold(state);
  assert.throws(() => restarted.inspect(state), {name: 'GameError', status: 503});
  assert.throws(() => restarted.play(state, 0, card()), {name: 'GameError', status: 503});
  assert.deepEqual(state, original);
}

test('unknown schemas, incompatible rules and invalid replay inputs cannot advance a table', () => {
  const state = aquifer();
  for (const change of [
    s => s.version++,
    s => s.rules = 'unknown',
    s => delete s.rules,
    s => s.version = 1,
    s => s.saved.gameOptions.boardName = 'Hellas',
    s => s.saved.gameOptions.expansions.venus = true,
    s => s.saved.projectDeck.drawPile[0] = 'Unrecognized future project',
    s => s.saved.players[0].cardsInHand.push('Great Aquifer'),
    s => s.saved.rng.kind = 'unknown',
    s => s.requestIds[0] = null,
    s => s.tail[0].cmd = card('unknown'),
    s => s.tail[0].times.push(0),
  ]) {
    const changed = cold(state);
    change(changed);
    rejectWithoutWriting(changed);
  }
  const legacy = pilot(state);
  legacy.saved.gameOptions.expansions.prelude2 = false;
  rejectWithoutWriting(legacy);
  const missingCard = pilot(setup());
  missingCard.saved.players[0].dealtProjectCards[0] = 'Unrecognized future project';
  rejectWithoutWriting(missingCard);
  assert.equal(first.inspect(state).views[0].waitingFor.type, 'space');
});

test('ordered choices and same-length replay drift are checked before accepting another move', () => {
  const state = setup();
  state.resume.choices[0][1].reverse();
  rejectWithoutWriting(state);

  const pending = aquifer();
  // Both ocean sites grant two plants. The pilot's log-count check accepts
  // either input, although the resulting board and placement log differ.
  const replay = cold(first.play(pending, 0, space('28')));
  const alternate = cold(first.play(pending, 0, space('32')));
  assert.equal(replay.tail.at(-1).times.length, alternate.tail.at(-1).times.length);
  replay.tail.at(-1).cmd = space('32');
  const legacyBoard = restarted.inspect(pilot(replay)).views[0].game.spaces;
  assert.equal(legacyBoard.find(s => s.id === '32').tileType, 1);
  rejectWithoutWriting(replay);
});
