import assert from 'node:assert/strict';
import {test} from 'node:test';
import {SessionDrafts} from '../src/turnDraft.ts';
import {measure, native} from './draw.ts';
import {app, before, destination, here, home, next, waiting} from './nextGameApp.ts';

for (const feedback of [false, true]) {
  test('only a tap opens the verified table after confirmation, feedback ' + feedback, async t => {
    const {calls, run, take, reply, open, submit, button, press, id, main, text} = await app(t, {...home, pilot: feedback});
    await open();
    const move = await submit();
    assert.deepEqual(move.body, {id: here.id, requestId: 'gain', action: {type: 'option'}});
    assert.equal(calls.length, 0);
    await run(() => move.reply(waiting));
    const watch = take('/changes');
    assert.deepEqual(watch.body, {id: here.id, marker: waiting.marker});
    assert.equal(!!id('move.changes'), feedback);
    assert.match(text(), /luna’s turn/);
    assert.ok(!button('Next game'));
    const games = feedback ? [here, next, {...next, id: 'three'}, {...next, id: 'four'}] : home.games;
    await reply('/home', {...home, games});
    const label = feedback ? 'Your move in 3 games' : 'Your move in 1 game';
    assert.ok(text().includes(label));
    assert.ok(button(label));
    assert.ok(!watch.signal.aborted);
    assert.equal(calls.length, 0);
    const go = button('Next game');
    assert.ok(go.querySelector('[data-icon="arrow-forward"]'));
    assert.ok(native(go).style.minHeight >= 44);
    const row = id('next.row');
    await run(() => measure(row, 343, 78));
    const scroll = id('waiting.scroll');
    const inset = Object.assign({}, ...Reflect.get(native(scroll), 'contentContainerStyle')).paddingBottom;
    const margin = native(scroll).style.marginBottom;
    assert.ok(margin >= native(row).style.bottom + 78);
    assert.ok(inset + margin >= native(row).style.bottom + 78);
    await press(go);
    assert.ok(watch.signal.aborted);
    for (const [path, body, data] of [
      ['/home', {}, home], ['/view', {id: next.id, supportsStackRanking: true}, destination], ['/view', {id: here.id, supportsStackRanking: true}, waiting],
    ] as const) {
      assert.deepEqual(calls[0].body, body);
      assert.doesNotMatch(main.innerHTML, /terra|Second|Gain plants|Take plants/);
      assert.match(text(), /Checking/);
      assert.ok(button('Next game') === go);
      assert.ok(Reflect.get(native(go), 'disabled'));
      assert.ok(Reflect.get(native(go), 'accessibilityState').disabled);
      await reply(path, data);
    }
    assert.deepEqual(take('/changes').body, {id: next.id, marker: destination.marker});
    assert.equal(calls.length, 0);
    assert.ok(id('seat.green') && id('turn.submit'));
    assert.match(text(), /terra/);
    assert.ok(!button('Next game') && !id('move.changes'));
    await press(button('Back to games'));
    await reply('/home', home);
    assert.ok(id('lobby.open'));
  });
}

