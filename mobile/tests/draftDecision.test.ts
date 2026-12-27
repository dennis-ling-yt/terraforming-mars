import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createElement as h} from 'react';
import {draw, native, screen} from './draw.ts';
import {bundledArt} from './bundledArt.ts';
import type {PlayerView, Prompt} from '../src/game.ts';
import {attemptedMove, moveUpdate} from '../src/lobby.ts';
import {decisionKey} from '../src/turnDraft.ts';

const {default: PlaySession} = await import('../src/PlaySession.tsx');
const players = ['red', 'blue', 'green', 'yellow', 'black'].map((color, i) => ({
  name: 'Player ' + (i + 1), color, tags: {}, tableau: [], needsToDraft: true, cardCost: 3,
}));
const cards = [
  {name: 'Birds', calculatedCost: 10}, {name: 'Mine', calculatedCost: 4},
  {name: 'Windmills', calculatedCost: 6}, {name: 'Designed Microorganisms', calculatedCost: 16},
];
const title = {message: 'Select a card to keep and pass the rest to ${0}', data: [{type: 2, value: 'blue'}]};
const prompt = {type: 'card', title, buttonLabel: 'Select', cards, min: 1, max: 1, optional: false};
const view = {
  players, color: 'red', thisPlayer: players[0], requestId: 'first', waitingFor: prompt,
  cardsInHand: [], preludeCardsInHand: [], draftedCards: [], dealtProjectCards: [],
  game: {generation: 2, phase: 'drafting', step: 5, gameOptions: {boardName: 'Tharsis'},
    temperature: -14, oxygenLevel: 0, oceans: 9, spaces: [], passedPlayers: []},
} as unknown as PlayerView;

function offer(changes: Partial<Prompt>) {
  return {...view, waitingFor: {...prompt, ...changes}};
}

const reordered = offer({
  title: {data: [{value: 'blue', type: 2}], message: title.message},
  cards: cards.map(({name, calculatedCost}) => ({calculatedCost, name})),
});
const refreshed = offer({cards: [
  {...cards[0], facts: {owner: 'red'}, increases: [{track: 'oxygen', requested: 1, guaranteed: 0}]},
  ...cards.slice(1),
]});

test('only a drafting card prompt ignores field order and refreshed offer evidence', () => {
  const {type, ...terms} = prompt;
  assert.equal(decisionKey(view), decisionKey({...view, waitingFor: {...terms, type}}));
  assert.equal(decisionKey(view), decisionKey(reordered));
  assert.equal(decisionKey(view), decisionKey(refreshed));
  assert.equal(decisionKey(view), decisionKey({...view, marker: 'later', game: {...view.game, step: 6}}));
  for (const phase of ['research', 'action', undefined]) {
    const game = phase ? {...view.game, phase} : undefined;
    const key = (v: PlayerView) => decisionKey({...v, game} as PlayerView);
    assert.notEqual(key(view), key(reordered));
    assert.notEqual(key(view), key(refreshed));
  }
  assert.notEqual(decisionKey(offer({type: 'projectCard'})),
    decisionKey(offer({type: 'projectCard', cards: refreshed.waitingFor.cards})));
});

test('opening choices still compare every option and price across renewed requests', () => {
  const opening = {...view, waitingFor: {type: 'initialCards', title: 'Opening', buttonLabel: 'Save', options: [prompt]}};
  assert.equal(decisionKey(opening), decisionKey({...opening, requestId: 'renewed'}));
  assert.notEqual(decisionKey(opening), decisionKey({...opening, thisPlayer: {...view.thisPlayer, cardCost: 2}}));
  assert.notEqual(decisionKey(opening), decisionKey({...opening,
    waitingFor: {...opening.waitingFor, options: [reordered.waitingFor]}}));
});

test('draft rounds distinguish committed picks by name and order alone', () => {
  const picks = [{name: 'Fish'}, {name: 'Comet'}];
  const key = decisionKey({...view, draftedCards: picks});
  assert.equal(key, decisionKey({...view, draftedCards: picks.map(card => ({...card, calculatedCost: 8}))}));
  assert.notEqual(key, decisionKey({...view, draftedCards: picks.toReversed()}));
  assert.notEqual(key, decisionKey({...view, draftedCards: [picks[0], {name: 'Research'}]}));
  assert.notEqual(key, decisionKey(view));
});

const nextRequest = {...view, requestId: 'next'};
const nextGeneration = {...view, game: {...view.game, generation: 3}};
const destination = offer({title: {...title, data: [{type: 2, value: 'green'}]}});
const repack = offer({cards: cards.toReversed()});

test('the same request cannot carry a draft across seats, phases, packs or legal terms', () => {
  for (const next of [
    nextRequest, nextGeneration, destination, repack, {...view, color: 'green'},
    {...view, thisPlayer: {...view.thisPlayer, name: 'Another'}}, {...view, game: {...view.game, phase: 'research'}},
    offer({optional: true}), offer({min: 0}), offer({max: 2}), offer({purchaseCost: 3}),
    offer({cards: cards.slice(1)}), offer({cards: [{...cards[0], isDisabled: true}, ...cards.slice(1)]}),
    offer({cards: [{...cards[0], calculatedCost: 9}, ...cards.slice(1)]}),
  ]) assert.notEqual(decisionKey(view), decisionKey(next));
});

test('lobby recovery recognizes an equivalent refresh but distinguishes a new draft request', () => {
  const attempt = attemptedMove(view, 'Draft Birds');
  assert.match(moveUpdate(attempt, reordered), /still pending/);
  assert.match(moveUpdate(attempt, nextRequest), /decision changed/);
});

function play(next: PlayerView) {
  return h(PlaySession, {view: next, service: 'local', account: 'one', table: 'mars', title: 'Test', busy: false,
    save() {}, onBack() {}, onRematch() {}, async onRefresh() {}, onPreview: () => assert.fail(),
    onPreviewFailure: () => assert.fail(), onSubmit: () => assert.fail('A refresh submitted a move')});
}

for (const [width, height, fontScale, changed] of [
  [375, 667, 1, nextRequest], [440, 956, 1, nextGeneration],
  [375, 667, 1.6, destination], [440, 956, 1.6, repack],
] as const) {
  test('a mounted draft survives equivalent refreshes at ' + width + ' pt, scale ' + fontScale, async t => {
    await bundledArt(t);
    Object.assign(screen, {width, height, fontScale});
    const {id, tap, render} = await draw(t, play(view));
    const selected = (checked: boolean) => {
      assert.equal(Reflect.get(native(id('select.Birds')), 'accessibilityState').checked, checked);
      assert.equal(Reflect.get(native(id('turn.submit')), 'disabled'), !checked);
    };
    const scroll = id('turn.scroll');
    await tap('select.Birds');
    selected(true);
    for (const next of [reordered, refreshed]) {
      await render(play(next));
      selected(true);
      assert.ok(id('turn.scroll') === scroll);
    }
    await render(play(changed));
    selected(false);
  });
}
