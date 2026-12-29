import assert from 'node:assert/strict';
import {test, type TestContext} from 'node:test';
import {native} from './draw.ts';
import {app, before, destination, home} from './nextGameApp.ts';

const {afterScreen} = await import('../src/afterScreen.ts');

// Holds the work the app puts off until the screen is up, so a test can look at the time before it.
function hold(t: TestContext) {
  const ahead = new Set<() => void>();
  Object.assign(globalThis, {ahead});
  t.after(() => Object.assign(globalThis, {ahead: undefined}));
  return ahead;
}
// Lets a test report what the keyboard does.
async function keyboard(t: TestContext) {
  const {Keyboard} = await import('react-native');
  const prior = Keyboard.addListener;
  t.after(() => {Keyboard.addListener = prior;});
  const events = new Map<string, Set<(event: object) => void>>();
  Object.assign(Keyboard, {addListener: (name: string, listener: () => void) => {
    const listeners = events.get(name) ?? new Set();
    events.set(name, listeners.add(listener));
    return {remove: () => listeners.delete(listener)};
  }});
  return events;
}
const later = (work: Set<() => void>) => () => {
  const due = [...work];
  work.clear();
  due.forEach(job => job());
};

const choosing = {...before, cardsInHand: [{name: 'Birds', calculatedCost: 10}],
  game: {...before.game, spaces: [{id: '03', x: 4, y: 0, bonus: [], spaceType: 'land'}]},
  waitingFor: {type: 'or', title: 'Take your first action', buttonLabel: 'Choose', options: [{type: 'projectCard', title: 'Standard projects',
    buttonLabel: 'Build', cards: [{name: 'City', calculatedCost: 25, standardProjectCanPayWith: {}, stage: true}]}]}};

test('work put off on a phone runs once after its wait, unless it is cancelled', t => {
  t.mock.timers.enable({apis: ['setTimeout']});
  let runs = 0;
  afterScreen(() => runs++);
  afterScreen(() => runs += 10)?.();
  t.mock.timers.tick(149);
  assert.equal(runs, 0);
  t.mock.timers.tick(1000);
  assert.equal(runs, 1);
});

test('work is not put off on Android', async t => {
  const {Platform} = await import('react-native');
  const prior = Platform.OS;
  Object.assign(Platform, {OS: 'android'});
  t.after(() => Object.assign(Platform, {OS: prior}));
  let runs = 0;
  assert.equal(afterScreen(() => runs++), undefined);
  assert.equal(runs, 1);
});

test('Home shows the list first and takes the game apart after it', async t => {
  const ui = await app(t);
  await ui.open();
  ui.take('/changes');
  const {Keyboard} = await import('react-native');
  const dismiss = t.mock.method(Keyboard, 'dismiss', () => {});
  const work = hold(t);
  await ui.press(ui.button('Back to games'));
  assert.ok(dismiss.mock.callCount());
  const game = ui.id('game.header');
  const stage = game.closest<HTMLElement>('[aria-hidden="true"]');
  assert.deepEqual(native(stage!).style.transform, [{translateX: '100%'}]);
  assert.equal(Reflect.get(native(stage!), 'collapsable'), false);
  assert.ok(stage?.hidden && ui.id('lobby.header') && !stage.contains(ui.id('lobby.header')));
  await ui.run(later(work));
  assert.ok(!game.isConnected && !ui.id('game.header'));
  await ui.reply('/home', home);
});

test('a game opened while the last one is still being taken apart starts anew', async t => {
  const ui = await app(t);
  await ui.open();
  ui.take('/changes');
  const work = hold(t);
  await ui.press(ui.button('Back to games'));
  const left = ui.id('game.header');
  await ui.reply('/home', home);
  await ui.open();
  assert.ok(!left.isConnected);
  assert.equal(ui.main.querySelectorAll('[data-id="game.header"]').length, 1);
  assert.equal(ui.id('game.header').closest('[aria-hidden="true"]'), null);
  await ui.run(later(work));
  assert.ok(ui.id('game.header'));
});

test('a game taken apart in the background closes its sheets and no longer reads itself again', async t => {
  const ui = await app(t);
  await ui.open(choosing);
  const watch = ui.take('/changes');
  for (const name of ['option.0', 'select.City', 'turn.submit']) await ui.press(ui.id(name));
  const preview = ui.take('/preview');
  await ui.press(ui.id('tab.2'));
  await ui.press(ui.id('filters.sort'));
  assert.ok(ui.main.querySelector('aside'));
  const work = hold(t);
  await ui.run(() => watch.reply({changed: true}));
  await ui.reply('/view', {}, 404);
  assert.ok(ui.id('game.header') && !ui.main.querySelector('aside'));
  const paths = ui.calls.map(call => call.path);
  await ui.run(() => preview.reply({}, 409));
  assert.deepEqual(ui.calls.map(call => call.path), paths);
  await ui.run(later(work));
});

