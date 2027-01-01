import assert from 'node:assert/strict';
import {test} from 'node:test';
import {act, cloneElement, createElement as h} from 'react';
import {pressGuard} from '../src/turnDraft.ts';
import {draw, native, recapLayout, screen} from './draw.ts';
import type {PlayerView} from '../src/game.ts';

const {default: PlaySession} = await import('../src/PlaySession.tsx');

function game() {
  const player = {name: 'Sol', color: 'red', megacredits: 25, steel: 2, steelValue: 2,
    tags: {}, tableau: [{name: 'Helion'}], terraformRating: 20, isActive: true};
  return {color: 'red', thisPlayer: player, players: [player, {...player, name: 'Luna', color: 'green'}],
    cardsInHand: [{name: 'Mine'}], dealtProjectCards: [], preludeCardsInHand: [], draftedCards: [], requestId: 'one',
    game: {generation: 2, phase: 'action', gameOptions: {}, temperature: -20, oxygenLevel: 5,
      oceans: 4, milestones: [], awards: [], spaces: [], passedPlayers: []},
    waitingFor: {type: 'or', title: 'Take your first action', buttonLabel: 'Choose', options: [
      {type: 'projectCard', title: 'Play project card', buttonLabel: 'Play', cards: [{name: 'Mine', calculatedCost: 4}]},
    ]}, turnWindow: {scope: 'turn', boundary: 'first', actions: {}, entries: []}} as unknown as PlayerView;
}

function play(view: PlayerView, busy = false) {
  const unexpected = () => assert.fail('An old gesture must not send a move or change screens');
  return h(PlaySession, {view, busy, service: 'local', account: 'sol', table: 'one', title: 'Test',
    onSubmit: unexpected, save() {}, onBack: unexpected, onRematch: unexpected, async onRefresh() {},
    onPreview: unexpected, onPreviewFailure: unexpected});
}

function hold(node: HTMLElement) {
  const press = Reflect.get(native(node), 'onPress');
  assert.equal(typeof press, 'function');
  return () => act(() => {press({nativeEvent: {timestamp: Date.now() + 1000, detail: 0}});});
}

test('opening stock retires pending confirmations and dismissing it keeps the payment', async t => {
  const {id, tap, text} = await draw(t, play(game()));
  await tap('option.0');
  await tap('select.Mine');
  await tap('payment.split.1');
  const submit = hold(id('turn.submit'));
  const replace = hold(id('payment.split.0'));
  const amount = text(id('turn.actions'));
  await tap('game.stock');
  await submit();
  await replace();
  await tap('stock.dismiss');
  await submit();
  assert.equal(text(id('turn.actions')), amount);
  assert.ok(id('payment.scroll'));
});

for (const exit of ['cancel', 'Back', 'tab', 'stock', 'offer', 'split', 'busy']) {
  test('a Custom counter cannot change a payment after ' + exit, async t => {
    const view = game();
    const {id, tap, get, text, render} = await draw(t, play(view));
    await tap('option.0');
    await tap('select.Mine');
    await tap('payment.split.1');
    await tap('payment.custom');
    const submit = hold(id('turn.submit'));
    const mix = hold(id('payment.split.0'));
    const increment = hold(get('[aria-label^="Increase Steel"]'));
    if (exit === 'cancel') await tap('payment.cancel');
    if (exit === 'Back') await tap('payment.change');
    if (exit === 'tab') {
      await tap('tab.1');
      await tap('tab.0');
    }
    if (exit === 'stock') {
      await tap('game.stock');
      await tap('stock.dismiss');
    }
    if (exit === 'offer') await render(play({...view, requestId: 'two'}));
    if (exit === 'split') await tap('payment.split.0');
    if (exit === 'busy') await render(play(view, true));
    const before = text();
    await submit();
    await mix();
    await increment();
    assert.equal(text(), before);
  });
}

