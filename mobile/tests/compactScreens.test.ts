import assert from 'node:assert/strict';
import {test} from 'node:test';
import {act, createElement as h} from 'react';
import {draw, measure, native, screen} from './draw.ts';
import type {PlayerView} from '../src/game.ts';
import {cardGrid} from '../src/presentation.ts';
import {faceLayout, layout} from '../src/design.ts';

const {CardRow} = await import('../src/CardRow.tsx');
const {CardList} = await import('../src/CardList.tsx');
const {GameHeader} = await import('../src/GameHeader.tsx');
const {default: ActivityLine} = await import('../src/ActivityLine.tsx');

const player = {color: 'red', name: 'Sol', tableau: [{name: 'Mine'}], tags: {building: 1}, terraformRating: 20};
const view = {color: player.color, thisPlayer: player, players: [player],
  game: {phase: 'action', gameOptions: {}, generation: 1, temperature: -30, oxygenLevel: 0, oceans: 0}} as unknown as PlayerView;

test('selection divider spans the face while the lens keeps its independent target', async t => {
  const {width} = cardGrid(375, 1);
  const {id} = await draw(t, h(CardRow, {width, card: {name: 'ThorGate'}, selected: true, onPress() {}}));
  const area = id('card.picker');
  const lens = id('details.ThorGate');
  assert.equal(area.parentElement, lens);
  assert.equal(native(area).style.borderTopWidth, 1);
  assert.equal(native(area).style.height, 28);
  assert.equal(native(lens).style.width, '100%');
  assert.equal(native(lens).style.height, 28);
  assert.equal(native(lens.parentElement!).style.paddingHorizontal, faceLayout.edge);
  assert.ok(width - 2 * faceLayout.edge >= layout.tap);
  assert.equal(Reflect.get(native(lens), 'hitSlop'), undefined);
  assert.ok(!id('select.ThorGate').contains(area));
});

test('a delayed read gives Retry and global values a complete first page before the scores', async t => {
  const {id, get} = await draw(t, h(GameHeader, {view, player: view.thisPlayer, title: 'Game', busy: false, onBack() {}, retry() {}}));
  const first = id('game.globals').parentElement!;
  assert.ok(!first.contains(id('game.phase')));
  assert.ok(native(first).style.minWidth >= 260);
  assert.match(first.textContent!, /Updates delayed/);
  const retry = get('[aria-label="Updates delayed. Retry"]');
  await act(() => {
    measure(retry, 124, 44);
    for (const key of ['phase', 'tr', 'temperature', 'oxygen', 'oceans']) measure(id('game.' + key), 45, 24);
    measure(id('game.globals'), 156, 30);
  });
  assert.equal(native(retry).style.marginRight + 124, native(first).style.minWidth);
  await act(() => measure(id('game.globals'), 119, 30));
  assert.equal(native(retry).style.marginRight, 0);
});

test('an unfiltered board puts tools beside the totals without repeating the board count', async t => {
  const {id, text} = await draw(t, h(CardList, {mode: 'played', draft: {}, view, cards: view.thisPlayer.tableau}));
  assert.doesNotMatch(text(), /1 of 1 board cards|Your tags/);
  assert.ok(id('filters.search').closest('[data-id="board.tags"]')?.querySelector('[data-art="tag-building"]'));
});

test('a city link centers the symbol beside the word and keeps the full tap area', async t => {
  const {get} = await draw(t, h(ActivityLine, {entry: {text: 'Placed a city', timestamp: 1, private: false}, visible: true, placement: {tile: 2, open() {}}}));
  const button = get('[aria-label="Show city on Mars"]');
  assert.equal(native(button).style.minHeight, layout.tap);
  assert.equal(native(button).style.flexDirection, 'row');
  assert.equal(button.querySelector('[data-art="city"]')?.parentElement, button);
});

test('a wide delayed header keeps the generation and rating on screen', async t => {
  screen.width = 620;
  const {id, get} = await draw(t, h(GameHeader, {view, player: view.thisPlayer, title: 'Game', busy: false, onBack() {}, retry() {}}));
  await act(() => {
    measure(get('[aria-label="Updates delayed. Retry"]'), 124, 44);
    measure(id('game.globals'), 156, 30);
    for (const key of ['phase', 'tr', 'temperature', 'oxygen', 'oceans']) measure(id('game.' + key), 45, 24);
  });
  assert.ok(!native(id('game.globals').parentElement!).style.minWidth);
});

test('board search stays below its trigger and updates a persistent result count', async t => {
  const {id, tap} = await draw(t, h(CardList, {mode: 'played', draft: {}, view, cards: view.thisPlayer.tableau}));
  const count = id('filters.count');
  assert.ok(count);
  const tools = id('board.tags');
  await tap('filters.search');
  assert.equal(id('filters.count'), count);
  assert.ok(tools.contains(id('filters.done')));
  const query = id('filters.query');
  assert.ok(!tools.contains(query));
  assert.ok(query.parentElement!.nextElementSibling === count);
  const position = native(count).style.position;
  const input = native(query) as ReturnType<typeof native> & {onChangeText: (value: string) => void};
  await act(() => input.onChangeText('x'));
  assert.equal(native(count).style.position, position);
  assert.match(count.textContent!, /0 of 1/);
});

