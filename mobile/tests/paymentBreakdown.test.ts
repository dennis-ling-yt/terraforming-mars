import assert from 'node:assert/strict';
import {test} from 'node:test';
import {act, cloneElement, createElement as h} from 'react';
import {draw, measure, native, screen} from './draw.ts';
import {emptyPayment, type Action, type PlayerView, type Prompt} from '../src/game.ts';

const {default: PlaySession} = await import('../src/PlaySession.tsx');
const button = (element: Element) => native(element) as ReturnType<typeof native> & {
  disabled: boolean;
  onPress: (event: {nativeEvent: {timestamp: number}}) => void;
};
const player = {name: 'Sol', color: 'blue', isActive: true, megacredits: 24, steel: 8, steelValue: 2,
  titanium: 4, titaniumValue: 3, heat: 1, tags: {}, tableau: []};
const elevator: Prompt = {type: 'projectCard', title: 'Play project card', buttonLabel: 'Play',
  cards: [{name: 'Space Elevator', calculatedCost: 27}], paymentOptions: {heat: true}};

function play(waitingFor: Prompt, moves: unknown[], stock = player) {
  const view = {
    color: stock.color, thisPlayer: stock, players: [stock], requestId: 'one', waitingFor,
    cardsInHand: [], draftedCards: [], preludeCardsInHand: [], dealtProjectCards: [],
    game: {phase: 'action', generation: 2, gameOptions: {}, passedPlayers: [], spaces: [],
      temperature: -14, oxygenLevel: 4, oceans: 6, awards: [{name: 'Banker', color: stock.color, scores: []}]},
  } as unknown as PlayerView;
  return h(PlaySession, {view, service: 'local', table: 'one', account: 'sol', title: 'Test', busy: false,
    onSubmit: move => moves.push(move), save() {}, onBack() {}, onRematch() {}, async onRefresh() {},
    onPreview: () => assert.fail(), onPreviewFailure: () => assert.fail()});
}

async function clearPayment(panel: HTMLElement) {
  const custom = panel.querySelector<HTMLElement>('[data-id="payment.custom"]');
  if (custom) await act(() => custom.click());
  for (const minus of panel.querySelectorAll<HTMLElement>('[aria-label^="Decrease "][aria-label*=" M€ each"]')) {
    const count = parseInt(Reflect.get(native(minus), 'accessibilityValue').text, 10);
    for (let i = 0; i < count; i++) await act(() => minus.click());
    assert.ok(button(minus).disabled);
  }
}

test('the card, split checks and refund use the card edges without a second selection mark', async t => {
  const card = {name: 'AI Central', calculatedCost: 18, rebates: [{name: 'CrediCor', amount: 4}]};
  const {id, get, tap, text} = await draw(t, play({...elevator, cards: [card], paymentOptions: {}}, [], {...player, steel: 4}));
  await tap('select.AI Central');
  for (const row of ['payment.details', 'payment.split.0', 'payment.split.1', 'payment.custom']) {
    const {style} = native(id(row));
    assert.equal(style.paddingHorizontal ?? style.padding ?? 0, 0);
    assert.ok(style.minHeight >= 44);
  }
  assert.match(text(id('turn.actions')), /8 M€ from steelPay 10 M€/);
  const refund = get('[aria-label="CrediCor returns 4 megacredits after payment"]');
  assert.notEqual(native(refund).style.justifyContent, 'center');
  assert.notEqual(native(refund.querySelector('span')!).style.textAlign, 'center');
  for (const row of ['payment.split.0', 'payment.custom']) {
    if (row === 'payment.custom') await tap(row);
    assert.ok(id(row).querySelector('[data-icon="checkmark-circle"]'));
    assert.equal(native(id(row)).style.borderBottomWidth, undefined);
    assert.ok(Reflect.get(native(id(row)), 'accessibilityState').checked);
  }
});

test('resource totals name only the current spend and allow large text to wrap', async t => {
  Object.assign(screen, {width: 440, height: 956});
  const page = play(elevator, [], {...player, steel: 5, megacredits: 33});
  const {id, get, tap, text, render} = await draw(t, page);
  await tap('select.Space Elevator');
  assert.match(text(id('turn.actions')), /22 M€ from steel and titaniumPay 5 M€/);
  await tap('payment.custom');
  await tap(get('[aria-label^="Increase Heat"]'));
  assert.match(text(id('turn.actions')), /23 M€ from steel, titanium and heatPay 4 M€/);
  Object.assign(screen, {width: 375, height: 667, fontScale: 3.571});
  await render(cloneElement(page));
  const total = get('[aria-label="23\u00a0M€ from resources"]');
  assert.equal(text(total), '23\u00a0M€ from steel, titanium and heat');
  assert.ok(!Reflect.get(native(total), 'numberOfLines'));
  assert.match(text(id('turn.actions')), /Pay 4\sM€.*29\sM€ left/);
});

test('a selected mix seeds Custom and leaves inspection and explicit confirmation available', async t => {
  const moves: unknown[] = [];
  const {id, get, text, tap} = await draw(t, play(elevator, moves));
  await tap('select.Space Elevator');
  assert.ok(!button(id('turn.submit')).disabled);
  assert.match(text(id('turn.actions')), /Pay 1 M€.*23 M€ left/);
  await clearPayment(id('payment.scroll'));
  assert.ok(button(id('turn.submit')).disabled);
  for (const resource of ['Steel', 'Titanium', 'Heat']) await tap(get('[aria-label^="Increase ' + resource + '"]'));
  assert.match(text(id('payment.scroll')), /7 of 8 left.*2 M€ each.*3 of 4 left.*3 M€ each.*0 of 1 left/);
  assert.match(text(id('turn.actions')), /Pay 21 M€.*3 M€ left/);
  assert.ok(get('[aria-label^="Increase Titanium"]'));
  for (let i = 0; i < 7; i++) await tap(get('[aria-label^="Increase Steel"]'));
  assert.ok(button(get('[aria-label^="Increase Steel"]')).disabled);
  assert.match(text(id('turn.actions')), /Pay 7 M€.*17 M€ left/);
  await tap('payment.details');
  await tap(get('[aria-label="Close details"]'));
  assert.deepEqual(moves, []);
  const submit = button(id('turn.submit')).onPress;
  const timestamp = Date.now() + 500;
  await act(() => {
    submit({nativeEvent: {timestamp}});
    submit({nativeEvent: {timestamp: timestamp + 20}});
  });
  assert.deepEqual(moves, [{type: 'projectCard', card: 'Space Elevator',
    payment: {...emptyPayment(), steel: 8, titanium: 1, heat: 1, megacredits: 7}}]);
});

test('only discounts that explain the quote appear beside the card name', async t => {
  const savings = [{name: 'Earth Catapult', amount: 2}, {name: 'Research Outpost', amount: 1}];
  const card = {name: 'AI Central', calculatedCost: 18, savings};
  const {id, tap, text} = await draw(t, play({...elevator, cards: [card]}, []));
  await tap('select.AI Central');
  assert.match(text(id('payment.details')), /Earth Catapult −2 · Research Outpost −1/);
  await tap('payment.custom');
  assert.doesNotMatch(text(id('payment.scroll')), /Balance|Was |−18 M€/);
});

