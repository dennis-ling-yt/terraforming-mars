import {strict as assert} from 'node:assert';
import {test} from 'node:test';
import {emptyPayment, type Action, type PlayerView, type Prompt, type PublicPlayer} from '../src/game.ts';
import {moveFeedback} from '../src/moveFeedback.ts';

const owner: PublicPlayer = {
  name: 'sol', color: 'red', isActive: true, actionsTakenThisRound: 0, cardsInHandNbr: 0,
  cardCost: 3, steelValue: 2, titaniumValue: 3, tableau: [], tags: {}, terraformRating: 20,
  megacredits: 33, steel: 8, titanium: 3, plants: 3, energy: 0, heat: 3,
  megacreditProduction: -2, steelProduction: 1, titaniumProduction: 0,
  plantProduction: 3, energyProduction: 0, heatProduction: 2,
  victoryPointsBreakdown: {total: 20, terraformRating: 20, milestones: 0, awards: 0, greenery: 0, city: 0, victoryPoints: 0},
};
const rival = {...owner, name: 'luna', color: 'blue', isActive: false};
const payment = {type: 'payment', amount: 8, title: 'Pay for power', buttonLabel: 'Pay'};
const option = {type: 'option', title: 'Pass', buttonLabel: 'Pass'};
const menu = {type: 'or', title: 'Take your next action', buttonLabel: 'Choose', options: [option]};
const submitted = {requestId: 'first', action: {type: 'payment', payment: {...emptyPayment(), megacredits: 8}}};
const expected = {resources: {megacredits: {stock: -5}}};

function view(marker: string, requestId: string, waitingFor: Prompt, thisPlayer: PublicPlayer): PlayerView {
  return {
    marker, requestId, waitingFor, color: thisPlayer.color, thisPlayer, players: [thisPlayer, rival],
    game: {generation: 1, phase: 'action', spaces: []}, cardsInHand: [], preludeCardsInHand: [],
    dealtCorporationCards: [], dealtPreludeCards: [], dealtProjectCards: [], draftedCards: [], pickedCorporationCard: [],
  } as unknown as PlayerView;
}
const before = view('6:2:v2', 'first', payment, owner);
const after = view('7:2:v2', 'next', menu, {...owner, megacredits: 28});

test('one command reports the net loss after an 8 M€ payment and 3 M€ rebate', () => {
  const original = structuredClone({before, after, submitted});
  assert.deepEqual(moveFeedback(before, after, 'sol', submitted), expected);
  assert.deepEqual({before, after, submitted}, original);
});

test('nested choices count once, including a handoff with no pending request', () => {
  const prompt = {...menu, options: [{...option, type: 'and', options: [payment, option]}]};
  const action = {type: 'or', index: 0, response: {type: 'and', responses: [submitted.action, {type: 'option'}]}};
  const start = {...before, waitingFor: prompt};
  const end = {...after, waitingFor: undefined, requestId: undefined, players: [rival, after.thisPlayer]};
  assert.deepEqual(moveFeedback(start, end, 'sol', {...submitted, action}), expected);
  assert.equal(moveFeedback(start, {...end, marker: '8:2:v2'}, 'sol', {...submitted, action}), undefined);
});

test('staged confirmations require exactly one revision for each of 1 to 16 commands', () => {
  const start = {...before, waitingFor: {...menu, options: [{...option, type: 'card', cards: [{name: 'City'}]}]}};
  const city = {type: 'or', index: 0, response: {type: 'card', cards: ['City']}};
  const space = {type: 'space', spaceId: '14'};
  function staged(actions: unknown, revision: number) {
    const action = {type: 'staged', actions};
    return moveFeedback(start, {...after, marker: revision + ':2:v2'}, 'sol', {...submitted, action});
  }
  assert.deepEqual(staged([city], 7), expected);
  assert.deepEqual(staged([city, space], 8), expected);
  assert.deepEqual(staged([city, ...Array(15).fill(space)], 22), expected);
  assert.equal(staged([city, space], 7), undefined);
  assert.equal(staged([city, space], 9), undefined);
  assert.equal(staged([city, ...Array(16).fill(space)], 23), undefined);
  for (const actions of [undefined, {}, [], 'a', [null], [city, null], [city, undefined], [city, {}], [city, []],
    [city, {type: ''}], [city, {type: 'unknown'}], [city, {type: 'staged', actions: [space]}],
    [city, {type: 'card', cards: 'City'}], [{type: 'or', index: 0}], [city, {type: 'and', responses: [null]}]]) {
    assert.equal(staged(actions, Array.isArray(actions) && actions.length === 2 ? 8 : 7), undefined, JSON.stringify(actions));
  }
});

