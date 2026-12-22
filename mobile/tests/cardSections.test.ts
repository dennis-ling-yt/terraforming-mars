import {test} from 'node:test';
import assert from 'node:assert/strict';
import {cardShortcut, orderCards} from '../src/cardGuide.ts';
import type {PlayerView} from '../src/game.ts';

function position(): PlayerView {
  const cards = [{name: 'Mine'}, {name: 'AI Central', isDisabled: true}];
  const tableau = [{name: 'Space Elevator'}, {name: 'Development Center'}];
  return {
    cardsInHand: cards,
    thisPlayer: {tableau, actionsThisGeneration: ['Development Center']},
    waitingFor: {type: 'or', title: 'Take your next action', options: [
      {type: 'card', title: 'Sell patents', cards},
      {type: 'card', title: 'Perform an action from a played card', selectBlueCardAction: true, cards: [tableau[0]]},
      {type: 'projectCard', title: 'Play project card', cards},
    ]},
  } as PlayerView;
}

test('card details prepare a draft at the server option index and preserve unrelated drafts', () => {
  const view = position();
  const draft = {children: {0: {cards: ['AI Central']}}};
  assert.deepEqual(cardShortcut(view, 'hand', 'Mine', draft), {
    label: 'Play card', draft: {index: 2, children: {0: {cards: ['AI Central']}, 2: {cards: ['Mine']}}},
  });
  assert.deepEqual(cardShortcut(view, 'played', 'Space Elevator', {}), {
    label: 'Use action', draft: {index: 1, children: {1: {cards: ['Space Elevator']}}},
  });
  assert.deepEqual(draft, {children: {0: {cards: ['AI Central']}}});
});

test('shortcuts respect the live prompt, membership, disabled cards and actions already used', () => {
  const v = position();
  assert.equal(cardShortcut(v, 'hand', 'AI Central', {}), undefined);
  assert.equal(cardShortcut(v, 'played', 'Development Center', {}), undefined);
  assert.equal(cardShortcut(v, 'hand', 'Space Elevator', {}), undefined);
  v.waitingFor!.options![1].cards![0].isDisabled = true;
  assert.equal(cardShortcut(v, 'played', 'Space Elevator', {}), undefined);
  v.waitingFor!.title = 'Choose a project';
  assert.equal(cardShortcut(v, 'hand', 'Mine', {}), undefined);
  v.waitingFor = undefined;
  assert.equal(cardShortcut(v, 'hand', 'Mine', {}), undefined);
});

test('an unfinished payment resumes without replacing it, including after Change', () => {
  const v = position();
  const children = {2: {cards: ['Mine'], counts: {steel: 1}}};
  const draft = {index: 2, children};
  assert.equal(cardShortcut(v, 'played', 'Space Elevator', draft)?.draft, draft);
  assert.equal(cardShortcut(v, 'hand', 'Mine', draft)?.draft, draft);
  assert.deepEqual(cardShortcut(v, 'hand', 'Mine', {children}), {label: 'Resume turn', draft});
  assert.equal(cardShortcut(v, 'hand', 'Mine', {index: 2, children: {2: {cards: []}}})?.label, 'Play card');
});

test('the default and reset preserve play order, including ties in optional sorts', () => {
  const rows = ['Z', 'B', 'C', 'A'].map((name, i) => ({card: {name}, cost: [10, 7, 10, 2][i], ready: i % 2 === 1}));
  const names = (list: typeof rows) => list.map(item => item.card.name).join('');
  assert.equal(names(orderCards(rows, 'original')), 'ZBCA');
  assert.equal(names(orderCards(rows, 'ready')), 'BAZC');
  assert.equal(names(orderCards(rows, 'cost')), 'ABZC');
  assert.equal(names(orderCards(rows, 'name')), 'ABCZ');
  assert.equal(names(orderCards(rows, 'original')), 'ZBCA');
  assert.equal(names(rows), 'ZBCA');
});
