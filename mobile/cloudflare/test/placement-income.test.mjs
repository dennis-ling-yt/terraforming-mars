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
const {newCard, options, view} = require('../../tests/qa-cards-engine.cjs');
const {testGame, runAllActions, setTemperature} = require('../../../tests/TestingUtils.ts');
const {PlaceCityTile} = require('../../../src/server/deferredActions/PlaceCityTile.ts');
const {PlaceOceanTile} = require('../../../src/server/deferredActions/PlaceOceanTile.ts');
const {OrOptions} = require('../../../src/server/inputs/OrOptions.ts');
const {AndOptions} = require('../../../src/server/inputs/AndOptions.ts');
const {SelectOption} = require('../../../src/server/inputs/SelectOption.ts');
const {SelectSpace} = require('../../../src/server/inputs/SelectSpace.ts');
const {TileType} = require('../../../src/common/TileType.ts');
const {SpaceBonus} = require('../../../src/common/boards/SpaceBonus.ts');
const {projectPlacements} = require('../placements.mjs');

const space = spaceId => ({type: 'space', spaceId});
const wire = value => JSON.parse(JSON.stringify(value));

test('only private phone inspection adds root and nested placements through a cold replay', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'mars-income-'));
  t.after(() => rm(dir, {recursive: true, force: true}));
  await bundle(dir, 'engine.mjs');
  const engine = await import(join(dir, 'worker.mjs'));
  let state = engine.create(['Sol', 'Luna']);
  const card = (...cards) => ({type: 'card', cards});
  const pack = [[['Ecoline'], ['CrediCor']], [['Great Aquifer', 'Supply Drop'], ['Donation', 'Power Generation']], [[], []]];
  const play = (seat, cmd) => {
    state = wire(engine.play(state, seat, cmd));
  };
  ['Corporation', 'Prelude', 'Project'].forEach((kind, i) => deal(state.saved, kind, pack[i]));
  for (const seat of [0, 1]) play(seat, {type: 'initialCards', responses: pack.map(h => card(...h[seat]))});
  play(0, card('Great Aquifer'));

  function inspect() {
    const saved = structuredClone(state);
    const regular = engine.inspect(state);
    const phone = engine.inspect(state, true);
    const [own, other] = phone.views;
    assert.deepEqual(state, saved);
    assert.deepEqual(engine.inspect(wire(saved), true), phone);
    assert.deepEqual(engine.inspect(state), regular);
    assert.deepEqual(own.waitingFor, regular.views[0].waitingFor);
    assert.equal(own.requestId, saved.requestIds[0]);
    assert.ok(regular.views.every(v => !('placements' in v)));
    assert.ok(!('placements' in other));
    assert.deepEqual(phone.log.map(({history, ...line}) => line), regular.log);
    assert.equal(own.placements?.length, 1);
    return own;
  }

  const first = inspect();
  assert.deepEqual(first.placements[0].path, []);
  assert.deepEqual(first.placements[0].spaces, first.waitingFor.spaces);
  assert.equal(first.placements[0].tileType, TileType.OCEAN);
  play(0, space('33'));
  assert.deepEqual(inspect().placements[0].targets['34'].oceans, ['33']);
  play(0, space('34'));
  play(0, card('Supply Drop'));
  for (const name of pack[1][1]) play(1, card(name));
  const turn = inspect();
  const index = turn.waitingFor.options.findIndex(o => o.type === 'space');
  const [offer] = turn.placements;
  assert.deepEqual(offer.path, [index]);
  assert.deepEqual(offer.spaces, turn.waitingFor.options[index].spaces);
  assert.equal(offer.tileType, TileType.GREENERY);
  assert.equal(offer.color, turn.thisPlayer.color);
  assert.deepEqual(offer.targets['26'].oceans, ['34']);
  play(0, {type: 'or', index, response: space('26')});
  const after = engine.inspect(wire(state), true).views[0];
  assert.equal(after.thisPlayer.megacredits - turn.thisPlayer.megacredits, 2);
  assert.equal(after.game.spaces.find(s => s.id === '26').tileType, TileType.GREENERY);
});

function setup() {
  const [game, p, q] = testGame(2, {...options, skipInitialShuffling: true});
  game.phase = 'action';
  return [game, p, q];
}

function project(p, prompt = view(p).waitingFor) {
  return projectPlacements(p, prompt);
}

