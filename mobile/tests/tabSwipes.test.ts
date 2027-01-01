import {openBoard} from './openBoard.ts';
import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
import {test, type TestContext} from 'node:test';
import {act, createElement as h, type ComponentProps} from 'react';
import {draw, measure, native, screen} from './draw.ts';
import type {PlayerView, Prompt} from '../src/game.ts';

const listeners = new Map<string, (value: string | boolean) => void>();
function listen(event: string, callback: (value: string | boolean) => void) {
  listeners.set(event, callback);
  return {remove() {listeners.delete(event);}};
}
const notify = (event: string, value: string | boolean) => act(() => listeners.get(event)!(value));
Object.assign(globalThis, {listen});
const hooks = registerHooks({
  resolve(name, context, next) {
    if (name !== 'react-native') return next(name, context);
    const source = 'export * from ' + JSON.stringify(next(name, context).url) +
      '; export const AppState = {currentState: "active", addEventListener: listen}';
    return {shortCircuit: true, url: 'data:text/javascript,' + encodeURIComponent(source)};
  },
});
test.after(() => hooks.deregister());
const {AccessibilityInfo, Keyboard, Platform, View} = await import('react-native');
const {default: PlaySession} = await import('../src/PlaySession.tsx');
const {pressGuard} = await import('../src/turnDraft.ts');
test.beforeEach(() => {
  Object.assign(Platform, {OS: 'ios'});
  Object.assign(AccessibilityInfo, {addEventListener: listen, isScreenReaderEnabled: async () => false});
  Object.assign(Keyboard, {addListener: listen});
});

const player = {name: 'Sol', color: 'blue', megacredits: 34, steel: 2, steelValue: 2, cardCost: 3,
  tableau: [{name: 'Fish'}], tags: {}, isActive: true, victoryPointsBreakdown: {total: 23, terraformRating: 23}};
const mine = {name: 'Mine', calculatedCost: 4};
const menu: Prompt = {type: 'or', title: 'Take your first action', buttonLabel: 'Choose', options: [
  {type: 'projectCard', title: 'Play project card', buttonLabel: 'Play', cards: [mine, {name: 'Asteroid'}]},
  {type: 'option', title: 'Pass for this generation', buttonLabel: 'Pass'},
]};
const placement: Prompt = {type: 'space', title: 'Place a city', spaces: ['36'], buttonLabel: 'Place'};
const selected = (node: Element) => Reflect.get(native(node), 'accessibilityState').selected;
let time = Date.now();

