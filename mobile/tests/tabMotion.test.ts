import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
import {test, type TestContext} from 'node:test';
import {act, createElement as h} from 'react';
import {draw, measure, native, screen} from './draw.ts';
import {c, layout} from '../src/design.ts';
import type {PlayerView} from '../src/game.ts';

const {AccessibilityInfo, Keyboard, Platform, StyleSheet, View} = await import('react-native');
class Value {
  current: number;
  constructor(value: number) {this.current = value;}
  setValue(value: number) {this.current = value;}
}

// Hold the native value between frames so another tap can interrupt the slide.
const slides: Array<{from: number; to: number; stopped: boolean; frame: (progress: number) => void}> = [];
function timing(value: Value, {toValue, duration, useNativeDriver}: {
  toValue: number; duration: number; useNativeDriver: boolean;
}) {
  assert.ok(useNativeDriver && duration > 0);
  const from = value.current;
  const slide = {from, to: toValue, stopped: false, frame(progress: number) {
    if (!slide.stopped) value.setValue(from + (toValue - from) * progress);
  }};
  return {start() {slides.push(slide);}, stop() {slide.stopped = true;}};
}
const animated = {Value, View, timing};
const device = {pressed: '', animation: (_api?: Partial<typeof animated>) => {}};
Object.assign(globalThis, {device});
const hooks = registerHooks({
  resolve(name, context, next) {
    if (name !== 'react-native') return next(name, context);
    const base = JSON.stringify(next(name, context).url);
    const source = `
      export * from ${base};
      import {Pressable as Button} from ${base};
      export let Animated;
      device.animation = api => {Animated = api;};
      export const Pressable = ({style, ...props}) => react.createElement(Button, {
        ...props, style: typeof style === 'function' ? style({pressed: device.pressed === props.testID}) : style,
      });
    `;
    return {shortCircuit: true, url: 'data:text/javascript,' + encodeURIComponent(source)};
  },
});
test.after(() => hooks.deregister());
const load = globalThis.require;
Object.assign(globalThis, {require(name: string) {
  if (name === 'expo') return {requireOptionalNativeModule: (key: string) => key === 'ExpoGlassEffect'};
  if (name === 'expo-glass-effect') return {
    isGlassEffectAPIAvailable: () => true, isLiquidGlassAvailable: () => true,
    GlassView: ({glassEffectStyle, tintColor}: {glassEffectStyle: string; tintColor: string}) =>
      h('i', {'data-glass': glassEffectStyle, 'data-tint': tintColor}),
  };
  return load(name);
}});
Object.assign(Platform, {Version: '26.1'});
Object.assign(StyleSheet, {flatten: (style: object) => Object.assign({}, ...[style].flat(5))});
const events = new Map<string, (value: boolean) => void>();
const change = (event: string, value = true) => act(() => events.get(event)?.(value));
const motion = 'reduceMotionChanged';
test.beforeEach(() => {
  slides.length = 0;
  device.pressed = '';
  device.animation(animated);
  const addEventListener = (event: string, fn: (value: boolean) => void) => {
    events.set(event, fn);
    return {remove() {events.delete(event);}};
  };
  Object.assign(Keyboard, {addListener: addEventListener});
  Object.assign(AccessibilityInfo, {addEventListener, isReduceMotionEnabled: async () => false,
    isReduceTransparencyEnabled: async () => false, isDarkerSystemColorsEnabled: async () => false});
});

const {default: PlaySession} = await import('../src/PlaySession.tsx');
function play(requestId = 'first', busy = false, rival = false) {
  const player = {name: 'Sol', color: 'blue', tags: {}, tableau: []};
  const view = {
    requestId, color: player.color, thisPlayer: player, players: [player],
    cardsInHand: [{name: 'Mine'}], draftedCards: [], preludeCardsInHand: [], dealtProjectCards: [],
    game: {generation: 2, phase: 'action', gameOptions: {boardName: 'Tharsis'}, passedPlayers: [],
      temperature: -8, oxygenLevel: 9, oceans: 6, spaces: [], milestones: [], awards: []},
  } as unknown as PlayerView;
  if (rival) view.players.push({...view.thisPlayer, name: 'Luna', color: 'red', tableau: [{name: 'Mine'}]});
  return h(PlaySession, {view, service: 'local', table: 'one', account: 'sol', title: 'Test', busy,
    history: ({visible}) => visible && 'History entries',
    onBack() {}, onRematch() {}, async onRefresh() {}, onPreview: () => assert.fail(), onPreviewFailure: () => assert.fail(),
    onSubmit: () => assert.fail(), save: () => assert.fail()});
}