for (const goal of ['milestone', 'award']) {
  test(goal + ' keeps the price in the payment choices and spoken total', async t => {
    const prompt = {...fee, title: 'Select how to pay for ' + goal, amount: 8, paymentOptions: {heat: true}};
    const {id, get, tap, text} = await draw(t, play(prompt, [], {...player, heat: 5}));
    assert.match(text(), goal === 'award' ? /Fund Banker/ : /Claim a milestone/);
    assert.equal(text(id('payment.split.0')), '8 M€');
    assert.equal(text(id('payment.split.1')), '5 heat + 3 M€');
    assert.doesNotMatch(text(), /Balance|Cost 8 M€|0 M€ from resources/);
    await tap('payment.split.1');
    await tap('payment.custom');
    assert.match(text(id('turn.actions')), /5 M€ from heatPay 3 M€21 M€ left/);
    assert.equal(native(get('[aria-label="From your balance · 3 of 24 M€"]')).accessibilityHint, 'Price 8 megacredits');
  });
}

test('a cash-only card action shows the amount only at confirmation', async t => {
  const prompt = {...fee, sourceCard: 'Aquifer Pumping', title: 'Pay 8 M€', amount: 8, paymentOptions: {}};
  const {id, text} = await draw(t, play(prompt, []));
  assert.match(text(), /Aquifer Pumping.*Pay 8 M€.*16 M€ left/);
  assert.equal(text().split('8 M€').length, 2);
  assert.equal(text().split('Aquifer Pumping').length, 2);
  assert.doesNotMatch(text(), /Payment/);
  assert.ok(!id('payment.custom'));
});

test('City keeps its description when heat is available', async t => {
  const city = {name: 'City', calculatedCost: 25, standardProjectCanPayWith: {}};
  const {id, text, tap} = await draw(t, play({...elevator, title: 'Standard projects', cards: [city]}, [], {...player, megacredits: 72}));
  await tap('select.City');
  await tap('payment.custom');
  assert.match(text(id('payment.scroll')), /Place a city tile.*production.*1 heat . 24 M€/);
  assert.doesNotMatch(text(id('payment.scroll')), /Balance|−25 M€/);
});

test('a later refund stays separate from the discounted purchase and cash left', async t => {
  Object.assign(screen, {width: 375, height: 667, fontScale: 2});
  const plant = {name: 'Power Plant:SP', calculatedCost: 8, standardProjectCanPayWith: {},
    savings: [{name: 'ThorGate', amount: 3}], rebates: [{name: 'Standard Technology', amount: 3}]};
  const {id, text, tap} = await draw(t, play({type: 'projectCard', title: 'Standard projects', buttonLabel: 'Build',
    cards: [plant]}, [], {...player, megacredits: 20}));
  await tap('select.Power Plant:SP');
  const body = text(id('payment.scroll'));
  assert.match(body, /ThorGate −3/);
  assert.doesNotMatch(body, /Was |Balance|−8 M€/);
  assert.match(Reflect.get(native(id('payment.details')), 'accessibilityValue').text, /Was 11 megacredits, 3 megacredits off.*ThorGate/);
  assert.match(body, /Standard Technology.*\+3 M€ after payment/);
  assert.ok(id('payment.scroll').querySelector('[data-icon="return-down-back"]'));
  assert.match(text(id('turn.actions')), /Pay 8\sM€\s*12\sM€ left/);
  assert.doesNotMatch(body, /Use \d+ (steel|titanium)/);
});

const fee: Prompt = {type: 'payment', title: 'Pay the fee', buttonLabel: 'Pay', amount: 5, paymentOptions: {steel: true}};

test('City spends only cash and Continue previews the placement once', async t => {
  const moves: unknown[] = [];
  const previews: Action[][] = [];
  const city = {name: 'City', calculatedCost: 25, standardProjectCanPayWith: {}, stage: true};
  const page = play({type: 'projectCard', title: 'Standard projects', buttonLabel: 'Build', cards: [city]},
    moves, {...player, megacredits: 72, steel: 2});
  const {id, get, tap, text} = await draw(t, cloneElement(page, {onPreview: async actions => {
    previews.push(actions);
    return {prompt: {type: 'space', title: 'Place the city', buttonLabel: 'Place', spaces: []}};
  }}));
  await tap('select.City');
  assert.match(text(id('payment.scroll')), /Place a city tile.*production.*Back to standard projects/);
  assert.doesNotMatch(text(id('payment.scroll')), /Balance|72 M€|−25 M€/);
  assert.equal(id('payment.details').getAttribute('aria-label'), 'City · Pay 25 M€');
  assert.ok(get('[aria-label="From your balance · 25 of 72 M€"]'));
  assert.ok(!get('[aria-label^="Use "]') && !get('[aria-label^="Increase "]'));
  assert.match(text(id('turn.actions')), /Pay 25 M€.*47 M€ left.*Continue · City/);
  assert.deepEqual(previews, []);
  const submit = button(id('turn.submit')).onPress;
  const timestamp = Date.now() + 500;
  await act(async () => {
    submit({nativeEvent: {timestamp}});
    submit({nativeEvent: {timestamp: timestamp + 20}});
  });
  assert.match(text(id('stage.scroll')), /Place the city/);
  assert.deepEqual(previews, [[{type: 'projectCard', card: 'City', payment: {...emptyPayment(), megacredits: 25}}]]);
  assert.deepEqual(moves, []);
});

test('an amount-only cash fee needs no empty panel or second title on a staged step', async t => {
  Object.assign(screen, {width: 440, height: 956});
  const prompt = {...fee, title: 'Pay 5 M€', paymentOptions: {}};
  const {id, render, tap, text} = await draw(t, play(prompt, []));
  assert.ok(!id('turn.actions').querySelector(':scope > div:empty'));
  const page = play({...elevator, cards: [{name: 'Mine', calculatedCost: 4, stage: true}]}, []);
  await render(cloneElement(page, {onPreview: async () => ({prompt, player: {megacredits: 20}})}));
  await tap('select.Mine');
  await act(async () => button(id('turn.submit')).onPress({nativeEvent: {timestamp: Date.now() + 500}}));
  const stage = text(id('stage.actions'));
  assert.doesNotMatch(text(id('stage.scroll')), /(?:Pay|Cost) 5 M€/);
  assert.equal(stage.split('Pay 5 M€').length, 2);
  assert.match(stage, /Pay 5 M€.*15 M€ left/);
});