async function game(t: TestContext, waitingFor = menu) {
  const view = {
    thisPlayer: player, color: player.color, players: [player, {...player, color: 'red', name: 'Luna'}], requestId: 'one',
    cardsInHand: [mine], draftedCards: [], preludeCardsInHand: [], dealtProjectCards: [], waitingFor,
    game: {phase: waitingFor.type === 'rankPack' ? 'drafting' : 'action', generation: 2, gameOptions: {boardName: 'Tharsis', showVP: 'yours'}, passedPlayers: [],
      temperature: -30, oxygenLevel: 0, oceans: 0, milestones: [], awards: [],
      spaces: [{id: '36', a9: 'E8', spaceType: 'land', bonus: []}]},
  } as unknown as PlayerView;
  const save = t.mock.fn();
  const history = t.mock.fn();
  const page = (props: Partial<ComponentProps<typeof PlaySession>> = {}) => h(PlaySession, {
    view, service: 'local', account: 'sol', table: 'one', title: 'Test', busy: false, save, onActivity: history,
    history: ({visible}) => h(View, {testID: 'history'}, visible && 'Past turns'),
    onBack: () => assert.fail('exit'), onSubmit: () => assert.fail('submit'), onRematch() {}, async onRefresh() {},
    onPreview: () => assert.fail('preview'), onPreviewFailure: () => assert.fail(), ...props,
  });
  const ui = await draw(t, page());
  const root = ui.main.firstElementChild!;
  const tab = (i: number) => assert.ok(selected(ui.id('tab.' + i)), 'expected tab ' + i);
  function start(target: Element, x = 180, repeat?: 'first' | 'last') {
    assert.ok(target);
    time = Math.max(Date.now(), time) + 500;
    const timestamp = time;
    const event = (dx = 0, dy = 0, fingers = 1, identifier = 1) => {
      const touch = {pageX: x + dx, pageY: 220 + dy, identifier, timestamp: timestamp + (fingers ? dx || dy ? 20 : 0 : 60)};
      return {nativeEvent: {...touch, touches: Array(fingers).fill(touch)}, stopPropagation: t.mock.fn()};
    };
    const down = event();
    const props = native(root);
    const fire = (name: string, e = down) => Reflect.get(props, name)?.(e);
    const capture = () => fire('onStartShouldSetResponderCapture');
    if (repeat) pressGuard.record(timestamp - 100, down.nativeEvent);
    if (repeat !== 'last') assert.equal(capture(), !!repeat);
    fire('onTouchStartCapture');
    for (let node: Element | null = target; node && !down.stopPropagation.mock.callCount(); node = node.parentElement) {
      Reflect.get(native(node), 'onTouchStart')?.(down);
      if (node === root) break;
    }
    if (repeat === 'last') assert.equal(capture(), true);
    if (repeat) fire('onResponderGrant');
    let owns = false;
    function move(dx: number, dy = 0, fingers = 1) {
      const e = event(dx, dy, fingers);
      if (!owns && fire('onMoveShouldSetResponderCapture', e)) {
        fire('onResponderGrant', e);
        owns = true;
      }
      fire('onTouchMoveCapture', e);
      if (owns || repeat) fire('onResponderMove', e);
      return owns;
    }
    const press = Reflect.get(native(target), 'onPress');
    const end = (dx: number, stray = false, id = 1) => act(async () => {
      const up = event(dx, 0, 0, id);
      fire('onResponderRelease', up);
      fire('onTouchEndCapture', up);
      if (stray) press?.(up);
    });
    return {move, end, fire, event};
  }
  async function swipe(target: Element, dx: number, claim = true) {
    const drag = start(target);
    assert.equal(drag.move(dx), claim, target.getAttribute('data-id') ?? target.getAttribute('aria-label') ?? 'drag');
    await drag.end(dx, true);
  }
  return {...ui, page, view, root, tab, save, history, start, swipe};
}

for (const control of ['tab.3', 'game.stock', 'game.scales']) {
  test('a delayed press on ' + control + ' cannot cancel a swipe on the next tab', async t => {
    const {id, tap, tab, start} = await game(t);
    const stale = Reflect.get(native(id(control)), 'onPress');
    await tap('tab.1');
    const drag = start(id('mars.scroll'));
    assert.ok(drag.move(-120));
    await act(() => stale({nativeEvent: {}}));
    await drag.end(-120);
    tab(2);
  });
}

test('a swipe during a check moves between tabs and shows the check at History', async t => {
  const {id, get, tap, page, render, tab, swipe, history} = await game(t);
  await tap('tab.2');
  await render(page({busy: true, refreshing: true}));
  await swipe(id('cards.scroll'), -120);
  tab(4);
  const ring = () => get('[aria-label="Updating game"]');
  assert.ok(!ring());
  await swipe(id('game.header'), -120);
  tab(4);
  assert.ok(ring());
  assert.equal(history.mock.callCount(), 0);
  await render(page({busy: true}));
  await swipe(id('game.header'), 120, false);
  tab(4);
});

test('header callbacks retained before stock opened cannot navigate or retry', async t => {
  const {id, get, tap, page, render, tab} = await game(t);
  const onRefresh = t.mock.fn(async () => {});
  await render(page({delayed: true, onRefresh}));
  await tap('game.stock');
  await tap('stock.row.red');
  const stale = ['Back to Turn', 'Back to games', 'Updates delayed. Retry', 'Show scales on Mars']
    .map(label => Reflect.get(native(get('[aria-label="' + label + '"]')), 'onPress'));
  await tap('game.stock');
  await act(() => stale.forEach(press => press({nativeEvent: {}})));
  assert.ok(id('stock.table'));
  tab(4);
  assert.equal(onRefresh.mock.callCount(), 0);
});

test('a drag across the ranking lock stays inside the controls', async t => {
  const {swipe, id, tab} = await game(t, {type: 'rankPack', title: 'Rank', buttonLabel: 'Lock pack',
    generation: 2, index: 0, total: 3, cards: [mine, {name: 'Fish'}]});
  await swipe(id('ranking.lock'), -100, false);
  tab(0);
});

