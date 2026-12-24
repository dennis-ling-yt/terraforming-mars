import assert from 'node:assert/strict';
import {mkdtemp, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {after, before, test} from 'node:test';
import {pathToFileURL} from 'node:url';
import {emptyPayment} from '../../src/game.ts';
import {dealDirectors, directorStep} from '../../tests/native/directors.mjs';
import {deal} from '../../tests/native/projects.mjs';
import {bundle} from '../build.mjs';

let engine, directory;
before(async () => {
  directory = await mkdtemp(join(tmpdir(), 'mars-stage-'));
  await bundle(directory, 'engine.mjs');
  engine = await import(pathToFileURL(join(directory, 'worker.mjs')).href);
});
after(async () => {
  if (directory) await rm(directory, {recursive: true, force: true});
});

const card = (...cards) => ({type: 'card', cards});
const space = spaceId => ({type: 'space', spaceId});
const project = (card, megacredits) => ({type: 'projectCard', card, payment: {...emptyPayment(), megacredits}});
const turn = (index, response = {type: 'option'}) => ({type: 'or', index, response});
const play = (state, seat, cmd) => JSON.parse(JSON.stringify(engine.play(state, seat, cmd)));
const view = state => engine.inspect(state).views[0];
const preview = (state, ...actions) => engine.preview(state, 0, actions);
const commit = (state, ...actions) => play(state, 0, {type: 'staged', actions});

function table({corp = 'Robinson Industries', preludes = ['Donation', 'Supply Drop'], projects = [], guest = ['Business Empire', 'Power Generation'], start = false} = {}) {
  let state = engine.create(['sol', 'luna']);
  const pack = [[ [corp], ['CrediCor'] ], [preludes, guest], [projects, []]];
  ['Corporation', 'Prelude', 'Project'].forEach((k, i) => deal(state.saved, k, pack[i]));
  for (const i of [0, 1]) {
    state = play(state, i, {type: 'initialCards', responses: pack.map(x => card(...x[i]))});
  }
  if (start) {
    for (const i of [0, 1]) for (const c of pack[1][i]) state = play(state, i, card(c));
  }
  return state;
}

function projectChoice(state, name) {
  const menu = view(state).waitingFor.options;
  const index = menu.findIndex(o => o.title === 'Play project card');
  const item = menu[index].cards.find(c => c.name === name);
  assert.ok(item && !item.isDisabled, name);
  return {item, action: turn(index, project(name, item.calculatedCost))};
}

test('Mars University stages its own discard and stops before revealing the replacement', () => {
  const state = table({start: true, projects: ['Mars University', 'Mine', 'Special Design']});
  const initial = view(state);
  const {item, action} = projectChoice(state, 'Mars University');
  assert.equal(item.stage, true);
  const options = preview(state, action).prompt.options;
  const discard = turn(options.findIndex(o => o.type === 'card'), card('Mine'));
  const skip = turn(options.findIndex(o => o.title === 'Do nothing'));
  assert.deepEqual(preview(state, action, discard), {boundary: 'draw'});
  assert.throws(() => commit(state, action), {status: 400});
  assert.deepEqual(view(state), initial);
  const next = commit(state, action, skip);
  assert.equal(view(next).thisPlayer.megacredits, initial.thisPlayer.megacredits - 8);
  assert.equal(projectChoice(next, 'Mine').item.stage, undefined);
  assert.equal(projectChoice(next, 'Special Design').item.stage, true);
  const alone = table({start: true, projects: ['Mars University']});
  assert.equal(projectChoice(alone, 'Mars University').item.stage, undefined);
});

test('EcoTec can choose a new or existing microbe card without first spending the project cost', () => {
  const state = table({corp: 'EcoTec', start: true, projects: ['Psychrophiles', 'Adapted Lichen', 'Mine']});
  const initial = view(state);
  assert.equal(projectChoice(state, 'Adapted Lichen').item.stage, undefined);
  const {item, action} = projectChoice(state, 'Psychrophiles');
  assert.equal(item.stage, true);
  const options = preview(state, action).prompt.options;
  const plant = turn(options.findIndex(o => o.title === 'Gain plant'));
  const microbe = turn(options.findIndex(o => o.title.message === 'Add microbe to ${0}'));
  assert.equal(preview(state, action, plant).player.plants, initial.thisPlayer.plants + 1);
  assert.throws(() => commit(state, action), {status: 400});
  assert.deepEqual(view(state), initial);
  const next = commit(state, action, microbe);
  const player = view(next).thisPlayer;
  assert.equal(player.megacredits, initial.thisPlayer.megacredits - 2);
  assert.equal(player.tableau.find(c => c.name === 'Psychrophiles').resources, 1);
  assert.equal(projectChoice(next, 'Mine').item.stage, undefined);
  const lichen = projectChoice(next, 'Adapted Lichen');
  assert.equal(lichen.item.stage, true);
  assert.equal(preview(next, lichen.action).prompt.type, 'or');
});

test('Point Luna only stages Earth triggers, and no drawn card is visible before commit', () => {
  const state = table({corp: 'Point Luna', start: true, projects: ['Mine', 'Earth Office']});
  assert.equal(projectChoice(state, 'Mine').item.stage, undefined);
  const {item, action} = projectChoice(state, 'Earth Office');
  assert.equal(item.stage, true);
  assert.deepEqual(preview(state, action), {boundary: 'draw'});
  assert.equal(view(commit(state, action)).cardsInHand.length, view(state).cardsInHand.length);
});

test('Olympus Conference and Viral Enhancers stage choices but skip automatic gains', () => {
  const state = table({start: true, projects: ['Olympus Conference', 'Viral Enhancers', 'Special Design', 'Adapted Lichen', 'Psychrophiles', 'Mine']});
  for (const [name, choice] of [['Olympus Conference', 'Special Design'], ['Viral Enhancers', 'Psychrophiles']]) {
    const {item, action} = projectChoice(state, name);
    assert.equal(item.stage, undefined);
    const next = play(state, 0, action);
    assert.equal(projectChoice(next, 'Mine').item.stage, undefined);
    assert.equal(projectChoice(next, 'Adapted Lichen').item.stage, undefined);
    const follow = projectChoice(next, choice);
    assert.equal(follow.item.stage, true);
    assert.equal(preview(next, follow.action).prompt.type, 'or');
  }
});

test('Robinson selection is private, reversible and charged once with its selected production', () => {
  const state = table({start: true});
  const initial = view(state);
  const pick = turn(initial.waitingFor.options.findIndex(o => o.selectBlueCardAction), card('Robinson Industries'));
  const choices = preview(state, pick);
  assert.equal(choices.prompt.options.length, 6);
  assert.equal(choices.prompt.type, 'or');
  assert.equal(choices.player.megacredits, 68);
  assert.deepEqual(view(state), initial);
  assert.throws(() => commit(state, pick), {status: 400});
  assert.throws(() => commit(state, pick, turn(6)), {status: 400});
  const increase = turn(choices.prompt.options.findIndex(o => o.title.includes('steel')));
  const finish = preview(state, pick, increase);
  assert.equal(finish.prompt, undefined);
  assert.equal(finish.player.steelProduction, 1);
  assert.equal(finish.player.megacredits, 64);
  assert.throws(() => commit(state, pick, increase, turn(0)), {status: 400});
  assert.deepEqual(view(state), initial);
  const next = commit(state, pick, increase);
  assert.equal(next.revision, state.revision + 2);
  assert.equal(view(next).thisPlayer.megacredits, 64);
  assert.equal(view(next).thisPlayer.steelProduction, 1);
  assert.deepEqual(view(next).thisPlayer.actionsThisGeneration, ['Robinson Industries']);
  const legacy = play(play(state, 0, pick), 0, increase);
  assert.deepEqual(view(legacy).waitingFor, view(next).waitingFor);
  assert.notEqual(view(next).requestId, initial.requestId);
});

test('Ecology Experts can stage a paid project and its mandatory self target before committing either', () => {
  const state = table({corp: 'Helion', preludes: ['Ecology Experts', 'Donation'],
    projects: ['Cloud Seeding', 'AI Central', 'Toll Station']});
  const initial = view(state);
  const prelude = card('Ecology Experts');
  const payment = project('Cloud Seeding', 11);
  const projects = preview(state, prelude);
  assert.equal(projects.prompt.type, 'projectCard');
  assert.equal(projects.player.plantProduction, 1);
  assert.equal(projects.prompt.cards.find(c => c.name === 'Cloud Seeding').facts.requirements[0].waived, true);
  const target = preview(state, prelude, payment);
  assert.deepEqual(target.prompt.players, [initial.color]);
  assert.deepEqual(target.prompt.productionLoss, {resource: 'heat', amount: 1});
  assert.equal(target.player.megacredits, 22);
  assert.equal(target.player.plantProduction, 3);
  assert.equal(target.player.heatProduction, 3);
  assert.throws(() => commit(state, prelude, payment), {status: 400});
  assert.throws(() => commit(state, prelude, payment, {type: 'player', player: 'blue'}), {status: 400});
  assert.throws(() => commit(state, prelude, project('Cloud Seeding', 10)), {status: 400});
  assert.deepEqual(view(state), initial);
  const loss = {type: 'player', player: initial.color};
  const final = preview(state, prelude, payment, loss);
  assert.equal(final.prompt, undefined);
  assert.equal(final.player.heatProduction, 2);
  const after = view(commit(state, prelude, payment, loss));
  assert.equal(after.thisPlayer.heatProduction, 2);
  assert.equal(after.thisPlayer.megacredits, 22);
  assert.equal(after.thisPlayer.plantProduction, 3);
  assert.deepEqual(after.preludeCardsInHand.map(c => c.name), ['Donation']);
  // Existing games may already be past the first Prelude choice.
  const old = play(state, 0, prelude);
  assert.deepEqual(preview(old, payment).prompt, target.prompt);
  assert.equal(view(commit(old, payment, loss)).thisPlayer.heatProduction, 2);
});

test('bespoke production changes determine target eligibility after prior effects', () => {
  const state = table({projects: ['Energy Tapping'], guest: ['Allied Bank', 'Metals Company'], start: true});
  const initial = view(state);
  const action = turn(initial.waitingFor.options.findIndex(o => o.title === 'Play project card'), project('Energy Tapping', 3));
  const result = preview(state, action);
  assert.deepEqual(result.prompt.players, [initial.color]);
  assert.equal(initial.thisPlayer.energyProduction, 0);
  assert.equal(result.player.energyProduction, 1);
  assert.deepEqual(result.prompt.productionLoss, {resource: 'energy', amount: 1});
  const next = commit(state, action, {type: 'player', player: initial.color});
  assert.equal(view(next).thisPlayer.energyProduction, 0);
  assert.equal(view(next).thisPlayer.megacredits, initial.thisPlayer.megacredits - 3);
});

test('two ocean sites can be revised together, and a card bonus stops before the hidden draw', () => {
  const state = table({preludes: ['Great Aquifer', 'Donation']});
  const initial = view(state);
  const prelude = card('Great Aquifer');
  const first = preview(state, prelude).prompt;
  const sites = initial.game.spaces.filter(s => first.spaces.includes(s.id));
  const [a, b] = sites.filter(s => !s.bonus.includes(3)).map(s => space(s.id));
  const hidden = space(sites.find(s => s.bonus.includes(3)).id);
  const second = preview(state, prelude, a);
  assert.ok(!second.prompt.spaces.includes(a.spaceId));
  assert.deepEqual(second.spaces, view(play(play(state, 0, prelude), 0, a)).game.spaces);
  assert.equal(second.spaces.find(s => s.id === a.spaceId).tileType, 1);
  assert.ok(preview(state, prelude, b).prompt.spaces.includes(a.spaceId));
  assert.throws(() => commit(state, prelude, a, a), {status: 400});
  assert.throws(() => commit(state, prelude, a), {status: 400});
  assert.throws(() => commit(state, prelude, a, b, card('Donation')), {status: 400});
  assert.equal(view(commit(state, prelude, b, a)).game.oceans, 2);
  assert.deepEqual(preview(state, prelude, hidden), {boundary: 'draw'});
  const swapped = structuredClone(state);
  swapped.saved.projectDeck.drawPile.reverse();
  assert.deepEqual(preview(swapped, prelude, hidden), {boundary: 'draw'});
  assert.throws(() => commit(state, prelude, hidden, a), {status: 400});
  assert.deepEqual(view(state), initial);
  const partial = commit(state, prelude, hidden);
  assert.equal(view(partial).game.oceans, 1);
  assert.equal(view(partial).waitingFor.type, 'space');
  assert.ok(view(partial).cardsInHand.length > 0);
  assert.equal(view(play(partial, 0, a)).game.oceans, 2);
});

test('only offered card starters may be previewed and a revealed card never becomes a free choice', () => {
  const state = table({projects: ['Business Contacts'], start: true});
  const menu = view(state).waitingFor;
  const index = menu.options.findIndex(o => o.title === 'Play project card');
  const card = menu.options[index].cards.find(c => c.name === 'Business Contacts');
  assert.ok(card.commitWarning);
  assert.equal(card.stage, undefined);
  const pass = turn(menu.options.findIndex(o => o.title === 'Pass for this generation'));
  const hidden = turn(index, project('Business Contacts', 7));
  for (const actions of [[], [null], ['x'], [pass], [hidden], [{type: 'staged', actions:[pass]}], Array(17).fill(pass)]) {
    assert.throws(() => preview(state, ...actions), {status: 400});
    assert.throws(() => commit(state, ...actions), {status: 400});
  }
  assert.throws(() => engine.preview(state, 1, [pass]), {status: 409});
  assert.equal(view(play(state, 0, hidden)).waitingFor.type, 'card');
});

test('Director payment, both ocean choices and Focused Organization stop at each hidden draw', t => {
  t.mock.timers.enable({apis: ['Date'], now: Date.now()});
  let state = engine.create(['sol', 'luna']);
  dealDirectors(state.saved);
  const chains = new Map([[2, 1], [4, 1], [9, 1], [11, 4], [15, 2]]);
  while (state.revision < 18) {
    const start = state.revision;
    const {seat, response} = directorStep(engine.inspect(state).views, start);
    if (!chains.has(start)) {
      state = play(state, seat, response);
      continue;
    }
    const actions = [];
    let legacy = state;
    for (let i = 0; i < chains.get(start); i++) {
      const planned = directorStep(engine.inspect(legacy).views, start + i);
      assert.equal(planned.seat, seat);
      actions.push(planned.response);
      const step = engine.preview(state, seat, actions);
      legacy = play(legacy, seat, planned.response);
      if (i + 1 < chains.get(start)) {
        assert.equal(step.prompt.type, engine.inspect(legacy).views[seat].waitingFor.type);
        assert.throws(() => play(state, seat, {type: 'staged', actions}), {status: 400});
      } else if ([2, 11, 15].includes(start)) {
        assert.deepEqual(step, {boundary: 'draw'});
      } else {
        assert.equal(step.prompt, undefined);
      }
    }
    state = play(state, seat, {type: 'staged', actions});
    assert.equal(state.revision, legacy.revision);
    assert.deepEqual(engine.inspect(state).views[seat].thisPlayer, engine.inspect(legacy).views[seat].thisPlayer);
  }
  assert.equal(directorStep(engine.inspect(state).views, state.revision).status, 'directorsComplete');
});
