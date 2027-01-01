import {openBoard} from './openBoard.ts';
import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
import {test, type TestContext} from 'node:test';
import {act, createElement as h} from 'react';
import {draw, measure, native, screen} from './draw.ts';
import {c, layout} from '../src/design.ts';
import {levelTabs, pillPosition, slides, spring, tabFrame, Value} from './tabAnimation.ts';
import type {PlayerView} from '../src/game.ts';

const {AccessibilityInfo, Keyboard, Platform, StyleSheet, View} = await import('react-native');
const animated = {Value, View, spring};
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
  
  // The bar pads the tabs by 4 on each side.
  const resize = (tabs: number, height = 52) => act(() => measure(bar(), tabs + 8, height));
  const frame = (i: number) => tabFrame(id, i);
  const position = () => frame(0).position;
  const selected = (index: number) => {
    const routes = [0, 1, 2, 4, 3];
    assert.deepEqual(Array.from(bar().children, node => node.getAttribute('data-id')), ['game.pill', ...routes.map(i => 'tab.' + i)]);
    assert.ok(!bar().querySelector('[data-glass]'));
    assert.equal(native(bar()).style.backgroundColor, c.glass);
    assert.ok(native(bar()).style.borderRadius >= 40);
    const pill = native(id('game.pill'));
    assert.equal(Reflect.get(pill, 'pointerEvents'), 'none');
    assert.equal(pill.style.backgroundColor, c.lens);
    assert.deepEqual([pill.style.top, pill.style.bottom, pill.style.left], [4, 4, 4]);
    assert.ok(pill.style.borderRadius >= 40);
    for (const i of routes) {
      const button = id('tab.' + i);
      assert.equal(button.dataset.role, 'tab');
      assert.equal(Reflect.get(native(button), 'accessibilityState').selected, i === index);
      assert.ok(native(button).style.minHeight >= layout.tap);
      assert.equal(native(button).style.flex, 1);
      assert.ok(native(button).style.minWidth >= layout.tap);
      const label = button.querySelector('span')!;
      const color = i === index ? c.cyan : c.muted;
      assert.equal(native(label).style.color, color);
      assert.equal(button.querySelector('u')?.dataset.color, color);
      assert.equal(native(label).style.fontWeight, '600');
      for (const element of [button, button.firstElementChild!, label]) {
        const style = native(element).style;
        assert.equal(style.backgroundColor ?? 'transparent', 'transparent');
        assert.equal(style.borderWidth ?? 0, 0);
        assert.equal(style.borderRadius ?? 0, 0);
        assert.equal(style.textShadowRadius, undefined);
        assert.equal(style.shadowOpacity, undefined);
      }
    }
  };
  return {...ui, bar, frame, resize, position, selected};
}

for (const [width, fontScale, room] of [[375, 1, 333], [440, 1, 398], [375, 1.8, 313], [440, 1.8, 374.5]]) {
  test('tab emphasis reverses from the live frame at ' + width + ' scale ' + fontScale, async t => {
    Object.assign(screen, {width, height: width === 375 ? 667 : 956, fontScale});
    const {id, tap, render, bar, frame, resize, position, selected, text} = await mount(t);
    selected(0);
    assert.equal(native(bar()).style.bottom, 20);
    const historyTab = id('tab.3');
    await resize(room);
    assert.equal(position(), 0);
    assert.equal(slides.length, 0);
    const stats = native(id('game.stats'));
    await act(() => Reflect.get(native(historyTab), 'onFocus')());
    assert.ok(native(id('game.stats')) === stats);
    const label = () => native(historyTab.querySelector('span')!).style;
    assert.equal(label().textDecorationLine, undefined);
    assert.equal(native(historyTab).style.outlineWidth, 2);
    assert.equal(native(historyTab).style.opacity ?? 1, 1);
    device.pressed = 'tab.3';
    await tap('tab.3');
    selected(3);
    assert.match(text(), /History entries/);
    assert.equal(historyTab.getAttribute('aria-label'), 'History');
    assert.ok(native(historyTab).style.opacity < 1);
    device.pressed = '';
    await act(() => Reflect.get(native(historyTab), 'onBlur')());
    assert.equal(native(historyTab).style.opacity ?? 1, 1);
    assert.equal(label().textDecorationLine, undefined);
    const first = slides[0];
    assert.equal(first.to, room * 4 / 5);
    first.frame(0.45);
    const midway = position();
    const pill = native(id('game.pill')).style;
    assert.equal(pill.width, room / 5);
    assert.equal(pillPosition(id), midway);
    assert.ok(frame(2).lift < frame(1).lift);
    assert.ok(midway !== undefined && midway > room / 5 && midway < first.to);
    await tap('tab.1');
    selected(1);
    assert.ok(first.stopped);
    assert.equal(slides[1].from, midway);
    assert.equal(slides[1].to, room / 5);
    slides[1].frame(0.7);
    const reversed = position();
    assert.ok(frame(1).lift < frame(2).lift);
    assert.ok(reversed !== undefined && reversed < midway && reversed > room / 5);
    await tap('tab.2');
    selected(2);
    assert.equal(id('tab.3'), historyTab);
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
    levelTabs(frame);
    await resize(312, 72);
    assert.equal(position(), 312 * 4 / 5);
    assert.equal(slides.length, 4);
    await tap('tab.0');
    await render(null);
    assert.ok(slides[4].stopped);
    assert.equal(events.size, 0);
  });
}