test('a staged fee and project use each preview balance and retry only the failed step', async t => {
  Object.assign(screen, {width: 440, height: 956});
  const moves: unknown[] = [];
  const previews: Action[][] = [];
  const page = play({...elevator, cards: [{name: 'Mine', calculatedCost: 4, stage: true}]}, moves);
  const {id, tap, text} = await draw(t, cloneElement(page, {
    onPreviewFailure: () => 'retry' as const,
    onPreview: async actions => {
      previews.push(actions);
      if (actions.length === 1) return {player: {megacredits: 20, heat: 3},
        prompt: {...fee, sourceCard: 'Mine', amount: 12, paymentOptions: {heat: true}}};
      if (previews.length === 2) throw new Error('Preview interrupted');
      if (actions.length === 2) return {player: {megacredits: 11, steel: 4, heat: 0},
        prompt: {...elevator, cards: [{name: 'AI Central', calculatedCost: 18}]}};
      return {player: {megacredits: 1, steel: 0, heat: 0}};
    },
  }));
  let timestamp = Date.now();
  const press = (name: string) => act(async () => {
    timestamp += 500;
    button(id(name)).onPress({nativeEvent: {timestamp}});
  });
  const stage = () => id('stage.scroll');
  await tap('select.Mine');
  await tap('payment.split.1');
  await press('turn.submit');
  assert.ok(id('turn.submit').closest('[aria-hidden="true"]'));
  assert.ok(!stage().querySelector('[data-id="payment.details"]'));
  assert.match(text(id('stage.actions')), /Pay 12 M€.*8 M€ left/);
  assert.equal(text(stage().querySelector<HTMLElement>('[data-id="payment.split.1"]')!), '3 heat + 9 M€');
  await clearPayment(stage());
  for (let i = 0; i < 3; i++) await tap(stage().querySelector<HTMLElement>('[aria-label^="Increase Heat"]')!);
  assert.match(text(stage()), /Pay 4 M€.*Pay the fee.*Mine.*12 M€.*0 of 3 left/);
  assert.match(text(id('stage.actions')), /Pay 9 M€.*11 M€ left/);
  assert.equal(previews.length, 1);
  await press('stage.next');
  assert.match(text(stage()), /Couldn’t check this choice/);
  await press('stage.retry');
  assert.deepEqual(previews[2], previews[1]);
  await tap('select.AI Central');
  assert.ok(!stage().querySelector('[data-id="payment.change"]'));
  assert.match(text(id('stage.actions')), /Pay 10 M€.*1 M€ left/);
  await clearPayment(stage());
  assert.match(text(stage()), /AI Central/);
  assert.match(text(id('stage.actions')), /Add 7 M€ to pay/);
  assert.equal(stage().querySelector('[data-id="payment.details"]')?.getAttribute('aria-label'), 'AI Central · Pay 18 M€');
  assert.ok(button(id('stage.next')).disabled);
  for (let i = 0; i < 4; i++) await tap(stage().querySelector<HTMLElement>('[aria-label^="Increase Steel"]')!);
  assert.match(text(stage()), /0 of 4 left/);
  assert.match(text(id('stage.actions')), /Pay 10 M€.*1 M€ left/);
  assert.equal(previews.length, 3);
  await press('stage.next');
  assert.equal(previews.length, 4);
  assert.ok(!stage().querySelector('[aria-label^="Increase "]'));
  assert.deepEqual(moves, []);
  await press('stage.confirm');
  assert.deepEqual(moves, [{type: 'staged', actions: [
    {type: 'projectCard', card: 'Mine', payment: {...emptyPayment(), megacredits: 4}},
    {type: 'payment', payment: {...emptyPayment(), heat: 3, megacredits: 9}},
    {type: 'projectCard', card: 'AI Central', payment: {...emptyPayment(), steel: 4, megacredits: 10}},
  ]}]);
});

const choice: Prompt = {type: 'or', title: 'Choose an effect', buttonLabel: 'Choose',
  options: [{...fee, sourceCard: 'Mine'}, {type: 'option', title: 'Skip', buttonLabel: 'Skip'}]};

for (const [width, height] of [[375, 667], [440, 956]]) {
  test('an amount-only question appears once and keeps the source and changing cash at ' + width, async t => {
    Object.assign(screen, {width, height});
    const question = {...fee, title: 'Pay 5 M€', sourceCard: 'Mine'};
    const {get, tap, text, render} = await draw(t, play(question, []));
    assert.doesNotMatch(text(), /Cost 5 M€|Payment/);
    assert.equal(text().split('Mine').length, 2);
    assert.match(text(), /Mine.*Pay 1 M€.*23 M€ left/);
    await tap('payment.split.1');
    assert.match(text(), /Mine.*Pay 5 M€.*19 M€ left/);
    await tap('payment.split.0');
    assert.equal(native(get('[aria-label="From your balance · 1 of 24 M€"]')).accessibilityHint, 'Price 5 megacredits');
    await render(play({...choice, options: [question, choice.options![1]]}, []));
    await tap('option.0');
    assert.doesNotMatch(text(), /Cost 5 M€|Payment/);
    assert.equal(text().split('Mine').length, 2);
    assert.match(text(), /Pay 1 M€.*23 M€ left/);
    await render(play({type: 'and', title: 'Choose both', buttonLabel: 'Save',
      options: [question, {type: 'option', title: 'Continue', buttonLabel: 'Continue'}]}, [], {...player, megacredits: 1}));
    await clearPayment(get('[data-id="turn.scroll"]'));
    assert.match(text(), /Add 4 M€ to pay/);
    assert.equal(text().split('Cost 5 M€').length, 2);
  });

  test('large text keeps AI Central in one aligned row at ' + width, async t => {
    Object.assign(screen, {width, height, fontScale: 1.35});
    const card = {name: 'AI Central', calculatedCost: 18, rebates: [{name: 'CrediCor', amount: 4}]};
    const {id, get, tap, text} = await draw(t, play({...elevator, cards: [card], paymentOptions: {}}, [],
      {...player, steel: 4, megacredits: 20}));
    await tap('select.AI Central');
    await tap('payment.split.1');
    await tap('payment.custom');
    const plus = get('[aria-label^="Increase Steel"]');
    await tap(plus);
    await tap(plus);
    assert.match(text(plus.parentElement!), /Steel.*2 of 4 left.*4 M€.*2 M€ each/);
    assert.match(text(id('payment.scroll')), /3\sM€ off.*CrediCor \+4 M€ after payment/);
    assert.match(text(id('turn.actions')), /Pay 14\sM€.*6\sM€ left/);
  });

  test('enlarging text keeps one mixed summary above confirmation at ' + width, async t => {
    Object.assign(screen, {width, height});
    const moves: unknown[] = [];
    const {id, get, main, tap, text, render} = await draw(t, play(elevator, moves));
    await tap('select.Space Elevator');
    await clearPayment(id('payment.scroll'));
    assert.match(text(id('turn.actions')), /Add 3 M€ to pay/);
    assert.ok(id('cards.picker').closest('[aria-hidden="true"]'));
    for (const name of ['Steel', 'Titanium', 'Heat']) await tap(get('[aria-label^="Increase ' + name + '"]'));
    const cash = '[aria-label="From your balance · 21 of 24 M€"]';
    assert.ok(id('turn.actions').contains(get(cash)));
    screen.fontScale = 2.2;
    await render(play(elevator, moves));
    assert.equal(main.querySelectorAll(cash).length, 1);
    assert.ok(id('turn.actions').contains(get(cash)));
    assert.deepEqual(Reflect.get(native(get(cash)), 'accessibilityValue'), {text: '3 M€ left'});
    for (const value of ['2 megacredits', '3 megacredits', '1 megacredit']) {
      assert.ok(get('[aria-label="1 selected, ' + value + ' at ' + value + ' each"]'));
    }
    for (let i = 0; i < 7; i++) await tap(get('[aria-label^="Increase Steel"]'));
    assert.match(text(id('turn.actions')), /Pay 7\sM€.*17\sM€ left/);
    assert.ok(!button(id('turn.submit')).disabled);
    assert.deepEqual(moves, []);
  });

  test('a chosen fee keeps its question, source and one editable breakdown at ' + width, async t => {
    Object.assign(screen, {width, height});
    const {id, main, text, tap} = await draw(t, play(choice, []));
    await tap('option.0');
    assert.match(text(), /Pay the fee/);
    assert.match(text(), /Mine/);
    assert.equal(main.querySelectorAll('[data-id="payment.custom"]').length, 1);
    assert.doesNotMatch(text(id('payment.scroll')), /Cost 5 M€/);
    assert.match(text(id('payment.scroll')), /2 steel . 1 M€/);
  });

  test('an inline fee preserves its sibling and reports a single shortage at ' + width, async t => {
    Object.assign(screen, {width, height, fontScale: 2});
    const moves: unknown[] = [];
    const {id, get, tap, text} = await draw(t, play({type: 'and', title: 'Choose both', buttonLabel: 'Save', options: [
      {type: 'amount', title: 'Quantity', buttonLabel: 'Set', min: 1, max: 3}, choice,
    ]}, moves, {...player, megacredits: 1}));
    await tap(get('[aria-label^="Increase "]'));
    await tap('option.0');
    await clearPayment(id('turn.scroll'));
    assert.ok(!id('payment.scroll') && button(id('turn.submit')).disabled);
    assert.equal(text().split('Add 4\u00a0M€ to pay.').length, 2);
    assert.match(text(id('turn.scroll')), /Pay the fee.*Mine.*Cost 5\sM€.*2 steel . 1\sM€/);
    await tap('payment.split.0');
    assert.match(text(id('turn.actions')), /Pay 1\sM€.*0\sM€ left/);
    assert.deepEqual(moves, []);
    await act(() => button(id('turn.submit')).onPress({nativeEvent: {timestamp: Date.now() + 500}}));
    assert.deepEqual(moves, [{type: 'and', responses: [{type: 'amount', amount: 2},
      {type: 'or', index: 0, response: {type: 'payment', payment: {...emptyPayment(), steel: 2, megacredits: 1}}}]}]);
  });
}

