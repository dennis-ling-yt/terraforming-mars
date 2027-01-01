import assert from 'node:assert/strict';
import {test} from 'node:test';
import React, {act, createElement as h} from 'react';
import {draw, measure, native, screen} from './draw.ts';
import {emptyPayment, type Card, type PlayerView, type Prompt} from '../src/game.ts';
import {c, layout} from '../src/design.ts';
import type {TurnDraft} from '../src/turnDraft.ts';

const {AccessibilityInfo, Platform, StyleSheet} = await import('react-native');
const listeners = new Map<string, Set<(value: boolean) => void>>();
const readSetting = test.mock.fn(async () => false);
Object.assign(Platform, {Version: '26.0'});
Object.assign(StyleSheet, {flatten: (style: object) => Object.assign({}, ...[style].flat())});
Object.assign(AccessibilityInfo, {
  isReduceTransparencyEnabled: readSetting,
  isDarkerSystemColorsEnabled: readSetting,
  addEventListener(key: string, listener: (value: boolean) => void) {
    if (!listeners.has(key)) listeners.set(key, new Set());
    const set = listeners.get(key)!;
    set.add(listener);
    return {remove: () => set.delete(listener)};
  },
});
const load = globalThis.require;
Object.assign(globalThis, {require: (name: string) => {
  if (name === 'expo') return {requireOptionalNativeModule: () => true};
  if (name === 'expo-glass-effect') return {
    isGlassEffectAPIAvailable: () => true, isLiquidGlassAvailable: () => true,
    GlassView: ({glassEffectStyle}: {glassEffectStyle: string}) => h('i', {'data-glass': glassEffectStyle}),
  };
  return load(name);
}});
const {default: PlaySession} = await import('../src/PlaySession.tsx');
const {decide} = await import('../src/decisions.ts');
const names = ['Power Plant:SP', 'Asteroid:SP', 'Aquifer', 'Greenery', 'City', 'Sell Patents'];
const label = (node: Element) => node.getAttribute('aria-label')!;
const props = (node: Element) => native(node) as ReturnType<typeof native> & {
  accessibilityState: {selected: boolean; disabled: boolean};
  animationType: string;
  contentContainerStyle: {paddingBottom: number};
  onShow: () => void;
  onRequestClose: () => void;
  onPress: (event: {nativeEvent: {timestamp: number}}) => void;
  onResponderGrant: (event: {nativeEvent: {pageY: number}}) => void;
  onResponderRelease: (event: {nativeEvent: {pageY: number}}) => void;
};

function game() {
  const player = {name: 'Sol', color: 'blue', megacredits: 34, cardCost: 3, tableau: [], tags: {}, isActive: true};
  const pick = (title: string, names: string[], min: number, max: number) =>
    ({type: 'card', title, buttonLabel: 'Choose', cards: names.map(name => ({name})), min, max});
  return {
    thisPlayer: player, color: player.color, players: [player], requestId: 'first',
    cardsInHand: [], draftedCards: [], preludeCardsInHand: [], dealtProjectCards: [],
    game: {phase: 'research', generation: 1, gameOptions: {boardName: 'Tharsis'}, passedPlayers: [],
      temperature: -30, oxygenLevel: 0, oceans: 0, spaces: [], milestones: [], awards: []},
    waitingFor: {type: 'initialCards', title: 'Opening', buttonLabel: 'Start', options: [
      pick('Corporation', ['ThorGate', 'CrediCor'], 1, 1), pick('Preludes', ['Loan', 'Mohole'], 2, 2),
      pick('Projects', ['Mine', 'Asteroid'], 0, 2),
    ]},
  } as unknown as PlayerView;
}

function play(view: PlayerView, extra: Partial<React.ComponentProps<typeof PlaySession>> = {}) {
  return h(PlaySession, {service: 'local', account: 'sol', table: 'one', view, title: 'Test', busy: false,
    onSubmit: () => assert.fail('Unexpected move'), save() {}, onBack() {}, onRematch() {}, async onRefresh() {},
    onPreview: () => assert.fail(), onPreviewFailure: () => assert.fail(), ...extra});
}

function order(root: Element) {
  return Array.from(root.querySelectorAll<HTMLElement>('[data-id^="details."]'), item => item.dataset.id!.slice(8));
}