for (const [width, height] of [[375, 667], [440, 956]]) {
  test('pages move one tab, the bar moves to the tab under the finger and both keep the form at ' + width, async t => {
    Object.assign(screen, {width, height});
    const {id, tap, tab, save, history, start, swipe, text} = await game(t);
    await swipe(id('option.0'), -100);
    tab(1);
    assert.equal(save.mock.callCount(), 0);
    const mars = id('mars.scroll');
    await act(() => Reflect.get(native(mars), 'onScroll')({nativeEvent: {contentOffset: {y: 52}}}));
    await swipe(mars, -160);
    tab(2);
    const hand = id('cards.scroll');
    const drag = start(id('details.Mine'));
    assert.ok(drag.move(-120));
    tab(2);
    assert.equal(history.mock.callCount(), 0);
    await drag.end(-120, true);
    tab(4);
    assert.equal(history.mock.callCount(), 0);
    assert.ok(id('comparison.sort.tr'));
    await tap('comparison.row.red');
    assert.ok(id('board.red'));
    await swipe(id('board.red'), -100);
    tab(3);
    assert.match(text(), /Past turns/);
    await swipe(id('tab.0'), 170);
    tab(3);
    assert.equal(history.mock.callCount(), 1);
    await swipe(id('history'), 100);
    tab(4);
    await swipe(id('board.red'), 100);
    tab(2);
    assert.equal(hand, id('cards.scroll'));
    await swipe(id('tab.3'), -60);
    tab(1);
    assert.equal(id('mars.scroll'), mars);
    assert.equal(Reflect.get(native(mars), 'contentOffset').y, 52);
    await swipe(id('game.tabs'), -130);
    tab(0);
    await tap('option.0');
    await swipe(id('select.Mine'), -100);
    tab(1);
    await tap('tab.0');
    assert.equal(save.mock.callCount(), 1);
    assert.ok(id('select.Mine'));
  });

  test('Hand and Board own both boundaries, seats, scores, fields and inventory are protected at ' + width, async t => {
    Object.assign(screen, {width, height});
    const {id, tap, tab, save, swipe} = await game(t);
    await tap('tab.2');
    const hand = () => id('cards.side.hand');
    const board = () => id('cards.side.board');
    await act(() => measure(hand().parentElement!, 250, 62));
    await swipe(board(), 100);
    assert.ok(selected(hand()));
    await swipe(board(), -49);
    assert.ok(selected(hand()));
    await swipe(hand(), -50);
    assert.ok(selected(board()));
    await swipe(hand(), -100);
    assert.ok(selected(board()));
    for (const control of ['cards.seats', 'seat.red', 'game.stats', 'game.stock', 'score.summary']) {
      await swipe(id(control), 90, false);
    }
    assert.ok(selected(board()));
    await swipe(board(), 100);
    assert.ok(selected(hand()));
    await tap(board());
    await tap(hand());
    await tap('filters.search');
    await swipe(id('filters.query'), 100, false);
    await tap('filters.done');
    await openBoard(tap, 'red');
    assert.ok(!hand());
    await swipe(id('board.red'), -100);
    tab(3);
    await swipe(id('history'), 100);
    tab(4);
    await swipe(id('board.red'), 100);
    tab(2);
    assert.ok(selected(hand()));
    assert.equal(save.mock.callCount(), 0);
  });

  test('board and zoom gestures stay on Turn without changing the draft at ' + width, async t => {
    Object.assign(screen, {width, height});
    const {id, get, tap, tab, save, swipe} = await game(t, placement);
    await act(() => measure(id('map.board'), width - 32, 400));
    assert.ok(!id('map.show') && !id('map.list'));
    await swipe(id('map.36'), -100, false);
    await swipe(get('[aria-label="Zoom"]'), 100, false);
    await tap(get('[aria-label="Zoom"]'));
    await swipe(id('map.36'), 100, false);
    await swipe(get('[aria-label="Fit"]'), -100, false);
    assert.equal(native(id('map.36')).style.width, 56);
    assert.ok(!selected(id('map.36')));
    tab(0);
    assert.equal(save.mock.callCount(), 0);
  });

  test('map during momentum, sheet, counters, exit, submit and replace stay tap-only at ' + width, async t => {
    Object.assign(screen, {width, height});
    const {id, get, tap, tab, save, start, swipe} = await game(t);
    await swipe(get('[aria-label="Back to games"]'), -90, false);
    await tap('tab.1');
    await act(() => Reflect.get(native(id('mars.scroll')), 'onMomentumScrollBegin')());
    await swipe(id('map.36'), -90, false);
    assert.ok(!get('aside'));
    await swipe(get('[aria-label="Zoom"]'), -90, false);
    await tap(get('[aria-label="Zoom"]'));
    await swipe(id('map.36'), 90, false);
    assert.ok(get('[aria-label="Fit"]') && !get('aside'));
    await tap(get('[aria-label="Fit"]'));
    tab(1);
    await tap('tab.0');
    await tap('option.0');
    await tap('select.Mine');
    assert.equal(save.mock.callCount(), 2);
    await swipe(id('payment.split.0'), -90, false);
    await tap('payment.custom');
    await swipe(get('[aria-label^="Increase Steel"]'), -90, false);
    await swipe(id('turn.submit'), -90, false);
    const drag = start(id('tab.1'));
    assert.ok(drag.move(-90));
    await tap('payment.details');
    await drag.end(-90);
    tab(0);
    await swipe(get('[aria-label="Close details"]'), -90, false);
    assert.ok(get('aside'));
    await tap(get('[aria-label="Close details"]'));
    tab(0);
    assert.equal(save.mock.callCount(), 3);
    await tap('payment.change');
    await tap(get('[aria-label="Back to actions"]'));
    await tap('option.1');
    await tap('tab.2');
    await tap('details.Mine');
    await tap('card.start');
    await swipe(id('draft.replace'), 100, false);
    await swipe(id('tab.0'), -90, false);
    tab(2);
    assert.ok(id('draft.replace'));
    assert.equal(save.mock.callCount(), 6);
  });
}

