import assert from 'node:assert/strict';
import {act, createElement as h} from 'react';
import {test} from 'node:test';
import {draw, measure, native, screen} from './draw.ts';
import type {PlayerView} from '../src/game.ts';

const {default: PlaySession} = await import('../src/PlaySession.tsx');
const player = {name: 'Sol', color: 'red', tags: {}, tableau: [], cardCost: 3};
const view = {
  thisPlayer: player, players: [player], color: player.color, requestId: 'pick',
  game: {generation: 2, phase: 'drafting', passedPlayers: [], spaces: [], gameOptions: {}, temperature: -14, oxygenLevel: 4, oceans: 6},
  cardsInHand: [], preludeCardsInHand: [], draftedCards: [], dealtProjectCards: [],
  waitingFor: {type: 'card', title: 'Keep two', buttonLabel: 'Select', min: 1, max: 2,
    cards: ['Birds', 'Fish', 'Mine', 'Windmills'].map(name => ({name}))},
} as unknown as PlayerView;
const recap = {sinceMove: true, entries: [{text: 'First pack only', private: false, timestamp: 1}]};

function page(changes: Partial<PlayerView>, cards?: string[]) {
  return h(PlaySession, {
    view: {...view, ...changes}, service: 'local', table: 'one', account: 'sol', title: 'Game', busy: false,
    initial: cards ? {step: 0, draft: {cards}} : undefined,
    save() {}, onBack() {}, onRematch() {}, async onRefresh() {},
    onPreviewFailure: () => assert.fail(), onPreview: () => assert.fail(), onSubmit: () => assert.fail(),
  });
}

test('a recap stays fixed only for the current decision', async t => {
  const {id, render} = await draw(t, page({recap}));
  assert.ok(id('recap.toggle'));
  await render(page({}));
  assert.ok(id('recap.toggle'));
  await render(page({requestId: 'next'}));
  assert.ok(!id('recap.toggle'));
  await render(page({requestId: 'following', recap}));
  assert.ok(id('recap.toggle'));
});

test('a scrolled previous round returns to the heading only on a different pack', async t => {
  const {id, render} = await draw(t, page({}));
  const list = id('turn.scroll');
  const offsets: number[] = [];
  Object.assign(list, {scrollTo: ({y}: {y: number}) => offsets.push(y)});
  await act(() => Reflect.get(native(list), 'onScroll')({nativeEvent: {contentOffset: {y: 180}}}));
  await render(page({}));
  assert.deepEqual(offsets, []);
  await render(page({requestId: 'next'}));
  assert.deepEqual(offsets, [0]);
});

test('expanding Draft Recap keeps a scrolled pick in place through a refresh', async t => {
  const {id, tap, render} = await draw(t, page({recap}, ['Mine']));
  const list = id('turn.scroll');
  const offsets: number[] = [];
  Object.assign(list, {scrollTo: ({y}: {y: number}) => offsets.push(y)});
  await act(() => Reflect.get(native(list), 'onScroll')({nativeEvent: {contentOffset: {y: 180}}}));
  await tap('recap.toggle');
  await render(page({}));
  assert.equal(id('turn.scroll'), list);
  assert.deepEqual(offsets, []);
  assert.ok(id('recap.all'));
  assert.ok(Reflect.get(native(id('select.Mine')), 'accessibilityState').checked);
});

for (const restore of [true, false]) {
  test(restore ? 'a restored lower pick clears the dock below a long recap' : 'the second draft pick reveals its own inspection button', async t => {
    Object.assign(screen, {width: 375, height: 667, fontScale: 1.35});
    const {id, tap} = await draw(t, page({recap}, restore ? ['Mine'] : undefined));
    if (restore) {
      await tap('recap.toggle');
      assert.ok(id('recap.all'));
    }
    const list = id('turn.scroll');
    const offsets: number[] = [];
    Object.assign(list, {getInnerViewRef: () => list, scrollTo: ({y}: {y: number}) => offsets.push(y)});
    let top = restore ? 422 : 90;
    const measureCard = (_: Element, done: (...values: number[]) => void) => done(0, top, 167, 200);
    t.mock.method(window.HTMLElement.prototype as HTMLElement & {measureLayout: typeof measureCard}, 'measureLayout', measureCard);
    await act(() => measure(list, 375, 401));
    if (!restore) {
      await tap('select.Birds');
      assert.deepEqual(offsets, []);
      top = 305;
      await tap('select.Mine');
    }
    assert.deepEqual(offsets, [top + 200 + 8 - 401]);
  });
}

test('a restored two-card pick reveals the most recent pick even when it comes first on screen', async t => {
  Object.assign(screen, {width: 375, height: 667, fontScale: 1.35});
  const {id} = await draw(t, page({waitingFor: {...view.waitingFor!, min: 2}}, ['Mine', 'Birds']));
  const list = id('turn.scroll');
  const offsets: number[] = [];
  Object.assign(list, {getInnerViewRef: () => list, scrollTo: ({y}: {y: number}) => offsets.push(y)});
  for (const [name, top] of [['Birds', 205], ['Mine', 420]] as const) {
    const marker = id('select.' + name).parentElement!.previousElementSibling;
    if (marker) Object.assign(marker, {measureLayout: (_: Element, done: (...values: number[]) => void) => done(0, top, 167, 200)});
  }
  await act(() => measure(list, 375, 401));
  assert.deepEqual(offsets, [12]);
});