test('resting captions center in the 440 pill on mount and return to Turn', async t => {
  Object.assign(screen, {width: 440, height: 956, fontScale: 1});
  const {id, resize, tap, frame, selected} = await mount(t);
  await resize(408, 56);
  const check = () => {
    levelTabs(frame);
    const bottoms = [2734, 2740, 2741, 2741].map((row, i) => {
      const tab = native(id('tab.' + i)).style;
      assert.equal(tab.minHeight, 62);
      assert.equal(tab.justifyContent, 'center');
      assert.equal((tab.paddingTop ?? 0), (tab.paddingBottom ?? 0));
      assert.ok(native(id('tab.' + i).firstElementChild!).style.gap <= 3);
      const previousLift = i === 0 ? -2 : 0;
      const shift = ((tab.paddingTop ?? 0) - (tab.paddingBottom ?? 0)) / 2;
      return row + Math.round(3 * (shift + frame(i).lift - previousLift));
    });
    assert.deepEqual(bottoms, [2740, 2740, 2741, 2741]);
  };
  check();
  for (const i of [2, 0]) {
    await tap('tab.' + i);
    selected(i);
    const slide = slides.at(-1)!;
    slide.frame(0.4);
    assert.ok(frame(1).lift < 0);
    slide.frame(1);
    check();
  }
});

test('oversized Web captions fit together inside the pill and recover after shrink', async t => {
  t.mock.property(Platform, 'OS', 'web');
  const {id, resize} = await mount(t);
  await resize(340);
  const label = (index: number) => id('tab.' + index).querySelector('span')!;
  await act(() => {measure(label(3), 70, 24); measure(label(4), 69, 24);});
  for (const i of [0, 1, 2, 4, 3]) {
    assert.deepEqual(native(label(i)).style.transform, [{scale: 52 / 70}]);
  }
  await act(() => {measure(label(3), 41, 15); measure(label(4), 40, 15);});
  assert.equal(native(label(3)).style.transform, undefined);
});

test('Reduce Transparency makes the bar solid without interrupting its animation', async t => {
  const pending = Promise.withResolvers<boolean>();
  Object.assign(AccessibilityInfo, {isReduceTransparencyEnabled: () => pending.promise});
  const {resize, tap, selected, position, bar} = await mount(t);
  await resize(333);
  await tap('tab.3');
  selected(3);
  await act(() => pending.resolve(true));
  assert.equal(native(bar()).style.backgroundColor, c.panel);
  slides[0].frame(1);
  assert.equal(position(), 333 * 4 / 5);
});

test('Reduce Motion interrupts a tap and resumes from the current tab', async t => {
  const {resize, tap, position, frame, selected, id} = await mount(t);
  await resize(340);
  await tap('tab.3');
  slides[0].frame(0.5);
  await change(motion);
  assert.ok(slides[0].stopped);
  levelTabs(frame);
  assert.equal(position(), undefined);
  assert.equal(pillPosition(id), 272);
  await tap('tab.1');
  assert.equal(pillPosition(id), 68);
  selected(1);
  levelTabs(frame);
  await change(motion, false);
  assert.equal(position(), 68);
  assert.equal(slides.length, 1);
  await tap('tab.0');
  assert.equal(slides[1].from, 68);
});

