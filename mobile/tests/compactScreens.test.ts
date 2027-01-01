import assert from 'node:assert/strict';
import {test} from 'node:test';
import {setImmediate as settle} from 'node:timers/promises';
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
  const rule = native(area.firstElementChild!).style;
  assert.equal(rule.width, width - 2 * (faceLayout.edge + native(area).style.marginHorizontal));
  assert.equal(rule.paddingRight, layout.tap);
  assert.ok(rule.width - rule.paddingRight >= 60);
  assert.equal(native(id('details.ThorGate')).style.width, layout.tap);
});

test('a delayed read gives Retry and global values a complete first page before generation', async t => {
  const {id, get} = await draw(t, h(GameHeader, {view, player: view.thisPlayer, title: 'Game', busy: false, onBack() {}, retry() {}}));
  const first = id('game.globals').parentElement!;
  assert.ok(!first.contains(id('game.phase')));
  assert.ok(native(first).style.minWidth >= 260);
  assert.match(first.textContent!, /Updates delayed/);
  const retry = get('[aria-label="Updates delayed. Retry"]');
  await act(() => {
    measure(retry, 124, 44);
    for (const key of ['phase', 'temperature', 'oxygen', 'oceans']) measure(id('game.' + key), 45, 24);
    measure(id('game.globals'), 156, 30);
  });
  assert.equal(native(retry).style.marginRight + 124, native(first).style.minWidth);
  await act(() => measure(id('game.globals'), 119, 30));
  assert.equal(native(retry).style.marginRight, 0);
});

test('a full second page snaps even when the gap after Retry lies between pages', async t => {
  const {id, get} = await draw(t, h(GameHeader, {view, player: view.thisPlayer, title: 'Game', busy: false, onBack() {}, retry() {}}));
  const row = id('game.stats');
  const retry = get('[aria-label="Updates delayed. Retry"]');
  const globals = id('game.globals');
  await act(() => {
    measure(retry, 142, 44);
    measure(id('game.phase'), 25, 18);
    for (const key of ['temperature', 'oxygen', 'oceans']) measure(id('game.' + key), 76, 18);
    measure(globals, 238, 18);
  });
  const page = native(globals.parentElement!).style.minWidth;
  const gap = native(globals).style.gap;
  const total = 142 + native(retry).style.marginRight + gap + 238 + gap + 25;
  assert.equal(page, 269);
  await act(() => Reflect.get(native(row), 'onContentSizeChange')(total, 44));
  assert.deepEqual(Reflect.get(native(row), 'snapToOffsets'), [0, total - page]);
});

test('Retry stays first and shares a page only with the entire measured group', async t => {
  screen.width = 440;
  let attempts = 0;
  const header = (updating: boolean) => h(GameHeader, {view, player: view.thisPlayer, title: 'Game', busy: updating,
    updating, onBack() {}, retry() { attempts++; }});
  const {id, get, main, render, tap, text} = await draw(t, header(false));
  const retry = get('[aria-label="Updates delayed. Retry"]');
  const row = id('game.stats');
  const first = id('game.globals').parentElement!;
  assert.equal(first.firstElementChild, retry);
  assert.equal(text(id('game.globals')), '-30°/8°0%/14%0/9');
  await act(() => {
    measure(row.parentElement!, 225, 44);
    measure(retry, 124, 44);
    measure(id('game.globals'), 174, 24);
    ['phase', 'temperature', 'oxygen', 'oceans'].forEach((key, i) => measure(id('game.' + key), [32, 61, 64, 41][i], 24));
  });
  assert.equal(native(first).style.minWidth, 203);
  assert.equal(native(retry).style.marginRight, 203 - 124);
  const positions: number[] = [];
  Object.assign(row, {getInnerViewRef: () => row, scrollTo: ({x}: {x: number}) => positions.push(x)});
  Object.assign(retry, {measureLayout: (_: Element, done: (x: number, y: number, w: number) => void) => done(0, 0, 124)});
  await act(() => Reflect.get(native(retry), 'onFocus')({currentTarget: retry}));
  assert.equal(positions.at(-1), 0);
  await act(() => measure(row.parentElement!, 324, 44));
  assert.equal(native(first).style.minWidth, 302);
  assert.equal(native(retry).style.marginRight, 0);
  assert.ok(id('game.overflow'));
  await act(() => measure(row.parentElement!, 338, 44));
  assert.ok(!id('game.overflow'));
  await tap(retry);
  assert.equal(attempts, 1);
  await render(header(true));
  assert.equal(main.querySelectorAll('[aria-label="Updating game"]').length, 1);
  await tap(retry);
  assert.equal(attempts, 1);
});