test('a refreshed draft clamps to current stock and a new request starts on the first mix', async t => {
  const moves: unknown[] = [];
  const {id, get, tap, text, render} = await draw(t, play(fee, moves));
  await tap('payment.custom');
  const page = play(fee, moves, {...player, steel: 1, steelValue: 3});
  await render(page);
  assert.match(text(id('payment.scroll')), /0 of 1 left.*3 M€ each/);
  assert.ok(button(get('[aria-label^="Increase Steel"]')).disabled);
  for (const status of [{busy: true}, {refreshing: true}]) {
    await render(cloneElement(page, status));
    assert.ok(button(id('turn.submit')).disabled);
    await tap('turn.submit');
  }
  await render(cloneElement(page, {confirmMove: () => assert.fail()}));
  assert.ok(id('turn.refresh') && !id('payment.scroll'));
  await render(page);
  assert.match(text(id('turn.actions')), /Pay 2 M€.*22 M€ left/);
  await render(cloneElement(page, {view: {...page.props.view, requestId: 'next'}}));
  assert.ok(!get('[aria-label^="Increase Steel"]'));
  assert.match(text(id('turn.actions')), /Pay 2 M€.*22 M€ left/);
  assert.deepEqual(moves, []);
});

test('a forced excess is shown and manual overpayment is reversible', async t => {
  const moves: unknown[] = [];
  const {get, id, tap, text} = await draw(t, play(fee, moves, {...player, megacredits: 0}));
  const plus = get('[aria-label^="Increase Steel ·"]');
  const minus = get('[aria-label^="Decrease Steel ·"]');
  assert.ok(!id('payment.custom') && button(plus).disabled);
  assert.match(text(id('turn.actions')), /overpay by 1 M€/);
  await tap(minus);
  assert.ok(!button(plus).disabled);
  assert.match(text(id('payment.scroll')), /6 of 8 left.*4 M€.*2 M€ each/);
  assert.match(text(id('turn.actions')), /Add 1 M€ to pay.*Pay 0 M€.*0 M€ left/);
  assert.ok(button(id('turn.submit')).disabled);
  await tap(plus);
  assert.ok(button(plus).disabled);
  assert.doesNotMatch(text(id('payment.scroll')), /Use \d+ steel/);
  assert.match(text(id('turn.actions')), /overpay by 1 M€.*Pay 0 M€.*0 M€ left/);
  assert.equal(button(id('turn.submit')).disabled, false);
  await tap(minus);
  assert.match(text(id('turn.actions')), /Add 1 M€ to pay/);
  assert.ok(button(id('turn.submit')).disabled);
  assert.deepEqual(moves, []);
});

test('each metal uses its own cap and rate and keeps heat and reserved cash', async t => {
  Object.assign(screen, {width: 440, height: 956});
  const moves: unknown[] = [];
  const {get, id, text, tap} = await draw(t, play({...fee, amount: 27,
    paymentOptions: {steel: true, lunaTradeFederationTitanium: true, heat: true},
    reserveUnits: {megacredits: 4, steel: 6, titanium: 1, heat: 0, plants: 0, energy: 0}}, moves));
  assert.ok(id('payment.scroll')?.contains(id('payment.custom')));
  await clearPayment(id('payment.scroll'));
  assert.ok(!id('payment.scroll').contains(id('turn.submit')));
  const panel = () => text(id('payment.scroll')) + text(id('turn.actions'));
  assert.match(panel(), /2 of 2 left.*3 of 3 left.*2 M€ each.*Add 7 M€ to pay/);
  assert.match(panel(), /20 M€ available.*6 reserved.*1 reserved/);
  assert.ok(get('[aria-label="20 of 24 megacredits available"]'));
  for (const name of ['Heat', 'Titanium', 'Titanium']) await tap(get('[aria-label^="Increase ' + name + '"]'));
  for (let i = 0; i < 2; i++) await tap(get('[aria-label^="Increase Steel"]'));
  assert.ok(button(get('[aria-label^="Increase Steel"]')).disabled);
  assert.match(panel(), /0 of 2 left.*4 M€.*1 of 3 left.*4 M€.*0 of 1 left.*1 M€.*Pay 18 M€.*6 M€ left/);
  const titanium = get('[aria-label^="Increase Titanium"]');
  await tap(titanium);
  assert.ok(button(titanium).disabled);
  assert.match(panel(), /0 of 2 left.*4 M€.*0 of 3 left.*6 M€.*0 of 1 left.*1 M€.*Pay 16 M€.*8 M€ left/);
  assert.deepEqual(moves, []);
});

test('only a current quote supplies reductions and later refunds, never spending power', async t => {
  const rebates = [{name: 'CrediCor', amount: 4}, {name: 'Second', amount: 1}, {name: '', amount: 9},
    {name: 'Fraction', amount: 0.5}, {name: 'Zero', amount: 0}, {name: 'Loss', amount: -1}];
  const card = {name: 'AI Central', comparison: 12, rebates, savings: [{name: 'Estimate', amount: 8}]};
  const offer = (calculatedCost?: number) => play({...elevator, cards: [{...card, calculatedCost}]}, [], {...player, megacredits: 17});
  const {id, tap, text, render} = await draw(t, offer(18));
  await tap('select.AI Central');
  const body = () => text(id('payment.scroll'));
  assert.match(body(), /3 M€ off.*CrediCor \+4 M€ after payment.*Second \+1 M€ after payment/);
  assert.doesNotMatch(body(), /Estimate|Fraction|Zero|Loss|\+9 M€/);
  await clearPayment(id('payment.scroll'));
  assert.match(text(id('turn.actions')), /Add 1 M€ to pay.*Pay 17 M€.*0 M€ left/);
  assert.ok(button(id('turn.submit')).disabled);
  await render(offer());
  await tap('select.AI Central');
  assert.equal(id('payment.details').getAttribute('aria-label'), 'AI Central · Pay 21 M€');
  assert.doesNotMatch(body(), /Was |after payment/);
});

test('a partial metal selection and heat reduce the other metal target before cash', async t => {
  const moves: unknown[] = [];
  const {get, tap, text, id} = await draw(t, play({...fee, amount: 12,
    paymentOptions: {heat: true, titanium: true, steel: true}}, moves));
  await tap('payment.split.1');
  await tap('payment.custom');
  for (const name of ['Steel', 'Heat', 'Titanium']) await tap(get('[aria-label^="Increase ' + name + '"]'));
  assert.ok(!button(get('[aria-label^="Increase Steel"]')).disabled);
  for (let i = 0; i < 2; i++) await tap(get('[aria-label^="Increase Titanium"]'));
  assert.match(text(id('payment.scroll')), /7 of 8 left.*2 M€.*1 of 4 left.*9 M€.*0 of 1 left.*1 M€/);
  assert.match(text(id('turn.actions')), /Pay 0 M€.*24 M€ left/);
  assert.ok(button(get('[aria-label^="Increase Steel"]')).disabled);
  assert.deepEqual(moves, []);
});