test('old, unchanged and mixed replies are silent even without a computer status', () => {
  for (const marker of ['5:2:v2', '6:2:v2', '8:2:v2', '10:2:v2']) {
    assert.equal(moveFeedback(before, {...after, marker}, 'sol', submitted), undefined, marker);
  }
});

test('both hosted markers must be canonical, safe and free of computer play', () => {
  for (const [side, revision] of [['before', 6], ['after', 7]] as const) {
    function check(change: Partial<PlayerView>) {
      const start = side === 'before' ? {...before, ...change} : before;
      const end = side === 'after' ? {...after, ...change} : after;
      assert.equal(moveFeedback(start, end, 'sol', submitted), undefined, side + ' ' + JSON.stringify(change));
    }
    check({marker: undefined});
    check({marker: 7 as unknown as string});
    for (const value of ['', '0' + revision, '+' + revision, '-' + revision, revision + '.0',
      ' ' + revision, revision + 'e0', '9007199254740992']) check({marker: value + ':2:v2'});
    for (const suffix of ['', ':2', ':2:v1', ':2:v2:', ':2:v2\n', ':2:paused:v2', ':2:playing:v2',
      ':0:v2', ':3:v2', ':02:v2', ':2.0:v2', ':2:v2:v2']) check({marker: revision + suffix});
    for (const computerStatus of ['playing', 'paused', 'unknown']) check({computerStatus} as Partial<PlayerView>);
  }
  assert.deepEqual(moveFeedback({...before, marker: '0:1:v2'}, {...after, marker: '1:2:v2'}, 'sol', submitted), expected);
  const last = {...before, marker: '9007199254740991:2:v2'};
  assert.equal(moveFeedback(last, {...after, marker: '9007199254740992:2:v2'}, 'sol', submitted), undefined);
});

test('only the same action or Prelude generation qualifies, including the last Prelude', () => {
  function phase(v: PlayerView, phase: string) {
    return {...v, game: {...v.game, phase}, marker: phase === 'action' ? v.marker : v.marker?.slice(0, -3)};
  }
  const start = phase(before, 'preludes');
  const end = phase(after, 'preludes');
  assert.deepEqual(moveFeedback(start, end, 'sol', submitted), expected);
  assert.deepEqual(moveFeedback(start, after, 'sol', submitted), expected);
  assert.equal(moveFeedback(before, end, 'sol', submitted), undefined);
  assert.equal(moveFeedback({...start, marker: before.marker}, end, 'sol', submitted), undefined);
  assert.equal(moveFeedback(start, {...end, marker: after.marker}, 'sol', submitted), undefined);
  for (const name of ['initial_drafting', 'drafting', 'research', 'production', 'end', 'unknown']) {
    assert.equal(moveFeedback(phase(before, name), after, 'sol', submitted), undefined, name);
    assert.equal(moveFeedback(before, phase(after, name), 'sol', submitted), undefined, name);
  }
  assert.equal(moveFeedback(before, {...after, game: {...after.game, generation: 2}}, 'sol', submitted), undefined);
  for (const generation of [0, -1, 1.5, NaN, Number.MAX_SAFE_INTEGER + 1]) {
    const game = {...before.game, generation};
    assert.equal(moveFeedback({...before, game}, {...after, game}, 'sol', submitted), undefined);
  }
});

test('the submitted request must match the pending prompt and change or disappear on success', () => {
  for (const requestId of [undefined, '', ' ', 'another']) {
    assert.equal(moveFeedback(before, after, 'sol', {...submitted, requestId}), undefined);
    assert.equal(moveFeedback({...before, requestId}, after, 'sol', submitted), undefined);
  }
  for (const requestId of [undefined, '', ' ', 'first']) {
    assert.equal(moveFeedback(before, {...after, requestId}, 'sol', submitted), undefined);
  }
  for (const waitingFor of [undefined, null, {}, {...payment, type: ''}, {...payment, type: 'initialCards'}, {...payment, type: 'unknown'}]) {
    const change = {waitingFor} as Partial<PlayerView>;
    assert.equal(moveFeedback({...before, ...change}, after, 'sol', submitted), undefined);
    assert.equal(moveFeedback(before, {...after, ...change}, 'sol', submitted), undefined);
  }
  for (const action of [null, {}, {type: 'option'}, {type: 'staged', actions: [{type: 'option'}]}]) {
    assert.equal(moveFeedback(before, after, 'sol', {...submitted, action: action as Action}), undefined);
  }
});