test('pending motion preference and a late read cannot override a live reduction', async t => {
  const pending = Promise.withResolvers<boolean>();
  Object.assign(AccessibilityInfo, {isReduceMotionEnabled: () => pending.promise});
  const {resize, frame, tap, position} = await mount(t);
  await resize(340);
  await tap('tab.1');
  levelTabs(frame);
  await change(motion);
  await act(() => pending.resolve(false));
  await tap('tab.2');
  levelTabs(frame);
  assert.equal(slides.length, 0);
  await change(motion, false);
  assert.equal(position(), 136);
});

for (const missing of ['Animated', 'View', 'Value', 'spring', 'interpolate', 'motion reader', 'listener', 'rejected read', 'reduced']) {
  test('selection snaps to Cards with motion unavailable, ' + missing, async t => {
    if (missing === 'Animated') device.animation();
    else if (missing === 'interpolate') {
      const interpolate = Value.prototype.interpolate;
      Reflect.deleteProperty(Value.prototype, 'interpolate');
      t.after(() => {Value.prototype.interpolate = interpolate;});
    } else if (missing === 'motion reader') Reflect.deleteProperty(AccessibilityInfo, 'isReduceMotionEnabled');
    else if (missing === 'listener') {
      const listen = AccessibilityInfo.addEventListener;
      Object.assign(AccessibilityInfo, {addEventListener(event: string, fn: (value: boolean) => void) {
        if (event === motion) throw Error();
        return Reflect.apply(listen, AccessibilityInfo, [event, fn]);
      }});
    } else if (missing === 'rejected read') Object.assign(AccessibilityInfo, {isReduceMotionEnabled: async () => {throw Error();}});
    else if (missing === 'reduced') Object.assign(AccessibilityInfo, {isReduceMotionEnabled: async () => true});
    else device.animation({...animated, [missing]: undefined});
    const {resize, frame, tap, selected} = await mount(t);
    await resize(350);
    await tap('tab.2');
    selected(2);
    levelTabs(frame);
    assert.equal(slides.length, 0);
  });
}

test('search hides the bar without letting a hidden tab take over', async t => {
  const {bar, resize, tap, id, selected, position, render, frame} = await mount(t);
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
  levelTabs(frame);
  assert.equal(position(), 136);
  await render(play('first', true));
  assert.ok(Reflect.get(native(id('tab.3')), 'accessibilityState').disabled);
  assert.ok(native(id('tab.3')).style.opacity < 1);
  await tap('tab.3');
  selected(2);
  assert.equal(slides.length, 1);
});

for (const width of [375, 440]) {
  test('game captions grow together up to the History width at ' + width, async t => {
    Object.assign(screen, {width, fontScale: 1});
    const {id, tap, render, selected, frame} = await mount(t);
    for (const fontScale of [1, 1.35, 2.643, 3.571]) {
      screen.fontScale = fontScale;
      await render(play());
      for (const [index, name] of ['Turn', 'Mars', 'Cards', 'Players', 'History'].entries()) {
        const i = [0, 1, 2, 4, 3][index];
        await tap('tab.' + i);
        selected(i);
        levelTabs(frame);
        const tab = id('tab.' + i);
        assert.equal(tab.getAttribute('aria-label'), name);
        const caption = tab.querySelector('span')!;
        assert.equal(caption.textContent, name);
        await act(() => Reflect.get(native(tab), 'onFocus')());
        assert.equal(native(caption).style.textDecorationLine, undefined);
        assert.equal(native(tab).style.outlineWidth, 2);
        await act(() => Reflect.get(native(tab), 'onBlur')());
        const cap = Reflect.get(native(caption), 'allowFontScaling') === false ? 1 : Reflect.get(native(caption), 'maxFontSizeMultiplier') ?? Infinity;
        assert.equal(native(caption).style.fontSize * Math.min(fontScale, cap), Math.min(13 * fontScale, 15) * (width / 440));
        assert.ok(native(tab).style.minHeight >= (fontScale === 2.643 ? 61.5 : 52));
      }
    }
  });
}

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
  await openBoard(tap, 'red');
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