test('a non-whole metal rate offers no shortcut', async t => {
  const {get, id, text} = await draw(t, play(fee, [], {...player, steelValue: 1.5}));
  assert.ok(get('[aria-label^="Increase Steel ·"]'));
  assert.doesNotMatch(text(id('payment.scroll')), /Use .*steel/);
});

test('stacked controls reserve the same two lines across a digit change', async t => {
  Object.assign(screen, {width: 375, height: 667, fontScale: 3});
  const {id, get, tap} = await draw(t, play({...fee, amount: 28}, [], {...player, steel: 14}));
  await clearPayment(id('payment.scroll'));
  const plus = get('[aria-label^="Increase Steel"]');
  for (let i = 0; i < 4; i++) await tap(plus);
  for (const remaining of [10, 9]) {
    const label = Array.from(id('payment.scroll').querySelectorAll('span'))
      .find(node => node.textContent === remaining + ' of 14 left')!;
    assert.equal(native(label).style.minHeight, 108);
    if (remaining === 10) await tap(plus);
  }
});

test('a zero quote shows the full balance without offering resources', async t => {
  const {id, tap, text} = await draw(t, play({...elevator, cards: [{name: 'Space Elevator', calculatedCost: 0}]}, []));
  await tap('select.Space Elevator');
  assert.match(text(id('payment.scroll')), /27 M€ off/);
  assert.doesNotMatch(text(id('payment.scroll')), /Was |Balance|24 M€/);
  assert.doesNotMatch(text(id('payment.scroll')), /Use |M€ each/);
  assert.match(text(id('turn.actions')), /Pay 0 M€.*24 M€ left/);
  assert.equal(button(id('turn.submit')).disabled, false);
});

for (const shortcut of [false, true]) {
  test('rapid edits guard the start of confirmation after ' + (shortcut ? 'a shortcut' : 'manual taps'), async t => {
    const moves: unknown[] = [];
    const {main, id, get} = await draw(t, play(fee, moves, {...player, megacredits: 1}));
    const capture = Reflect.get(native(main.firstElementChild!), 'onStartShouldSetResponderCapture');
    let time = Date.now() + 5000;
    async function press(target: HTMLElement, pageX: number, delay: number, duration = 20) {
      const pageY = target === id('turn.submit') ? 540 : 300;
      const touch = () => ({nativeEvent: {timestamp: time, pageX, pageY}});
      time += delay;
      assert.ok(!capture(touch()));
      const props = button(target);
      assert.ok(!props.disabled);
      Reflect.get(props, 'onPressIn')?.(touch());
      time += duration;
      await act(() => props.onPress(touch()));
    }
    if (shortcut) {
      await press(id('payment.split.0'), 180, 500);
    } else {
      await clearPayment(id('payment.scroll'));
      const plus = get('[aria-label^="Increase Steel"]');
      const minus = get('[aria-label^="Decrease Steel"]');
      for (const control of [plus, plus, minus, minus, plus, plus]) {
        await press(control, control === plus ? 230 : 150, 40);
      }
    }
    assert.ok(get('[aria-label="From your balance · 1 of 1 M€"]'));
    await press(id('turn.submit'), 180, 349, 100);
    assert.deepEqual(moves, []);
    await press(id('turn.submit'), 180, 100);
    assert.deepEqual(moves, [{type: 'payment', payment: {...emptyPayment(), steel: 2, megacredits: 1}}]);
  });
}

test('malformed adjustments cannot hide valid refunds or prevent inspection', async t => {
  const card = {name: 'AI Central', calculatedCost: 18, savings: {},
    rebates: [null, {name: 7, amount: 2}, {name: 'CrediCor', amount: 4}]};
  const {id, text, tap} = await draw(t, play({...elevator, cards: [card]} as unknown as Prompt, []));
  await tap('select.AI Central');
  assert.match(text(id('payment.scroll')), /CrediCor \+4 M€ after payment/);
  await tap('payment.details');
  assert.equal(text(id('reader.rebates')), 'CrediCor after payment+4 M€');
});

test('a shortcut held during a stock refresh cannot spend a different total', async t => {
  const payment = {...fee, amount: 12};
  const {id, tap, text, render} = await draw(t, play(payment, [], {...player, steel: 2}));
  await tap('payment.split.1');
  const touch = {nativeEvent: {pageX: 175, pageY: 380, timestamp: Date.now()}};
  await act(() => Reflect.get(button(id('payment.split.0')), 'onPressIn')?.(touch));
  await render(play(payment, [], {...player, steel: 6}));
  await act(() => button(id('payment.split.0')).onPress(touch));
  assert.match(text(id('turn.actions')), /Pay 12 M€.*12 M€ left/);
});

test('a cancelled shortcut cannot suppress the next accessibility activation', async t => {
  const {id, get, text} = await draw(t, play({...fee, amount: 12, paymentOptions: {steel: true, titanium: true}}, []));
  const touch = {nativeEvent: {pageX: 100, pageY: 380, timestamp: Date.now()}};
  await act(() => Reflect.get(button(id('payment.split.0')), 'onPressIn')(touch));
  const click = {nativeEvent: {detail: 0, pageX: 0, timestamp: Date.now() + 500}};
  await act(() => button(id('payment.split.2')).onPress(click));
  assert.ok(Reflect.get(native(id('payment.split.2')), 'accessibilityState').checked);
  assert.match(text(id('turn.actions')), /Pay 0 M€.*24 M€ left/);
});

test('VoiceOver hears the latest payment after a series of rapid edits', async t => {
  const {AccessibilityInfo} = await import('react-native');
  const announce = t.mock.fn();
  const before = AccessibilityInfo.announceForAccessibilityWithOptions;
  Object.assign(AccessibilityInfo, {announceForAccessibilityWithOptions: announce});
  t.after(() => {AccessibilityInfo.announceForAccessibilityWithOptions = before;});
  t.mock.timers.enable({apis: ['setTimeout']});
  const {get, tap, render} = await draw(t, play(fee, []));
  t.mock.timers.tick(500);
  assert.equal(announce.mock.callCount(), 0);
  await tap('payment.split.1');
  await tap('payment.custom');
  await tap(get('[aria-label^="Increase Steel"]'));
  await tap(get('[aria-label^="Increase Steel"]'));
  await render(play(fee, []));
  t.mock.timers.tick(500);
  assert.equal(announce.mock.callCount(), 1);
  const [message, options] = announce.mock.calls[0].arguments;
  assert.match(message, /2 steel.*4 megacredits.*1 megacredit.*23 megacredits left/i);
  assert.deepEqual(options, {queue: true});
});

test('only the active staged project payment uses tighter spacing through edits and Back', async t => {
  const moves: unknown[] = [];
  const page = play({type: 'card', title: 'Play a Prelude', min: 1, max: 1, buttonLabel: 'Play',
    cards: [{name: 'Ecology Experts', stage: true}]}, moves);
  const prompt = {...elevator, cards: [{name: 'Mine', calculatedCost: 4}], paymentOptions: {}};
  const {id, get, tap, text} = await draw(t, cloneElement(page, {
    onPreview: async () => ({prompt, player: {megacredits: 20, steel: 4}}),
  }));
  const gap = () => Object.assign({}, ...[Reflect.get(native(id('stage.scroll')), 'contentContainerStyle')].flat()).gap;
  await tap('select.Ecology Experts');
  await act(async () => button(id('turn.submit')).onPress({nativeEvent: {timestamp: Date.now() + 500}}));
  assert.equal(gap(), 12);
  await tap('select.Mine');
  assert.equal(gap(), 8);
  assert.match(text(id('stage.actions')), /Pay 0 M€.*20 M€ left/);
  await tap('payment.split.1');
  assert.match(text(id('stage.actions')), /Pay 4 M€.*16 M€ left/);
  await tap('payment.split.0');
  assert.equal(gap(), 8);
  assert.match(text(id('stage.actions')), /Pay 0 M€.*20 M€ left/);
  await tap('stage.back');
  assert.equal(gap(), 12);
  assert.deepEqual(moves, []);
});