test('intent locks, native edges, reversal, repeats and the next tap', async t => {
  const {id, start, swipe, tab, tap, save} = await game(t);
  const target = id('option.0');
  for (const x of [23, screen.width - 23]) {
    const edge = start(target, x);
    assert.equal(edge.move(x < 100 ? 120 : -120), false);
    await edge.end(-120);
  }
  for (const [dx, dy] of [[1, 12], [14, 10], [-12, -12]]) {
    const scroll = start(target);
    assert.equal(scroll.move(dx, dy), false);
    assert.equal(scroll.move(-110), false);
    await scroll.end(-110);
  }
  for (const order of ['first', 'last'] as const) {
    const repeat = start(target, 180, order);
    assert.equal(repeat.move(-110), false);
    await repeat.end(-110);
  }
  const unclaimed = start(target);
  assert.equal(unclaimed.move(-11), false);
  await unclaimed.end(-120);
  const drag = start(target);
  assert.ok(drag.move(-12, 8));
  drag.move(-120);
  drag.move(-30);
  await drag.end(-30, true);
  await swipe(target, -74);
  tab(0);
  assert.equal(save.mock.callCount(), 0);
  await swipe(target, -75);
  tab(1);
  const reverse = start(id('mars.scroll'));
  assert.ok(reverse.move(-90));
  reverse.move(100);
  await reverse.end(100);
  tab(0);
  await tap(target);
  assert.equal(save.mock.callCount(), 1);
});

test('termination, cancellation, rejected grants and additional fingers cannot revive a swipe', async t => {
  const {id, start, swipe, tab} = await game(t);
  for (const signal of ['onResponderTerminate', 'onResponderReject', 'onTouchCancel']) {
    const drag = start(id('turn.scroll'));
    assert.ok(drag.move(-90));
    drag.fire(signal);
    drag.move(-140);
    await drag.end(-140);
    tab(0);
  }
  const other = start(id('turn.scroll'));
  assert.ok(other.move(-90));
  await other.end(-90, false, 2);
  tab(0);
  const drag = start(id('turn.scroll'));
  assert.ok(drag.move(-90));
  drag.fire('onTouchStartCapture', drag.event(0, 0, 2, 2));
  drag.fire('onTouchEndCapture', drag.event(0, 0, 1, 2));
  drag.move(-130);
  await drag.end(-130);
  tab(0);
  const multi = start(id('turn.scroll'));
  assert.equal(multi.move(-90, 0, 2), false);
  assert.equal(multi.move(-110), false);
  await multi.end(-110);
  await swipe(id('turn.scroll'), -100);
  tab(1);
});

