import assert from 'node:assert/strict';
import {mkdtemp, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {after, before, test} from 'node:test';
import {pathToFileURL} from 'node:url';
import {emptyPayment} from '../../src/game.ts';
import {deal} from '../../tests/native/projects.mjs';
import {dealDirectors, directorStep} from '../../tests/native/directors.mjs';
import {storedChange} from '../../src/cardGuide.ts';
import {bundle} from '../build.mjs';
import {group} from './qa-group.mjs';

let engine, directory;
before(async () => {
  directory = await mkdtemp(join(tmpdir(), 'mars-upstream-'));
  await bundle(directory, 'engine.mjs');
  engine = await import(pathToFileURL(join(directory, 'worker.mjs')).href);
});
after(() => rm(directory, {recursive: true, force: true}));

const card = (...cards) => ({type: 'card', cards});
const view = state => engine.inspect(state, true).views[0];
function opening(corp, hand = ['Giant Ice Asteroid'], state = engine.create(['sol', 'luna'])) {
  const pack = [
    [[corp], ['Helion']],
    [['Donation', 'Supply Drop'], ['Business Empire', 'Power Generation']],
    [hand, []],
  ];
  ['Corporation', 'Prelude', 'Project'].forEach((type, i) => deal(state.saved, type, pack[i]));
  for (const seat of [0, 1]) {
    state = engine.play(state, seat, {type: 'initialCards', responses: pack.map(h => card(...h[seat]))});
  }
  for (const seat of [0, 1]) for (const name of pack[1][seat]) state = engine.play(state, seat, card(name));
  return state;
}

test('goal buttons are strings on phones', () => {
  const menu = view(opening('CrediCor')).waitingFor.options;
  const miner = menu.flatMap(o => o.options ?? []).find(o => o.title === 'Miner');
  assert.equal(miner.buttonLabel, 'Fund - (Miner)');
});

test('old Vitor requests cannot be applied to the turn after the last award was funded', () => {
  const start = opening('Vitor');
  const {players, awards} = start.saved;
  assert.equal(engine.loadTurn(start), start);
  const selected = engine.play(start, 0, {type: 'or', index: 0, response: {type: 'option'}});
  selected.resume.choices[0][1].splice(0, 3);
  for (const state of [start, selected]) {
    state.saved.fundedAwards = awards.slice(0, 3).map(name => ({name, playerId: players[1].id}));
    const old = structuredClone(state);
    const recovered = engine.loadTurn(old);
    assert.deepEqual(old, structuredClone(state));
    assert.notEqual(recovered.requestIds[0], state.requestIds[0]);
    assert.equal(engine.loadTurn(state).requestIds[0], recovered.requestIds[0]);
    assert.equal(view(recovered).waitingFor.options.some(o => o.title === 'Play project card'), true);
    assert.equal(recovered.saved.fundedAwards.length, 3);
    assert.deepEqual(recovered.saved.players[0].pendingInitialActions, []);
    assert.equal(recovered.saved.gameLog.length, state.saved.gameLog.length + state.resume.events.length);
    const {rules, resume, ...legacy} = state;
    assert.notEqual(engine.loadTurn({...legacy, version: 1}).requestIds[0], state.requestIds[0]);
    old.resume.choices[0][1].reverse();
    assert.throws(() => engine.loadTurn(old), {status: 503});
  }
  const malformed = structuredClone(selected);
  malformed.tail[0].times = {0: selected.tail[0].times[0], length: 1};
  assert.throws(() => engine.loadTurn(malformed), {status: 503});
  selected.tail[0].cmd.index = 1;
  assert.throws(() => engine.loadTurn(selected), {status: 503});
});

test('a phone with the old Vitor menu refreshes before submitting another move', async t => {
  const {api, stack} = await group(t, ['sol', 'luna'], 'test/vitor-worker.mjs');
  const {id} = await api(0, 'create', {title: 'Vitor', friends: ['luna']});
  await api(1, 'join', {id});
  for (const seat of [0, 1, 0, 0, 1, 1]) {
    const {requestId, waitingFor} = await api(seat, 'view', {id});
    const action = waitingFor.type === 'initialCards' ? {type: 'initialCards', responses: waitingFor.options.map(o =>
      card(...o.cards.slice(0, o.min).map(c => c.name)))} : card(waitingFor.cards[0].name);
    await api(seat, 'move', {id, requestId, action});
  }
  const running = await api(0, 'view', {id});
  await stack.restart();
  const current = await api(0, 'view', {id});
  assert.deepEqual(running, current);
  const action = {type: 'or', index: 0, response: {type: 'option'}};
  await api(0, 'preview', {id, requestId: 'old-turn', actions: [action]}, 409);
  await api(0, 'move', {id, requestId: 'old-turn', action}, 409);
  assert.notEqual(current.marker, '6:2');
  assert.deepEqual(await api(0, 'changes', {id, marker: '6:2'}), {changed: true});
  action.index = current.waitingFor.options.findIndex(o => o.title === 'Pass for this generation');
  const next = await api(0, 'move', {id, requestId: current.requestId, action});
  assert.notEqual(next.marker, current.marker);
});

test('the paid Director offer previews the resource change', () => {
  let state = engine.create(['sol', 'luna']);
  dealDirectors(state.saved);
  for (let i = 0; i < 11; i++) {
    const {seat, response} = directorStep(engine.inspect(state).views, i);
    state = engine.play(state, seat, response);
  }
  const guest = engine.inspect(state, true).views[1];
  assert.equal(guest.waitingFor.title.message, 'Would you like pay 12 M€ and one Director to play ${0}');
  assert.equal(storedChange(guest.waitingFor, guest), 'Directors · 4 → 3');
});

test('an EcoTec choice after Virus accepts the old log wording but checks the recipient', () => {
  let state = opening('EcoTec', ['Regolith Eaters', 'Virus']);
  for (const [card, megacredits] of [['Regolith Eaters', 13], ['Virus', 1]]) {
    const index = view(state).waitingFor.options.findIndex(o => o.title === 'Play project card');
    const response = {type: 'projectCard', card, payment: {...emptyPayment(), megacredits}};
    state = engine.play(state, 0, {type: 'or', index, response});
    if (card === 'Regolith Eaters') {
      const gain = view(state).waitingFor.options.findIndex(o => o.title === 'Gain plant');
      state = engine.play(state, 0, {type: 'or', index: gain, response: {type: 'option'}});
    }
  }
  const log = state.resume.events.find(e => e.message === 'There was nobody to remove plants or animals from.');
  log.message = 'There was nobody to steal plants or animals from.';
  assert.equal(view(state).waitingFor.type, 'or');
  log.playerId = state.saved.players[1].id;
  assert.throws(() => view(state), {status: 503});
});

test('Robinson Industries resumes the original ordered production choices and rejects a swap', () => {
  const start = opening('Robinson Industries');
  const menu = view(start).waitingFor.options;
  const index = menu.findIndex(o => o.selectBlueCardAction);
  const state = engine.play(start, 0, {type: 'or', index, response: card('Robinson Industries')});
  const titles = ['megacredits', 'steel', 'titanium', 'plants', 'energy', 'heat'].map(r => 'Increase ' + r + ' production 1 step');
  state.resume.choices[0] = ['or', titles.map(title => [title, 'option'])];
  assert.deepEqual(view(state).waitingFor.options.map(o => o.title), titles);
  state.resume.choices[0][1].reverse();
  assert.throws(() => view(state), {status: 503});
});

for (const [corp, rebate] of [['CrediCor', 4], ['Interplanetary Cinematics', 2]]) {
  test(corp + ' has already paid the rebate at the saved first ocean choice', () => {
    const start = opening(corp);
    const initial = view(start);
    const index = initial.waitingFor.options.findIndex(o => o.type === 'projectCard' && o.title === 'Play project card');
    const response = {type: 'projectCard', card: 'Giant Ice Asteroid', payment: {...emptyPayment(), megacredits: 36}};
    const state = engine.play(start, 0, {type: 'or', index, response});
    const pending = view(JSON.parse(JSON.stringify(state)));
    assert.equal(pending.waitingFor.type, 'space');
    assert.equal(pending.thisPlayer.megacredits, initial.thisPlayer.megacredits - 36 + rebate);
    assert.equal(state.tail[0].times.length, 2);
  });
}

function takeGoal(state, name) {
  const menu = view(state).waitingFor.options;
  const index = menu.findIndex(group => group.options?.some(o => o.title === name));
  const choice = menu[index].options.findIndex(o => o.title === name);
  return engine.play(state, 0, {type: 'or', index, response: {type: 'or', index: choice, response: {type: 'option'}}});
}

test('the phone keeps only public goal scores, across cold turns and later changes', () => {
  const start = engine.create(['sol', 'luna']);
  start.saved.players[0].terraformRating = 35;
  const state = opening('CrediCor', undefined, start);
  const before = view(state).game;
  const claimed = takeGoal(state, 'Terraformer');
  const funded = takeGoal(claimed, 'Miner');
  const cold = JSON.parse(JSON.stringify(funded));
  const atClaim = before.milestones.find(m => m.name === 'Terraformer').scores.map(({color, score}) => ({color, score}));
  const atFunding = before.awards.find(a => a.name === 'Miner').scores;
  assert.deepEqual(cold.goalScores, {Terraformer: [35, 20], Miner: atFunding.map(s => s.score)});
  assert.equal(state.goalScores, undefined);
  assert.deepEqual(claimed.goalScores, {Terraformer: [35, 20]});
  cold.saved.players[0].steel += 2;
  cold.saved.players[0].terraformRating++;
  for (const {game} of engine.inspect(engine.loadTurn(cold), true).views) {
    const milestone = game.milestones.find(m => m.name === 'Terraformer');
    assert.deepEqual(milestone.snapshot, atClaim);
    assert.deepEqual(milestone.scores, []);
    const miner = game.awards.find(a => a.name === 'Miner');
    assert.deepEqual(miner.snapshot, atFunding);
    assert.equal(miner.scores[0].score, atFunding[0].score + 2);
    assert.ok(game.awards.every(a => a.name === 'Miner' || !a.snapshot));
  }
  delete cold.goalScores;
  const old = view(cold).game;
  assert.ok([...old.milestones, ...old.awards].every(goal => !goal.snapshot));
  assert.equal(engine.create(['luna', 'sol']).goalScores, undefined);
});

test('free Vitor funding records public values once, after the award picker survives a restart', () => {
  const start = opening('Vitor');
  const option = {type: 'option'};
  const pending = engine.play(start, 0, {type: 'or', index: 0, response: option});
  assert.equal(pending.goalScores, undefined);
  const before = view(pending).game.awards[0];
  const funded = engine.play(JSON.parse(JSON.stringify(pending)), 0, {type: 'or', index: 0, response: option});
  const award = view(funded).game.awards.find(a => a.color);
  assert.equal(award.name, before.name);
  assert.deepEqual(award.snapshot, before.scores);
  funded.goalScores[award.name][0] = 'private text';
  assert.equal(view(funded).game.awards.find(a => a.color).snapshot, undefined);
});