test('a late preview of a left game never reads into the game opened after it', async t => {
  const ui = await app(t);
  await ui.open(choosing);
  ui.take('/changes');
  for (const name of ['option.0', 'select.City', 'turn.submit']) await ui.press(ui.id(name));
  const preview = ui.take('/preview');
  hold(t);
  await ui.press(ui.button('Back to games'));
  await ui.reply('/home', home);
  ui.take('/changes');
  await ui.press(ui.get('[aria-label^="Open Second,"]'));
  const second = ui.take('/view');

  // The preview fails after the second game arrived and before it is on screen.
  await ui.run(() => {
    second.reply({...destination, version: 'secondVersion'});
    void (async () => {
      for (let i = 0; i < 14; i++) await Promise.resolve();
      preview.reply({}, 409);
    })();
  });
  assert.ok(!ui.calls.some(call => call.path === '/view' && Reflect.get(call.body, 'id') === 'one'));
  assert.ok(ui.id('seat.green'));
});

test('a left game draws nothing more and takes no focus', async t => {
  const {AccessibilityInfo} = await import('react-native');
  const ui = await app(t);
  const work = hold(t);
  await ui.open(choosing);
  ui.take('/changes');
  for (const name of ['option.0', 'select.City']) await ui.press(ui.id(name));
  assert.ok(ui.id('payment.details'));
  const focus = t.mock.method(AccessibilityInfo, 'sendAccessibilityEvent', () => {});
  const ahead = [...work];
  await ui.press(ui.button('Back to games'));
  await ui.run(() => {
    ahead.forEach(job => job());
    t.mock.timers.tick(1000);
  });
  assert.ok(ahead.length > 2 && ui.id('game.header'));
  assert.deepEqual(['cards.scroll', 'mars.scroll', 'stock.closed'].filter(ui.id), []);
  assert.equal(focus.mock.callCount(), 0);
  await ui.run(later(work));
});

test('a left game does not draw your board either', async t => {
  const ui = await app(t);
  const work = hold(t);
  await ui.open(choosing);
  await ui.run(later(work));
  const ahead = [...work];
  assert.equal(ahead.length, 1);
  await ui.press(ui.button('Back to games'));
  await ui.run(() => ahead.forEach(job => job()));
  assert.ok(ui.id('cards.scroll') && !ui.id('board.red'));
});

test('an opened game shows Turn first and has the hidden tabs ready after it', async t => {
  const ui = await app(t);
  const work = hold(t);
  await ui.open({...before, cardsInHand: [{name: 'Birds', calculatedCost: 10}],
    game: {...before.game, spaces: [{id: '03', x: 4, y: 0, bonus: [], spaceType: 'land'}]}});
  const hidden = ['cards.scroll', 'mars.scroll', 'stock.closed'];
  assert.ok(ui.id('turn.submit'));
  assert.deepEqual(hidden.filter(ui.id), []);
  await ui.run(later(work));
  assert.deepEqual(hidden.filter(ui.id), hidden);
  for (const name of hidden) assert.ok(ui.id(name).closest('[aria-hidden="true"]'));
  assert.ok(!ui.id('board.red'));
  await ui.run(later(work));
  assert.ok(ui.id('board.red').closest('[aria-hidden="true"]'));
});

test('your board is not drawn ahead while the hand scrolls', async t => {
  const ui = await app(t);
  const work = hold(t);
  await ui.open({...before, cardsInHand: [{name: 'Birds', calculatedCost: 10}]});
  await ui.press(ui.id('tab.2'));

  // A drag that comes back to where it began is still a drag, and so is a finger that rests on the hand.
  const drag = (name: string, y: number) => ui.run(() => Reflect.get(native(ui.id('cards.scroll')), name)({nativeEvent: {contentOffset: {y}}}));
  for (const y of [40, 0]) await drag('onScroll', y);
  await ui.run(later(work));
  assert.ok(!ui.id('board.red'));
  await drag('onScrollBeginDrag', 0);
  await ui.run(later(work));
  assert.ok(!ui.id('board.red'));
  await drag('onScrollEndDrag', 0);
  await ui.run(later(work));
  assert.ok(!ui.id('board.red'));
  await ui.run(later(work));
  assert.ok(ui.id('board.red'));
});

test('a decision that replaces the hand during a drag still gets your board ready', async t => {
  const ui = await app(t);
  const work = hold(t);
  await ui.open(choosing);
  const watch = ui.take('/changes');
  await ui.press(ui.id('tab.2'));
  await ui.run(() => Reflect.get(native(ui.id('cards.scroll')), 'onScrollBeginDrag')({nativeEvent: {contentOffset: {y: 0}}}));
  await ui.run(() => watch.reply({changed: true}));
  await ui.reply('/view', {...choosing, requestId: 'new'});
  for (let i = 0; i < 3; i++) await ui.run(later(work));
  await ui.press(ui.id('tab.2'));
  for (let i = 0; i < 3; i++) await ui.run(later(work));
  assert.ok(ui.id('board.red'));
  assert.equal(work.size, 0);
});