for (const [width, fontScale] of [[440, 1], [375, 1], [375, 1.6]]) {
  test('read-only reference and reader keep the deal at ' + width + ' pt, scale ' + fontScale, async t => {
    Object.assign(screen, {width, fontScale});
    const view = game();
    const drafts: TurnDraft[] = [];
    const options = {save: (draft: TurnDraft) => drafts.push(draft)};
    const {get, id, tap, text, render, main} = await draw(t, play(view, options));
    await tap('select.ThorGate');
    await tap('select.Loan');
    await tap('select.Mohole');
    await tap('select.Mine');
    const deal = id('turn.scroll');
    deal.scrollTop = 345;
    await tap('opening.browse.2');
    const sheet = get('aside');
    assert.ok(sheet && props(id('tab.0')).accessibilityState.selected);
    assert.deepEqual(Array.from(main.querySelectorAll('[data-id^="tab."]'), node => node.getAttribute('aria-label')),
      ['Your turn', 'Mars', 'Cards', 'Players', 'History']);
    assert.doesNotMatch(text(sheet), /Back|Select card|Review opening/);
    assert.match(text(sheet), /ThorGate preview/);
    assert.deepEqual(order(sheet), names);
    const rows = id('details.Power Plant:SP').parentElement!.parentElement!.parentElement!;
    assert.equal(rows.children.length, 6);
    assert.equal(native(rows).style.flexWrap, 'wrap');
    assert.deepEqual(Array.from(rows.children, card => native(card).style.width),
      Array(6).fill(fontScale === 1 ? (width - 44) / 3 : (width - 40) / 2));
    assert.equal(rows.querySelectorAll('[data-id="card-effect"]').length, 6);
    for (const symbol of ['energy', 'temperature', 'oceans', 'greenery^oxygen', 'city', 'cards']) {
      assert.ok(rows.querySelector('[data-art="' + symbol + '"]'), symbol);
    }
    assert.match(label(id('details.Power Plant:SP')), /ThorGate preview 8 megacredits.*11 megacredits/);
    await tap('details.Power Plant:SP');
    const reader = get('aside aside');
    assert.match(text(reader), /Increase energy production one step.*Printed price11 M€.*ThorGate preview8 M€/);
    assert.doesNotMatch(text(reader), /Select card|Play price|Undo|payment/);
    await render(play({...structuredClone(view), requestId: 'renewed'}, options));
    assert.ok(get('aside aside') === reader);
    await act(() => props(reader).onRequestClose());
    assert.ok(get('aside') === sheet && !get('aside aside'));
    await tap('details.Asteroid:SP');
    assert.match(text(get('aside aside')), /Raise the temperature one step/);
    await tap(get('[aria-label="Close details"]'));
    await tap(get('[aria-label="Close Standard projects"]'));
    assert.ok(!get('aside') && id('turn.scroll') === deal);
    assert.equal(deal.scrollTop, 345);
    assert.match(text(), /45 M€ left/);
    assert.equal(drafts.length, 4);
    assert.deepEqual(drafts.at(-1)?.draft.children, {
      0: {cards: ['ThorGate']}, 1: {cards: ['Loan', 'Mohole']}, 2: {cards: ['Mine']},
    });
  });
}

test('printed references work before a pick and with no supported discount', async t => {
  const {id, get, tap, text} = await draw(t, play(game()));
  for (const corp of ['', 'CrediCor']) {
    if (corp) await tap('select.' + corp);
    await tap('opening.browse.2');
    const sheet = get('aside');
    assert.deepEqual(order(sheet), names);
    assert.match(label(id('details.Power Plant:SP')), /Printed price 11 megacredits/);
    assert.doesNotMatch(text(sheet), /preview|refund|returns/);
    await tap('details.City');
    assert.match(text(get('aside aside')), /Place a city tile and increase M€ production one step/);
    assert.doesNotMatch(text(get('aside aside')), /Play price|after payment/);
    await tap(get('[aria-label="Done"]'));
    await act(() => props(sheet).onRequestClose());
    assert.ok(!get('aside'));
  }
});

test('a changed offer dismisses both sheets and discards the reviewed opening', async t => {
  const view = game();
  const {get, tap, render, text} = await draw(t, play(view));
  for (const name of ['ThorGate', 'Loan', 'Mohole']) await tap('select.' + name);
  await act(() => props(get('[data-id="turn.submit"]')).onPress({nativeEvent: {timestamp: Date.now() + 500}}));
  assert.match(text(), /Review your opening.*Confirm opening/);
  await tap('opening.browse.2');
  await tap('details.Power Plant:SP');
  assert.ok(get('aside aside'));
  const next = structuredClone(view);
  next.waitingFor!.options![0].cards![0].isDisabled = true;
  await render(play(next));
  assert.ok(!get('aside'));
  assert.match(text(), /Opening deal.*Choose a corporation/);
  assert.doesNotMatch(text(), /Selected|Confirm opening|ThorGate preview/);
});

