import {openBoard} from './openBoard.ts';
import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
import {test, type TestContext} from 'node:test';
import {act, createElement as h} from 'react';
import {draw, measure, native, screen} from './draw.ts';
import {c} from '../src/design.ts';
import {add, frames, levelTabs, pillPosition, slides, tabFrame, timing, Value} from './tabAnimation.ts';
import type {PlayerView} from '../src/game.ts';

const {AccessibilityInfo, View} = await import('react-native');
Object.assign(globalThis, {animation: {Value, View, add, timing}});
const hooks = registerHooks({
  resolve(name, context, next) {
    if (name !== 'react-native') return next(name, context);
    const source = 'export * from ' + JSON.stringify(next(name, context).url) + '; export const Animated = animation;';
    return {shortCircuit: true, url: 'data:text/javascript,' + encodeURIComponent(source)};
  },
});
test.after(() => hooks.deregister());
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
  const track = () => ui.id('game.tabs');

  // The bar pads the tabs by 4 on each side.
  const resize = (tabs: number) => act(() => measure(track(), tabs + 8, 52));
  if (room) await resize(room);
  const frame = (i: number) => tabFrame(ui.id, i);
  const position = () => frame(0).position;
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
    act(() => move(distance));
    return {move, end: (dx: number) => act(() => Reflect.get(root, 'onResponderRelease')(event(dx, true))),
      cancel: () => Reflect.get(root, 'onResponderTerminate')()};
  }
  return {...ui, page, history, resize, frame, position, selected, drag};
}

for (const [width, room] of [[375, 333], [440, 374.5]]) {
  test('icon and caption follow signed travel within one slot and History opens only on release at ' + width, async t => {
    const {id, tap, drag, frame, position, history, selected, text} = await mount(t, width, room);
    const step = room / 5;
    await tap('tab.2');
    slides[0].frame(1);
    const cards = native(id('cards.scroll'));
    levelTabs(frame);
    const touch = drag(24);
    levelTabs(frame);
    assert.equal(position(), 2 * step + 24);
    assert.equal(pillPosition(id), 2 * step + 24);
    touch.move(130);
    assert.equal(position(), 3 * step);
    levelTabs(frame);
    touch.move(-120);
    levelTabs(frame);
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
    slides[1].frame(0.5);
    assert.equal(position(), 2 * step + 16);
    levelTabs(frame);
    slides[1].frame(1);
    levelTabs(frame);
    const commit = drag(81);
    selected(2);
    await commit.end(81);
    selected(4);
    assert.equal(history.mock.callCount(), 0);
    assert.equal(slides[2].from, 3 * step);
    assert.equal(slides[2].to, 3 * step);
    slides[2].frame(1);
    levelTabs(frame);
    const historyTab = drag(81);
    await historyTab.end(81);
    selected(3);
    assert.equal(history.mock.callCount(), 1);
    assert.equal(slides.length, 4);
    assert.equal(slides[3].from, 4 * step);
    assert.equal(slides[3].to, 4 * step);
    slides[3].frame(1);
    const edge = drag(90);
    assert.equal(position(), 4 * step);
    edge.move(-40);
    assert.equal(position(), 4 * step - 40);
    edge.cancel();
    await edge.end(-100);
    selected(3);
    assert.equal(slides.at(-1)?.to, 4 * step);
    slides.at(-1)?.frame(1);
    assert.equal(position(), 4 * step);
  });
}

test('a drag interrupts a tap and a return slide at their live frames, ignoring late reads', async t => {
  const {tap, drag, position, selected, frame} = await mount(t, 440, 400);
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
  selected(4);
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
  levelTabs(frame);
  assert.equal(position(), 0);
});

test('a finger sliding along the bar carries the selection to any tab and opens it on release', async t => {
  const {id, drag, tap, position, selected, history} = await mount(t, 440, 400);
  const bar = id('game.tabs');
  const lit = () => [0, 1, 2, 4, 3].filter(i => id('tab.' + i).querySelector('u')?.dataset.color === c.cyan);

  // The helper starts at 180 and moves left for a positive distance. Tabs start at 20 and are 80 wide.
  const touch = drag(-20, bar);
  assert.equal(position(), 0);
  assert.deepEqual(lit(), [2]);
  slides.forEach(slide => slide.frame(1));
  assert.equal(position(), 200 - 20 - 40);
  await act(() => touch.move(-150));
  assert.equal(position(), 270);
  assert.deepEqual(lit(), [4]);
  await act(() => touch.move(-300));
  assert.equal(position(), 320);
  assert.deepEqual(lit(), [3]);
  selected(0);
  assert.equal(history.mock.callCount(), 0);
  await touch.end(-150);
  selected(4);
  assert.deepEqual(lit(), [4]);
  slides.forEach(slide => slide.frame(1));
  assert.equal(position(), 240);
  await tap('tab.0');
  selected(0);
});

