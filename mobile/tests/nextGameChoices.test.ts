import assert from 'node:assert/strict';
import {test} from 'node:test';
import {emptyPayment} from '../src/game.ts';
import {SessionDrafts} from '../src/turnDraft.ts';
import {measure, native, screen} from './draw.ts';
import {app, before, destination, here, home, next, waiting} from './nextGameApp.ts';

type App = Awaited<ReturnType<typeof app>>;
const drafting = {phase: 'drafting'};
const prompt = {type: 'card', title: 'Select a card to keep', buttonLabel: 'Select', min: 1, max: 1,
  cards: [{name: 'Birds'}, {name: 'Mine'}]};
const pack = {...destination, game: {...destination.game, ...drafting}, waitingFor: prompt};
const payment = {...destination, waitingFor: {type: 'payment', title: 'Pay for power', buttonLabel: 'Pay', amount: 8, paymentOptions: {}}};
const city = {...destination, waitingFor: {type: 'or', title: 'Take your first action', buttonLabel: 'Choose',
  options: [{type: 'projectCard', title: 'Standard projects', buttonLabel: 'Build',
    cards: [{name: 'City', calculatedCost: 25, standardProjectCanPayWith: {}, stage: true}]}]}};

async function back(ui: App, lobby: object) {
  await ui.press(ui.button('Back to games'));
  await ui.reply('/home', lobby);
}

function checked(ui: App, name: string) {
  return !!Reflect.get(native(ui.id('select.' + name)), 'accessibilityState').checked;
}

for (const block of ['pending preview', 'unresolved move', 'stale pick']) {
  test(block + ' keeps the first game blocked through a refresh without skipping or losing the choice', async t => {
    const lobby = {...home, games: [here, block === 'stale pick' ? {...next, ...drafting} : next, {...next, id: 'three', title: 'Third'}]};
    const ui = await app(t, lobby);
    const {open, take, run, submit, id, button, press, reply, calls, text} = ui;
    if (block === 'pending preview') {
      await open(city, next.title);
      take('/changes');
      await press(id('option.0'));
      await press(id('select.City'));
      await press(id('turn.submit'));
      const initial = take('/preview');
      assert.ok(button('Checking choices'));
      await back(ui, lobby);
      await run(() => initial.reply({boundary: 'draw'}));
      await open(city, next.title);
      assert.deepEqual(take('/preview').body, initial.body);
      assert.ok(button('Checking choices'));
      take('/changes');
    } else if (block === 'unresolved move') {
      await open(payment, next.title);
      const lost = await submit();
      await run(() => lost.reply({}, 503));
      await reply('/view', {}, 503);
      assert.ok(id('turn.submit').closest('[aria-hidden="true"]'));
    } else {
      await open(pack, next.title);
      take('/changes');
      await press(id('select.Mine'));
      assert.ok(checked(ui, 'Mine'));
    }
    await back(ui, lobby);
    await open();
    const move = await submit();
    await run(() => move.reply(waiting));
    let watch = take('/changes');
    await reply('/home', lobby);
    if (block === 'stale pick') {
      await press(button('Next game'));
      assert.ok(watch.signal.aborted);
      await reply('/home', lobby);
      assert.deepEqual(calls[0].body, {id: next.id, supportsStackRanking: true});
      await reply('/view', {...pack, requestId: 'new pack'});
      assert.equal(text(id('next.row')), 'Go back to My games to open the next game.');
      watch = take('/changes');
    }
    assert.ok(!button('Next game'));
    assert.equal(calls.length, 0);
    await run(() => watch.reply({changed: true}));
    await reply('/view', {...waiting, marker: '8:2:v2'});
    assert.deepEqual(take('/changes').body, {id: here.id, marker: '8:2:v2'});
    await reply('/home', lobby);
    assert.ok(!id('next.row'));
    assert.match(text(), /luna’s turn/);
    assert.equal(calls.length, 0);
    await back(ui, lobby);
    if (block === 'pending preview') {
      await open(city, next.title);
      assert.equal(Reflect.get(take('/preview').body, 'id'), next.id);
    } else if (block === 'stale pick') {
      await open(pack, next.title);
      assert.ok(checked(ui, 'Mine'));
    } else {
      await open(payment, next.title);
      assert.match(text(), /“Pay” is still pending. Review before retrying/);
    }
    take('/changes');
    assert.equal(calls.length, 0);
  });
}