test('the top sheet takes focus and a downward swipe dismisses only that sheet', async t => {
  const focus = t.mock.method(AccessibilityInfo, 'sendAccessibilityEvent');
  const {id, get, tap, text} = await draw(t, play(game()));
  t.mock.timers.enable({apis: ['setTimeout']});
  await tap('select.ThorGate');
  await tap('opening.browse.2');
  const reference = get('aside');
  props(reference).onShow();
  assert.equal(focus.mock.calls.at(-1)?.arguments[0], get('aside [data-role="header"]'));
  await tap('details.Sell Patents');
  const reader = get('aside aside');
  assert.match(text(reader), /Discard project cards for 1 M€ each/);
  for (const [sheet, button] of [[reader, 'Close details'], [reference, 'Close Standard projects']] as const) {
    assert.notEqual(props(sheet).animationType, 'slide');
    const header = props(get('[aria-label="' + button + '"]').parentElement!);
    const drag = (pageY: number) => act(() => {
      header.onResponderGrant({nativeEvent: {pageY: 200}});
      header.onResponderRelease({nativeEvent: {pageY}});
    });
    await drag(210);
    assert.ok(sheet.isConnected);
    await drag(300);
    assert.ok(!sheet.isConnected);
    if (sheet === reader) assert.ok(reference.isConnected);
    t.mock.timers.tick(600);
    assert.equal(focus.mock.calls.at(-1)?.arguments[0], id(sheet === reader ? 'details.Sell Patents' : 'opening.browse.2'));
  }
  assert.match(text(), /48 M€ left/);
});

test('the opening covers the safe area while floating tabs clear the last card across contrast changes', async t => {
  const {get, id, tap} = await draw(t, play(game()));
  const panel = id('opening.panel');
  const bar = id('game.tabs');
  assert.ok(panel.contains(id('turn.submit')) && panel.contains(id('opening.browse.2')));
  assert.equal(native(panel).style.backgroundColor, c.bg);
  assert.equal(native(panel).style.paddingHorizontal, layout.gutter);
  assert.equal(native(bar).style.left, layout.gutter);
  assert.equal(native(bar).style.right, layout.gutter);
  assert.equal(native(bar).style.bottom, 20);
  const floating = () => {
    assert.equal(native(bar).style.backgroundColor, c.panel);
    assert.ok(!get('[data-glass]'));
    assert.equal(bar.querySelectorAll('[data-role="tab"]').length, 5);
  };
  floating();
  assert.equal(readSetting.mock.callCount(), 0);
  assert.notEqual(native(bar).style.overflow, 'hidden');
  await act(() => measure(bar, 343, 89));
  assert.ok(native(panel).style.paddingBottom >= 109);
  await tap('tab.2');
  assert.ok(panel.closest('[hidden]'));
  assert.equal(StyleSheet.flatten(props(id('cards.scroll')).contentContainerStyle)?.paddingBottom,
    native(panel).style.paddingBottom);
  floating();
  for (const key of ['reduceTransparencyChanged', 'darkerSystemColorsChanged']) {
    await act(() => listeners.get(key)?.forEach(fn => fn(true)));
    floating();
    await act(() => listeners.get(key)?.forEach(fn => fn(false)));
    floating();
  }
});

function turn(cards: Card[]) {
  const view = game();
  view.game.phase = 'action';
  const standard: Prompt = {type: 'projectCard', title: 'Standard projects', buttonLabel: 'Build', cards};
  view.waitingFor = {type: 'or', title: 'Take your first action', buttonLabel: 'Choose', options: [
    {type: 'card', title: 'Sell patents', buttonLabel: 'Sell', cards: [{name: 'Mine'}]},
    {type: 'option', title: 'Pass for this generation', buttonLabel: 'Pass'}, standard,
  ]};
  return view;
}