test('a finger that turns toward the end of the bar never pulls the bubble out of it', async t => {
  const {id, drag, tap, position} = await mount(t, 440, 400);
  for (const [tab, landed, moved, end] of [[3, -120, -140, 320], [0, 60, 90, 0]]) {
    await tap('tab.' + tab);
    slides.forEach(slide => slide.frame(1));
    const touch = drag(landed, id('game.tabs'));
    slides.at(-1)!.frame(0.2);
    await act(() => touch.move(moved));
    assert.equal(position(), end);
    await act(() => touch.cancel());
    slides.forEach(slide => slide.frame(1));
  }
});

test('a finger that lands on a moving bubble takes it from where it is', async t => {
  const {id, drag, tap} = await mount(t, 440, 400);
  const bubble = () => (native(id('game.pill')).style.transform as unknown as Array<{translateX: Value}>)
    .reduce((sum, {translateX}) => sum + translateX.current, 0);
  const read = () => {while (frames.length) frames.shift()!();};
  await tap('tab.2');
  slides[0].frame(0.5);
  assert.equal(bubble(), 80);
  const touch = drag(-20, id('game.tabs'));
  assert.equal(bubble(), 80);
  read();
  assert.equal(bubble(), 80);
  slides.at(-1)!.frame(0.5);
  await act(() => touch.cancel());
  const between = bubble();
  const next = drag(-150, id('game.tabs'));
  read();
  assert.equal(bubble(), between);
  slides.at(-1)!.frame(1);
  assert.equal(bubble(), 270);

  // Lift the finger before the position arrives.
  await act(() => next.cancel());
  slides.at(-1)!.frame(0.5);
  const last = drag(-20, id('game.tabs'));
  await act(() => last.cancel());
  read();
  slides.forEach(slide => slide.frame(1));
  assert.equal(bubble(), 160);
});

test('the bubble marks the open tab before the bar is measured', async t => {
  const {id, tap} = await mount(t, 440, 0);
  await tap('tab.3');
  const {transform, width} = native(id('game.pill')).style as unknown as {transform: Array<{translateX: number}>; width: number};
  assert.deepEqual(transform, [{translateX: 4 * width}]);
});

test('an interrupted or refused slide along the bar returns to the open tab', async t => {
  const {id, drag, position, selected, render, page} = await mount(t, 440, 400);
  const stopped = drag(-100, id('game.tabs'));
  await act(() => stopped.cancel());
  slides.forEach(slide => slide.frame(1));
  assert.equal(position(), 0);
  await stopped.end(-100);
  selected(0);
  const busy = drag(-170, id('game.tabs'));
  await render(page(true));
  assert.equal(position(), 0);
  await busy.end(-170);
  selected(0);
});

test('a local switch leaves the main slide alone and a layout interruption snaps to the selected tab', async t => {
  const {id, tap, main, drag, position, selected} = await mount(t, 440, 400);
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

test('a refused History release and a new track width settle on Players', async t => {
  const {tap, drag, position, selected, render, page, history, resize} = await mount(t, 440, 400);
  await tap('tab.4');
  slides[0].frame(1);
  const blocked = drag(80);
  assert.equal(position(), 320);
  await render(page(true));
  await blocked.end(90);
  selected(4);
  assert.equal(position(), 240);
  await render(page());
  const resized = drag(60);
  await resize(437.5);
  await resized.end(90);
  selected(4);
  assert.equal(position(), 262.5);
  assert.equal(history.mock.callCount(), 0);
});

for (const event of ['reduceMotionChanged', 'reduceTransparencyChanged', 'darkerSystemColorsChanged']) {
  test(event + ' discards the pending frame and leaves navigation usable', async t => {
    const {drag, tap, position, selected, frame} = await mount(t, 440, 400);
    await tap('tab.1');
    slides[0].frame(0.75);
    const interrupted = drag(40);
    await change(event, true);
    frames.shift()!();
    await interrupted.end(90);
    selected(1);
    const reduced = event === 'reduceMotionChanged';
    assert.equal(position(), reduced ? undefined : 80);
    levelTabs(frame);
    const next = drag(90);
    assert.equal(position(), reduced ? undefined : 160);
    await next.end(90);
    selected(2);
    levelTabs(frame);
    await change(event, false);
    assert.equal(position(), 160);
  });
}

test('the tab animation skips repeated frames at its limits and follows a reversal', async t => {
  const {drag, position} = await mount(t, 440, 400);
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
      await openBoard(tap, 'red');
      await tap('tab.1');
      selected(1);
      const body = id('mars.scroll').closest('[aria-hidden="false"]')!.parentElement!;
      const layout = {x: 0, y: 125, width: 375, height: 542};
      await act(() => native(body).onLayout({nativeEvent: {layout}}));
    }
    assert.equal(slides.length, route === 'card' ? 2 : 3);
    assert.equal(slides.at(-1)?.stopped, false);
  });
}
