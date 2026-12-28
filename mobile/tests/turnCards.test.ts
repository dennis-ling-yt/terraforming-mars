import assert from 'node:assert/strict';
import {test, type TestContext} from 'node:test';
import {act, createElement as h} from 'react';
import {draw, measure, native, screen} from './draw.ts';
import {layout} from '../src/design.ts';
import type {Action, PlayerView, Prompt} from '../src/game.ts';
import type {Preview} from '../src/moveFlow.ts';

const {default: PlaySession} = await import('../src/PlaySession.tsx');
const {default: PlayForm} = await import('../src/PlayForm.tsx');
const projects = ['Earth Catapult', 'Research Outpost', 'AI Central', 'Fish', 'Space Elevator',
  'Mine', 'Ganymede Colony', 'Research', 'Media Archives', 'Asteroid'];
const cards = (...names: string[]) => names.map(name => ({name}));
const pick: Prompt = {type: 'card', title: 'Choose a card', buttonLabel: 'Select', min: 1, max: 1};
const opening: Prompt = {type: 'initialCards', title: 'Opening', buttonLabel: 'Start', options: [
  {...pick, cards: cards('ThorGate', 'PhoboLog')},
  {...pick, min: 2, max: 2, cards: cards('Donation', 'Supply Drop', 'Mohole Excavation', 'Ecology Experts')},
  {...pick, min: 0, max: 10, cards: cards(...projects)},
]};
const player = {color: 'blue', name: 'Sol', isActive: true, tags: {}, cardCost: 3, megacredits: 27,
  tableau: [{name: 'Board of Directors', resources: 4}, {name: 'Predators'}]};
const view = {
  color: player.color, thisPlayer: player, players: [player, {color: 'red', name: 'Luna', tableau: cards('Birds')}],
  cardsInHand: [], preludeCardsInHand: [], draftedCards: [], dealtProjectCards: [], requestId: 'one',
  game: {generation: 2, phase: 'action', passedPlayers: [], spaces: [], gameOptions: {}, temperature: -14, oxygenLevel: 4, oceans: 6},
} as unknown as PlayerView;
let time = 0;

async function turn(t: TestContext, prompt: Prompt, preview?: (actions: Action[]) => Promise<Preview>) {
  const moves: Action[] = [];
  const game = prompt.type === 'initialCards' || prompt.purchaseCost !== undefined
    ? {...view.game, phase: 'research', generation: prompt.type === 'initialCards' ? 1 : 2} : view.game;
  const page = (waitingFor: Prompt, requestId = 'one') => h(PlaySession, {
    service: 'local', account: 'sol', table: 'one', title: 'Test', busy: false,
    view: {...view, game, waitingFor, requestId}, onBack() {}, save() {}, onRematch() {}, async onRefresh() {},
    onPreview: preview ?? (() => assert.fail('Unexpected preview')), onPreviewFailure: () => 'retry' as const,
    onSubmit: action => moves.push(action),
  });
  const ui = await draw(t, page(prompt));
  const press = (name = 'turn.submit', delay = 500) => act(async () => {
    time = Math.max(time, Date.now()) + delay;
    Reflect.get(native(ui.id(name)), 'onPress')({nativeEvent: {timestamp: time}});
  });
  return {...ui, press, moves, refresh: (next: Prompt) => ui.render(page(next, 'renewed'))};
}

function checked(button: Element) {
  return Reflect.get(native(button), 'accessibilityState').checked;
}

function order(root: Element) {
  return Array.from(root.querySelectorAll<HTMLElement>('[data-id^="details."]'), lens => lens.dataset.id!.slice(8));
}

function scroll(list: HTMLElement, offset: number) {
  const positions: number[] = [];
  Object.assign(list, {scrollTo: ({y}: {y: number}) => positions.push(y)});
  Reflect.get(native(list), 'onScroll')({nativeEvent: {contentOffset: {y: offset}}});
  return positions;
}