for (const [cost, refund] of [[11, 0], [8, 0], [8, 3], [0, 0]]) {
  test('Turn uses the original index and pays ' + cost + ' before a ' + refund + ' rebate', async t => {
    const cards = [{name: 'City', calculatedCost: 20, rebates: [{name: 'CrediCor', amount: 4}]},
      {name: 'Greenery', calculatedCost: 20}, {name: 'Aquifer', calculatedCost: 18},
      {name: 'Power Plant:SP', calculatedCost: cost, standardProjectCanPayWith: {},
        rebates: refund ? [{name: 'Standard Technology', amount: refund}] : undefined},
      {name: 'Asteroid:SP', calculatedCost: 7}];
    const view = turn(cards);
    const original = structuredClone(view.waitingFor);
    const moves: unknown[] = [];
    const {get, id, tap, text} = await draw(t, play(view, {onSubmit: action => moves.push(action)}));
    assert.match(label(id('option.0')), /Sell patents/);
    await tap('option.2');
    assert.deepEqual(order(id('cards.picker')), cost === 0 ? names.slice(0, 5) :
      ['Asteroid:SP', 'Power Plant:SP', 'Aquifer', 'Greenery', 'City']);
    assert.deepEqual(view.waitingFor, original);
    await tap('select.Power Plant:SP');
    assert.ok(text().includes('Pay ' + cost + ' M€'));
    await tap('payment.details');
    assert.ok(text(get('aside')).includes('Play price' + cost + ' M€'));
    if (refund) assert.equal(text(id('reader.rebates')), 'Standard Technology after payment+3 M€');
    else assert.doesNotMatch(text(get('aside')), /after payment/);
    await tap(get('[aria-label="Close details"]'));
    assert.equal(moves.length, 0);
    const timestamp = Date.now() + 500;
    await act(() => {
      props(id('turn.submit')).onPress({nativeEvent: {timestamp}});
      props(id('turn.submit')).onPress({nativeEvent: {timestamp: timestamp + 20}});
    });
    assert.deepEqual(moves, [{type: 'or', index: 2, response: {type: 'projectCard', card: 'Power Plant:SP',
      payment: {...emptyPayment(), megacredits: cost}}}]);
  });
}

test('disabled and unquoted standard projects remain inspectable without an invented payment', async t => {
  const view = turn([{name: 'City', isDisabled: true, calculatedCost: 25}, {name: 'Aquifer'}]);
  const {get, tap, text} = await draw(t, play(view));
  await tap('option.2');
  for (const name of ['City', 'Aquifer']) {
    await tap('select.' + name);
    assert.ok(get('aside'));
    assert.doesNotMatch(text(), /Select card|Pay 0 M€/);
    assert.equal(decide(view, view.waitingFor!.options![2], {cards: [name]}).response, undefined);
    await tap(get('[aria-label="Done"]'));
  }
});

test('changing the quote closes the payment reader and clears the old choice', async t => {
  const view = turn([{name: 'Power Plant:SP', calculatedCost: 8, comparison: 4}]);
  const {get, tap, text, render, id} = await draw(t, play(view));
  await tap('option.2');
  assert.match(label(id('select.Power Plant:SP')), /Play price 8 megacredits/);
  await tap('select.Power Plant:SP');
  await tap('payment.details');
  assert.match(text(get('aside')), /Play price8 M€/);
  await render(play(turn([{name: 'Power Plant:SP', calculatedCost: 11}])));
  assert.ok(!get('aside') && !id('payment.details'));
  await tap('option.2');
  assert.match(label(id('select.Power Plant:SP')), /Play price 11 megacredits/);
});

test('payment, staged review and move recovery scroll clear of the same tabs without submitting', async t => {
  const view = turn([{name: 'Power Plant:SP', calculatedCost: 8, stage: true}]);
  const {id, tap, render, text} = await draw(t, play(view, {onPreview: async () => ({})}));
  const padding = (name: string) => StyleSheet.flatten(props(id(name)).contentContainerStyle)!.paddingBottom;
  await act(() => measure(id('game.tabs'), 343, 90));
  await tap('option.2');
  await tap('select.Power Plant:SP');
  await act(() => measure(id('turn.actions'), 375, 80));
  const payment = id('payment.scroll');
  const dock = id('turn.actions');
  assert.equal(id('payment.change').closest('[hidden]'), null);
  assert.ok(payment?.contains(id('payment.details')) && payment.contains(id('payment.change')));
  assert.equal(payment.parentElement, dock.previousElementSibling);
  assert.equal(native(payment.parentElement!).style.flex, 1);
  assert.equal(padding('payment.scroll'), 32);
  assert.notEqual(native(dock).style.position, 'absolute');
  assert.equal(native(dock).style.marginBottom, 20 + 90 + 12);
  await act(async () => props(id('turn.submit')).onPress({nativeEvent: {timestamp: Date.now() + 1000}}));
  assert.match(text(), /Power Plant.*Pay 8 M€/);
  await act(() => measure(id('stage.actions'), 375, 88));
  const actions = id('stage.actions');
  assert.equal(actions.previousElementSibling, id('stage.scroll'));
  assert.equal(native(id('stage.scroll')).style.flex, 1);
  assert.equal(padding('stage.scroll'), layout.gutter);
  assert.notEqual(native(actions).style.position, 'absolute');
  assert.equal(native(actions).style.marginBottom, 20 + 90 + 12);
  await tap('stage.back');
  assert.ok(!id('stage.screen') && id('payment.details'));
  await render(play(view, {confirmMove() {}}));
  assert.match(text(), /Move unconfirmed/);
  assert.ok(padding('unconfirmed.scroll') > 110);
});