test('Players keeps its rows between visits and builds them again only to undo a sort', async t => {
  const ui = await app(t);
  await ui.open();
  await ui.press(ui.id('tab.4'));
  const page = ui.id('comparison');
  const scrolls: Array<unknown> = [];
  t.mock.method(window.HTMLElement.prototype, 'scrollTo', function(this: HTMLElement, to: unknown) {
    if (this.contains(page)) scrolls.push(to);
  });
  await ui.press(ui.id('tab.0'));
  await ui.press(ui.id('tab.4'));
  assert.ok(ui.id('comparison') === page);
  assert.deepEqual(scrolls, [{y: 0, animated: false}]);
  await ui.press(ui.id('comparison.sort.tr'));
  assert.ok(Reflect.get(native(ui.id('comparison.sort.tr')), 'accessibilityState').selected);
  await ui.press(ui.id('tab.0'));
  await ui.press(ui.id('tab.4'));
  assert.ok(ui.id('comparison') !== page);
  assert.ok(!Reflect.get(native(ui.id('comparison.sort.tr')), 'accessibilityState').selected);
});

test('the iPhone keyboard gets the room it takes, also when it grows, and gives it back as it leaves', async t => {
  const events = await keyboard(t);
  const ui = await app(t);
  const page = () => ui.main.querySelector<HTMLElement>('[data-id="lobby.header"]')!.parentElement!;
  await ui.run(() => native(page()).onLayout({nativeEvent: {layout: Object.assign({width: 440, height: 860}, {y: 60})}}));
  const room = [];
  for (const [name, screenY] of [
    ['keyboardDidShow', 600],
    ['keyboardDidChangeFrame', 530],
    ['keyboardWillHide', 920],
    ['keyboardDidChangeFrame', 920],
    ['keyboardDidShow', 540],
    ['keyboardDidHide', 920],
  ] as const) {
    await ui.run(() => events.get(name)!.forEach(tell => tell({endCoordinates: {screenY}})));
    room.push(native(page()).style.paddingBottom);
  }
  assert.deepEqual(room, [320, 390, 0, 0, 380, 0]);
});

for (const platform of ['ios', 'android']) {
  test('search asks for the keyboard and shows its matches on ' + platform, async t => {
    const {Platform} = await import('react-native');
    const events = await keyboard(t);
    const ui = await app(t);
    const prior = Platform.OS;
    Object.assign(Platform, {OS: platform});
    t.after(() => Object.assign(Platform, {OS: prior}));
    await ui.open(choosing);
    const watch = ui.take('/changes');
    await ui.press(ui.id('tab.2'));
    const frames = new Set<() => void>();
    t.mock.method(globalThis, 'requestAnimationFrame', (work: () => void) => {
      frames.add(work);
      return work;
    });
    t.mock.method(globalThis, 'cancelAnimationFrame', (work: () => void) => frames.delete(work));
    await ui.press(ui.id('filters.search'));
    const field = ui.id('filters.query');
    assert.equal(Reflect.get(native(field), 'autoFocus'), platform === 'android');
    assert.equal(frames.size, platform === 'android' ? 0 : 1);

    // An iPhone shows the field first and then asks for the keyboard.
    const focus = t.mock.method(field, 'focus', () => {});
    const asks = [...frames];
    await ui.run(() => asks.forEach(ask => ask()));
    assert.equal(focus.mock.callCount(), asks.length);
    frames.clear();
    let looks = 0;
    Object.assign(field, {isFocused: () => looks++ < 0});
    const inner = ui.id('cards.scroll');
    Object.assign(inner, {getInnerViewRef: () => inner});
    const counts = [];
    for (const [name, screenY] of [
      ['keyboardDidShow', 400],
      ['keyboardDidChangeFrame', 340],
      ['keyboardDidChangeFrame', 667],
    ] as const) {
      looks = 0;
      await ui.run(() => events.get(name)?.forEach(tell => tell({endCoordinates: {screenY}})));
      const now = looks;
      await ui.run(() => frames.forEach(work => work()));
      frames.clear();
      counts.push([now, looks]);
    }
    assert.deepEqual(counts, platform === 'android' ? [[1, 1], [0, 0], [0, 0]] : [[0, 1], [0, 1], [0, 0]]);

    // The game can close before the field asks.
    const work = hold(t);
    await ui.run(() => watch.reply({changed: true}));
    await ui.reply('/view', {}, 404);
    focus.mock.resetCalls();
    await ui.run(() => asks.forEach(ask => ask()));
    assert.equal(focus.mock.callCount(), 0);
    await ui.run(later(work));
  });
}