for (const [width, height, fontScale] of [[375, 667, 1], [440, 956, 1], [375, 667, 2.2], [440, 956, 2.2]]) {
  const profile = width + ' pt at ' + fontScale;
  test('a legal zero-project opening warns before the cards at ' + profile, async t => {
    Object.assign(screen, {width, height, fontScale});
    const {id, tap, text, press, moves} = await turn(t, opening);
    for (const name of ['ThorGate', 'Donation', 'Supply Drop']) await tap('select.' + name);
    await press();
    assert.match(text(id('opening.review')), /^Review your opening.*starting without buying.*Corporation/);
    assert.equal(id('opening.browse.2').getAttribute('aria-label'), 'Standard projects');
    assert.equal(text(id('turn.submit')), 'Confirm opening');
    assert.deepEqual(moves, []);
  });

  test('opening review keeps the deal and returns to the edited heading at ' + profile, async t => {
    Object.assign(screen, {width, height, fontScale});
    const {id, tap, text, press, get, moves, refresh} = await turn(t, opening);
    const deal = id('turn.scroll');
    const first = id('details.Earth Catapult');
    const last = id('details.Asteroid');
    const offsets = scroll(deal, 450);
    const heading = Array.from(deal.querySelectorAll('[data-role="header"]')).find(h => h.textContent === 'Projects')!;
    Object.assign(deal, {getInnerViewRef: () => deal});
    Object.assign(heading.parentElement!.parentElement!, {
      measureLayout: (origin: Element, done: (x: number, y: number) => void) => done(0, origin === deal ? 420 : 420 - layout.gutter),
    });
    for (const name of ['ThorGate', 'Donation', 'Supply Drop', 'Research Outpost', 'Earth Catapult']) {
      await tap('select.' + name);
    }
    assert.equal(id('select.Ecology Experts').dataset.role, 'button');
    assert.match(text(), /2 of 10 · 3 M€ each.*42 M€ left.*Review opening/s);
    await press();
    assert.doesNotMatch(text(id('review.0')), /Starts with|for projects|M€ left|Prelude effects apply later/);
    assert.match(text(id('turn.actions')), /42 M€ left.*Confirm opening/);
    assert.deepEqual(order(id('review.1')), ['Donation', 'Supply Drop']);
    assert.deepEqual(order(id('review.2')), projects.slice(0, 2));
    const corp = id('review.0').querySelector('[data-id="details.ThorGate"]')!.parentElement!.parentElement!;
    const summary = corp.parentElement!;
    await act(() => measure(summary, width - 32, 220));
    assert.equal(native(corp).style.width, fontScale === 1 ? (width - 44) / 3 : width - 32);
    if (fontScale === 1) assert.equal(native(summary).style.flexDirection, 'row');
    await tap(id('review.2').querySelector<HTMLElement>('[data-id="details.Research Outpost"]')!);
    assert.match(text(get('aside')), /Opening purchase · 3 M€.*Done/);
    await tap(get('[aria-label="Done"]'));
    await refresh(structuredClone(opening));
    await press('review.edit.2');
    assert.ok(id('turn.scroll') === deal && id('details.Earth Catapult') === first && id('details.Asteroid') === last);
    assert.ok(offsets.at(-1)! <= 420 && offsets.at(-1)! >= 420 - layout.gap);
    assert.ok(checked(id('select.Research Outpost')) && checked(id('select.Earth Catapult')));
    await tap(last);
    await tap(get('[aria-label="Select card"]'));
    await tap('select.Mine');
    await press();
    assert.deepEqual(order(id('review.2')), ['Earth Catapult', 'Research Outpost', 'Mine', 'Asteroid']);
    await press('opening.back');
    assert.equal(offsets.at(-1), 0);
    assert.equal(checked(id('select.Asteroid')), true);
    await press();
    assert.deepEqual(moves, []);
    await press();
    await press('turn.submit', 20);
    assert.deepEqual(moves, [{type: 'initialCards', responses: [
      {type: 'card', cards: ['ThorGate']}, {type: 'card', cards: ['Donation', 'Supply Drop']},
      {type: 'card', cards: ['Research Outpost', 'Earth Catapult', 'Asteroid', 'Mine']},
    ]}]);
  });

  test('staged project payment opens at the top and returns to the same filtered offer at ' + profile, async t => {
    Object.assign(screen, {width, height, fontScale});
    const {id, get, press, tap, moves, text} = await turn(t, {...pick, cards: [{name: 'Ecology Experts', stage: true}]},
      async () => ({prompt: {type: 'projectCard', title: 'Play project card', buttonLabel: 'Play', cards: cards(...projects)}}));
    await tap('select.Ecology Experts');
    await press();
    const list = id('stage.scroll');
    const lens = id('details.Asteroid');
    await tap('filters.tag.space');
    await act(() => {
      measure(id('game.tabs'), width - 32, 87);
      measure(id('stage.actions'), width, 106);
    });
    const padding = Object.assign({}, ...[Reflect.get(native(list), 'contentContainerStyle')].flat()).paddingBottom;
    assert.equal(padding, layout.gutter);
    const dock = id('stage.actions');
    assert.equal(dock.previousElementSibling, list);
    assert.notEqual(native(dock).style.position, 'absolute');
    assert.equal(native(dock).style.marginBottom, 20 + 87 + 12);
    await tap(lens);
    await tap(get('[aria-label="Close details"]'));
    assert.ok(!get('aside') && !moves.length && id('stage.scroll') === list);
    const offsets = scroll(list, 315);
    await tap('select.Asteroid');
    const details = id('payment.details');
    assert.equal(text(details), '14Asteroid');
    assert.equal(text(details.querySelector<HTMLElement>('[data-art="megacredits"]')!.parentElement!), '14');
    assert.equal(details.getAttribute('aria-label'), 'Asteroid · Pay 14 M€');
    assert.equal(offsets.at(-1), 0);
    await press('stage.back');
    assert.equal(offsets.at(-1), 315);
    assert.ok(id('details.Asteroid') === lens && Reflect.get(native(id('filters.tag.space')), 'accessibilityState').selected);
    await tap('stage.cancel');
    assert.deepEqual(moves, []);
    assert.equal(checked(id('select.Ecology Experts')), false);
  });
}

