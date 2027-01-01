import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createElement as h, useState} from 'react';
import type {PlayerView, Prompt} from '../src/game.ts';
import type {Route} from '../src/moveFlow.ts';
import {draw, native} from './draw.ts';

const {CardList} = await import('../src/CardList.tsx');
const {RankPack} = await import('../src/RankPack.tsx');

const hand = [{name: 'Mine'}, {name: 'Space Elevator'}];
const board = [{name: 'Fish'}];
const player = {name: 'sol', color: 'blue', tableau: board, tags: {}};
const view = {
  cardsInHand: hand, color: player.color, thisPlayer: player, players: [player],
  waitingFor: {type: 'or', title: 'Take your next action', options: [
    {type: 'card', selectBlueCardAction: true, cards: board},
    {type: 'projectCard', title: 'Play project card', cards: hand},
  ]},
} as PlayerView;

test('reader shortcuts describe the review step and preserve a saved payment on resume', async t => {
  const routes: Route[] = [];
  const onChoose = (route: Route) => routes.push(route);
  const {id, tap, render, text} = await draw(t, h(CardList, {mode: 'hand', view, cards: hand, draft: {}, onChoose}));
  await tap('details.Mine');
  assert.equal(text(id('card.start')), 'Review payment');
  assert.equal(routes.length, 0);
  await tap('card.start');
  assert.deepEqual(routes[0].draft, {index: 1, children: {1: {cards: ['Mine']}}});
  const draft = {index: 1, children: {1: {cards: ['Mine'], counts: {steel: 1}}}};
  await render(h(CardList, {mode: 'hand', view, cards: hand, draft, onChoose}));
  await tap('details.Mine');
  assert.equal(text(id('card.start')), 'Resume Mine');
  await tap('card.start');
  assert.equal(routes[1].draft, draft);
  await tap('details.Space Elevator');
  assert.equal(text(id('card.start')), 'Review replacement');
  await tap('card.start');
  assert.equal(routes[2].conflict, 'Mine');
  assert.deepEqual(routes[2].draft.children?.[1], {cards: ['Space Elevator']});
  assert.deepEqual(draft.children[1], {cards: ['Mine'], counts: {steel: 1}});
  await render(h(CardList, {mode: 'played', view, cards: board, draft: {}, onChoose}));
  await tap('details.Fish');
  assert.equal(text(id('card.start')), 'Review action');
  await tap('card.start');
  assert.deepEqual(routes[3].draft, {index: 0, children: {0: {cards: ['Fish']}}});
});

test('restored ranking keeps progress outside the scroll and distinguishes unrank, undo and swap', async t => {
  const prompt: Prompt = {type: 'rankPack', title: 'Rank', buttonLabel: 'Lock pack',
    index: 1, total: 3, cards: hand};
  const onScroll = t.mock.fn();
  function Restored() {
    const [order, change] = useState(['Mine']);
    return h(RankPack, {prompt, order, change, busy: false, active: true, clearance: 0,
      refresh: {onScroll, scrollsToTop: true}, submit: () => assert.fail('Editing submitted a pack')});
  }
  const {id, text, tap} = await draw(t, h(Restored));
  const progress = id('ranking.progress');
  const scroll = id('ranking.scroll');
  assert.equal(scroll.contains(progress), false);
  Reflect.get(native(scroll), 'onScroll')({nativeEvent: {contentOffset: {y: 0}}});
  assert.equal(onScroll.mock.callCount(), 1);
  assert.match(text(progress), /Pack 2 of 3.*1 of 2 ranked/);
  const undo = () => text(id('ranking.undo'));
  assert.equal(undo(), 'Unrank last');
  await tap('ranking.undo');
  assert.match(text(progress), /0 of 2 ranked/);
  await tap('rank.Mine');
  await tap('rank.Space Elevator');
  assert.equal(undo(), 'Undo');
  await tap('rank.Mine');
  assert.equal(undo(), 'Cancel swap');
  await tap('ranking.undo');
  assert.equal(undo(), 'Undo');
  assert.match(text(progress), /2 of 2 ranked/);
  await tap('ranking.undo');
  assert.match(text(progress), /1 of 2 ranked/);
});