async function mount(t: TestContext) {
  const ui = await draw(t, play());
  const {id} = ui;
  const bar = () => id('game.tabs');
  const track = () => {
    const node = bar().querySelector<HTMLElement>('[aria-hidden="true"]');
    assert.ok(node && node.nextElementSibling === id('tab.0'), 'selector behind the buttons');
    assert.equal(Reflect.get(native(node), 'pointerEvents'), 'none');
    assert.equal(native(node).style.inset, native(bar()).style.padding);
    return node;
  };
  const resize = (width: number, height = 52) => act(() => measure(track(), width, height));
  const selector = () => native(track().firstElementChild!).style;
  const position = () => {
    const {transform} = selector() as {transform?: Array<{translateX: Value}>};
    assert.ok(transform?.[0].translateX instanceof Value);
    return transform[0].translateX.current;
  };
  const selected = (index: number) => {
    const routes = [0, 1, 2, 4, 3];
    assert.deepEqual(Array.from(bar().querySelectorAll('[data-role="tab"]'), node => node.getAttribute('data-id')),
      routes.map(route => 'tab.' + route));
    for (const i of routes) {
      const button = id('tab.' + i);
      assert.equal(button.dataset.role, 'tab');
      assert.equal(Reflect.get(native(button), 'accessibilityState').selected, i === index);
      assert.ok(native(button).style.minHeight >= layout.tap);
      assert.equal(native(button).style.flex, 1);
      assert.equal(native(button).style.opacity ?? 1, 1);
      assert.equal(native(button).style.backgroundColor ?? 'transparent', 'transparent');
      assert.ok(!button.querySelector('[data-glass]'));
    }
  };
  return {...ui, bar, track, resize, selector, position, selected};
}

for (const [width, fontScale, room] of [[375, 1, 333], [440, 1, 398], [375, 1.8, 313], [440, 1.8, 374.5]]) {
  test('measured glass reverses from the live frame at ' + width + ' scale ' + fontScale, async t => {
    Object.assign(screen, {width, height: width === 375 ? 667 : 956, fontScale});
    const {id, tap, render, bar, track, resize, selector, position, selected, text} = await mount(t);
    selected(0);
    assert.equal(native(bar()).style.bottom, 20);
    assert.ok(bar().querySelector('[data-glass="clear"]'));
    const glass = track().querySelector<HTMLElement>('[data-glass="regular"]');
    assert.ok(glass && Number.parseInt(glass.dataset.tint!.slice(7), 16) < 255);
    assert.equal(selector().width, '20%');
    assert.equal(selector().left, '0%');
    await resize(room);
    assert.equal(position(), 0);
    assert.equal(slides.length, 0);
    const material = track().querySelector('[data-glass]');
    assert.ok(material);
    device.pressed = 'tab.3';
    await tap('tab.3');
    selected(3);
    assert.match(text(), /History entries/);
    assert.equal(id('tab.3').getAttribute('aria-label'), 'History');
    assert.equal(native(id('tab.3')).style.borderColor, c.white);
    assert.equal(native(id('tab.3').lastElementChild!).style.color, c.hot);
    assert.equal(selector().backgroundColor ?? 'transparent', 'transparent');
    const first = slides[0];
    assert.equal(first.to, room * 4 / 5);
    first.frame(0.6);
    const midway = position();
    assert.ok(midway > room / 5 && midway < first.to);
    await tap('tab.1');
    selected(1);
    assert.ok(first.stopped);
    assert.equal(slides[1].from, midway);
    assert.equal(slides[1].to, room / 5);
    slides[1].frame(0.5);
    const reversed = position();
    assert.ok(reversed < midway && reversed > room / 5);
    await tap('tab.2');
    selected(2);
    assert.equal(track().querySelector('[data-glass]'), material);
    assert.equal(slides[2].from, reversed);
    for (const slide of slides.toReversed()) slide.frame(1);
    assert.equal(position(), room * 2 / 5);
    await render(play());
    assert.equal(slides.length, 3);
    assert.equal(position(), room * 2 / 5);
    await tap('tab.3');
    slides[3].frame(0.3);
    await resize(312, 72);
    assert.ok(slides[3].stopped);
    assert.equal(position(), 312 * 4 / 5);
    await render(play('renewed'));
    selected(3);
    assert.equal(selector().left, '80%');
    await resize(312, 72);
    assert.equal(position(), 312 * 4 / 5);
    assert.equal(slides.length, 4);
    await tap('tab.0');
    await render(null);
    assert.ok(slides[4].stopped);
    assert.equal(events.size, 0);
  });
}

test('the first tab change stays static until contrast is known', async t => {
  const pending = Promise.withResolvers<boolean>();
  Object.assign(AccessibilityInfo, {isDarkerSystemColorsEnabled: () => pending.promise});
  const {bar, resize, tap, selected, selector, position} = await mount(t);
  await resize(333);
  await tap('tab.3');
  selected(3);
  assert.ok(!bar().querySelector('[data-glass]'));
  assert.equal(selector().backgroundColor, c.revisionSurface);
  assert.equal(selector().left, '80%');
  await act(() => pending.resolve(false));
  assert.equal(position(), 333 * 4 / 5);
  assert.equal(slides.length, 0);
});