test('zero projects remain legal and overspend blocks review until corrected', async t => {
  const {id, press, tap, text, moves} = await turn(t, opening);
  for (const name of ['PhoboLog', 'Donation', 'Supply Drop']) await tap('select.' + name);
  await press();
  assert.match(text(id('review.2')), /No projects/);
  assert.match(text(), /23 M€ left.*Confirm opening/);
  await press('review.edit.2');
  for (const name of projects.slice(0, 8)) await tap('select.' + name);
  assert.match(text(), /Over budget by 1 M€/);
  assert.equal(Reflect.get(native(id('turn.submit')), 'disabled'), true);
  await press();
  await tap('select.Mine');
  await press();
  assert.equal(order(id('review.2')).length, 7);
  assert.match(text(id('turn.actions')), /2 M€ left.*Confirm opening/);
  assert.deepEqual(moves, []);
});

test('research separates purchase and play prices, including a lost pick and a zero cap', async t => {
  const research = {...pick, title: 'Select card(s) to buy', buttonLabel: 'Buy', min: 0, max: 4, purchaseCost: 3,
    cards: [{name: 'Martian Survey', calculatedCost: 7}, ...cards('Mine', 'Fish', 'Birds')]};
  const {id, tap, get, text, press, refresh, moves} = await turn(t, research);
  await tap('details.Martian Survey');
  assert.match(text(get('aside')), /Play price7 M€.*Keep for 3 M€/);
  await tap(get('[aria-label="Select card"]'));
  for (const name of ['Mine', 'Fish', 'Birds']) await tap('select.' + name);
  assert.equal(text(id('turn.submit')), 'Buy 4 cards for 12 M€');
  await refresh({...research, max: 2, cards: research.cards.slice(1)});
  assert.ok(!id('details.Martian Survey'));
  assert.equal(text(id('turn.submit')), 'Buy no cards');
  await tap('select.Birds');
  await press();
  await refresh({...research, max: 0});
  assert.equal(id('select.Birds').dataset.role, 'button');
  await tap('details.Birds');
  assert.doesNotMatch(text(get('aside')), /Keep for|Select card/);
  await tap(get('[aria-label="Done"]'));
  await press();
  assert.deepEqual(moves, [{type: 'card', cards: ['Birds']}, {type: 'card', cards: []}]);
});

