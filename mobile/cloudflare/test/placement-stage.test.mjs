import assert from 'node:assert/strict';
import {mkdtemp, rm} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {test} from 'node:test';
import {fileURLToPath} from 'node:url';
import {deal} from '../../tests/native/projects.mjs';
import {bundle} from '../build.mjs';

const require = createRequire(import.meta.url);
process.env.TSX_TSCONFIG_PATH = fileURLToPath(new URL('../../../tsconfig.json', import.meta.url));
require('tsx/cjs');
const {newCard, options, setup, view} = require('../../tests/qa-cards-engine.cjs');
const {testGame} = require('../../../tests/TestingUtils.ts');
const {TileType} = require('../../../src/common/TileType.ts');
const {SelectOption} = require('../../../src/server/inputs/SelectOption.ts');
const {previewSteps} = require('../stage.mjs');
const {projectedView} = require('../../src/moveFlow.ts');
const {placementSelection} = require('../../src/placementPreview.ts');

const wire = value => JSON.parse(JSON.stringify(value));
const card = (...cards) => ({type: 'card', cards});
const space = spaceId => ({type: 'space', spaceId});
const choose = (index, response) => ({type: 'or', index, response});
const aquifer = card('Great Aquifer');

test('Great Aquifer previews only the outgoing choice and confirms the same actions as cold replay', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'mars-stage-placement-'));
  t.after(() => rm(dir, {recursive: true, force: true}));
  await bundle(dir, 'engine.mjs');
  const engine = await import(join(dir, 'worker.mjs'));
  t.mock.timers.enable({apis: ['Date'], now: Date.now()});
  const play = (state, cmd, seat = 0) => wire(engine.play(state, seat, cmd));
  const read = state => engine.inspect(wire(state), true).views[0];
  let state = engine.create(['Sol', 'Luna']);
  const pack = [[['Helion'], ['CrediCor']], [['Great Aquifer', 'Donation'], ['Supply Drop', 'Power Generation']], [[], []]];
  ['Corporation', 'Prelude', 'Project'].forEach((kind, i) => deal(state.saved, kind, pack[i]));
  for (const seat of [0, 1]) state = play(state, {type: 'initialCards', responses: pack.map(h => card(...h[seat]))}, seat);
  const saved = structuredClone(state);
  const initial = read(state);
  const actions = [aquifer, space('33'), space('34')];
  const preview = (...steps) => engine.preview(state, 0, steps);
  assert.throws(() => engine.preview(state, 1, [aquifer]), {status: 409});
  assert.deepEqual(preview(aquifer, space('13')), {boundary: 'draw'});
  assert.deepEqual(preview(aquifer, space('33'), space('13')), {boundary: 'draw'});

  let actual = play(saved, aquifer);
  for (const i of [1, 2]) {
    const step = preview(...actions.slice(0, i));
    const before = read(actual);
    assert.deepEqual(step.prompt, before.waitingFor);
    assert.equal(step.placements?.length, 1);
    assert.deepEqual(step.placements, before.placements);
    const [offer] = step.placements;
    assert.deepEqual(offer.path, []);
    assert.deepEqual(offer.spaces, step.prompt.spaces);
    if (i === 2) {
      assert.deepEqual(step.spaces, engine.inspect(actual).views[0].game.spaces);
      assert.equal(offer.targets['33'], undefined);
    }
    const id = actions[i].spaceId;
    const target = offer.targets[id];
    assert.deepEqual(target, {bonus: [2, 2], oceans: i === 1 ? [] : ['33']});
    actual = play(actual, actions[i]);
    const after = read(actual);
    assert.equal(after.game.spaces.find(s => s.id === id).tileType, offer.tileType);
    assert.equal(after.thisPlayer.plants - before.thisPlayer.plants, target.bonus.length);
    assert.equal(after.thisPlayer.megacredits - before.thisPlayer.megacredits, target.oceans.length * offer.rate);
  }
  assert.deepEqual(preview(aquifer, space('34')).placements[0].targets['33'].oceans, ['34']);
  const final = preview(...actions);
  assert.deepEqual(Object.keys(final), ['player']);
  assert.equal(final.player.megacredits, read(actual).thisPlayer.megacredits);
  assert.deepEqual(state, saved);
  assert.deepEqual(read(state), initial);
  const committed = play(state, {type: 'staged', actions});
  assert.equal(committed.revision, saved.revision + actions.length);
  const after = read(committed);
  assert.notEqual(after.requestId, initial.requestId);
  assert.deepEqual(after.waitingFor, read(actual).waitingFor);
  assert.deepEqual(after.game.spaces, read(actual).game.spaces);
  assert.deepEqual(after.thisPlayer, read(actual).thisPlayer);
});