test('the waiting list keeps its measured viewport through Cards and a recount, then releases it for zero', async t => {
  const {Keyboard} = await import('react-native');
  const prior = Keyboard.addListener;
  const keys = new Map<string, () => void>();
  Object.assign(Keyboard, {addListener(key: string, listener: () => void) {
    keys.set(key, listener);
    return {remove: () => keys.delete(key)};
  }});
  t.after(() => {Keyboard.addListener = prior;});
  const {calls, open, submit, run, take, reply, press, button, id} = await app(t);
  await open();
  const move = await submit();
  await run(() => move.reply(waiting));
  const watch = take('/changes');
  const list = () => id('waiting.scroll');
  const scroll = list();
  const viewport = () => [native(scroll).style.marginBottom,
    Object.assign({}, ...Reflect.get(native(scroll), 'contentContainerStyle')).paddingBottom];
  const original = viewport();
  await reply('/home', home);
  await run(() => measure(id('next.row'), 343, 112));
  const measured = viewport();
  assert.ok(measured[0] >= native(id('next.row')).style.bottom + 112);
  const stale = button('Next game');
  for (const tab of ['tab.2', 'tab.0']) {
    await press(id(tab));
    assert.ok(!id('next.row'));
    assert.ok(scroll === list());
    assert.deepEqual(viewport(), measured);
    if (tab === 'tab.2') {
      await run(keys.get('keyboardWillShow')!);
      assert.deepEqual(viewport(), measured);
      await run(keys.get('keyboardWillHide')!);
    }
  }
  await press(stale);
  assert.deepEqual(calls.map(call => call.path), ['/home']);
  await reply('/home', home);
  assert.deepEqual(viewport(), measured);
  await run(() => measure(id('next.row'), 343, 57));
  assert.equal(viewport()[0], measured[0] - 55);
  const resized = viewport();
  await run(() => watch.reply({changed: true}));
  assert.ok(!id('next.row'));
  assert.deepEqual(viewport(), resized);
  await reply('/view', {...waiting, marker: '8:2:v2'});
  take('/changes');
  assert.deepEqual(viewport(), resized);
  await reply('/home', {...home, games: [here]});
  assert.ok(!id('next.row'));
  assert.deepEqual(viewport(), original);
  assert.equal(calls.length, 0);
});

for (const result of ['empty', 'blocked']) {
  test('a shorter check holds the measured waiting row until the queue is ' + result, async t => {
    const {open, submit, run, take, reply, press, button, id, text, calls} = await app(t);
    await open();
    const move = await submit();
    await run(() => move.reply(waiting));
    take('/changes');
    await reply('/home', home);
    const minimum = () => native(id('next.row')).style.minHeight;
    const original = minimum();
    await run(() => measure(id('next.row'), 343, 57));
    await press(button('Next game'));
    assert.equal(minimum(), 57);
    await reply('/home', {...home, games: [here, {...next, id: 'third'}]});
    take('/changes');
    assert.equal(minimum(), original);
    await run(() => measure(id('next.row'), 343, 114));
    await press(button('Next game'));
    assert.equal(minimum(), 114);
    if (result === 'blocked') {
      t.mock.method(SessionDrafts.prototype, 'canSwitch', () => false, {times: 1});
      await reply('/home', home);
      take('/changes');
      assert.equal(text(id('next.row')), 'Go back to My games to open the next game.');
      assert.equal(minimum(), 51);
      assert.ok(!button('Next game'));
      const margin = () => native(id('waiting.scroll')).style.marginBottom;
      const held = margin();
      await run(() => measure(id('next.row'), 343, 57));
      assert.equal(margin(), held - (114 - 57));
      assert.ok(!button('Next game'));
      assert.equal(calls.length, 0);
      return;
    }
    await reply('/home', {...home, games: [here]});
    assert.ok(!id('next.row'));
  });
}

test('a new Turn cannot count the previous view while its replacement is loading', async t => {
  const {calls, open, submit, run, take, reply, press, button, id} = await app(t);
  await open();
  const move = await submit();
  await run(() => move.reply(waiting));
  const watch = take('/changes');
  await reply('/home', home);
  assert.ok(button('Next game'));
  await run(() => watch.reply({changed: true}));
  assert.ok(!button('Next game'));
  await press(button('Cards'));
  await press(id('tab.0'));
  assert.deepEqual(calls.map(c => c.path), ['/view']);
  await reply('/view', {...waiting, marker: '8:2:v2'});
  assert.deepEqual(calls.map(c => c.path), ['/changes', '/home']);
});

test('the waiting row keeps a read-only retry available while this game is delayed', async t => {
  const {open, submit, run, take, reply, press, button, id, text} = await app(t);
  await open();
  const move = await submit();
  await run(() => move.reply(waiting));
  take('/changes');
  await reply('/home', home);
  await press(button('Next game'));
  await reply('/home', home);
  await reply('/view', destination);
  await reply('/view', {}, 503);
  assert.ok(button('Updates delayed. Retry'));
  assert.ok(id('next.row'));
  assert.match(text(id('next.row')), /Retry/);
  assert.ok(!button('Next game'));
});

