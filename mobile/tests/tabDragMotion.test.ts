import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
import {test, type TestContext} from 'node:test';
import {act, createElement as h} from 'react';
import {draw, measure, native, screen} from './draw.ts';
import type {PlayerView} from '../src/game.ts';

const {AccessibilityInfo, Platform, StyleSheet, View} = await import('react-native');
const frames: Array<() => void> = [];
class Value {
  current: number;
  constructor(value: number) {this.current = value;}
  setValue(value: number) {this.current = value;}
  stopAnimation(read: (value: number) => void) {
    const frame = this.current;
    frames.push(() => read(frame));
  }
}
const slides: Array<{from: number; to: number; stopped: boolean; frame: (progress: number) => void}> = [];
function timing(value: Value, {toValue, useNativeDriver}: {toValue: number; useNativeDriver: boolean}) {
  assert.ok(useNativeDriver);
  const from = value.current;
  let done: ((result: {finished: boolean}) => void) | undefined;
  const slide = {from, to: toValue, stopped: false, frame(progress: number) {
    if (slide.stopped) return;
    value.setValue(from + (toValue - from) * progress);
    if (progress === 1) done?.({finished: true});
  }};
  return {start(callback: typeof done) {done = callback; slides.push(slide);}, stop() {slide.stopped = true;}};
}
Object.assign(globalThis, {animation: {Value, View, timing}});
const hooks = registerHooks({
  resolve(name, context, next) {
    if (name !== 'react-native') return next(name, context);
    const source = 'export * from ' + JSON.stringify(next(name, context).url) + '; export const Animated = animation;';
    return {shortCircuit: true, url: 'data:text/javascript,' + encodeURIComponent(source)};
  },
});
test.after(() => hooks.deregister());
const load = globalThis.require;
Object.assign(globalThis, {require(name: string) {
  if (name === 'expo') return {requireOptionalNativeModule: () => true};
  if (name === 'expo-glass-effect') return {
    isGlassEffectAPIAvailable: () => true, isLiquidGlassAvailable: () => true, GlassView: View,
  };
  return load(name);
}});
Object.assign(Platform, {Version: '26.1'});
Object.assign(StyleSheet, {flatten: (style: object) => Object.assign({}, ...[style].flat(5))});
const events = new Map<string, Set<(value: boolean) => void>>();
const change = (name: string, value: boolean) => act(() => events.get(name)!.forEach(fn => fn(value)));
Object.assign(AccessibilityInfo, {
  addEventListener(name: string, fn: (value: boolean) => void) {
    const listeners = events.get(name) ?? new Set();
    events.set(name, listeners);
    listeners.add(fn);
    return {remove() {listeners.delete(fn);}};
  },
  isScreenReaderEnabled: async () => false, isReduceMotionEnabled: async () => false,
  isReduceTransparencyEnabled: async () => false, isDarkerSystemColorsEnabled: async () => false,
});