test('a Director offer keeps paid discard separate from free discard through review and cancellation', async t => {
  const name = 'Industrial Complex';
  const offer: Prompt = {...pick, min: 0, buttonLabel: 'Buy',
    title: {message: 'Would you like pay 12 M€ and one Director to play ${0}', data: [{type: 1, value: name}]},
    director: {spendable: 27, shortfall: 3, discarded: true},
    cards: [{name, warnings: ['preludeFizzle'], stage: true}]};
  const {tap, id, get, press, text, refresh, moves} = await turn(t, offer, async () => ({}));
  assert.match(text(), /Would you like to pay 12 M€ and one Director to play Industrial Complex/);
  const lens = id('details.' + name);
  assert.equal(native(lens.parentElement!.parentElement!).style.width, 331 / 3);
  await tap(lens);
  await tap(get('[aria-label="Done"]'));
  assert.equal(text(id('turn.submit')), 'Choose an outcome');
  assert.match(text(), /3 M€ short.*Spend 12 M€.*Receive 15 M€.*27 → 30 M€.*Directors · 4 → 3/);
  assert.match(id('select.' + name).getAttribute('aria-label')!, /^Spend 12 M€.*Receive 15 M€.*27 → 30 M€.*Directors · 4 → 3$/);
  const free = id('director.discard');
  assert.equal(free.getAttribute('aria-label'), 'Discard Prelude');
  const paid = id('select.' + name);
  assert.match(text(paid), /27 → 30 M€ · Directors · 4 → 3/);

  // At 375 pt the warning leaves 131 pt above the fixed action for both choices.
  const paidStyle = native(paid).style;
  const freeHeight = native(free).style.minHeight;
  assert.ok(freeHeight >= layout.tap);
  const borders = (paidStyle.borderTopWidth ?? paidStyle.borderWidth ?? 0) + paidStyle.borderBottomWidth;
  assert.ok(60 + 2 * paidStyle.paddingVertical + borders + native(paid.parentElement!).style.gap + freeHeight <= 131);
  await tap(free);
  assert.equal(text(id('turn.submit')), 'Discard Prelude');
  await tap('select.' + name);
  await press();
  assert.equal(text(id('stage.confirm')), 'Spend 1 Director and discard');
  await act(() => measure(id('stage.actions'), 375, 58));
  const padding = Object.assign({}, ...[Reflect.get(native(id('stage.scroll')), 'contentContainerStyle')].flat()).paddingBottom;
  assert.equal(padding, layout.gutter);
  assert.deepEqual(order(id('stage.screen')), [name]);
  assert.match(text(id('stage.screen')), /3 M€ short.*Receive 15 M€.*INDUSTRIAL\s+COMPLEX/);
  await tap('stage.cancel');
  assert.ok(id('details.' + name) === lens);
  assert.equal(text(id('turn.submit')), 'Choose an outcome');
  await refresh({...offer, cards: [{name, isDisabled: true}]});
  assert.equal(get('[data-role="radio"]'), id('director.discard'));
  await tap('select.' + name);
  assert.equal(checked(id('select.' + name)), false);
  await tap('director.discard');
  assert.equal(checked(id('director.discard')), true);
  assert.equal(text(id('turn.submit')), 'Discard Prelude');
  await press();
  assert.deepEqual(moves, [{type: 'card', cards: []}]);
});