test('a failed motion preference read reveals the pick without animating', async t => {
  const {AccessibilityInfo} = await import('react-native');
  Object.assign(AccessibilityInfo, {isReduceMotionEnabled() {throw Error('Unavailable');}});
  t.after(() => { Reflect.deleteProperty(AccessibilityInfo, 'isReduceMotionEnabled'); });
  const {id} = await draw(t, page({}, ['Mine']));
  const list = id('turn.scroll');
  const moves: unknown[] = [];
  Object.assign(list, {getInnerViewRef: () => list, scrollTo: (move: unknown) => moves.push(move)});
  const measureCard = (_: Element, done: (...values: number[]) => void) => done(0, 250, 167, 200);
  t.mock.method(window.HTMLElement.prototype as HTMLElement & {measureLayout: typeof measureCard}, 'measureLayout', measureCard);
  await act(() => measure(list, 375, 401));
  assert.deepEqual(moves, [{y: 57, animated: false}]);
});

for (const first of ['offer', 'reference']) {
  test('only the offer controls Draft readiness when ' + first + ' measures first', async t => {
    t.mock.timers.enable({apis: ['setTimeout']});
    const draftedCards = ['Comet', 'Acquired Company', 'Sponsors', 'Flooding'].map(name => ({name}));
    const {id} = await draw(t, page({draftedCards}, ['Mine']));
    const offer = id('cards.picker');
    const reference = id('draft.reference');
    assert.ok(reference);
    const finish = (group: HTMLElement) => act(() => {
      const grid = group.querySelector('[data-id^="details."]')!.closest('[aria-hidden="true"]')!;
      for (const cell of Array.from(grid.children)) measure(cell, native(cell).style.width, 150);
      grid.querySelectorAll('[data-art]').forEach(image => Reflect.get(native(image), 'onLoadEnd')?.());
    });
    const disabled = () => Reflect.get(native(id('turn.submit')), 'disabled');
    assert.equal(disabled(), true);
    await finish(first === 'offer' ? offer : reference);
    assert.equal(disabled(), first !== 'offer');
    await finish(first === 'offer' ? reference : offer);
    assert.equal(disabled(), false);
    assert.ok(Reflect.get(native(id('select.Mine')), 'accessibilityState').checked);
  });
}

for (const [top, expected] of [[230, 64], [343, 166]]) {
  test('restoring a pick clears the partial Draft heading or rating at ' + top, async t => {
    const {id, tap} = await draw(t, page({}, ['Mine']));
    const list = id('turn.scroll');
    const slot = id('cards.seats').parentElement!.parentElement!;
    const marker = id('select.Mine').parentElement!.previousElementSibling!;
    const offsets: number[] = [];
    Object.assign(list, {getInnerViewRef: () => list, scrollTo: ({y}: {y: number}) => offsets.push(y)});
    Object.assign(slot, {getBoundingClientRect: () => ({top: 72, bottom: 158, height: 86})});
    Object.assign(marker, {measureLayout: (_: Element, done: (...values: number[]) => void) => done(0, top, 167, 200)});
    await act(() => measure(list, 375, 401));
    assert.deepEqual(offsets, [expected]);
    await act(() => Reflect.get(native(list), 'onScroll')({nativeEvent: {contentOffset: {y: 9}}}));
    await tap('tab.2');
    await tap('tab.0');
    assert.deepEqual(offsets, [expected]);
  });
}

test('a tap after a small pan clears the rating only when the pick needs more space', async t => {
  const {id, tap} = await draw(t, page({}));
  const list = id('turn.scroll');
  const slot = id('cards.seats').parentElement!.parentElement!;
  const offsets: number[] = [];
  Object.assign(list, {getInnerViewRef: () => list, scrollTo: ({y}: {y: number}) => offsets.push(y),
    getBoundingClientRect: () => ({top: -9})});
  Object.assign(slot, {getBoundingClientRect: () => ({top: 63, bottom: 149, height: 86})});
  let top = 195;
  const measureCard = (_: Element, done: (...values: number[]) => void) => done(0, top, 167, 200);
  t.mock.method(window.HTMLElement.prototype as HTMLElement & {measureLayout: typeof measureCard}, 'measureLayout', measureCard);
  await act(() => measure(list, 375, 401));
  await act(() => Reflect.get(native(list), 'onScroll')({nativeEvent: {contentOffset: {y: 9}}}));
  await tap('select.Birds');
  assert.deepEqual(offsets, []);
  top = 343;
  await tap('select.Mine');
  assert.deepEqual(offsets, [166]);
});

