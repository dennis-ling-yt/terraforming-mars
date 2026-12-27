import {strict as assert} from 'node:assert';
import {test} from 'node:test';
import {emptyPayment, type Action, type PlayerView, type Space} from '../src/game.ts';
import {moveFeedback} from '../src/moveFeedback.ts';

const owner = {
  name: 'sol', color: 'red', isActive: true, actionsTakenThisRound: 0, cardsInHandNbr: 1,
  cardCost: 3, steelValue: 2, titaniumValue: 3, tableau: [], tags: {}, terraformRating: 20,
  megacredits: 33, steel: 8, titanium: 3, plants: 3, energy: 0, heat: 3,
  megacreditProduction: 0, steelProduction: 1, titaniumProduction: 0,
  plantProduction: 3, energyProduction: 0, heatProduction: 2,
  victoryPointsBreakdown: {total: 20, terraformRating: 20, milestones: 0, awards: 0, greenery: 0, city: 0, victoryPoints: 0},
};
const rival = {...owner, name: 'luna', color: 'blue', isActive: false};
const land = {id: '14', a9: 'C1', spaceType: 'land', bonus: [1]};
const other = {id: '15', a9: 'C2', spaceType: 'land', bonus: []};
const water = {id: '16', spaceType: 'ocean', bonus: []};
const city = {...land, color: 'red', tileType: 2, placement: {actor: 'red', source: 'City', event: '1:8:14', tileType: 2}};
const greenery = {...other, color: 'red', tileType: 0, placement: {actor: 'red', event: '1:7:15', tileType: 0}};
const ocean = {...water, tileType: 1, placement: {actor: 'red', event: '1:8:16', tileType: 1}};
const cityLink = {id: '14', event: '1:8:14'};
const oceanLink = {id: '16', event: '1:8:16'};
const fish = {name: 'Fish'};
const algae = {name: 'Algae'};
const prelude = {name: 'Allied Banks'};
const project = {type: 'projectCard', title: 'Standard projects', buttonLabel: 'Play', cards: [{name: 'City'}]};
const menu = {type: 'or', title: 'Take your next action', buttonLabel: 'Choose', options: [project]};
const start = {type: 'or', index: 0, response: {type: 'projectCard', card: 'City', payment: {...emptyPayment(), megacredits: 25}}};
const space = {type: 'space', spaceId: '14'};
const staged = {type: 'staged', actions: [start, space]};
const before = {
  marker: '6:2:v2', requestId: 'first', waitingFor: menu, color: 'red', thisPlayer: owner, players: [owner, rival],
  game: {generation: 1, phase: 'action', spaces: [land, other, water]}, cardsInHand: [fish], preludeCardsInHand: [],
  dealtCorporationCards: [], dealtPreludeCards: [], dealtProjectCards: [], draftedCards: [], pickedCorporationCard: [],
} as unknown as PlayerView;
const paid = {...owner, megacredits: 8, megacreditProduction: 1};
const after = {...before, marker: '8:2:v2', requestId: 'next', thisPlayer: paid, players: [paid, rival]};
const resources = {megacredits: {stock: -25, production: 1}};

function compare(a: PlayerView, b: PlayerView, action: Action = staged) {
  return moveFeedback(a, b, 'sol', {requestId: 'first', action});
}

function board(view: PlayerView, ...spaces: Space[]) {
  return {...view, game: {...view.game, spaces}};
}

test('City at C1 returns one net result with only names and placement links', () => {
  const player = {...paid, cardsInHandNbr: 2};
  const end = {...board(after, water, city, other), thisPlayer: player, players: [player, rival], cardsInHand: [fish, algae]};
  const original = structuredClone({before, end, staged});
  assert.deepEqual(compare(before, end), {resources, hand: ['Algae'], placements: [cityLink]});
  assert.deepEqual({before, end, staged}, original);
  assert.equal(compare(before, {...end, marker: '9:2:v2'}), undefined);
});

test('a replacement can leave the Hand size unchanged, and reordering changes nothing', () => {
  const end = {...after, thisPlayer: owner, players: before.players, cardsInHand: [algae]};
  assert.deepEqual(compare(before, end), {resources: {}, hand: ['Algae']});
  assert.equal(compare({...before, cardsInHand: [fish, algae]}, {...end, cardsInHand: [algae, {...fish, calculatedCost: 6}]}), undefined);
  assert.deepEqual(compare(before, {...after, preludeCardsInHand: [prelude]}), {resources, hand: ['Allied Banks']});
});

test('only unique exact names new across both private zones qualify', () => {
  for (const change of [
    {cardsInHand: [algae, algae]}, {preludeCardsInHand: [{name: 'Dome Farming'}, {name: 'Dome Farming'}]},
    {cardsInHand: [algae], preludeCardsInHand: [algae]}, {cardsInHand: [], preludeCardsInHand: [fish]},
    {cardsInHand: [prelude]}, {cardsInHand: [{name: ''}, {name: ' '}, {}, null, {name: 1}]},
  ]) {
    assert.deepEqual(compare({...before, preludeCardsInHand: [prelude]}, {...after, ...change} as PlayerView),
      {resources}, JSON.stringify(change));
  }
  assert.deepEqual(compare(before, {...after, cardsInHand: [fish, algae, algae], preludeCardsInHand: [prelude]}),
    {resources, hand: ['Allied Banks']});
  assert.deepEqual(compare(before, {...after, cardsInHand: [{name: 'fish'}]}), {resources, hand: ['fish']});
  assert.deepEqual(compare({...before, cardsInHand: [fish, fish]}, after), {resources});
});