test('an unfiltered board puts tools beside the totals without repeating the board count', async t => {
  const {id, text} = await draw(t, h(CardList, {mode: 'played', draft: {}, view, cards: view.thisPlayer.tableau}));
  assert.doesNotMatch(text(), /1 of 1 board cards|Your tags/);
  assert.ok(id('filters.search').closest('[data-id="filters.tagRow"]')?.querySelector('[data-art="tag-building"]'));
});

test('a city link centers the symbol beside the word and keeps the full tap area', async t => {
  const {get} = await draw(t, h(ActivityLine, {entry: {text: 'Placed a city', timestamp: 1, private: false}, placement: {tile: 2, open() {}}}));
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
    for (const key of ['phase', 'temperature', 'oxygen', 'oceans']) measure(id('game.' + key), 45, 24);
  });
  assert.equal(id('seat.red').textContent, 'You20 TR');
  assert.ok(!native(id('game.globals').parentElement!).style.minWidth);
});

test('board search replaces the tools and updates a persistent result count', async t => {
  const {id, tap} = await draw(t, h(CardList, {mode: 'played', draft: {}, view, cards: view.thisPlayer.tableau}));
  const count = id('filters.count');
  assert.ok(count);
  assert.ok(id('filters.tagRow'));
  await tap('filters.search');
  assert.equal(id('filters.count'), count);
  assert.ok(!id('filters.ready'));
  const query = id('filters.query');
  assert.ok(query.parentElement === id('filters.done').parentElement);
  assert.ok(query.parentElement!.parentElement!.nextElementSibling === count);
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

  // The list gets its new height just after the keyboard reports itself.
  const show = (height: number) => act(async () => {
    shown?.();
    viewport = height;
    await settle();
  });
  let focused = true;
  Object.assign(id('filters.query'), {
    isFocused: () => focused,
    blur: () => {focused = false;},
    measureLayout: (node: unknown, done: (...values: number[]) => void) => {
      assert.equal(node, content);
      done(0, 220, 230, 44);
    },
  });
  await show(viewport);
  assert.ok(positions[0] >= 216 && positions[0] <= 220);
  await show(80);
  assert.equal(focused, true);
  assert.equal(positions.pop(), 219);
  await show(104);
  assert.equal(focused, false);
  await show(viewport);
  assert.equal(positions.length, 1);
  await tap('filters.done');
  assert.equal(shown, undefined);
});

test('compact Turn keeps labels and opens sorting beside a persistent search', async t => {
  screen.width = 320;
  const cards = [{name: 'Mine'}, {name: 'AI Central'}];
  const prompt = {type: 'projectCard', title: 'Play project card', buttonLabel: 'Play', cards};
  const owner = {...view.thisPlayer, isActive: true};
  const table = {...view, thisPlayer: owner, players: [owner], requestId: 'projects', cardsInHand: cards, waitingFor: {
    type: 'or', title: 'Take your first action', buttonLabel: 'Take action', options: [prompt],
  }};
  const {tap, id, text} = await draw(t, h(CardList, {mode: 'picker', view: table, prompt, cards, pinned: true,
    selected: [], warnings: () => null, onChange() { assert.fail('Unexpected selection'); }}));
  assert.ok(id('filters.tagRow') && !id('filters.tagLabel'));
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