for (const [width, fontScale] of [[375, 1], [440, 1.35], [375, 2]]) {
  test('Titanium clears minus and payment scrolls independently of Back and confirmation at ' + width + '/' + fontScale, async t => {
    Object.assign(screen, {width, height: 667, fontScale});
    const moves: unknown[] = [];
    const {id, get, tap, text} = await draw(t, play(elevator, moves));
    await tap('select.Space Elevator');
    const list = id('payment.scroll');
    await clearPayment(list);
    const minus = get('[aria-label^="Decrease Titanium"]');
    const plus = get('[aria-label^="Increase Titanium"]');
    const titanium = get('[aria-label^="Titanium, 4 of 4"]');
    const method = titanium.parentElement!.parentElement!;
    assert.ok(method.contains(minus) && method.contains(plus));
    assert.ok(!native(method).style.borderBottomWidth);
    if (titanium.parentElement === minus.parentElement) {
      assert.ok(native(titanium).style.marginRight >= 6);
    } else {
      assert.ok(native(method).style.gap >= 4 * (width / 440));
    }
    for (const target of [minus, plus, id('payment.change')]) {
      assert.ok(native(target).style.minHeight >= 44 && native(target).style.minWidth >= 44);
    }
    assert.ok(button(minus).disabled);
    await tap(plus);
    assert.ok(!button(minus).disabled && !button(id('turn.submit')).disabled);
    assert.match(text(), /Pay 24\sM€.*0\sM€ left/);
    await act(() => {
      measure(list, width, 175);
      Reflect.get(native(list), 'onContentSizeChange')(width, 450);
    });
    assert.ok(id('payment.more') && !list.contains(id('turn.submit')));
    assert.ok(get('[aria-label="Back to projects"]') && list.contains(id('payment.change')));
    await act(() => Reflect.get(native(list), 'onScroll')({nativeEvent: {contentOffset: {y: 275}}}));
    assert.ok(!id('payment.more'));
    await tap('payment.change');
    assert.ok(id('select.Space Elevator') && !id('payment.scroll'));
    assert.deepEqual(moves, []);
  });
}

for (const project of [true, false]) {
  test('short staged ' + (project ? 'Mine' : 'fee') + ' signals hidden controls only while more remains below', async t => {
    Object.assign(screen, {width: 375, height: 667, fontScale: 1.6});
    const moves: unknown[] = [];
    const page = play({type: 'card', title: 'Play a Prelude', min: 1, max: 1, buttonLabel: 'Play',
      cards: [{name: 'Ecology Experts', stage: true}]}, moves);
    const prompt = project ? {...elevator, cards: [{name: 'Mine', calculatedCost: 4}]} : fee;
    const {id, tap, text} = await draw(t, cloneElement(page, {
      onPreview: async () => ({prompt, player: {megacredits: 20, steel: 4}}),
    }));
    await tap('select.Ecology Experts');
    await act(async () => button(id('turn.submit')).onPress({nativeEvent: {timestamp: Date.now() + 500}}));
    const list = id('stage.scroll');
    const scrollTo = t.mock.fn();
    Object.assign(list, {scrollTo});
    await act(() => measure(list, 375, 215));
    const content = (height: number) => act(() => {Reflect.get(native(list), 'onContentSizeChange')(375, height);});
    const scroll = (y: number) => act(() => {Reflect.get(native(list), 'onScroll')({nativeEvent: {contentOffset: {y}}});});
    if (project) {
      await content(210);
      assert.ok(!id('stage.more'));
      await content(470);
      assert.ok(id('stage.more')?.querySelector('[data-icon="chevron-down"]'));
      await scroll(255);
      assert.ok(!id('stage.more'));
      await scroll(0);
      assert.ok(id('stage.more'));
      await tap('select.Mine');
    }
    await content(210);
    assert.ok(!id('stage.more'));
    await content(470);
    const cue = id('stage.more');
    assert.ok(cue?.querySelector('[data-icon="chevron-down"]'));
    assert.equal(Reflect.get(native(cue), 'pointerEvents'), 'none');
    assert.equal(cue.getAttribute('aria-hidden'), 'true');
    assert.ok(!list.contains(cue) && !list.contains(id('stage.next')));
    assert.ok(!button(id('stage.next')).disabled);
    await scroll(255);
    assert.ok(!id('stage.more'));
    assert.match(text(id('stage.actions')), project ? /Pay 0\sM€.*20\sM€ left/ : /Pay 1\sM€.*19\sM€ left/);
    await scroll(20);
    assert.ok(id('stage.more'));
    await act(() => measure(list, 375, 480));
    assert.ok(!id('stage.more'));
    await act(() => measure(list, 375, 215));
    await tap('stage.back');
    assert.ok(!id('payment.details'));
    if (project) {
      assert.deepEqual(scrollTo.mock.calls[0].arguments, [{y: 0, animated: false}]);
      assert.ok(id('stage.more'));
      await content(210);
    }
    assert.ok(!id('stage.more'));
    assert.deepEqual(moves, []);
  });
}

test('a staged option shows the overflow hint only after entering its project list', async t => {
  const page = play({type: 'card', title: 'Play a Prelude', min: 1, max: 1, buttonLabel: 'Play',
    cards: [{name: 'Ecology Experts', stage: true}]}, []);
  const prompt = {...choice, options: [{...elevator, cards: [{name: 'Mine', calculatedCost: 4}]}, choice.options![1]]};
  const {id, tap} = await draw(t, cloneElement(page, {onPreview: async () => ({prompt})}));
  await tap('select.Ecology Experts');
  await act(async () => button(id('turn.submit')).onPress({nativeEvent: {timestamp: Date.now() + 500}}));
  const list = id('stage.scroll');
  await act(() => measure(list, 375, 215));
  await act(() => {Reflect.get(native(list), 'onContentSizeChange')(375, 470);});
  assert.ok(!id('stage.more'));
  await tap('option.0');
  assert.ok(id('select.Mine') && id('stage.more'));
  await tap('select.Mine');
  assert.ok(id('payment.details') && id('stage.more'));
});

test('the next fee starts at the top even when the previous preview was scrolled to its end', async t => {
  const page = play({...elevator, cards: [{name: 'Mine', calculatedCost: 4, stage: true}]}, []);
  const {id, tap} = await draw(t, cloneElement(page, {
    onPreview: async () => ({prompt: fee, player: {megacredits: 20}}),
  }));
  let timestamp = Date.now();
  const press = (name: string) => act(async () => {
    timestamp += 500;
    button(id(name)).onPress({nativeEvent: {timestamp}});
  });
  await tap('select.Mine');
  for (const name of ['turn.submit', 'stage.next']) {
    await press(name);
    const list = id('stage.scroll');
    assert.ok(!id('stage.more'));
    await act(() => {
      measure(list, 375, 215);
      Reflect.get(native(list), 'onContentSizeChange')(375, 475);
    });
    assert.ok(id('stage.more'));
    await act(() => Reflect.get(native(list), 'onScroll')({nativeEvent: {contentOffset: {y: 260}}}));
    assert.ok(!id('stage.more'));
  }
});