const power = {name: 'Power Plant:SP', calculatedCost: 8, isDisabled: true,
  savings: [{name: 'ThorGate', amount: 3}], rebates: [{name: 'Standard Technology', amount: 3}]};

test('conflicting price adjustments cannot advertise a discount or refund in the Mars reader', async t => {
  const {id, tap, get, render, text} = await draw(t, play(turn([power])));
  await tap('tab.1');
  await tap('mars.projects');
  await tap('details.Power Plant:SP');
  const reader = get('aside aside');
  for (const invalid of [
    {...power, savings: [{name: 'ThorGate', amount: 7}]},
    {...power, rebates: [...power.rebates, ...power.rebates]},
    {...power, savings: [{name: 'ThorGate', amount: -1}]},
    {...power, rebates: [null!]},
  ]) {
    await render(play(turn([invalid, {name: 'City', calculatedCost: 25}])));
    assert.match(label(id('details.Power Plant:SP')), /Printed price 11 megacredits/);
    assert.doesNotMatch(text(reader), /Play price|ThorGate|after payment/);
    assert.match(label(id('details.City')), /Play price 25 megacredits/);
  }
  await render(play(turn([{...power, savings: undefined}])));
  assert.match(text(reader), /Play price8 M€.*Standard Technology after payment/);
});

test('a delayed Hand reader falls back to print until the quote is fresh again', async t => {
  const view = turn([power]);
  view.cardsInHand = [{name: 'Asteroid', calculatedCost: 12, savings: [{name: 'Earth Catapult', amount: 2}]}];
  const {id, get, tap, render, text} = await draw(t, play(view));
  await tap('tab.2');
  await tap('details.Asteroid');
  const reader = get('aside');
  assert.match(text(reader), /Earth Catapult −2.*Play price12 M€/);
  await render(play(view, {delayed: true}));
  assert.ok(reader.isConnected);
  assert.match(label(id('details.Asteroid')), /Printed price 14 megacredits/);
  assert.doesNotMatch(text(reader), /Earth Catapult|Play price|after payment/);
  await render(play(view));
  assert.match(text(reader), /Earth Catapult −2.*Play price12 M€/);
});

for (const [width, fontScale] of [[440, 1], [375, 1.8]]) {
  test('Mars keeps a read-only reference beside the map during a pending choice at ' + width, async t => {
    Object.assign(screen, {width, fontScale});
    const focus = t.mock.method(AccessibilityInfo, 'sendAccessibilityEvent');
    const view = turn([power, {name: 'Asteroid:SP', calculatedCost: 14, isDisabled: true}]);
    const save = t.mock.fn();
    const {id, get, tap, text} = await draw(t, play(view, {save}));
    assert.ok(!id('option.2'));
    await tap('option.0');
    await tap('select.Mine');
    const before = save.mock.callCount();
    await tap('tab.1');
    const map = id('mars.scroll');
    map.scrollTop = 220;
    const link = id('mars.projects');
    assert.ok(map.contains(link) && !id('map.board').contains(link));
    assert.equal(label(link), 'Standard projects');
    assert.equal(link.dataset.role, 'link');
    assert.ok(native(link).style.minHeight >= 44);
    assert.equal(native(link.firstElementChild!).style.textDecorationLine, undefined);
    assert.equal(native(link).style.backgroundColor, undefined);
    t.mock.timers.enable({apis: ['setTimeout']});
    await tap(link);
    const sheet = get('aside');
    props(sheet).onShow();
    assert.equal(focus.mock.calls.at(-1)?.arguments[0], get('aside [data-role="header"]'));
    assert.deepEqual(order(sheet), names);
    assert.match(text(sheet), /Play price/);
    assert.match(text(sheet), /Printed price/);
    assert.match(label(id('details.Power Plant:SP')), /Play price 8 megacredits.*Reduced from 11/);
    assert.match(label(id('details.Asteroid:SP')), /Play price 14 megacredits/);
    assert.match(label(id('details.City')), /Printed price 25 megacredits/);
    assert.doesNotMatch(label(id('details.Sell Patents')), /price/i);
    await tap('details.Power Plant:SP');
    const reader = get('aside aside');
    assert.match(text(reader), /Printed 11ThorGate −3Play price8 M€.*Standard Technology after payment\+3 M€/);
    assert.doesNotMatch(text(sheet), /ThorGate preview|Select card|Pay 5 M€/);
    assert.ok(!id('card.start'));
    await act(() => props(sheet).onRequestClose());
    assert.ok(reader.isConnected && sheet.isConnected);
    await tap(get('[aria-label="Done"]'));
    t.mock.timers.tick(600);
    assert.equal(focus.mock.calls.at(-1)?.arguments[0], id('details.Power Plant:SP'));
    await act(() => props(sheet).onRequestClose());
    t.mock.timers.tick(600);
    assert.equal(focus.mock.calls.at(-1)?.arguments[0], link);
    assert.equal(id('mars.scroll'), map);
    assert.equal(map.scrollTop, 220);
    await tap('tab.0');
    assert.ok(Reflect.get(native(id('select.Mine')), 'accessibilityState').checked);
    assert.equal(save.mock.callCount(), before);
  });
}