for (const event of [motion, 'reduceTransparencyChanged', 'darkerSystemColorsChanged']) {
  test(event + ' interrupts the selector and resumes at the current tab', async t => {
    const {track, resize, tap, position, selector} = await mount(t);
    await resize(340);
    await tap('tab.3');
    slides[0].frame(0.5);
    await change(event);
    assert.ok(slides[0].stopped);
    assert.equal(selector().left, '80%');
    assert.equal(!!track().querySelector('[data-glass]'), event === motion);
    if (event !== motion) assert.equal(selector().backgroundColor, c.revisionSurface);
    await tap('tab.1');
    assert.equal(selector().left, '20%');
    await change(event, false);
    assert.equal(position(), 68);
    assert.equal(slides.length, 1);
    await tap('tab.0');
    assert.equal(slides[1].from, 68);
  });
}

test('pending motion preference and a late read cannot override a live reduction', async t => {
  const pending = Promise.withResolvers<boolean>();
  Object.assign(AccessibilityInfo, {isReduceMotionEnabled: () => pending.promise});
  const {resize, selector, tap, position} = await mount(t);
  await resize(340);
  await tap('tab.1');
  assert.equal(selector().left, '20%');
  await change(motion);
  await act(() => pending.resolve(false));
  await tap('tab.2');
  assert.equal(selector().left, '40%');
  assert.equal(slides.length, 0);
  await change(motion, false);
  assert.equal(position(), 136);
});

for (const missing of ['Animated', 'View', 'Value', 'timing', 'motion reader', 'listener', 'rejected read', 'reduced']) {
  test('native glass snaps to Cards with motion unavailable, ' + missing, async t => {
    if (missing === 'Animated') device.animation();
    else if (missing === 'motion reader') Reflect.deleteProperty(AccessibilityInfo, 'isReduceMotionEnabled');
    else if (missing === 'listener') {
      const listen = AccessibilityInfo.addEventListener;
      Object.assign(AccessibilityInfo, {addEventListener(event: string, fn: (value: boolean) => void) {
        if (event === motion) throw Error();
        return Reflect.apply(listen, AccessibilityInfo, [event, fn]);
      }});
    } else if (missing === 'rejected read') Object.assign(AccessibilityInfo, {isReduceMotionEnabled: async () => {throw Error();}});
    else if (missing === 'reduced') Object.assign(AccessibilityInfo, {isReduceMotionEnabled: async () => true});
    else device.animation({...animated, [missing]: undefined});
    const {resize, selector, tap, track, selected} = await mount(t);
    await resize(350);
    await tap('tab.2');
    selected(2);
    assert.ok(track().querySelector('[data-glass="regular"]'));
    assert.equal(selector().left, '40%');
    assert.equal(slides.length, 0);
  });
}

test('search hides the bar without letting a hidden tab take over', async t => {
  const {bar, resize, tap, id, selected, position, render} = await mount(t);
  await resize(340);
  await tap('tab.2');
  await tap('filters.search');
  await change('keyboardWillShow');
  assert.ok(bar().hidden && slides[0].stopped);
  assert.equal(Reflect.get(native(bar()), 'pointerEvents'), 'none');
  assert.equal(bar().getAttribute('aria-hidden'), 'true');
  selected(-1);
  await tap('tab.1');
  assert.ok(id('filters.query') && bar().hidden);
  await change('keyboardWillHide');
  await resize(340);
  selected(2);
  assert.equal(position(), 136);
  await render(play('first', true));
  await tap('tab.3');
  selected(2);
  assert.equal(slides.length, 1);
});

test('Players takes the fourth slot and a quick switch to History continues from the interrupted frame', async t => {
  const {id, resize, selected, tap, position} = await mount(t);
  await resize(375);
  await tap('tab.4');
  selected(4);
  assert.equal(id('tab.4').getAttribute('aria-label'), 'Players');
  assert.equal(slides[0].to, 225);
  slides[0].frame(0.5);
  await tap('tab.3');
  selected(3);
  assert.ok(slides[0].stopped);
  assert.equal(slides[1].from, 112.5);
  assert.equal(slides[1].to, 300);
  slides[1].frame(1);
  assert.equal(position(), 300);
});

test('searching a rival keeps the visible Players slot even though the board uses the Cards layer', async t => {
  const {bar, id, render, resize, tap, selected, position} = await mount(t);
  await render(play('first', false, true));
  await resize(340);
  await tap('tab.2');
  await tap('seat.red');
  selected(4);
  assert.equal(slides.at(-1)?.to, 204);
  const board = id('board.red');
  await tap(board.querySelector<HTMLElement>('[data-id="filters.search"]')!);
  await change('keyboardWillShow');
  assert.ok(bar().hidden && slides.at(-1)?.stopped);
  selected(-1);
  await tap('tab.3');
  assert.ok(board.querySelector('[data-id="filters.query"]') && bar().hidden);
  await change('keyboardWillHide');
  await resize(340);
  selected(4);
  assert.equal(position(), 204);
});