test('interruption makes an old release inert even after returning to the same page', async t => {
  const {id, root, start, tap, swipe, tab, render, view, page} = await game(t);
  const begin = () => {
    const drag = start(id('turn.scroll'));
    assert.ok(drag.move(-100));
    return drag;
  };
  for (const extra of [{busy: true}, {covered: true}, {view: {...view, requestId: 'two'}}]) {
    const drag = begin();
    await render(page(extra));
    await render(page());
    await drag.end(-100);
    tab(0);
  }
  for (const [on, off, value, reset] of [
    ['keyboardWillShow', 'keyboardWillHide', true, false],
    ['change', 'change', 'background', 'active'],
    ['screenReaderChanged', 'screenReaderChanged', true, false],
    ['reduceMotionChanged', 'reduceMotionChanged', true, false],
    ['reduceTransparencyChanged', 'reduceTransparencyChanged', true, false],
    ['darkerSystemColorsChanged', 'darkerSystemColorsChanged', true, false],
  ] as const) {
    const drag = begin();
    await notify(on, value);
    await notify(off, reset);
    await drag.end(-100);
    tab(0);
  }
  const resize = begin();
  await act(() => measure(root, 300, 600));
  await resize.end(-100);
  tab(0);
  const competing = begin();
  await tap('tab.2');
  await competing.end(-100);
  tab(2);
  const same = start(id('tab.1'));
  assert.ok(same.move(-100));
  await tap('tab.2');
  await same.end(-100);
  tab(2);
  await swipe(id('cards.scroll'), 100);
  tab(1);
  const retained = start(id('mars.scroll'));
  assert.ok(retained.move(-100));
  await render(page({view: {...view}}));
  await retained.end(-100);
  tab(2);
});

test('screen reader status must be known and a late answer cannot override a change', async t => {
  const pending = Promise.withResolvers<boolean>();
  Object.assign(AccessibilityInfo, {isScreenReaderEnabled: () => pending.promise});
  const {id, swipe, tap, tab} = await game(t);
  await swipe(id('turn.scroll'), -100, false);
  await tap('tab.1');
  await notify('screenReaderChanged', true);
  await act(async () => pending.resolve(false));
  await swipe(id('mars.scroll'), -100, false);
  tab(1);
  await notify('screenReaderChanged', false);
  await swipe(id('mars.scroll'), -100);
  tab(2);
});

test('web leaves the browser in charge and keeps direct taps', async t => {
  Object.assign(Platform, {OS: 'web'});
  const {id, root, tap, tab} = await game(t);
  assert.equal(Reflect.get(native(root), 'onMoveShouldSetResponderCapture'), undefined);
  await tap('tab.2');
  await tap('cards.side.board');
  tab(2);
  assert.ok(selected(id('cards.side.board')));
});

test('a finger released over Players on the bar opens Overview like a tap', async t => {
  const {id, tap, tab, swipe} = await game(t);
  await tap('tab.4');
  await tap('comparison.row.red');
  await tap('tab.1');
  await swipe(id('tab.1'), 50);
  tab(4);
  assert.ok(selected(id('players.all')));
});

test('a direct switch tap cancels a drag even if it reselects the same side', async t => {
  const {id, tap, tab, start} = await game(t);
  await tap('tab.2');
  const hand = id('cards.side.hand');
  const held = start(hand);
  assert.ok(held.move(-100));
  await tap(hand);
  await held.end(-100);
  tab(2);
  assert.ok(selected(hand));
});

test('the measured page threshold is bounded and a reused touch id cannot finish an old drag', async t => {
  const {root, id, swipe, start, tab} = await game(t);
  await act(() => measure(root, 440, 956));
  await swipe(id('turn.scroll'), -79);
  tab(0);
  await swipe(id('turn.scroll'), -80);
  tab(1);
  await swipe(id('mars.scroll'), -79);
  tab(1);
  const old = start(id('mars.scroll'));
  assert.ok(old.move(-100));
  old.fire('onResponderTerminate');
  const fresh = start(id('mars.scroll'));
  assert.ok(fresh.move(80));
  await old.end(-100);
  tab(1);
  await fresh.end(80);
  tab(0);
});