for (const stage of [false, true]) {
  test('the latest ' + (stage ? 'staged' : 'opening') + ' selection clears a growing footer', async t => {
    const target = {...pick, min: 2, max: 2, cards: cards('Mine', 'Fish')};
    const {tap, press, id, moves} = await turn(t, stage ? {...pick, cards: [{name: 'Loan', stage: true}]} : opening,
      async () => ({prompt: target}));
    if (stage) {
      await tap('select.Loan');
      await press();
    } else {
      for (const name of ['ThorGate', 'Donation', 'Supply Drop']) await tap('select.' + name);
    }
    const list = id(stage ? 'stage.scroll' : 'turn.scroll');
    assert.notEqual(native(id(stage ? 'stage.actions' : 'turn.actions')).style.position, 'absolute');
    const offsets = scroll(list, 200);
    Object.assign(list, {getInnerViewRef: () => list});
    await act(() => {
      measure(list, 375, 340);
      if (stage) measure(id('stage.actions'), 375, 54);
    });
    await tap('select.Fish');
    await tap('select.' + (stage ? 'Mine' : 'Earth Catapult'));
    const latest = id(stage ? 'details.Mine' : 'details.Earth Catapult').parentElement!.parentElement!;
    let finish: () => void;
    Object.assign(latest.firstElementChild!, {measureLayout: (_: Element, done: (...values: number[]) => void) => {
      finish = () => done(0, 350, 110, 160);
    }});
    const resize = (by: number) => act(() => {
      if (stage) measure(id('stage.actions'), 375, 54 + by);
      measure(list, 375, 340 - by);
    });
    await resize(40);
    const late = finish!;
    await resize(60);
    await act(async () => finish!());
    assert.deepEqual(offsets, [238]);
    await act(async () => late());
    assert.deepEqual(offsets, [238]);
    assert.deepEqual(moves, []);
  });
}

test('cancelling a staged optional card guards the newly exposed empty answer', async t => {
  const {tap, press, moves} = await turn(t, {...pick, min: 0, cards: [{name: 'Mine', stage: true}]}, async () => ({}));
  await tap('select.Mine');
  await press();
  await press('stage.cancel');
  await press('turn.submit', 20);
  assert.deepEqual(moves, []);
  await press();
  assert.deepEqual(moves, [{type: 'card', cards: []}]);
});

test('a nested discard names the cost before the reveal and keeps Back distinct from Cancel', async t => {
  const project = {type: 'projectCard', title: 'Play project card', buttonLabel: 'Play',
    cards: [{name: 'Mars University', calculatedCost: 0, stage: true}]};
  const discard: Prompt = {type: 'or', title: 'Use Mars University?', buttonLabel: 'Choose', options: [
    {...pick, title: 'Select a card to discard', buttonLabel: 'Discard', cards: cards('Mine', 'Birds')},
    {type: 'option', title: 'Skip', buttonLabel: 'Skip'},
  ]};
  const {tap, press, id, text, moves} = await turn(t, project, async actions =>
    actions.length === 1 ? {prompt: discard} : {boundary: 'draw'});
  await tap('select.Mars University');
  await press();
  assert.equal(id('stage.back').getAttribute('aria-label'), 'Back to payment');
  await tap('option.0');
  assert.equal(id('stage.back').getAttribute('aria-label'), 'Back to options');
  await tap('select.Mine');
  await press('stage.next');
  assert.match(text(id('stage.screen')), /Preview.*Discard Mine.*Confirming reveals a card.*MARS\s+UNIVERSITY/);
  assert.deepEqual(order(id('stage.screen')), ['Mars University', 'Mine']);
  assert.equal(text(id('stage.confirm')), 'Confirm and draw');
  assert.equal(id('stage.back').getAttribute('aria-label'), 'Back to cards');
  await press('stage.back');
  assert.equal(checked(id('select.Mine')), true);
  await press('stage.back');
  assert.ok(id('option.0') && !id('select.Mine'));
  await press('stage.cancel');
  assert.ok(!id('stage.screen'));
  assert.deepEqual(moves, []);
});