test('both views need a unique seat matching the exact account and color', () => {
  for (const name of ['', 'Sol', 'luna', ' sol ']) assert.equal(moveFeedback(before, after, name, submitted), undefined);
  for (const v of [before, after]) {
    const me = v.thisPlayer;
    const changed = {...me, color: 'green'};
    for (const change of [
      {game: undefined}, {thisPlayer: undefined}, {players: undefined}, {players: {}}, {players: [null, me]},
      {color: 'blue'}, {thisPlayer: changed}, {color: 'green', thisPlayer: changed, players: [changed, rival]},
      {players: [rival, changed]}, {players: [me, me]}, {players: [me, {...rival, color: me.color}]},
      {players: [me, {...rival, name: me.name}]}, {players: [me, {...rival, name: ' Sol '}]},
      {thisPlayer: {...me, name: 'Sol'}, players: [{...me, name: 'Sol'}, rival]},
    ]) {
      const invalid = {...v, ...change} as PlayerView;
      assert.equal(moveFeedback(v === before ? invalid : before, v === after ? invalid : after, 'sol', submitted),
        undefined, v.marker + ' ' + JSON.stringify(change));
    }
  }
  const blank = {...owner, color: ' '};
  const seat = {color: ' ', players: [blank, rival]};
  assert.equal(moveFeedback({...before, ...seat, thisPlayer: blank},
    {...after, ...seat, thisPlayer: {...blank, megacredits: 28}}, 'sol', submitted), undefined);
});

test('stock and production change independently across all six resources and through zero', () => {
  const player = {...owner, megacredits: 8, steel: 10, titanium: 0, plants: 7, energy: 5, heat: 2,
    megacreditProduction: 1, steelProduction: 0, titaniumProduction: 2, plantProduction: 7,
    energyProduction: 1, heatProduction: 0};
  assert.deepEqual(moveFeedback(before, view('7:2:v2', 'next', menu, player), 'sol', submitted), {resources: {
    megacredits: {stock: -25, production: 3}, steel: {stock: 2, production: -1},
    titanium: {stock: -3, production: 2}, plants: {stock: 4, production: 4},
    energy: {stock: 5, production: 1}, heat: {stock: -1, production: -2},
  }});
});

test('invalid or missing fields do not mask another valid change', () => {
  for (const invalid of [undefined, null, '3', false, NaN, Infinity, 1.5, Number.MAX_SAFE_INTEGER + 1]) {
    const a = {...owner, steel: invalid, plantProduction: invalid} as PublicPlayer;
    const b = {...owner, megacreditProduction: -4, heatProduction: invalid, titanium: invalid} as PublicPlayer;
    assert.deepEqual(moveFeedback(view('6:2:v2', 'first', payment, a), view('7:2:v2', 'next', menu, b), 'sol', submitted),
      {resources: {megacredits: {production: -2}}});
  }
});

test('stock starts at zero and only M€ production can fall as low as -5', () => {
  const a = {...owner, steel: -1, plantProduction: -1};
  const b = {...owner, titanium: -1, heatProduction: -1, megacreditProduction: -5};
  const start = view('6:2:v2', 'first', payment, a);
  assert.deepEqual(moveFeedback(start, view('7:2:v2', 'next', menu, b), 'sol', submitted),
    {resources: {megacredits: {production: -3}}});
  assert.equal(moveFeedback(start, view('7:2:v2', 'next', menu, {...b, megacreditProduction: -6}), 'sol', submitted), undefined);
});

test('unchanged balances, TR, VP, metal rates and other seats produce no result', () => {
  const other = {...rival, heat: 10, heatProduction: 6};
  const player = {...owner, terraformRating: 21, steelValue: 3, titaniumValue: 4,
    victoryPointsBreakdown: {...owner.victoryPointsBreakdown, total: 22}};
  assert.equal(moveFeedback(before, {...after, thisPlayer: player, players: [other, player]}, 'sol', submitted), undefined);
});
