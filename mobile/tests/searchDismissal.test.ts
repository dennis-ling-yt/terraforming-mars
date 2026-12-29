import assert from 'node:assert/strict';
import {test} from 'node:test';
import {act, createElement as h} from 'react';
import {c} from '../src/design.ts';
import {draw, native, screen} from './draw.ts';
import type {PlayerView} from '../src/game.ts';

const {default: PlaySession} = await import('../src/PlaySession.tsx');
const cards = ['Mine', 'Birds'].map(name => ({name}));
const player = {name: 'Sol', color: 'blue', tags: {}, tableau: cards, megacredits: 38};
const view = {
  thisPlayer: player, players: [player], color: player.color, requestId: 'one',
  game: {generation: 2, phase: 'action', passedPlayers: [], spaces: [], gameOptions: {}, temperature: -14, oxygenLevel: 4, oceans: 6},
  cardsInHand: cards, preludeCardsInHand: [], draftedCards: [], dealtProjectCards: [],
  waitingFor: {type: 'projectCard', title: 'Play project card', buttonLabel: 'Play', cards},
} as unknown as PlayerView;

for (const [name, full, typing, top] of [
  ['turn.scroll', 401, 215, 131.5], ['cards.scroll', 538, 278, 110], ['board.blue', 428, 168, 120.5],
] as const) {
  test(name + ' keeps the filtered row in place while dismissing the keyboard', async t => {
    screen.fontScale = 1.6;
    const {Keyboard} = await import('react-native');
    const prior = Keyboard.addListener;
    const listeners = new Map<string, () => void>();
    Object.assign(Keyboard, {addListener(key: string, listener: () => void) {
      listeners.set(key, listener);
      return {remove: () => listeners.delete(key)};
    }});
    t.after(() => {Keyboard.addListener = prior;});
    const {id, tap} = await draw(t, h(PlaySession, {
      view, service: 'local', table: 'one', account: 'sol', title: 'Game', busy: false,
      save() {}, onBack() {}, onRematch() {}, async onRefresh() {},
      onPreview: () => assert.fail(), onPreviewFailure: () => assert.fail(), onSubmit: () => assert.fail(),
    }));
    if (name !== 'turn.scroll') await tap('tab.2');
    if (name === 'board.blue') await tap('cards.side.board');
    const list = id(name);
    const find = (key: string) => list.querySelector<HTMLElement>('[data-id="' + key + '"]')!;
    let viewport: number = full;
    let keyboard = false;
    const grown = () => viewport + (keyboard || id('game.globals') ? 0 : 90);
    let offset = 0;
    let headerAtRestore = false;
    Object.assign(list, {
      getInnerViewRef: () => list, getBoundingClientRect: () => ({height: grown()}),
      measure: (done: (...values: number[]) => void) => done(0, 0, 375, grown()),
      scrollTo: ({y}: {y: number}) => {
        offset = y;
        if (y === 26) headerAtRestore = !!id('game.globals');
      },
    });
    const scroll = Reflect.get(native(list), 'onScroll');
    await act(() => scroll({nativeEvent: {contentOffset: {y: 26}, layoutMeasurement: {height: full}, contentSize: {height: full + 130}}}));
    await tap(find('filters.search'));
    assert.ok(!id('game.globals'));
    assert.equal(native(id('game.tabs').previousElementSibling!).style.paddingTop, 8);
    assert.equal(native(find('filters.query')).style.lineHeight, undefined);
    if (name !== 'turn.scroll') assert.ok(!id('cards.side.board'));
    assert.ok(find('filters.query').parentElement === find('filters.done').parentElement);
    await act(() => listeners.get('keyboardWillShow')!());
    viewport = typing;
    keyboard = true;
    const input = find('filters.query');
    Object.assign(input, {
      isFocused: () => true, getBoundingClientRect: () => ({top: 53}),
      measureLayout: (_: unknown, done: (...values: number[]) => void) => done(0, top + 53, 240, 44),
    });
    await act(() => listeners.get('keyboardDidShow')!());
    await act(() => Reflect.get(native(input), 'onChangeText')('Mine'));
    assert.equal(offset, top + 52);
    viewport = full + 90;
    await act(() => listeners.get('keyboardWillHide')!());
    const minimum = () => Object.assign({}, ...[Reflect.get(native(list), 'contentContainerStyle')].flat()).minHeight ?? 0;
    assert.ok(minimum() >= viewport + offset, 'native scroll would clamp the offset as the keyboard hides');
    assert.equal(minimum(), viewport + top + 53 + 44 + 1, 'the whole field with its border can leave the screen');
    const done = find('filters.done');
    assert.equal(done.textContent, 'Done');
    assert.ok(done === input.parentElement!.lastElementChild);
    await tap(done);
    assert.ok(headerAtRestore);
    assert.ok(!find('filters.query') && !find('filters.remove.query'));
    assert.ok(id('game.globals'));
    assert.equal(offset, 26);
    assert.ok(find(name === 'turn.scroll' ? 'select.Birds' : 'details.Birds'));
    assert.equal(minimum(), 0);
  });
}