for (const variant of ['single', 'nested', 'pair', 'narrow']) {
  test('staged project cue keeps clear of controls and cards while scrolling a ' + variant + ' offer', async t => {
    const width = variant === 'narrow' ? 320 : 375;
    Object.assign(screen, {width, fontScale: variant === 'narrow' ? 1.6 : 1.35});
    const aligned = variant === 'single' || variant === 'nested';
    const page = play({type: 'card', title: 'Play a Prelude', min: 1, max: 1, buttonLabel: 'Play',
      cards: [{name: 'Ecology Experts', stage: true}]}, []);
    const cards = [{name: 'Mine', calculatedCost: 4}];
    if (variant === 'pair') cards.push({name: 'Birds', calculatedCost: 10});
    const offer = {...elevator, cards};
    const prompt = variant === 'nested' ? {...choice, options: [offer, choice.options![1]]} : offer;
    const {id, tap} = await draw(t, cloneElement(page, {onPreview: async () => ({prompt})}));
    await tap('select.Ecology Experts');
    await act(async () => button(id('turn.submit')).onPress({nativeEvent: {timestamp: Date.now() + 500}}));
    if (variant === 'nested') await tap('option.0');
    const list = id('stage.scroll');
    const right = () => native(id('stage.more')).style.right;
    const scroll = (y: number) => act(() => {Reflect.get(native(list), 'onScroll')({nativeEvent: {contentOffset: {y}}});});
    await act(() => measure(list, width, 215));
    await act(() => {Reflect.get(native(list), 'onContentSizeChange')(width, 415);});
    assert.equal(right(), 0);
    if (aligned) {
      const grid = list.querySelector('[data-id="cards.picker"]')!.lastElementChild!;
      await act(() => measure(grid, width - 32, 167));
      const queuedLayout = native(list).onLayout;
      const tallScroll = Reflect.get(native(list), 'onScroll');
      await scroll(32);
      assert.equal(right(), 0);
      await scroll(33);
      assert.equal(right(), 16);
      await act(() => measure(grid, width - 32, 88));
      await act(() => tallScroll({nativeEvent: {contentOffset: {y: 33}}}));
      assert.equal(right(), 0);
      await act(() => queuedLayout({nativeEvent: {layout: {width, height: 315}}}));
      assert.equal(right(), 16);
      await act(() => measure(list, width, 215));
    }
    await scroll(111);
    assert.equal(right(), 0);
    await scroll(112);
    assert.equal(right(), aligned ? 16 : 0);
    await scroll(140);
    assert.equal(right(), aligned ? 16 : 0);
    await scroll(200);
    assert.ok(!id('stage.more'));
    await scroll(0);
    assert.equal(right(), 0);
    await act(() => measure(list, width, 355));
    assert.equal(right(), aligned ? 16 : 0);
    await scroll(-50);
    assert.equal(right(), 0);
    await scroll(0);
    if (variant === 'single') {
      await tap('filters.search');
      const query = Reflect.get(native(id('filters.query')), 'onChangeText');
      const visibleScroll = Reflect.get(native(list), 'onScroll');
      await act(() => query('nothing matches'));
      await act(() => visibleScroll({nativeEvent: {contentOffset: {y: 0}}}));
      assert.ok(!id('select.Mine'));
      assert.equal(right(), 0);
      await act(() => query(''));
      await tap('filters.done');
      assert.equal(right(), 16);
    }
    if (variant === 'pair') {
      const grid = list.querySelector('[data-id="cards.picker"]')!.lastElementChild!;
      await act(() => measure(list, width, 215));
      await act(() => measure(grid, width - 32, 167));
      await scroll(33);
      assert.equal(right(), 0);
      await tap('filters.search');
      const query = Reflect.get(native(id('filters.query')), 'onChangeText');
      await act(() => query('Mine'));
      assert.ok(id('select.Mine') && !id('select.Birds'));
      await scroll(32);
      assert.equal(right(), 0);
      await scroll(33);
      assert.equal(right(), 16);
      await scroll(0);
      await act(() => measure(list, width, 355));
      assert.equal(right(), 16);
      await act(() => query(''));
      await tap('filters.done');
      assert.equal(right(), 0);
      await act(() => {Reflect.get(native(list), 'onContentSizeChange')(width, 355);});
      assert.ok(!id('stage.more'));
    }
    await tap('select.Mine');
    const paymentGrid = native(list.querySelector('[data-id="cards.picker"]')!.lastElementChild!).onLayout;
    const paymentContent = Reflect.get(native(list), 'onContentSizeChange');
    const paymentScroll = Reflect.get(native(list), 'onScroll');
    await act(() => paymentContent(width, 570));
    assert.equal(right(), 0);
    await tap(variant === 'nested' ? 'payment.change' : 'stage.back');
    if (variant === 'pair') assert.ok(!id('stage.more'));
    else assert.equal(right(), aligned ? 16 : 0);
    if (aligned) {
      await act(() => paymentGrid({nativeEvent: {layout: {width: 240, height: 380}}}));
      assert.equal(right(), 16);
    }
    await act(() => {Reflect.get(native(list), 'onContentSizeChange')(width, 315);});
    await act(() => {
      paymentContent(width, 580);
      paymentScroll({nativeEvent: {contentOffset: {y: 0}}});
    });
    assert.ok(!id('stage.more'));
    if (variant === 'nested') {
      await tap('stage.back');
      await act(() => {Reflect.get(native(list), 'onContentSizeChange')(width, 415);});
      await tap('option.0');
    } else {
      await act(() => {Reflect.get(native(list), 'onContentSizeChange')(width, 415);});
    }
    await act(() => paymentScroll({nativeEvent: {contentOffset: {y: 60}}}));
    assert.ok(id('stage.more'));
    await scroll(60);
    assert.ok(!id('stage.more'));
  });
}

for (const nested of [false, true]) {
  test('staged project cue keeps the filtered grid height across ' + (nested ? 'nested' : 'direct') + ' payment', async t => {
    Object.assign(screen, {width: 375, fontScale: 1.35});
    const page = play({type: 'card', title: 'Play a Prelude', min: 1, max: 1, buttonLabel: 'Play',
      cards: [{name: 'Ecology Experts', stage: true}]}, []);
    const offer = {...elevator, cards: [{name: 'Mine', calculatedCost: 4}, {name: 'Birds', calculatedCost: 10}]};
    const prompt = nested ? {...choice, options: [offer, choice.options![1]]} : offer;
    const {id, tap, text} = await draw(t, cloneElement(page, {onPreview: async () => ({prompt})}));
    await tap('select.Ecology Experts');
    await act(async () => button(id('turn.submit')).onPress({nativeEvent: {timestamp: Date.now() + 500}}));
    if (nested) await tap('option.0');
    const list = id('stage.scroll');
    const offsets: number[] = [];
    Object.assign(list, {scrollTo: ({y}: {y: number}) => offsets.push(y)});
    const grid = () => list.querySelector('[data-id="cards.picker"]')!.lastElementChild!;
    const filter = (name: string) => act(() => {Reflect.get(native(id('filters.query')), 'onChangeText')(name);});
    const check = async (y: number, expected: number) => {
      await act(() => Reflect.get(native(list), 'onScroll')({nativeEvent: {contentOffset: {y}}}));
      assert.equal(native(id('stage.more')).style.right, expected);
    };
    await tap('filters.search');
    await act(() => {
      measure(list, 375, 215);
      Reflect.get(native(list), 'onContentSizeChange')(375, 415);
      measure(grid(), 343, 167);
    });
    await filter('Mine');
    await check(32, 0);
    await check(33, 16);
    await filter('');
    await check(33, 0);
    await tap('select.Mine');
    const stale = native(grid()).onLayout;
    await act(() => Reflect.get(native(list), 'onContentSizeChange')(375, 570));
    await check(180, 0);
    if (nested) {
      await filter('Birds');
      assert.match(text(list), /Selected outside these filters/);
      await act(() => measure(grid(), 343, 140));
      await check(180, 0);
    }
    await tap(nested ? 'payment.change' : 'stage.back');
    if (!nested) {
      assert.deepEqual(offsets, [0, 33]);
      await filter('Birds');
      await act(() => measure(grid(), 343, 140));
    }
    await check(59, 0);
    await check(60, 16);
    await act(() => stale({nativeEvent: {layout: {width: 343, height: 385}}}));
    await check(59, 0);
    await filter('');
    await check(60, 0);
    await act(() => measure(grid(), 343, 167));
    await filter('Mine');
    await check(32, 0);
    await check(33, 16);
  });
}

