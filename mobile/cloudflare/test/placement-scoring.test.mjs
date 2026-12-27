import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {test} from 'node:test';
import {fileURLToPath} from 'node:url';

const require = createRequire(import.meta.url);
process.env.TSX_TSCONFIG_PATH = fileURLToPath(new URL('../../../tsconfig.json', import.meta.url));
require('tsx/cjs');
const {newCard, options, view} = require('../../tests/qa-cards-engine.cjs');
const {testGame, runAllActions} = require('../../../tests/TestingUtils.ts');
const {PlaceCityTile} = require('../../../src/server/deferredActions/PlaceCityTile.ts');
const {PlaceGreeneryTile} = require('../../../src/server/deferredActions/PlaceGreeneryTile.ts');
const {PlaceOceanTile} = require('../../../src/server/deferredActions/PlaceOceanTile.ts');
const {TileType} = require('../../../src/common/TileType.ts');
const {projectPlacements} = require('../placements.mjs');

const capital = 'Capital';
const district = 'Commercial District';
const shuttles = 'Immigration Shuttles';
const wire = value => JSON.parse(JSON.stringify(value));

function setup(showVP, run) {
  const [game, p, q, r] = testGame(3, {...options, showVP, skipInitialShuffling: true});
  game.phase = 'action';
  const at = id => game.board.getSpaceOrThrow(id);
  function special(owner, id, card) {
    owner.playedCards.push(newCard(card));
    game.addTile(owner, at(id), {tileType: card === capital ? TileType.CAPITAL : TileType.COMMERCIAL_DISTRICT, card});
  }
  run.prepare({game, p, q, r, at, special});
  switch (run.place) {
    case 'greenery':
      p.setWaitingFor(new PlaceGreeneryTile(p).execute());
      break;
    case 'final':
      game.phase = 'production';
      p.plants = p.plantsNeededForGreenery * 2;
      p.takeActionForFinalGreenery();
      break;
    case 'city':
      p.setWaitingFor(new PlaceCityTile(p).execute());
      break;
    case 'ocean':
      p.setWaitingFor(new PlaceOceanTile(p, {creditedPlayer: q}).execute());
      break;
    default:
      p.production.add('energy', 2);
      p.playCard(newCard(run.place));
      runAllActions(game);
  }
  return {game, p, q, r, at};
}

function points(player) {
  const {city, greenery, detailsCards} = player.getVictoryPoints();
  return {city, greenery, ...Object.fromEntries(detailsCards.map(d => [d.cardName, d.victoryPoint]))};
}

function compare(run, showVP) {
  const {game, p} = setup(showVP, run);
  const id = run.id ?? '26';
  const before = wire(game.serialize());
  const [offer] = wire(projectPlacements(p, view(p).waitingFor));
  assert.deepEqual(wire(game.serialize()), before);

  const actual = setup(showVP, run);
  const start = actual.game.players.map(points);
  const oxygen = actual.game.getOxygenLevel();
  const tr = actual.p.terraformRating;
  const plants = actual.p.plants;
  const cash = actual.p.megaCredits;
  const response = {type: 'space', spaceId: id};
  const input = actual.p.popWaitingFor();
  input.process(run.place === 'final' ? {type: 'or', index: 0, response} : response, actual.p);
  runAllActions(actual.game);
  assert.equal(actual.at(id).tile.tileType, offer.tileType);
  if (run.place === 'final') {
    assert.equal(actual.game.getOxygenLevel(), oxygen);
    assert.equal(actual.p.terraformRating, tr);
  }
  if (run.d6) {
    assert.deepEqual(game.board.getAdjacentSpaces(game.board.getSpaceOrThrow(id)).map(s => game.board.A9[s.id]),
      ['C5', 'C6', 'D7', 'E7', 'E6', 'D5']);
    assert.equal(actual.p.plants - plants, 1 - (run.place === 'final' ? p.plantsNeededForGreenery : 0));
    assert.equal(actual.p.megaCredits - cash, 2);
  }
  for (const [i, player] of actual.game.players.entries()) {
    const after = points(player);
    const scores = player === actual.p ? run.own : run.rivals?.[player.color];
    for (const category of ['greenery', 'city', capital, district, shuttles]) {
      const delta = (after[category] ?? 0) - (start[i][category] ?? 0);
      const expected = category === shuttles && player === actual.p && run.shuttles ? 1 : scores?.[category]?.length ?? 0;
      assert.equal(delta, expected, player.color + ' ' + category);
    }
  }

  const expected = {bonus: run.bonus ?? [2], oceans: run.oceans ?? []};
  if (run.own) expected.own = run.own;
  if (run.rivals) {
    if (showVP === 'all') expected.rivals = run.rivals;
    else expected.affected = run.affected;
  }
  assert.deepEqual(offer.targets[id], expected);
  if (showVP === 'yours') {
    for (const target of Object.values(offer.targets)) {
      assert.ok(!('rivals' in target));
      for (const source of target.affected ?? []) assert.equal(typeof source, 'string');
    }
  }
}

const d6 = {
  d6: true,
  prepare({game, p, q, at}) {
    game.addCity(p, at('18'));
    game.addOcean(q, at('34'));
    game.addCity(q, at('35'));
  },
  oceans: ['34'], own: {greenery: ['26'], city: ['18']}, rivals: {red: {city: ['35']}}, affected: ['35'],
};