function advisor(showVP, own) {
  const [game, p, q] = testGame(2, {...options, showVP, skipInitialShuffling: true});
  game.phase = 'action';
  const owner = own ? p : q;
  for (const id of ['04', '07', '32', '33']) game.addOcean(q, game.board.getSpaceOrThrow(id));
  owner.playedCards.push(newCard('Capital'));
  game.addTile(owner, game.board.getSpaceOrThrow('26'), {tileType: TileType.CAPITAL, card: 'Capital'});
  p.playedCards.push(newCard('World Government Advisor'));
  p.takeAction();
  const index = view(p).waitingFor.options.findIndex(o => o.selectBlueCardAction);
  return {game, p, owner, action: choose(index, card('World Government Advisor'))};
}

for (const showVP of ['all', 'yours']) {
  for (const own of [true, false]) {
    test('World Government Advisor beside ' + (own ? 'own' : 'rival') + ' Capital with scores ' + showVP, () => {
      const {game, p, owner, action} = advisor(showVP, own);
      const step = wire(previewSteps(game, 0, [action]));
      assert.equal(game.phase, 'solar');
      const index = step.prompt.options.findIndex(o => o.type === 'space');
      assert.equal(step.placements?.length, 1);
      const [offer] = step.placements;
      assert.deepEqual(offer.path, [index]);
      assert.deepEqual(offer.spaces, step.prompt.options[index].spaces);
      assert.equal(offer.tileType, TileType.OCEAN);
      assert.equal(offer.color, p.color);
      assert.equal(offer.bonuses, false);
      assert.ok(!('rate' in offer));
      const score = {Capital: ['26']};
      const rival = showVP === 'all' ? {rivals: {[owner.color]: score}} : {affected: ['26']};
      assert.deepEqual(offer.targets['34'], own ? {own: score} : rival);

      const actual = advisor(showVP, own);
      actual.p.process(actual.action);
      const points = () => actual.owner.getVictoryPoints().detailsCards.find(d => d.cardName === 'Capital')?.victoryPoint ?? 0;
      const stock = () => [actual.p.plants, actual.p.megaCredits, actual.p.terraformRating];
      const before = points();
      const resources = stock();
      actual.p.process(choose(index, space('34')));
      assert.equal(actual.game.board.getSpaceOrThrow('34').tile.tileType, offer.tileType);
      assert.deepEqual(stock(), resources);
      assert.equal(points() - before, 1);
    });
  }
}

test('another pending seat stops a staged ocean at handoff', () => {
  const [game, , other] = setup('Helion', 'Great Aquifer');
  other.setWaitingFor(new SelectOption('Choose'));
  assert.deepEqual(previewSteps(game, 0, [aquifer]), {boundary: 'handoff'});
});

test('the phone reads serialized solar choices with the original action phase and public seat visibility', () => {
  for (const visibility of ['all', 'yours']) {
    for (const own of [true, false]) {
      const {game, p, owner, action} = advisor(visibility, own);
      const base = view(p);
      const step = wire(previewSteps(game, 0, [action]));
      const draft = {value: '34'};
      const phone = projectedView(base, {actions: [action], steps: [{...step, draft}]});
      assert.equal(phone.game.phase, 'action');
      const prompt = phone.waitingFor.options.find(o => o.type === 'space');
      const {preview} = placementSelection(phone, prompt, draft);
      const visible = own || visibility === 'all';
      assert.equal(preview.income, undefined);
      assert.deepEqual(preview.scores, visible ? [{color: owner.color, category: 'Capital', sources: ['26']}] : []);
      assert.deepEqual(preview.affected, visible ? [] : ['26']);
    }
  }
});

test('a placement at the staged action limit returns only the handoff boundary', () => {
  const [game, p] = setup('Helion', 'Great Aquifer');
  const [starter, finish] = p.popWaitingFor2();
  const actions = [aquifer, ...Array(15).fill({type: 'option'})];
  let count = 0;
  function next() {
    if (++count === actions.length) return finish();
    p.setWaitingFor(new SelectOption('Continue'), next);
  }
  p.setWaitingFor(starter, next);
  assert.deepEqual(previewSteps(game, 0, actions), {boundary: 'handoff'});
  assert.equal(p.getWaitingFor().type, 'space');
});