for (const draft of [false, true]) {
  test('only deliberate input submits ' + (draft ? 'a restored Draft' : 'an affordable payment') + ' after slow reads', async t => {
    Object.assign(screen, {width: draft ? 440 : 375, height: draft ? 956 : 667, fontScale: 1.6});
    let now = 100;
    t.mock.method(performance, 'now', () => now);
    const target = draft ? pack : payment;
    const lobby = {...home, games: [{...here, ...drafting}, {...next, phase: target.game.phase}]};
    const ui = await app(t, lobby);
    const {open, id, button, press, submit, take, run, reply, calls, main} = ui;
    if (draft) {
      await open(pack, next.title);
      take('/changes');
      await press(id('select.Mine'));
      await back(ui, lobby);
    }
    const source = {...before, game: {...before.game, ...drafting}, waitingFor: prompt};
    const owner = {...before.thisPlayer, needsToDraft: false};
    const accepted = {...waiting, thisPlayer: owner, players: [owner, before.players[1]],
      game: source.game, draftedCards: [{name: 'Birds'}]};
    await open(source);
    const saves = t.mock.method(SessionDrafts.prototype, 'save');
    await press(id('select.Birds'));
    const move = await submit();
    assert.equal(saves.mock.callCount(), 1);
    assert.deepEqual(move.body, {id: here.id, requestId: source.requestId, action: {type: 'card', cards: ['Birds']}});
    await run(() => move.reply(accepted));
    assert.deepEqual(saves.mock.calls[1].arguments[2].draft, {});
    const watch = take('/changes');
    await reply('/home', lobby);
    assert.ok(!id('move.resources'));
    const go = button('Next game');
    go.focus();
    assert.ok(button('Your move in 1 game'));
    await run(() => measure(id('next.row'), screen.width - 32, 112));
    const scroll = button('Recent activity').parentElement!.parentElement!;
    const inset = Object.assign({}, ...Reflect.get(native(scroll), 'contentContainerStyle')).paddingBottom;
    const margin = native(scroll).style.marginBottom;
    assert.ok(margin >= native(id('next.row')).style.bottom + 112);
    assert.ok(inset + margin >= native(id('next.row')).style.bottom + 112);

    const tap = ui.advanceInput(500);
    const touch = (timestamp: number) => ({timestamp, pageX: 310, pageY: 535});
    const fire = (node: HTMLElement, event: object, handler = 'onPress') =>
      run(() => Reflect.get(native(node), handler)({nativeEvent: event}));
    await fire(go, touch(tap));
    assert.ok(watch.signal.aborted);
    await fire(go, touch(tap + 60));
    for (const [path, body, data] of [
      ['/home', {}, lobby], ['/view', {id: next.id, supportsStackRanking: true}, target], ['/view', {id: here.id, supportsStackRanking: true}, accepted], ['/home', {}, lobby],
    ] as const) {
      assert.deepEqual(calls.map(c => c.body), [body]);
      assert.doesNotMatch(main.innerHTML, /terra|Second|Pay for power|select.Mine/);
      now += 500;
      await reply(path, data);
    }
    const current = take('/changes');
    assert.deepEqual(current.body, {id: next.id, marker: target.marker});
    assert.ok(!go.isConnected && document.activeElement !== go);
    assert.ok(!id('next.row') && !id('seat.red') && id('seat.green'));
    assert.ok(!id('move.resources') && !ui.get('[data-role="alert"]'));
    if (draft) {
      assert.ok(checked(ui, 'Mine'));
      assert.ok(!checked(ui, 'Birds'));
    } else {
      assert.match(ui.text(), /Pay 8\u00a0M€/);
    }
    const buttonNow = id('turn.submit');
    assert.ok(!Reflect.get(native(buttonNow), 'disabled'));
    const commit = ui.advanceInput(2000);
    await fire(buttonNow, touch(commit + 50));
    await fire(buttonNow, {timestamp: commit + 100, pageX: 10, pageY: 10});
    now += 349;
    await fire(buttonNow, {detail: 0});
    await fire(buttonNow, touch(commit - 10), 'onPressIn');
    now += 151;
    await fire(buttonNow, touch(commit + 500));
    await run(() => Reflect.get(native(buttonNow), 'onPress')({
      nativeEvent: {...touch(commit + 500), identifier: 0},
      touchHistory: {touchBank: [{startTimeStamp: commit - 10}]},
    }));
    const keyDown = {key: ' ', timeStamp: commit + 300};
    const click = {detail: 0, timeStamp: commit + 500};
    await fire(buttonNow, {...keyDown, key: 'Enter'}, 'onPressIn');
    await fire(buttonNow, {...click, timeStamp: commit + 300});
    await fire(buttonNow, click);
    assert.equal(calls.length, 0);
    await fire(buttonNow, {key: 'Enter', timeStamp: commit + 510}, 'onPressOut');
    await fire(buttonNow, keyDown, 'onPressIn');
    await fire(buttonNow, click);
    assert.equal(calls.length, 0);
    const release = Reflect.get(native(buttonNow), 'onPress');
    await fire(buttonNow, {...keyDown, timeStamp: commit + 500}, 'onPressIn');
    await press(id('tab.2'));
    assert.ok(buttonNow.closest('[aria-hidden="true"]'));
    await fire(buttonNow, {detail: 0});
    assert.deepEqual(calls.map(c => c.path), []);
    assert.ok(!current.signal.aborted);
    await press(id('tab.0'));
    await run(() => release({nativeEvent: touch(commit + 550)}));
    await fire(id('turn.submit'), click);
    assert.deepEqual(calls.map(c => c.path), []);
    await fire(id('turn.submit'), draft ? {detail: 0} : touch(commit + 600));
    const action = draft ? {type: 'card', cards: ['Mine']} : {type: 'payment', payment: {...emptyPayment(), megacredits: 8}};
    assert.deepEqual(take('/move').body, {id: next.id, requestId: target.requestId, action});
    assert.ok(current.signal.aborted);
    assert.equal(calls.length, 0);
  });
}