for (const status of [0, 400]) {
  test('a refresh cannot qualify a wait after ' + (status ? 'a rejected move' : 'opening'), async t => {
    const {calls, open, submit, run, take, reply, button, text} = await app(t);
    await open();
    if (status) {
      const move = await submit();
      await run(() => move.reply({message: 'Rejected'}, status));
    }
    await run(() => take('/changes').reply({changed: true}));
    await reply('/view', waiting);
    assert.match(text(), /luna’s turn/);
    assert.ok(!button('Next game'));
    assert.deepEqual(calls.map(c => c.path), ['/changes']);
  });
}

test('a pull of the hand that never ends cannot hold back the next move', async t => {
  const {Platform} = await import('react-native');
  const prior = Platform.OS;
  Object.assign(Platform, {OS: 'ios'});
  t.after(() => Object.assign(Platform, {OS: prior}));
  const {open, id, press, run, take, reply} = await app(t);
  const cardsInHand = [{name: 'Mine'}, {name: 'Birds'}];
  await open({...waiting, cardsInHand});
  await press(id('tab.2'));
  const send = (event: string, y: number) => run(() => Reflect.get(native(id('cards.scroll')), event)({nativeEvent: {contentOffset: {y}}}));
  await send('onScrollBeginDrag', 0);
  await send('onScroll', -105);
  await run(() => take('/changes').reply({changed: true}));
  await reply('/view', {...before, requestId: 'new', marker: '8:2:v2', cardsInHand});
  await press(id('tab.0'));
  await run(() => t.mock.timers.tick(500));
  assert.ok(!Reflect.get(native(id('turn.submit')), 'disabled'));
});

for (const run of [
  {name: 'begins late', list: 'cards.scroll', drag: [['onScrollBeginDrag', 0], ['onScroll', -105]], held: false},
  {name: 'ends late', list: 'cards.scroll', drag: [['onScrollEndDrag', -40]], held: true},
] as const) {
  test('a pull behind another tab that ' + run.name + ' leaves the pull in front alone', async t => {
    const {Platform} = await import('react-native');
    const prior = Platform.OS;
    Object.assign(Platform, {OS: 'ios'});
    t.after(() => Object.assign(Platform, {OS: prior}));
    const {open, id, press, run: job} = await app(t);
    const send = (list: string, event: string, y: number) =>
      job(() => Reflect.get(native(id(list)), event)({nativeEvent: {contentOffset: {y}}}));
    await open({...before, cardsInHand: [{name: 'Mine'}, {name: 'Birds'}]});
    await press(id('tab.2'));
    await press(id('tab.0'));
    if (run.held) {
      await send('turn.scroll', 'onScrollBeginDrag', 0);
      await send('turn.scroll', 'onScroll', -105);
    }
    for (const [event, y] of run.drag) await send(run.list, event, y);
    await job(() => t.mock.timers.tick(1500));
    assert.equal(!!Reflect.get(native(id('turn.submit')), 'disabled'), run.held);
  });
}

test('a pull of the project list ends when the payment covers it', async t => {
  const {Platform} = await import('react-native');
  const prior = Platform.OS;
  Object.assign(Platform, {OS: 'ios'});
  t.after(() => Object.assign(Platform, {OS: prior}));
  const {open, id, press, run} = await app(t);
  const mine = {name: 'Mine', calculatedCost: 4};
  await open({...before, cardsInHand: [mine], waitingFor: {type: 'projectCard', title: 'Play project card', buttonLabel: 'Play', cards: [mine],
    paymentOptions: {}}});
  const send = (event: string, y: number) => run(() => Reflect.get(native(id('turn.scroll')), event)({nativeEvent: {contentOffset: {y}}}));
  await send('onScrollBeginDrag', 0);
  await send('onScroll', -105);
  await press(id('select.Mine'));
  assert.ok(id('payment.scroll'));
  await run(() => t.mock.timers.tick(1500));
  assert.ok(!Reflect.get(native(id('turn.submit')), 'disabled'));
});