test('a choice behind the resource table stays unchanged after an outside tap', async t => {
  const {id, tap} = await draw(t, play(game()));
  const choose = hold(id('option.0'));
  await tap('game.stock');
  await choose();
  await tap('tab.2');
  assert.ok(!id('stock.table'));
  assert.ok(Reflect.get(native(id('tab.0')), 'accessibilityState').selected);
  assert.ok(!id('select.Mine'));
});

test('a Recap disclosure belongs to its turn and keeps its snapshot at maximum text', async t => {
  screen.fontScale = 3.571;
  const view = game();
  view.turnWindow!.entries.push({text: 'Earlier entry', actor: 'green', generation: 2, ordinal: 0, timestamp: 0, private: false});
  recapLayout.room = 0;
  const {id, tap, render, text} = await draw(t, play(view));
  await tap('recap.toggle');
  const fresh = structuredClone(view);
  fresh.turnWindow!.entries.push({text: 'Fresh entry', actor: 'green', generation: 2, ordinal: 1, timestamp: 1, private: false});
  await render(play(fresh));
  await tap('option.0');
  await tap('choice.change');
  assert.match(text(id('recap.panel')), /Earlier entry/);
  assert.doesNotMatch(text(id('recap.panel')), /Fresh entry/);
  const fold = hold(id('recap.toggle'));
  fresh.turnWindow!.boundary = 'second';
  await render(play({...fresh}));
  assert.doesNotMatch(text(id('recap.panel')), /Fresh entry/);
  await fold();
  assert.doesNotMatch(text(id('recap.panel')), /Fresh entry/);
});

test('a staged project keeps its paid amount and rejects a late confirmation under stock', async t => {
  const view = game();
  view.waitingFor = {type: 'card', title: 'Play a Prelude', min: 1, max: 1, buttonLabel: 'Play',
    cards: [{name: 'Ecology Experts', stage: true}]};
  let previews = 0;
  const {id, tap, text} = await draw(t, cloneElement(play(view), {
    onPreview: async actions => {
      previews++;
      if (actions.length === 1) return {prompt: {type: 'projectCard', title: 'Play project card', buttonLabel: 'Play',
        cards: [{name: 'Cloud Seeding', calculatedCost: 11}]}};
      return {prompt: {type: 'player', title: 'Choose player', players: ['red', 'green'], buttonLabel: 'Choose'}};
    },
  }));
  await tap('select.Ecology Experts');
  await hold(id('turn.submit'))();
  await tap('select.Cloud Seeding');
  const next = hold(id('stage.next'));
  await tap('game.stock');
  await next();
  await tap('stock.dismiss');
  await next();
  assert.equal(previews, 1);
  await hold(id('stage.next'))();
  assert.match(text(id('stage.scroll')), /Cloud Seeding.*11 M€/);
});

test('the table covers History without unmounting the current generation', async t => {
  const {id, tap} = await draw(t, cloneElement(play(game()), {
    history: () => h('span', {'data-id': 'generation'}, 'Generation 2'),
  }));
  await tap('tab.3');
  const list = id('generation');
  await tap('game.stock');
  assert.ok(list.closest('[aria-hidden="true"]'));
  await tap('stock.dismiss');
  assert.equal(list, id('generation'));
  assert.ok(!list.closest('[aria-hidden="true"]'));
});

test('an in-flight preview can finish while the resource table is open', async t => {
  const view = game();
  view.waitingFor = {type: 'card', title: 'Play a Prelude', min: 1, max: 1, buttonLabel: 'Play',
    cards: [{name: 'Ecology Experts', stage: true}]};
  const {promise, resolve} = Promise.withResolvers<import('../src/moveFlow.ts').Preview>();
  const {id, tap} = await draw(t, cloneElement(play(view), {onPreview: () => promise}));
  await tap('select.Ecology Experts');
  await hold(id('turn.submit'))();
  await tap('game.stock');
  await act(async () => {
    resolve({prompt: {type: 'projectCard', title: 'Play project card', buttonLabel: 'Play',
      cards: [{name: 'Cloud Seeding', calculatedCost: 11}]}});
    await promise;
  });
  await tap('stock.dismiss');
  assert.ok(id('select.Cloud Seeding'));
});