test('large Ready totals keep their digit slots as board search narrows', async t => {
  screen.fontScale = 2;
  const {CardFilters} = await import('../src/CardFilters.tsx');
  const {cardInfo} = await import('../src/cards.ts');
  const {defaults, filterCards} = await import('../src/filterCards.ts');
  const cards = Array.from({length: 10}, (_, i) => {
    const name = i ? 'Birds' : 'Fish';
    return {card: {name}, ready: true, info: cardInfo(name)};
  });
  const toolbar = (query: string) => {
    const filters = {...defaults, query};
    return h(CardFilters, {mode: 'played', filters, change() {}, choices: [], eligible: true, actions: true,
      result: filterCards(cards, filters, true), total: cards.length});
  };
  const {id, render} = await draw(t, toolbar(''));
  const ready = id('filters.ready');
  assert.equal(ready.textContent, '10');
  await render(toolbar('fish'));
  assert.equal(ready.textContent!.length, 2);
  assert.equal(ready.getAttribute('aria-label'), 'Ready 1');
});

test('board search clears the floating tabs after the keyboard shortens the view', async t => {
  const {Keyboard} = await import('react-native');
  const prior = Keyboard.addListener;
  t.after(() => {Keyboard.addListener = prior;});
  let shown: (() => void) | undefined;
  Object.assign(Keyboard, {addListener(event: string, callback: () => void) {
    if (event === 'keyboardDidShow') shown = callback;
    return {remove() {shown = undefined;}};
  }});
  const positions: number[] = [];
  const content = {};
  let viewport = 150;
  const scroller = {
    getInnerViewRef: () => content,
    measure: (done: (...values: number[]) => void) => done(0, 0, 343, viewport),
    scrollTo: ({y}: {y: number}) => positions.push(y),
  };
  const scroll = {ref: {current: scroller}, anchor: {offset: 0}, clearance: 76, noticeHeight: 24} as unknown as import('../src/Mosaic.tsx').GridScroll;
  const {id, tap} = await draw(t, h(CardList, {mode: 'played', draft: {}, view, cards: view.thisPlayer.tableau, scroll}));
  await tap('filters.search');
  assert.ok(shown);
  let focused = true;
  Object.assign(id('filters.query'), {
    isFocused: () => focused,
    blur: () => {focused = false;},
    measureLayout: (node: unknown, done: (...values: number[]) => void) => {
      assert.equal(node, content);
      done(0, 220, 230, 44);
    },
  });
  shown();
  assert.ok(positions[0] >= 216 && positions[0] <= 220);
  viewport = 80;
  shown();
  assert.equal(focused, true);
  assert.equal(positions.pop(), 220);
  viewport = 104;
  shown();
  assert.equal(focused, false);
  shown();
  assert.equal(positions.length, 1);
  await tap('filters.done');
  assert.equal(shown, undefined);
});

test('compact Turn keeps labels and opens sorting beside a persistent search', async t => {
  screen.width = 320;
  const cards = [{name: 'Mine'}, {name: 'AI Central'}];
  const prompt = {type: 'projectCard', title: 'Play project card', buttonLabel: 'Play', cards};
  const table = {...view, cardsInHand: cards, waitingFor: {
    type: 'or', title: 'Take your first action', buttonLabel: 'Take action', options: [prompt],
  }};
  const {tap, id, text} = await draw(t, h(CardList, {mode: 'picker', view: table, prompt, cards, pinned: true,
    selected: [], warnings: () => null, onChange() { assert.fail('Unexpected selection'); }}));
  assert.equal(text(id('filters.tags')), 'Tags');
  assert.equal(text(id('filters.ready')), 'Playable2');
  assert.match(id('filters.search').getAttribute('aria-label')!, /Search and sort/);
  assert.ok(!id('filters.sort'));
  await tap('filters.search');
  assert.equal(id('filters.sort').parentElement, id('filters.query').parentElement);
  await act(() => Reflect.get(native(id('filters.query')), 'onChangeText')('mine'));
  await tap('filters.sort');
  await tap('filters.order.name');
  assert.equal(text(id('filters.count')), '1 of 2 projects');
  assert.ok(id('select.Mine') && !id('select.AI Central'));
  await tap('filters.remove.query');
  await tap('filters.search');
  assert.match(id('filters.sort').getAttribute('aria-label')!, /Name A to Z/);
  assert.ok(id('select.AI Central').compareDocumentPosition(id('select.Mine')) & window.Node.DOCUMENT_POSITION_FOLLOWING);
});