test('the recommended, cash and excess tiles seed Custom without submitting', async t => {
  const moves: unknown[] = [];
  const {id, get, text, tap} = await draw(t, play(fee, moves));
  const checked = (name: string) => Reflect.get(native(id(name)), 'accessibilityState').checked;
  assert.ok(checked('payment.split.0'));
  assert.deepEqual([0, 1, 2].map(i => text(id('payment.split.' + i))), ['2 steel + 1 M€', '5 M€', '3 steel · Overpay 1 M€']);
  assert.ok(!get('[aria-label^="Decrease Steel"]') && !get('[aria-label^="Use "]'));
  for (const [index, steel, cash] of [[1, 0, 5], [2, 3, 0], [0, 2, 1]]) {
    await tap('payment.split.' + index);
    assert.ok(checked('payment.split.' + index));
    assert.equal(text(id('turn.actions')).includes('overpay by 1 M€'), index === 2);
    await tap('payment.custom');
    assert.ok(checked('payment.custom'));
    assert.ok(get('[aria-label="Steel, ' + (8 - steel) + ' of 8 usable units left"]'));
    assert.ok(text(id('turn.actions')).includes('Pay ' + cash + ' M€' + (24 - cash) + ' M€ left'));
  }
  assert.deepEqual(moves, []);
});

test('a fee with no affordable mix shows the shortfall without Custom', async t => {
  const moves: unknown[] = [];
  const {id, tap, text} = await draw(t, play(fee, moves, {...player, megacredits: 1, steel: 1}));
  assert.ok(!id('payment.custom') && !id('payment.split.0'));
  assert.match(text(id('turn.actions')), /Add 2 M€ to pay.*Pay 1 M€.*0 M€ left/);
  assert.ok(button(id('turn.submit')).disabled);
  await tap('turn.submit');
  assert.deepEqual(moves, []);
});

test('a held confirmation cannot accept a different payment after refresh', async t => {
  const moves: unknown[] = [];
  const {id, text, render} = await draw(t, play(fee, moves));
  const touch = {nativeEvent: {pageX: 140, pageY: 530, timestamp: Date.now() + 1000}};
  await act(() => Reflect.get(button(id('turn.submit')), 'onPressIn')(touch));
  await render(play(fee, moves, {...player, steel: 1}));
  assert.match(text(id('turn.actions')), /Pay 3 M€.*21 M€ left/);
  await act(() => button(id('turn.submit')).onPress(touch));
  assert.deepEqual(moves, []);
  await act(() => button(id('turn.submit')).onPress({nativeEvent: {timestamp: touch.nativeEvent.timestamp + 500}}));
  assert.deepEqual(moves, [{type: 'payment', payment: {...emptyPayment(), megacredits: 3, steel: 1}}]);
});

test('maximum text keeps Custom in the scroll and both cash lines above the button', async t => {
  Object.assign(screen, {width: 375, height: 667, fontScale: 3.1});
  const {id, tap, text} = await draw(t, play(elevator, []));
  await tap('select.Space Elevator');
  await tap('payment.custom');
  assert.ok(id('payment.scroll').contains(id('payment.custom')));
  assert.doesNotMatch(text(id('payment.scroll')), /M€ left/);
  assert.match(text(id('turn.actions')), /Pay 1\sM€.*23\sM€ leftPlay$/);
  assert.equal(id('turn.submit').getAttribute('aria-label'), 'Play Space Elevator');
});

test('shortest payment viewport scrolls Custom, Cancel and the total through Play together', async t => {
  Object.assign(screen, {width: 375, height: 667, fontScale: 3.1});
  const moves: unknown[] = [];
  const {id, tap, text} = await draw(t, play({
    type: 'or', title: 'Take your first action', buttonLabel: 'Choose', options: [elevator],
  }, moves));
  await tap('option.0');
  await tap('select.Space Elevator');
  await tap('payment.custom');
  const page = id('payment.page');
  assert.ok(page?.contains(id('payment.custom')));
  assert.ok(page.contains(id('payment.cancel')));
  assert.ok(page.contains(id('turn.submit')));
  assert.match(text(page), /Cancel move.*Pay 1\sM€.*23\sM€ leftPlay$/);
  assert.ok(!native(id('turn.actions')).style.maxHeight);
  await tap('payment.cancel');
  assert.ok(!id('payment.page'));
  assert.deepEqual(moves, []);
});

test('a taller phone keeps the separate payment footer even at maximum text', async t => {
  Object.assign(screen, {width: 440, height: 956, fontScale: 3.1});
  const {id, tap} = await draw(t, play(elevator, []));
  await tap('select.Space Elevator');
  assert.ok(!id('payment.page'));
  assert.ok(!id('payment.scroll').contains(id('turn.submit')));
  assert.equal(native(id('turn.actions')).style.maxHeight, '50%');
});

test('the short payment viewport keeps the scroll cue and overlays above the tabs', async t => {
  Object.assign(screen, {width: 375, height: 667, fontScale: 3.1});
  const {id, tap} = await draw(t, play(elevator, []));
  const clearance = native(id('turn.actions')).style.marginBottom;
  await tap('select.Space Elevator');
  const page = id('payment.page');
  assert.ok(clearance > 0);
  assert.equal(native(page.parentElement!).style.marginBottom, clearance);
  await act(() => {
    measure(page, 375, 200);
    Reflect.get(native(page), 'onContentSizeChange')(375, 220);
  });
  assert.ok(id('payment.more'));
  await act(() => Reflect.get(native(page), 'onScroll')({nativeEvent: {contentOffset: {y: 20}}}));
  assert.ok(!id('payment.more'));
});

test('a fractional point at the end of the short payment is not more content', async t => {
  Object.assign(screen, {width: 375, height: 812, fontScale: 3.5});
  const {id, tap} = await draw(t, play(elevator, []));
  await tap('select.Space Elevator');
  const page = id('payment.page');
  await act(() => {
    measure(page, 375, 100);
    Reflect.get(native(page), 'onContentSizeChange')(375, Math.fround(117 + 1 / 3));
  });
  assert.ok(id('payment.more'));
  await act(() => Reflect.get(native(page), 'onScroll')({nativeEvent: {contentOffset: {y: 17 + 1 / 3}}}));
  assert.ok(!id('payment.more'));
});

test('a cash-only shortage keeps the required cost beside the missing amount', async t => {
  const prompt = {...fee, sourceCard: 'Aquifer Pumping', title: 'Pay 8 M€', amount: 8, paymentOptions: {}};
  const {id, text} = await draw(t, play(prompt, [], {...player, megacredits: 3}));
  assert.match(text(), /Cost 8 M€.*Add 5 M€ to pay/);
  assert.ok(button(id('turn.submit')).disabled);
});

test('a selected cash fee names its shared source once', async t => {
  const question = {...fee, sourceCard: 'Mine', title: 'Pay 5 M€', paymentOptions: {}};
  const {tap, text} = await draw(t, play({...choice, sourceCard: 'Mine', options: [question, choice.options![1]]}, []));
  await tap('option.0');
  assert.equal(text().split('Mine').length, 2);
  assert.match(text(), /Pay 5 M€/);
});