test('paths bind to live options, types and unique ordered IDs without matching titles', () => {
  const [game, p, q] = setup();
  const ocean = new PlaceOceanTile(p).execute();
  const unknown = new SelectSpace(ocean.title, ocean.spaces);
  const city = new PlaceCityTile(p).execute();
  p.setWaitingFor(new OrOptions(unknown, new AndOptions(new SelectOption('Choose'), ocean), city));
  const model = view(p).waitingFor;
  const offers = project(p, model);
  assert.deepEqual(offers.map(o => o.path), [[1, 1], [2]]);
  assert.deepEqual(offers.map(o => o.spaces), [model.options[1].options[1].spaces, model.options[2].spaces]);
  q.setWaitingFor(ocean);
  assert.equal(project(q, ocean.toModel()), undefined);
  assert.equal(game.activePlayer, p);
  for (const change of [
    m => m.type = 'and',
    m => m.options.reverse(),
    m => m.options.pop(),
    m => m.options[1].options.reverse(),
    m => m.options[1].options[1].type = 'option',
    m => m.options[1].options[1].spaces.reverse(),
    m => m.options[1].options[1].spaces.pop(),
    m => m.options[1].options[1].spaces[0] = 'missing',
  ]) {
    const changed = structuredClone(model);
    change(changed);
    assert.equal(project(p, changed), undefined);
  }
  p.popWaitingFor();
  p.setWaitingFor(unknown);
  assert.equal(project(p), undefined);
  p.popWaitingFor();
  p.setWaitingFor(ocean);
  ocean.spaces = [ocean.spaces[0], ocean.spaces[0]];
  assert.equal(project(p), undefined);
});

test('unsupported rules, tiles, rates, credit and stale spaces produce no facts', () => {
  for (const change of [
    (g) => g.gameOptions.boardName = 'Hellas',
    (g) => g.gameOptions.expansions.ares = true,
    (g) => g.phase = 'end',
    (g, p) => p.oceanBonus = -1,
    (g, p) => p.oceanBonus = 1.5,
    (g, p, input) => input.placement.creditedPlayerId = 'missing',
    (g, p, input) => delete input.placement.tile,
    (g, p, input) => input.placement.tile.tileType = TileType.MOON_MINE,
    (g) => g.board.getSpaceOrThrow('34').tile = {tileType: TileType.OCEAN_CITY},
    (g, p, input) => input.spaces = [{...input.spaces[0]}],
    (g, p, input) => input.spaces[0].bonus.push(SpaceBonus.HEAT),
    (g, p, input) => input.spaces[0].player = g.players[1],
  ]) {
    const [game, p] = setup();
    const input = new PlaceCityTile(p, {spaces: [game.board.getSpaceOrThrow('26')]}).execute();
    p.setWaitingFor(input);
    change(game, p, input);
    assert.equal(project(p, input.toModel()), undefined, String(change));
  }
});

function placement({card, oceans = [], rate = 2, claim, credit, solar, orbit}) {
  const [game, p, q] = setup();
  const at = id => game.board.getSpaceOrThrow(id);
  for (const id of oceans) game.addOcean(q, at(id));
  const recipient = credit ? q : p;
  recipient.oceanBonus = rate;
  if (claim) {
    p.setWaitingFor(newCard('Land Claim').play(p));
    assert.equal(project(p), undefined);
    p.popWaitingFor().process(space(claim));
    assert.equal(at(claim).player, p);
    assert.equal(at(claim).tile, undefined);
  }
  if (solar) {
    game.phase = 'solar';
    p.setWaitingFor(game.worldGovernmentTerraformingInput(p));
  } else if (card) {
    setTemperature(game, 0);
    newCard(card).play(p);
    runAllActions(game);
  } else if (orbit) {
    p.setWaitingFor(new PlaceCityTile(p, {spaces: ['c01', 'c02'].map(at)}).execute());
  } else {
    p.setWaitingFor(new PlaceOceanTile(p, {creditedPlayer: recipient}).execute());
  }
  return {game, p, recipient, at};
}

function stock(p) {
  return [p.titanium, p.steel, p.plants, p.cardsInHand.length, p.megaCredits];
}