test('a restored second row clears clipped card titles even in a pack with no Drafted group', async t => {
  const {id, tap} = await draw(t, page({}, ['Mine']));
  const list = id('turn.scroll');
  const slot = id('cards.seats').parentElement!.parentElement!;
  const marker = id('select.Mine').parentElement!.previousElementSibling!;
  const offsets: number[] = [];
  Object.assign(list, {getInnerViewRef: () => list, scrollTo: ({y}: {y: number}) => offsets.push(y)});
  Object.assign(slot, {getBoundingClientRect: () => ({top: 72, bottom: 158, height: 86})});
  Object.assign(slot.nextElementSibling!, {getBoundingClientRect: () => ({top: 174, height: 408})});
  Object.assign(marker, {measureLayout: (_: Element, done: (...values: number[]) => void) => done(0, 382, 167, 200)});
  await act(() => measure(list, 375, 401));
  assert.deepEqual(offsets, [374]);
  const height = () => Reflect.get(native(list), 'contentContainerStyle').at(-1).minHeight;
  assert.ok(height() >= 374 + 401 + 8);
  await act(() => measure(list, 375, 409));
  assert.ok(height() >= 374 + 409);
  assert.deepEqual(offsets, [374]);
  await tap('select.Mine');
  assert.equal(height(), 0);
});

for (const [room, expected] of [[480, 166], [540, 64]]) {
  test('the last pick can clear the order or heading before the natural scroll limit at ' + room, async t => {
    const {AccessibilityInfo} = await import('react-native');
    Object.assign(AccessibilityInfo, {isReduceMotionEnabled: () => false});
    t.after(() => {Reflect.deleteProperty(AccessibilityInfo, 'isReduceMotionEnabled');});
    const {id} = await draw(t, page({}, ['Mine']));
    const list = id('turn.scroll');
    const slot = id('cards.seats').parentElement!.parentElement!;
    const marker = id('select.Mine').parentElement!.previousElementSibling!;
    const moves: unknown[] = [];
    Object.assign(list, {getInnerViewRef: () => list, scrollTo: (move: {y: number; animated: boolean}) => {
      const height = Reflect.get(native(list), 'contentContainerStyle').at(-1).minHeight;
      moves.push({...move, y: Math.min(move.y, Math.max(height, 598) - room)});
    }});
    Object.assign(slot, {getBoundingClientRect: () => ({top: 72, bottom: 158, height: 86})});
    Object.assign(slot.nextElementSibling!, {getBoundingClientRect: () => ({top: 174, height: 408})});
    Object.assign(marker, {measureLayout: (_: Element, done: (...values: number[]) => void) => done(0, 382, 167, 200)});
    await act(() => measure(list, 375, room));
    assert.deepEqual(moves, [{y: expected, animated: true}]);
  });
}

test('a lower Draft pick leaves the bottom inset when the full player row would squeeze it out', async t => {
  const {id, tap} = await draw(t, page({}));
  const list = id('turn.scroll');
  const slot = id('cards.seats').parentElement!.parentElement!;
  const offsets: number[] = [];
  Object.assign(list, {getInnerViewRef: () => list, scrollTo: ({y}: {y: number}) => offsets.push(y),
    getBoundingClientRect: () => ({top: -32})});
  Object.assign(slot, {getBoundingClientRect: () => ({top: 94, bottom: 177, height: 83})});
  const measureCard = (_: Element, done: (...values: number[]) => void) => done(0, 409, 164, 195);
  t.mock.method(window.HTMLElement.prototype as HTMLElement & {measureLayout: typeof measureCard}, 'measureLayout', measureCard);
  await act(() => measure(list, 375, 500));
  await act(() => Reflect.get(native(list), 'onScroll')({nativeEvent: {contentOffset: {y: 32}}}));
  await tap('select.Mine');
  assert.deepEqual(offsets, [217]);
  await act(() => Reflect.get(native(list), 'onScroll')({nativeEvent: {contentOffset: {y: 132}}}));
  await tap('tab.2');
  await tap('tab.0');
  assert.deepEqual(offsets, [217]);
});

test('manual scrolling cancels a pending restored card measurement', async t => {
  const {id} = await draw(t, page({}, ['Mine']));
  const list = id('turn.scroll');
  const marker = id('select.Mine').parentElement!.previousElementSibling!;
  const offsets: number[] = [];
  let finish!: () => void;
  Object.assign(list, {getInnerViewRef: () => list, scrollTo: ({y}: {y: number}) => offsets.push(y)});
  Object.assign(marker, {measureLayout: (_: Element, done: (...values: number[]) => void) => {
    finish = () => done(0, 382, 167, 200);
  }});
  await act(() => measure(list, 375, 401));
  await act(() => Reflect.get(native(list), 'onScroll')({nativeEvent: {contentOffset: {y: 32}}}));
  await act(() => finish());
  assert.deepEqual(offsets, []);
  await act(() => measure(list, 375, 380));
  await act(() => finish());
  assert.deepEqual(offsets, [210]);
});