test('the open reference and reader resolve only fresh, unique standard quotes for this seat', async t => {
  const {id, get, tap, render, text} = await draw(t, play(turn([power])));
  await tap('tab.1');
  await tap('mars.projects');
  await tap('details.Power Plant:SP');
  const reader = get('aside aside');
  await render(play(turn([{name: power.name, calculatedCost: 0}])));
  assert.match(text(reader), /Play price0 M€/);
  assert.ok(!id('reader.rebates'));
  await render(play(turn([power, {name: 'City', calculatedCost: 10, comparison: 5}])));
  assert.match(text(reader), /Play price8 M€/);
  assert.match(label(id('details.City')), /Printed price 25 megacredits/);
  const duplicate = turn([power]);
  duplicate.waitingFor!.options!.push(duplicate.waitingFor!.options![2]);
  const inactive = turn([power]);
  inactive.thisPlayer.isActive = false;
  const waiting = turn([power]);
  waiting.waitingFor = undefined;
  const partial = turn([power]);
  partial.waitingFor!.options!.unshift(null!);
  const other = turn([]);
  other.waitingFor!.options!.push({type: 'projectCard', title: 'Play project card', buttonLabel: 'Play', cards: [power]});
  const invalid = [{name: power.name}, {...power, calculatedCost: -1}, {...power, calculatedCost: 1.5},
    {...power, calculatedCost: NaN}, {...power, comparison: 3}, {...power, facts: {owner: 'Luna'}},
    {...power, facts: {opening: true}}];
  const free = {name: power.name, calculatedCost: 0};
  for (const next of [play(duplicate), play(partial), play(other), play(inactive), play({...turn([power]), requestId: undefined}),
    play(turn([power]), {delayed: true}), play(turn([power]), {confirmMove() {}}),
    ...invalid.map(card => play(turn([card]))), play(turn([power, free])), play(turn([free, power])),
    play(turn([power, null!])), play(turn([null!, power])), play(waiting)]) {
    await render(next);
    assert.ok(reader.isConnected);
    assert.match(label(id('details.Power Plant:SP')), /Printed price 11 megacredits/);
    assert.doesNotMatch(text(reader), /Play price|after payment|ThorGate/);
  }
  await render(play(turn([power]), {refreshing: true}));
  assert.match(text(reader), /Play price8 M€/);
  await act(() => new Promise(done => setTimeout(done, 420)));
  assert.doesNotMatch(text(reader), /Play price/);
  await render(play(turn([power])));
  assert.match(text(reader), /Play price8 M€/);
  await render(play(turn([power]), {covered: true}));
  assert.ok(!get('aside'));
  await render(play(waiting));
  await tap('mars.projects');
  assert.deepEqual(order(get('aside')), names);
  assert.doesNotMatch(text(get('aside')), /Play price/);
});

for (const issue of ['ambiguous seat', 'missing option', 'invalid picker limit']) {
  test('Turn keeps the group and Mars falls back to print with ' + issue, async t => {
    const {id, get, tap, render, text} = await draw(t, play(turn([power])));
    await tap('tab.1');
    await tap('mars.projects');
    await tap('details.Power Plant:SP');
    const reader = get('aside aside');
    assert.match(text(reader), /Play price8 M€/);
    const next = turn([power]);
    const options = next.waitingFor!.options!;
    if (issue === 'ambiguous seat') next.players.push({...next.thisPlayer, name: 'Luna'});
    if (issue === 'missing option') options[0] = null!;
    if (issue === 'invalid picker limit') options[2].max = 0;
    await render(play(next));
    assert.ok(reader.isConnected);
    assert.doesNotMatch(text(reader), /Play price|after payment|ThorGate/);
    assert.match(label(id('details.Power Plant:SP')), /Printed price 11 megacredits/);
    await tap(get('[aria-label="Done"]'));
    await tap('filters.close');
    await tap('tab.0');
    assert.ok(id('option.2') && id('option.1'));
  });
}