for (const run of [
  {...d6, place: 'greenery'},
  {...d6, place: 'final'},
  {
    place: 'greenery', name: 'two cities of one rival',
    prepare({game, q, at}) {
      game.addCity(q, at('18'));
      game.addCity(q, at('35'));
    },
    own: {greenery: ['26']}, rivals: {red: {city: ['18', '35']}}, affected: ['18', '35'],
  },
  {
    place: 'greenery', name: 'two rival seats including Capital',
    prepare({game, q, r, at, special}) {
      special(q, '18', capital);
      game.addCity(r, at('35'));
      game.addTile(q, at('25'), {tileType: TileType.RESTRICTED_AREA});
    },
    own: {greenery: ['26']}, rivals: {red: {city: ['18']}, yellow: {city: ['35']}}, affected: ['18', '35'],
  },
  {
    place: 'city', name: 'mixed greenery, rival district and third city', shuttles: true,
    prepare({game, p, q, at, special}) {
      game.addCity(q, at('08'));
      game.addCity(p, at('50'));
      game.addGreenery(q, at('18'));
      game.addGreenery(p, at('35'));
      special(q, '25', district);
      p.playedCards.push(newCard(shuttles));
    },
    own: {city: ['18', '35']}, rivals: {red: {[district]: ['25']}}, affected: ['25'],
  },
  {
    place: capital, name: 'ocean income, greenery and rival district',
    prepare({game, p, q, at, special}) {
      for (const id of ['04', '07', '32', '34']) game.addOcean(p, at(id));
      game.addGreenery(q, at('18'));
      special(q, '35', district);
    },
    oceans: ['34'], own: {city: ['18'], [capital]: ['34']}, rivals: {red: {[district]: ['35']}}, affected: ['35'],
  },
  {
    place: district, name: 'own city and rival Capital',
    prepare({game, p, q, at, special}) {
      game.addCity(p, at('18'));
      special(q, '35', capital);
    },
    own: {[district]: ['18', '35']},
  },
  {
    place: 'city', name: 'own district',
    prepare({p, special}) { special(p, '18', district); },
    own: {[district]: ['18']},
  },
  {
    place: 'ocean', name: 'credited to rival beside own Capital', id: '34', bonus: [2, 2],
    prepare({p, special}) { special(p, '26', capital); },
    own: {[capital]: ['26']},
  },
  {
    place: 'ocean', name: 'credited to rival beside rival Capital', id: '34', bonus: [2, 2],
    prepare({q, special}) { special(q, '26', capital); },
    rivals: {red: {[capital]: ['26']}}, affected: ['26'],
  },
]) {
  for (const visibility of ['all', 'yours']) {
    test(run.place + ' ' + (run.name ?? 'D6') + ' with scores ' + visibility, () => compare(run, visibility));
  }
}

for (const card of [capital, district]) {
  test(card + ' requires matching tile, card and owner for existing and incoming card points', () => {
    const place = card === capital ? 'ocean' : 'city';
    const id = card === capital ? '34' : '26';
    for (const corrupt of [
      (s, p) => s.player = p,
      s => s.tile.card = shuttles,
      s => s.tile.tileType = TileType.RESTRICTED_AREA,
      s => delete s.player,
    ]) {
      const {p} = setup('all', {place, prepare({special, p, q, at}) {
        const source = card === capital ? '26' : '18';
        special(q, source, card);
        corrupt(at(source), p);
      }});
      const [offer] = projectPlacements(p, view(p).waitingFor);
      assert.deepEqual(offer.targets[id], {bonus: card === capital ? [2, 2] : [2], oceans: []});
    }
    for (const wrongOwner of [true, false]) {
      const {p, q} = setup('all', {place: card, prepare({game, q, at}) {
        if (card === capital) game.addOcean(q, at('34'));
        else game.addCity(q, at('18'));
      }});
      if (wrongOwner) {
        const played = p.playedCards.get(card);
        p.playedCards.remove(played);
        q.playedCards.push(played);
      } else {
        p.getWaitingFor().placement.tile.card = shuttles;
      }
      const [offer] = projectPlacements(p, view(p).waitingFor);
      assert.deepEqual(offer.targets['26'], {bonus: [2], oceans: card === capital ? ['34'] : []});
    }
  });
}

test('unavailable score visibility never exposes points', () => {
  const {p} = setup('none', {...d6, place: 'greenery'});
  const [offer] = projectPlacements(p, view(p).waitingFor);
  assert.deepEqual(offer.targets['26'], {bonus: [2], oceans: ['34']});
});

test('only oceans may credit a different player', () => {
  const {p, q} = setup('yours', {...d6, place: 'greenery'});
  p.getWaitingFor().placement.creditedPlayerId = q.id;
  assert.equal(projectPlacements(p, view(p).waitingFor), undefined);
});

test('an unexpected solar greenery cannot claim points for the acting player', () => {
  const {game, p} = setup('all', {...d6, place: 'greenery'});
  game.phase = 'solar';
  assert.equal(projectPlacements(p, view(p).waitingFor), undefined);
});

for (const visibility of ['all', 'yours']) {
  test('Commercial District scores for its owner beside a rival city with scores ' + visibility, () => {
    compare({
      place: district,
      prepare({game, q, at}) { game.addCity(q, at('35')); },
      own: {[district]: ['35']},
    }, visibility);
  });
}

test('a cube contradicting a city removes only that scoring source', () => {
  const {p, at} = setup('yours', {...d6, place: 'greenery'});
  at('35').cube = 'martian-nature-wonders';
  const [offer] = projectPlacements(p, view(p).waitingFor);
  assert.deepEqual(offer.targets['26'], {bonus: [2], oceans: ['34'], own: d6.own});
});