test('a custom horizontal row can opt out without joining responder negotiation', async t => {
  const {id, swipe, tab} = await game(t);
  const row = id('option.0');
  Object.assign(native(row), {onTouchStart(event: Event) {event.stopPropagation();}});
  await swipe(row, -100, false);
  tab(0);
  assert.ok(id('option.0'));
});

test('a fast drag ending on a wide button cannot press it even if the last move was coalesced', async t => {
  const {id, start, tab, save} = await game(t);
  const target = id('option.0');
  const drag = start(target);
  assert.equal(drag.move(-5), false);
  await drag.end(-95, true);
  tab(0);
  assert.equal(save.mock.callCount(), 0);
  const fresh = start(target);
  await fresh.end(2, true);
  assert.equal(save.mock.callCount(), 1);
});

test('a second finger cannot leave the first finger free to select a move', async t => {
  const {id, start, save} = await game(t);
  const drag = start(id('option.0'));
  drag.fire('onTouchStartCapture', drag.event(10, 0, 2, 2));
  drag.fire('onTouchEndCapture', drag.event(10, 0, 1, 2));
  await drag.end(1, true);
  assert.equal(save.mock.callCount(), 0);
});

test('an Android tablet keeps direct navigation', async t => {
  Object.assign(Platform, {OS: 'android'});
  Object.assign(screen, {width: 800, height: 1200});
  const {root, tap, tab} = await game(t);
  assert.equal(Reflect.get(native(root), 'onMoveShouldSetResponderCapture'), undefined);
  await tap('tab.2');
  tab(2);
});

for (const [width, height] of [[375, 667], [440, 956]]) {
  for (const section of ['Hand', 'Board', 'Play project']) {
    test(section + ' search and Done ignore an immediate repeat and restore the list at ' + width, async t => {
      Object.assign(screen, {width, height});
      const {tap, id, start, root} = await game(t);
      await tap(section === 'Play project' ? 'option.0' : 'tab.2');
      if (section === 'Board') await tap('cards.side.board');
      const list = id(section === 'Hand' ? 'cards.hand' : section === 'Board' ? 'cards.played' : 'cards.picker');
      const control = (name: string) => list.querySelector<HTMLElement>('[data-id="filters.' + name + '"]')!;
      const capture = Reflect.get(native(root), 'onStartShouldSetResponderCapture');
      async function pressOnce(name: string) {
        const press = start(control(name));
        await press.end(0, true);
        const release = press.event(0, 0, 0).nativeEvent;
        const repeat = (pageX: number) => capture({nativeEvent: {...release, timestamp: release.timestamp + 80, pageX}});
        assert.equal(repeat(release.pageX), true);
        assert.equal(repeat(release.pageX - 50), false);
      }
      await pressOnce('search');
      await act(() => Reflect.get(native(control('query')), 'onChangeText')('i'));
      await pressOnce('done');
      assert.ok(!control('query'));
      await pressOnce('search');
      assert.equal(Reflect.get(native(control('query')), 'value'), '');
    });
  }
}

test('Web Fit leaves browser scrolling and pinch available on placement and Mars', async t => {
  Object.assign(Platform, {OS: 'web'});
  Object.assign(screen, {width: 375, height: 667});
  const {id, tap, swipe, tab, save} = await game(t, placement);
  for (const index of [0, 1]) {
    if (index) await tap('tab.1');
    const page = id(index ? 'mars.scroll' : 'turn.scroll');
    const board = page.querySelector<HTMLElement>('[data-id="map.board"]')!;
    await act(() => measure(board, 343, 400));
    for (const mode of ['Zoom', 'Fit', 'Zoom']) {
      const row = native(board.lastElementChild!);
      assert.notEqual(Reflect.get(row, 'scrollEnabled'), false);
      await swipe(board, -90, false);
      tab(index);
      await tap(board.querySelector<HTMLElement>('[aria-label="' + mode + '"]')!);
    }
  }
  assert.equal(save.mock.callCount(), 0);
});