const {default: PlaySession} = await import('../src/PlaySession.tsx');
async function mount(t: TestContext, width = 375, room = 333) {
  slides.length = frames.length = 0;
  Object.assign(screen, {width, height: width === 375 ? 667 : 956});
  const player = {name: 'Sol', color: 'blue', tags: {}, tableau: []};
  const view = {
    requestId: 'first', color: player.color, thisPlayer: player, players: [player],
    cardsInHand: [{name: 'Mine'}], draftedCards: [], preludeCardsInHand: [], dealtProjectCards: [],
    game: {generation: 2, phase: 'action', gameOptions: {boardName: 'Tharsis'}, passedPlayers: [],
      temperature: -8, oxygenLevel: 9, oceans: 6, spaces: [], milestones: [], awards: []},
  } as unknown as PlayerView;
  const history = t.mock.fn();
  const page = (busy = false) => h(PlaySession, {view, service: 'local', table: 'one', account: 'sol', title: 'Test', busy,
    onActivity: history, history: ({visible}) => visible && 'History entries',
    onBack: () => assert.fail(), onRematch() {}, async onRefresh() {}, onPreview: () => assert.fail(),
    onPreviewFailure: () => assert.fail(), onSubmit: () => assert.fail(), save: () => assert.fail()});
  const ui = await draw(t, page());
  const track = () => ui.id('tab.0').previousElementSibling!;
  const resize = (width: number) => act(() => measure(track(), width, 52));
  await resize(room);
  const style = () => native(track().firstElementChild!).style;
  const position = () => (style() as {transform?: Array<{translateX: Value}>}).transform?.[0].translateX.current;
  const selected = (i: number) => assert.ok(Reflect.get(native(ui.id('tab.' + i)), 'accessibilityState').selected);
  let time = 0;
  function drag(distance: number, surface = ui.main.firstElementChild!) {
    const root = native(ui.main.firstElementChild!);
    const event = (dx: number, up = false) => {
      const touch = {pageX: 180 - dx, pageY: 240, timestamp: ++time, identifier: 1};
      return {nativeEvent: {...touch, touches: up ? [] : [touch]}, stopPropagation() {}};
    };
    const down = event(0);
    Reflect.get(root, 'onTouchStartCapture')(down);
    Reflect.get(native(surface), 'onTouchStart')(down);
    assert.ok(Reflect.get(root, 'onMoveShouldSetResponderCapture')(event(distance)));
    Reflect.get(root, 'onResponderGrant')(event(distance));
    const move = (dx: number) => Reflect.get(root, 'onResponderMove')(event(dx));
    move(distance);
    return {move, end: (dx: number) => act(() => Reflect.get(root, 'onResponderRelease')(event(dx, true))),
      cancel: () => Reflect.get(root, 'onResponderTerminate')()};
  }
  return {...ui, page, history, resize, style, position, selected, drag};
}

for (const [width, room] of [[375, 333], [440, 374.5]]) {
  test('glass follows signed travel within one slot and History opens only on release at ' + width, async t => {
    const {id, tap, drag, position, history, selected, text} = await mount(t, width, room);
    const step = room / 4;
    await tap('tab.2');
    slides[0].frame(1);
    const cards = native(id('cards.scroll'));
    const touch = drag(24, id('game.tabs'));
    assert.equal(position(), 2 * step + 24);
    touch.move(130);
    assert.equal(position(), 3 * step);
    touch.move(-120);
    assert.equal(position(), step);
    touch.move(32);
    assert.equal(position(), 2 * step + 32);
    assert.equal(native(id('cards.scroll')), cards);
    selected(2);
    assert.equal(history.mock.callCount(), 0);
    assert.doesNotMatch(text(), /History entries/);
    await touch.end(32);
    assert.equal(slides[1].from, 2 * step + 32);
    assert.equal(slides[1].to, 2 * step);
    slides[1].frame(1);
    const commit = drag(81);
    selected(2);
    await commit.end(81);
    selected(3);
    assert.equal(history.mock.callCount(), 1);
    assert.equal(slides.length, 3);
    assert.equal(slides[2].from, 2 * step + 81);
    assert.equal(slides[2].to, 3 * step);
    slides[2].frame(1);
    const edge = drag(90);
    assert.equal(position(), 3 * step);
    edge.move(-40);
    assert.equal(position(), 3 * step - 40);
    edge.cancel();
    await edge.end(-100);
    selected(3);
    assert.equal(slides.at(-1)?.to, 3 * step);
    slides.at(-1)?.frame(1);
    assert.equal(position(), 3 * step);
  });
}

test('a drag interrupts a tap and a return slide at their live frames, ignoring late reads', async t => {
  const {tap, drag, position, selected} = await mount(t, 375, 320);
  await tap('tab.2');
  slides[0].frame(0.8);
  const first = drag(18);
  assert.ok(slides[0].stopped);
  first.move(25);
  assert.equal(position(), 128);
  frames.shift()!();
  assert.equal(position(), 153);
  first.move(-20);
  assert.equal(position(), 108);
  first.cancel();
  assert.equal(slides[1].from, 108);
  slides[1].frame(0.5);
  const second = drag(44);
  assert.ok(slides[1].stopped);
  await second.end(90);
  selected(3);
  assert.equal(slides[2].from, 134);
  slides[2].frame(0.5);
  frames.shift()!();
  assert.equal(position(), 187);
  const third = drag(-50);
  await tap('tab.0');
  slides.at(-1)!.frame(1);
  frames.shift()!();
  await third.end(-90);
  selected(0);
  assert.equal(position(), 0);
});