test('the Web keyboard leaves results inside the visible viewport without changing pinch zoom', async t => {
  const {Platform} = await import('react-native');
  const prior = Platform.OS;
  const viewport = Object.assign(new window.EventTarget(), {height: 373, offsetTop: 12, scale: 1});
  Object.assign(Platform, {OS: 'web'});
  Object.defineProperty(window, 'visualViewport', {configurable: true, value: viewport});
  t.after(() => {
    Object.assign(Platform, {OS: prior});
    Reflect.deleteProperty(window, 'visualViewport');
  });
  const {id, tap} = await draw(t, h(PlaySession, {
    view, service: 'local', table: 'one', account: 'sol', title: 'Game', busy: false,
    save() {}, onBack() {}, onRematch() {}, async onRefresh() {},
    onPreview: () => assert.fail(), onPreviewFailure: () => assert.fail(), onSubmit: () => assert.fail(),
  }));
  await tap('tab.2');
  await tap(id('cards.scroll').querySelector<HTMLElement>('[data-id="filters.search"]')!);
  const list = id('cards.scroll');
  let offset = 0;
  Object.assign(list, {
    getInnerViewRef: () => list, scrollTo: ({y}: {y: number}) => {offset = y;},
    measure: (done: (...values: number[]) => void) => done(0, 0, 375, 373),
  });
  const input = id('filters.query');
  assert.equal(native(input).style.outlineWidth, 0);
  assert.equal(native(input.parentElement!).style.borderWidth, 1);
  Object.assign(input, {
    isFocused: () => true,
    measureLayout: (_: unknown, done: (...values: number[]) => void) => done(0, 64.5, 240, 44),
  });
  await act(() => Reflect.get(native(input), 'onFocus')());
  const border = () => native(input.parentElement!).style.borderColor;
  assert.equal(border(), c.revision);
  await act(() => Reflect.get(native(input), 'onBlur')());
  assert.equal(border(), c.controlEdge);
  await act(() => Reflect.get(native(input), 'onFocus')());
  assert.equal(border(), c.revision);
  assert.ok(64.5 - offset >= 1 && 64.5 - offset <= 8);
  const area = () => native(id('game.tabs').previousElementSibling!).style;
  assert.notEqual(Reflect.get(native(id('cards.scroll')), 'keyboardDismissMode'), 'on-drag');
  assert.equal(area().maxHeight, 373);
  assert.equal(area().overflow, 'clip');
  assert.equal(area().paddingTop, 8);
  assert.equal(area().marginTop, 12);

  // The browser adds the field to the list's height at every moment, so no measured height can go out of date.
  const minimum = () => Object.assign({}, ...[Reflect.get(native(list), 'contentContainerStyle')].flat()).minHeight;
  for (const height of [373, 200, 1000, 373]) {
    Object.assign(list, {measure: (done: (...values: number[]) => void) => done(0, 0, 375, height)});
    await act(() => Reflect.get(native(input), 'onLayout')({nativeEvent: {layout: {width: 196, height: 44}}}));
    assert.equal(minimum(), 'calc(100% + 109.5px)');
  }
  viewport.scale = 2;
  await act(() => {viewport.dispatchEvent(new window.Event('resize'));});
  assert.equal(area().maxHeight, undefined);
});