test('missing private zones cannot rule out transfers or duplicates', () => {
  const end = {...after, cardsInHand: [algae], preludeCardsInHand: [prelude]};
  assert.deepEqual(compare(before, end), {resources, hand: ['Algae', 'Allied Banks']});
  for (const key of ['cardsInHand', 'preludeCardsInHand']) {
    for (const value of [undefined, null, {}]) {
      assert.deepEqual(compare({...before, [key]: value}, end), {resources}, key);
      assert.deepEqual(compare(before, {...end, [key]: value}), {resources}, key);
    }
  }
  for (const hidden of [null, {}, {name: ''}]) {
    const concealed = {...before, cardsInHand: [hidden]} as unknown as PlayerView;
    assert.deepEqual(compare(concealed, end), {resources});
  }
});

test('offers, revealed cards, tableau, hidden cards and public counts add nothing to Hand', () => {
  const player = {...paid, cardsInHandNbr: 4, tableau: [algae]};
  const otherPlayer = {...rival, cardsInHandNbr: 8, cardsInHand: [fish, algae]};
  const end = {...after, thisPlayer: player, players: [player, otherPlayer], draftedCards: [algae],
    dealtPreludeCards: [prelude], dealtProjectCards: [algae], dealtCorporationCards: [{name: 'ThorGate'}],
    waitingFor: {...menu, type: 'card', cards: [algae]}, revealedCards: [algae]};
  assert.deepEqual(compare(before, end), {resources});
});

test('a claim alone is silent, a new tile on claimed land counts, and greenery is tile zero', () => {
  const claim = {...land, color: 'red'};
  assert.deepEqual(compare(before, board(after, claim)), {resources});
  assert.deepEqual(compare(board(before, claim, other), board(after, city, greenery)), {
    resources, placements: [cityLink, {id: '15', event: '1:7:15'}],
  });
  assert.deepEqual(compare(before, board({...after, thisPlayer: owner, players: before.players}, greenery)),
    {resources: {}, placements: [{id: '15', event: '1:7:15'}]});
});

test('placements need a unique empty space and an event absent from the previous board', () => {
  const end = board(after, city);
  assert.deepEqual(compare(before, end), {resources, placements: [cityLink]});
  for (const spaces of [[], [land, land], [{...land, color: 'blue'}], [{...land, tileType: 0}], [{...land, tileType: 2}],
    [land, {...other, placement: city.placement}], [{...land, placement: city.placement}]]) {
    assert.deepEqual(compare(board(before, ...spaces), end), {resources}, JSON.stringify(spaces));
  }
  assert.deepEqual(compare(before, board(after, city, land)), {resources});
  assert.deepEqual(compare(before, board(after, city, {...other, placement: city.placement})), {resources});
  const colony = {id: 'c03', spaceType: 'colony', bonus: []};
  const placed = {...city, ...colony, placement: {...city.placement, event: '1:8:c03'}};
  assert.deepEqual(compare(board(before, colony), board(after, placed)), {resources});
});

test('missing boards and malformed records cannot invent a placement or erase a valid payment', () => {
  for (const spaces of [undefined, {}, [null], [null, city], [false, city]]) {
    const game = {...before.game, spaces} as PlayerView['game'];
    assert.deepEqual(compare({...before, game}, board(after, city)), {resources});
    assert.deepEqual(compare(before, {...after, game}), {resources});
  }
  for (const id of [' ', '14:1']) {
    const placed = {...city, id, placement: {...city.placement, event: '1:8:' + id}};
    assert.deepEqual(compare(board(before, {...land, id}), board(after, placed)), {resources});
  }
});

test('stale, malformed or conflicting placements leave independent evidence intact', () => {
  const end = {...after, cardsInHand: [algae]};
  const expected = {resources, hand: ['Algae'], placements: [{id: '15', event: '1:7:15'}]};
  const record = city.placement;
  for (const change of [
    {color: 'blue'}, {color: undefined}, {a9: {}}, {placement: undefined}, {placement: {...record, actor: 'blue'}}, {placement: {...record, actor: undefined}},
    {placement: {...record, tileType: 0}}, {placement: {...record, tileType: undefined}},
    ...[undefined, -1, 1.5, 99, '2'].map(tileType => ({tileType, placement: {...record, tileType}})),
    ...[undefined, 8, '', '1:6:14', '1:9:14', '2:8:14', '1:8:15', '1:8:14:1', '01:8:14', '1:08:14',
      '1:7.5:14', '1:8e0:14', '1:8:14\n'].map(event => ({placement: {...record, event}})),
  ]) {
    assert.deepEqual(compare(before, board(end, {...city, ...change} as Space, greenery)), expected, JSON.stringify(change));
  }
});

test('a neutral ocean requires its own submitted space answer, including nested and staged answers', () => {
  const end = board(after, ocean);
  const pick = {type: 'space', spaceId: water.id};
  const expected = {resources, placements: [oceanLink]};
  const direct = {...before, waitingFor: {...menu, type: 'space', spaces: [water.id]}};
  assert.deepEqual(compare(direct, {...end, marker: '7:2:v2'}, pick), {resources});
  assert.deepEqual(compare({...direct, marker: '7:2:v2'}, end, pick), expected);
  const nested = {type: 'or', index: 0, response: {type: 'and', responses: [{type: 'option'}, pick]}};
  assert.deepEqual(compare(before, end, {type: 'staged', actions: [start, nested]}), expected);
  assert.equal(compare(before, end, {type: 'staged', actions: [start, {type: 'space'}]}), undefined);
  for (const answer of [space, {type: 'option', spaceId: water.id, response: pick, responses: [pick], actions: [pick]},
    {type: 'or', index: 0, response: space, responses: [pick]}, {type: 'and', responses: [space], response: pick}]) {
    assert.deepEqual(compare(before, end, {type: 'staged', actions: [start, answer]}), {resources});
  }
});