test('a local switch leaves the main slide alone and a layout interruption snaps to the selected tab', async t => {
  const {id, tap, main, drag, position, selected} = await mount(t, 375, 320);
  await tap('tab.2');
  slides[0].frame(0.5);
  const pair = drag(90, id('cards.side.hand').parentElement!);
  assert.equal(position(), 80);
  assert.equal(frames.length, 0);
  await pair.end(90);
  assert.ok(Reflect.get(native(id('cards.side.board')), 'accessibilityState').selected);
  assert.ok(!slides[0].stopped);
  await act(() => measure(main.firstElementChild!, 350, 620));
  assert.ok(slides[0].stopped);
  assert.equal(position(), 160);
  selected(2);
});

test('a refused History release and a new track width settle on Cards', async t => {
  const {tap, drag, position, selected, render, page, history, resize} = await mount(t, 375, 320);
  await tap('tab.2');
  slides[0].frame(1);
  const blocked = drag(80);
  assert.equal(position(), 240);
  await render(page(true));
  await blocked.end(90);
  selected(2);
  assert.equal(position(), 160);
  await render(page());
  const resized = drag(60);
  await resize(350);
  await resized.end(90);
  selected(2);
  assert.equal(position(), 175);
  assert.equal(history.mock.callCount(), 0);
});

for (const event of ['reduceMotionChanged', 'reduceTransparencyChanged']) {
  test(event + ' discards the pending frame and leaves static navigation usable', async t => {
    const {drag, tap, position, selected, style} = await mount(t, 375, 320);
    await tap('tab.1');
    slides[0].frame(0.75);
    const interrupted = drag(40);
    await change(event, true);
    frames.shift()!();
    await interrupted.end(90);
    selected(1);
    assert.equal(style().left, '25%');
    const next = drag(90);
    assert.equal(style().left, '25%');
    await next.end(90);
    selected(2);
    assert.equal(style().left, '50%');
    await change(event, false);
    assert.equal(position(), 160);
  });
}

test('the glass skips repeated frames at its limits and follows a reversal', async t => {
  const {drag, position} = await mount(t, 375, 320);
  const writes = t.mock.method(Value.prototype, 'setValue');
  const touch = drag(-80);
  touch.move(-100);
  assert.equal(writes.mock.callCount(), 0);
  touch.move(90);
  touch.move(120);
  assert.equal(position(), 80);
  assert.equal(writes.mock.callCount(), 1);
  touch.move(35);
  assert.equal(position(), 35);
  assert.equal(writes.mock.callCount(), 2);
  touch.cancel();
});

for (const route of ['card', 'rival']) {
  test('the tab slide finishes after leaving a ' + route + ' on Cards', async t => {
    const {page, render, tap, id, selected, resize} = await mount(t);
    const {props} = page();
    const player = {...props.view.thisPlayer, isActive: true, megacredits: 25};
    const cards = [{name: 'Mine', calculatedCost: 4}];
    const view = {...props.view, thisPlayer: player, players: [player, {...player, name: 'Luna', color: 'red'}],
      cardsInHand: cards, waitingFor: {type: 'or', title: 'Take your first action', buttonLabel: 'Choose', options: [
        {type: 'projectCard', title: 'Play project card', buttonLabel: 'Play', cards},
      ]}} as PlayerView;
    await render(h(PlaySession, {...props, view, save() {}}));
    await resize(333);
    await tap('tab.2');
    slides.at(-1)!.frame(1);
    if (route === 'card') {
      await tap('details.Mine');
      await tap('card.start');
      selected(0);
    } else {
      await tap('seat.red');
      await tap('tab.1');
      selected(1);
      const body = id('game.tabs').previousElementSibling!;
      const layout = {x: 0, y: 125, width: 375, height: 542};
      await act(() => native(body).onLayout({nativeEvent: {layout}}));
    }
    assert.equal(slides.length, 2);
    assert.equal(slides[1].stopped, false);
  });
}