for (const run of [
  {id: '04', bonus: [1, 1], credit: true},
  {id: '63', bonus: [0, 0]},
  {id: '33', bonus: [2, 2], oceans: ['32', '34'], rate: 3, credit: true},
  {id: '13', bonus: [3, 3]},
  {id: '06', bonus: [3]},
  {id: '26', bonus: [2], card: 'Artificial Lake', claim: '26', oceans: ['34']},
  {id: '25', bonus: [2, 2], card: 'Artificial Lake', oceans: ['33', '34']},
  {id: '34', bonus: [2, 2], card: 'Mohole Area', oceans: ['33']},
  {id: '58', bonus: [0], card: 'Artificial Lake', oceans: ['63']},
  {id: 'c01', bonus: [], orbit: true, oceans: ['04']},
  {id: 'c02', bonus: [], orbit: true, oceans: ['04']},
  {id: '34', solar: true, oceans: ['33']},
]) {
  test('live placement income agrees with an isolated choice ' + JSON.stringify(run), () => {
    const {game, p, recipient, at} = placement(run);
    const model = view(p).waitingFor;
    const before = wire(game.serialize());
    const requestId = p.requestId;
    const [offer] = project(p, model);
    assert.deepEqual(wire(game.serialize()), before);
    assert.equal(p.requestId, requestId);
    assert.deepEqual(view(p).waitingFor, model);
    const index = model.options?.findIndex(o => o.type === 'space');
    assert.deepEqual(offer.path, run.solar ? [index] : []);
    assert.equal(offer.color, recipient.color);
    assert.equal(offer.bonuses, !run.solar);
    const target = offer.targets[run.id];
    if (run.solar) {
      assert.deepEqual(target, {});
      assert.equal(offer.rate, undefined);
    } else {
      assert.deepEqual(target.bonus, run.bonus);
      assert.deepEqual(target.bonus, at(run.id).bonus);
      assert.deepEqual(target.oceans.toSorted(), run.orbit ? [] : run.oceans ?? []);
      assert.equal(offer.rate, recipient.oceanBonus);
      assert.deepEqual(Object.keys(target).sort(), ['bonus', 'oceans']);
    }

    const actual = placement(run);
    const start = stock(actual.recipient);
    const tr = actual.recipient.terraformRating;
    const response = space(run.id);
    actual.p.popWaitingFor().process(run.solar ? {type: 'or', index, response} : response, actual.p);
    runAllActions(actual.game);
    assert.equal(actual.at(run.id).tile.tileType, offer.tileType);
    if (run.solar) assert.equal(actual.recipient.terraformRating, tr);
    const gains = [0, 1, 2, 3].map(icon => target.bonus?.filter(b => b === icon).length ?? 0);
    gains.push(run.solar ? 0 : offer.rate * target.oceans.length);
    assert.deepEqual(stock(actual.recipient).map((n, i) => n - start[i]), gains);
  });
}

test('a covered target has no projection even when its printed symbols remain', () => {
  const [game, p] = setup();
  const target = game.board.getSpaceOrThrow('26');
  game.addCity(p, target);
  const input = new PlaceCityTile(p, {spaces: [target]}).execute();
  p.setWaitingFor(input);
  assert.equal(project(p), undefined);
  assert.throws(() => input.process(space('26')), /occupied/);
});

test('contradictory ocean sources and co-owned targets cannot establish income', () => {
  for (const field of ['cube', 'coOwner', 'player']) {
    const {p, at} = placement({oceans: ['33']});
    at('33')[field] = field === 'cube' ? 'martian-nature-wonders' : p;
    const [offer] = project(p);
    assert.equal(offer.targets['34'], undefined, field);
    assert.deepEqual(offer.targets['04'].bonus, [1, 1]);
  }
  const {p, at} = placement({});
  at('34').coOwner = p;
  assert.equal(project(p)[0].targets['34'], undefined);
});

test('fixed Noctis and orbital cities resolve without offering a placement', () => {
  for (const [name, id] of [['Noctis City', '31'], ['Ganymede Colony', 'c01'], ['Phobos Space Haven', 'c02']]) {
    const [game, p] = setup();
    p.production.add('energy', 1);
    p.playCard(newCard(name));
    runAllActions(game);
    const site = game.board.getSpaceOrThrow(id);
    assert.equal(site.tile?.tileType, TileType.CITY);
    assert.equal(site.player, p);
    if (id !== '31') assert.deepEqual(game.board.getAdjacentSpaces(site), []);
    assert.equal(p.getWaitingFor(), undefined);
    assert.equal(project(p), undefined);
  }
});

test('covering a hazard skips the printed plant while other options remain independent', () => {
  const [game, p] = setup();
  const spaces = ['26', '25'].map(id => game.board.getSpaceOrThrow(id));
  spaces[0].tile = {tileType: TileType.DUST_STORM_MILD};
  p.setWaitingFor(new PlaceCityTile(p, {spaces}).execute());
  const [offer] = project(p);
  assert.deepEqual(offer.spaces, ['26', '25']);
  assert.equal(offer.targets['26'], undefined);
  assert.deepEqual(offer.targets['25'].bonus, [2, 2]);
  const plants = p.plants;
  p.popWaitingFor().process(space('26'));
  assert.equal(spaces[0].tile.tileType, TileType.CITY);
  assert.equal(p.plants, plants);
});