for (const changed of ['account', 'table', 'viewer', 'game']) {
  test('a changed ' + changed + ' dismisses both Mars sheets', async t => {
    const {get, tap, render} = await draw(t, play(turn([power])));
    await tap('tab.1');
    await tap('mars.projects');
    await tap('details.Power Plant:SP');
    assert.ok(get('aside aside'));
    const next = turn([power]);
    if (changed === 'viewer') next.thisPlayer.name = 'Luna';
    if (changed === 'game') next.game.spectatorId = 'other';
    const props = changed === 'account' || changed === 'table' ? {[changed]: 'other'} : {};
    await render(play(next, props));
    assert.ok(!get('aside'));
  });
}

test('Hand and Board keep project discounts and spent activation costs inspectable while waiting', async t => {
  const view = turn([{name: 'Asteroid:SP', calculatedCost: 14}]);
  const requirements = [{kind: 'temperature', current: -30, target: -24, max: false, satisfied: false}];
  view.cardsInHand = [{name: 'Asteroid', calculatedCost: 12, savings: [{name: 'Earth Catapult', amount: 2}]},
    {name: 'Hired Raiders', calculatedCost: 0}, {name: 'Lichen', calculatedCost: 5, facts: {requirements},
      playCheck: {playable: false, requirements}}];
  view.thisPlayer.tableau = [{name: 'Earth Catapult'}, {name: 'Aquifer Pumping'}, {name: 'Birds'}];
  view.thisPlayer.actionsThisGeneration = ['Aquifer Pumping'];
  view.thisPlayer.megacredits = 0;
  view.waitingFor = undefined;
  const {get, id, text, tap} = await draw(t, play(view, {save: () => assert.fail()}));
  await tap('tab.2');
  for (const [name, price] of [['Asteroid', 12], ['Hired Raiders', 0], ['Lichen', 5]]) {
    await tap('details.' + name);
    assert.ok(text(get('aside')).includes('Play price' + price + ' M€'));
    if (name === 'Asteroid') assert.match(text(get('aside')), /Earth Catapult −2/);
    assert.ok(!id('card.start'));
    await tap(get('[aria-label="Done"]'));
  }
  await tap('cards.side.board');
  assert.match(label(id('details.Birds')), /1 VP/);
  assert.match(label(id('details.Aquifer Pumping')), /Used this generation.*Pay 8 M€.*use steel/);
  await tap('details.Aquifer Pumping');
  assert.match(text(get('aside')), /Spend 8 M€.*STEEL MAY BE USED/);
  assert.ok(!id('card.start'));
  await tap(get('[aria-label="Done"]'));
  await tap('tab.1');
  await tap('mars.projects');
  assert.match(label(id('details.Asteroid:SP')), /Printed price 14 megacredits/);
});

test('Board and reader announce the one-time effect separately from the card action', async t => {
  const view = turn([]);
  view.thisPlayer.tableau = [{name: 'Space Elevator'}];
  const {id, get, tap} = await draw(t, play(view));
  await tap('tab.2');
  await tap('cards.side.board');
  const spoken = label(id('details.Space Elevator'));
  assert.match(spoken, /On play, \+1 titanium production/);
  assert.match(spoken, /Sell 1 steel for 5 M€.*2 VP/);
  await tap('details.Space Elevator');
  assert.equal(label(get('aside [data-role="header"]')), spoken);
});

for (const late of [false, true]) {
  test('catching a fling unlocks the Mars reference only after release, late momentum end ' + late, async t => {
    const {id, tap, get, render, text} = await draw(t, play(turn([power])));
    await tap('tab.1');
    const event = {nativeEvent: {contentOffset: {x: 0, y: 240}}};
    const scroll = (name: string) => act(() => {Reflect.get(native(id('mars.scroll')), name)(event);});
    const frames: FrameRequestCallback[] = [];
    t.mock.method(globalThis, 'requestAnimationFrame', (callback: FrameRequestCallback) => frames.push(callback));
    await scroll('onScrollBeginDrag');
    await scroll('onScrollEndDrag');
    const stale = frames.pop()!;
    await scroll('onMomentumScrollBegin');
    await scroll('onScrollBeginDrag');
    if (late) await scroll('onMomentumScrollEnd');
    const claimed = turn([power]);
    claimed.game.milestones = ['Mayor', 'Gardener', 'Builder'].map(name => ({name, color: 'blue', scores: []}));
    await render(play(claimed));
    await act(() => stale(100));
    assert.equal(native(id('mars.projects')).style.opacity ?? 1, 1);
    await tap('mars.projects');
    assert.ok(!get('aside'));
    assert.match(text(id('mars.scroll')), /Milestones.*Awards/);
    await scroll('onScrollEndDrag');
    await act(() => frames.pop()!(200));
    assert.match(text(id('mars.scroll')), /Awards.*Milestones/);
    await tap('mars.projects');
    assert.ok(get('aside'));
  });
}