test('a previous Custom callback cannot replace the new recommendation after a stock refresh', async t => {
  const view = game();
  view.waitingFor = {type: 'payment', amount: 12, title: 'Choose payment', buttonLabel: 'Pay', paymentOptions: {steel: true}};
  const {id, render, text} = await draw(t, play(view));
  const custom = hold(id('payment.custom'));
  const next = structuredClone(view);
  next.thisPlayer.steel = 6;
  await render(play(next));
  const amount = text(id('turn.actions'));
  assert.match(amount, /Pay 0\sM€/);
  await custom();
  assert.equal(text(id('turn.actions')), amount);
});

test('the disabled project action fits a short phone at maximum text and still names the card choice', async t => {
  Object.assign(screen, {width: 375, height: 667, fontScale: 3.571});
  const {id, tap, text} = await draw(t, play(game()));
  await tap('option.0');
  const button = id('turn.submit');
  assert.equal(text(button), 'Choose');
  assert.equal(button.getAttribute('aria-label'), 'Choose card');
  assert.equal(Reflect.get(native(button), 'disabled'), true);
  await tap('select.Mine');
  assert.equal(Reflect.get(native(id('turn.submit')), 'disabled'), false);
});

test('opening a card reader preserves the scrolled rival seats without opening stock', async t => {
  screen.fontScale = 1.8;
  const view = game();
  for (const color of ['blue', 'yellow', 'black']) {
    view.players.push({...view.players[1], name: color, color});
  }
  const {id, tap, get} = await draw(t, play(view));
  await tap('tab.2');
  const row = id('cards.seats');
  assert.ok(Reflect.get(native(row), 'snapToInterval'));
  const scrollTo = t.mock.fn();
  Object.assign(row, {scrollTo, scrollLeft: 140});
  const last = id('seat.black');
  const open = Reflect.get(native(id('game.stock')), 'onPress');
  await tap('details.Mine');
  const touch = {timestamp: Date.now() + 2000, pageX: 50, pageY: 120};
  await act(() => Reflect.get(native(last), 'onPress')({nativeEvent: touch}));
  assert.ok(pressGuard.accept(touch.timestamp + 100, touch));
  await tap(get('[aria-label="Close details"]'));
  touch.timestamp += 1000;
  await act(() => open({nativeEvent: touch}));
  assert.ok(pressGuard.accept(touch.timestamp + 100, touch));
  assert.equal(row.scrollLeft, 140);
  assert.equal(scrollTo.mock.callCount(), 0);
  assert.equal(id('seat.black'), last);
  assert.ok(!id('stock.table'));
});

test('the resource table retires all three pending payment replacement choices', async t => {
  const view = game();
  const other = {name: 'Acquired Company', calculatedCost: 10};
  view.cardsInHand.push(other);
  view.waitingFor!.options![0].cards!.push(other);
  const {id, tap, get} = await draw(t, play(view));
  await tap('option.0');
  await tap('select.Mine');
  await tap('tab.2');
  await tap(get('[data-id="cards.hand"] [data-id="details.Acquired Company"]'));
  await tap('card.start');
  const dialog = id('draft.replace');
  const pending = [dialog, id('draft.resume'), get('[aria-label="Keep browsing"]')].map(hold);
  await tap('game.stock');
  for (const press of pending) await press();
  assert.equal(id('draft.replace'), dialog);
  await tap('stock.dismiss');
  for (const press of pending) await press();
  assert.equal(id('draft.replace'), dialog);
  await tap('draft.resume');
  assert.ok(id('payment.scroll'));
});