test('staged action and target stay inspectable on review and recover after a failed preview', async t => {
  const action = {...pick, selectBlueCardAction: true, cards: [{name: 'Predators', stage: true, warnings: ['selfTarget']}]};
  const target = {...pick, title: 'Remove an animal', showOwner: true, cards: [{name: 'Birds', resources: 2}]};
  let fail = true;
  const {tap, press, id, get, text, moves} = await turn(t, {type: 'or', title: 'Take your next action',
    buttonLabel: 'Choose', options: [action]}, async actions => {
    if (actions.length === 1) return {prompt: target};
    if (fail) throw new Error('Offline');
    return {boundary: 'draw'};
  });
  await tap('option.0');
  assert.equal(checked(id('select.Predators')), true);
  assert.equal(text(id('turn.submit')), 'Continue · Predators');
  assert.deepEqual(moves, []);
  await press();
  assert.match(id('select.Birds').getAttribute('aria-label')!, /Owned by Luna.*2 animals/);
  await tap('select.Birds');
  await press('stage.next');
  assert.ok(id('stage.retry') && !id('stage.confirm'));
  await press('stage.back');
  assert.equal(checked(id('select.Birds')), true);
  await press('stage.next');
  fail = false;
  await press('stage.retry');
  await press('stage.confirm', 20);
  assert.deepEqual(moves, []);
  assert.deepEqual(order(id('stage.screen')), ['Predators', 'Birds']);
  await tap(get('[data-id="stage.screen"] [data-id="details.Predators"]'));
  assert.match(text(get('aside')), /You will target yourself/);
  await tap(get('[aria-label="Done"]'));
  await tap('details.Birds');
  assert.match(text(get('aside')), /Owned by Luna.*2 animals.*Done/);
  assert.doesNotMatch(text(get('aside')), /Play price|Undo selection|Select card/);
  await tap(get('[aria-label="Done"]'));
  assert.equal(text(id('stage.confirm')), 'Confirm and draw');
  assert.deepEqual(moves, []);
  await press('stage.confirm');
  await press('stage.confirm', 20);
  assert.deepEqual(moves, [{type: 'staged', actions: [
    {type: 'or', index: 0, response: {type: 'card', cards: ['Predators']}}, {type: 'card', cards: ['Birds']},
  ]}]);
});

test('a filtered project keeps its reader, price and one way to undo without losing the filter', async t => {
  const prompt = {type: 'projectCard', title: 'Play project card', buttonLabel: 'Play',
    cards: [{name: 'Mine', calculatedCost: 3}, ...cards('Birds', 'Fish')]};
  const changes: string[][] = [];
  const form = (selected: string[]) => h(PlayForm, {view, prompt, draft: {cards: selected},
    onChange: next => changes.push(next.cards ?? [])});
  const {tap, id, get, text, render, main} = await draw(t, form(['Mine']));
  const retained = id('details.Birds');
  await tap('filters.tag.animal');
  assert.match(text(), /Selected outside these filters.*Selected/);
  assert.equal(id('payment.details').getAttribute('aria-label'), 'Mine · Pay 3 M€');
  assert.equal(main.querySelectorAll('[data-id="payment.details"]').length, 1);
  await tap('details.Mine');
  assert.match(text(get('aside')), /Play price3 M€/);
  await tap(get('[aria-label="Undo selection"]'));
  assert.deepEqual(changes, [[]]);
  await render(form([]));
  assert.ok(id('details.Birds') === retained && !id('payment.details') && !id('details.Mine'));
  assert.ok(Reflect.get(native(id('filters.tag.animal')), 'accessibilityState').selected);
});