test('the Mars link rejects held keys and a drag, then accepts a fresh activation without changing Turn', async t => {
  const state = turn([{...power, isDisabled: false, stage: true}]);
  const {id, get, tap, main, render} = await draw(t, play(state));
  await tap('option.2');
  await tap('select.Power Plant:SP');
  await tap('tab.1');
  const link = id('mars.projects');
  for (const flags of [{busy: true}, {refreshing: true}, {covered: true}]) {
    await render(play(state, flags));
    await tap(link);
    assert.ok(!get('aside'));
  }
  await render(play(state));
  const gesture = native(main.firstElementChild!);
  const point = {pageX: 100, pageY: 200, timestamp: 1000, identifier: 1};
  const down = {nativeEvent: {...point, touches: [point]}};
  const up = {nativeEvent: {...point, pageY: 150, touches: [], timestamp: 1100}};
  await act(() => {
    Reflect.get(gesture, 'onTouchStartCapture')(down);
    Reflect.get(gesture, 'onTouchEndCapture')(up);
    Reflect.get(native(link), 'onPress')(up);
  });
  assert.ok(!get('aside'));
  Reflect.get(gesture, 'onTouchStartCapture')(down);
  Reflect.get(gesture, 'onTouchCancel')();
  await tap(link);
  assert.ok(get('aside'));
  await tap('filters.close');
  t.mock.property(Platform, 'OS', 'web');
  await render(play(state, {busy: true}));
  await render(play(state));
  const preventDefault = t.mock.fn();
  const key = (key: string, repeat: boolean) => act(() => Reflect.get(native(link), 'onKeyDown')({
    nativeEvent: {key, repeat}, currentTarget: link, preventDefault,
  }));
  await key('Enter', true);
  assert.equal(preventDefault.mock.callCount(), 1);
  await key(' ', false);
  assert.equal(preventDefault.mock.callCount(), 1);
  assert.ok(!get('aside'));
  await key('Enter', false);
  assert.ok(get('aside'));
  await tap('filters.close');
  await tap('tab.0');
  assert.ok(id('payment.details') && !id('stage.screen'));
});

test('Web scroll ticks keep the focused Mars link inactive until the row settles', async t => {
  t.mock.property(Platform, 'OS', 'web');
  t.mock.timers.enable({apis: ['setTimeout']});
  const {id, get, tap} = await draw(t, play(turn([power])));
  await tap('tab.1');
  const link = id('mars.projects');
  const key = () => act(() => Reflect.get(native(link), 'onKeyDown')({
    nativeEvent: {key: 'Enter', repeat: false}, currentTarget: link,
  }));
  const scroll = (y: number) => act(() => {
    Reflect.get(native(id('mars.scroll')), 'onScroll')({nativeEvent: {contentOffset: {x: 0, y}}});
  });
  await scroll(30);
  await act(() => t.mock.timers.tick(80));
  await scroll(60);
  await act(() => t.mock.timers.tick(80));
  await key();
  assert.ok(!get('aside'));
  await act(() => t.mock.timers.tick(200));
  await key();
  assert.ok(get('aside'));
});

test('Safari address detection cannot decorate project names or list descriptions', async t => {
  t.mock.property(Platform, 'OS', 'web');
  const {id, tap} = await draw(t, play(turn([{name: 'Greenery', calculatedCost: 23}])));
  await tap('tab.1');
  await tap('mars.projects');
  const row = id('details.Greenery');
  assert.match(label(row), /Greenery.*Place/);
  const detected = document.createElement('a');
  detected.setAttribute('x-apple-data-detectors', 'true');
  detected.textContent = 'Greenery Place';
  row.append(detected);
  assert.equal(window.getComputedStyle(detected).textDecoration, 'none');
  const link = document.createElement('a');
  link.href = '#history';
  row.append(link);
  assert.notEqual(window.getComputedStyle(link).textDecoration, 'none');
});
