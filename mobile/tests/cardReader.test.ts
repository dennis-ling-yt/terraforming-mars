import assert from 'node:assert/strict';
import {test} from 'node:test';
import React, {createElement as h, act} from 'react';
import {draw, measure, native, screen} from './draw.ts';
import type {Card, PlayerView, Prompt} from '../src/game.ts';
import {decisionKey} from '../src/turnDraft.ts';

const {default: Play} = await import('../src/Play.tsx');
const {CardRow, CardDetails} = await import('../src/CardRow.tsx');
const {default: PlayForm} = await import('../src/PlayForm.tsx');
const media = 'Media Archives';
const zero = 'No events played. This card pays 0 M€.';
const one = 'One event has been played. You gain 1 megacredit.';
const three = '3 events have been played. You gain 3 megacredits.';
const spoken = (element: Element) => element.getAttribute('aria-label')!;

function offer(count: number, card: Partial<Card> = {}) {
  const held: Card = {name: media, calculatedCost: 5, savings: [{name: 'Teractor', amount: 3}],
    playCheck: {playable: true, requirements: []},
    facts: {result: {when: 'play', production: false, amount: count, count, basis: 'events played', unit: 'megacredits'}},
    ...card};
  const choice = structuredClone(held);
  delete choice.playCheck;
  choice.isDisabled = !held.playCheck?.playable;
  const picker: Prompt = {type: 'projectCard', title: 'Play project card', buttonLabel: 'Play', cards: [choice]};
  const player = {name: 'Sol', color: 'blue', megacredits: 6, tableau: [], tags: {}, isActive: true};
  const view = {
    color: 'blue', thisPlayer: player, players: [player, {name: 'Luna', color: 'red', tableau: []}],
    cardsInHand: [held], preludeCardsInHand: [], draftedCards: [], dealtProjectCards: [], requestId: 'first',
    game: {phase: 'action', generation: 3, gameOptions: {boardName: 'Tharsis', expansions: {corpera: true}},
      passedPlayers: [], temperature: 6, oxygenLevel: 13, oceans: 9, spaces: []},
    waitingFor: {type: 'or', title: 'Take your next action', buttonLabel: 'Choose', options: [picker]},
  } as unknown as PlayerView;
  return {view, held, choice, picker};
}

function play(view: PlayerView, props: Partial<React.ComponentProps<typeof Play>> = {}) {
  return h(Play, {key: decisionKey(view), view, title: 'Test', busy: false, covered: false,
    onSubmit: () => assert.fail('Inspection or selection submitted a move'), save() {}, ...props} as React.ComponentProps<typeof Play>);
}

for (const [count, speech, detail] of [
  [0, 'Warning. No events have been played. You gain zero megacredits.', zero],
  [1, one, '1 event played Gain 1 M€ now'],
  [3, three, '3 events played Gain 3 M€ now'],
] as const) {
  test('hand, picker and payment use the same gross payout for ' + count + ' events', async t => {
    const {view} = offer(count);
    const {get, id, tap, text} = await draw(t, play(view));
    await tap('tab.2');
    const hand = id('details.' + media);
    assert.ok(spoken(hand).includes('Playable. ' + speech));
    assert.match(spoken(hand), /5 megacredits.*8 megacredits/);
    assert.equal(hand.getAttribute('aria-label')!.split(speech).length, 2);
    assert.equal(text(id('card.hint')), '+' + count);
    assert.ok(id('card.result').querySelector('[data-art="megacredits"]'));
    assert.equal(native(hand).accessibilityHint, 'Open card details');
    assert.doesNotMatch(text(), /Ready|If played now|less|payment/);
    assert.equal(!!get('[data-id="card.triangle"]'), !count);
    await tap(hand);
    const header = () => get('aside [data-role="header"]');
    assert.ok(spoken(header()).includes(speech));
    assert.ok(text(get('aside')).includes(detail));
    assert.equal(text(id('reader.prices')), 'Printed 8Teractor −3');
    await tap(get('[aria-label="Close details"]'));
    await tap('tab.0');
    await tap('option.0');
    const lens = get('[data-id="cards.picker"] [data-id="details.Media Archives"]');
    assert.equal(spoken(lens), 'Inspect Media Archives');
    const pick = id('select.' + media);
    assert.ok(spoken(pick).includes(speech));
    await tap(lens);
    assert.ok(spoken(header()).includes(speech));
    await tap(get('[aria-label="Select card"]'));
    assert.ok(spoken(pick).includes(speech));
    assert.match(spoken(pick), /Undo/);
    assert.match(text(), /Pay 5 M€/);
    assert.equal(text().split(detail).length - 1, count ? 0 : 1);
    assert.doesNotMatch(text(), /Gain [013]|If played now/);
    await tap('payment.details');
    assert.ok(spoken(header()).includes(speech));
    assert.equal(text(get('aside')).split(detail).length, 2);
    assert.doesNotMatch(text(get('aside')), /Select card|Undo selection|If played now/);
  });
}

for (const stale of [{delayed: true}, {confirmMove() {}}]) {
  test('open hand reader clears advice during ' + Object.keys(stale)[0] + ' and recovers in place', async t => {
    const {view} = offer(3);
    const {get, id, tap, render, text} = await draw(t, play(view));
    await tap('tab.2');
    await tap('details.' + media);
    const reader = get('aside');
    assert.match(text(reader), /3 events played Gain 3 M€ now/);
    assert.ok(spoken(get('aside [data-role="header"]')).includes(three));
    await render(play(view, stale));
    assert.ok(get('aside') === reader);
    assert.doesNotMatch(text(reader) + spoken(id('details.' + media)), /Play price|Reduced from|after payment/);
    assert.doesNotMatch(reader.outerHTML + spoken(id('details.' + media)), /Playable|gain 3|Gain 3|events have|3 events played|If played now/);
    const next = offer(1);
    await render(play(next.view));
    assert.ok(get('aside') === reader);
    assert.match(text(reader), /1 event played Gain 1 M€ now/);
    assert.ok(spoken(get('aside [data-role="header"]')).includes(one));
    assert.ok(spoken(id('details.' + media)).includes(one));
    delete next.held.playCheck;
    await render(play(structuredClone(next.view)));
    assert.doesNotMatch(reader.outerHTML, /Playable|You gain|event has|1 event played|Gain 1 M€ now|If played now/);
    await render(play({...next.view, cardsInHand: []}));
    assert.ok(!get('aside'));
  });
}

test('payment survives fresh evidence, loses stale advice, and closes on changed terms', async t => {
  const {view} = offer(0);
  const {get, tap, render, text} = await draw(t, play(view));
  await tap('option.0');
  await tap('select.' + media);
  await tap('payment.details');
  const reader = get('aside');
  assert.ok(text(reader).includes(zero));
  await render(play(view, {delayed: true}));
  assert.doesNotMatch(text(), /pays 0|Warning/);
  const next = offer(3);
  await render(play(next.view));
  assert.ok(get('aside') === reader);
  assert.match(text(reader), /3 events played Gain 3 M€ now/);
  assert.ok(spoken(get('aside [data-role="header"]')).includes(three));
  assert.match(text(), /Pay 5 M€/);
  await render(play(next.view, {confirmMove() {}}));
  assert.match(text(), /Move unconfirmed/);
  assert.doesNotMatch(text(), /You gain|3 events played|Gain 3/);
  await render(play(next.view));
  assert.match(text(), /Pay 5 M€/);
  await tap('payment.details');
  next.choice.calculatedCost = 6;
  await render(play(next.view));
  assert.ok(!get('aside'));
  assert.doesNotMatch(text(), /Pay 5 M€/);
});

test('a different decision closes the actionable picker reader', async t => {
  const {view} = offer(1);
  const {get, tap, render} = await draw(t, play(view));
  await tap('option.0');
  await tap('details.' + media);
  assert.ok(get('[aria-label="Select card"]'));
  await render(play({...view, requestId: 'second'}));
  assert.ok(!get('aside'));
});

test('a rival event during a waiting read never becomes a prospective return', async t => {
  const waiting = (count: number) => {
    const {view} = offer(count);
    delete view.waitingFor;
    delete view.requestId;
    view.thisPlayer.isActive = false;
    view.players[1].isActive = true;
    if (count) view.players[1].tableau = [{name: 'Flooding'}];
    return play(view);
  };
  const {get, tap, render} = await draw(t, waiting(0));
  await tap('tab.2');
  await tap('details.' + media);
  const reader = get('aside');
  await render(waiting(1));
  assert.ok(get('aside') === reader);
  assert.doesNotMatch(reader.outerHTML, /Playable|You gain|event has|If played now|Flooding|pays 0/);
});

test('selection is independent of the 44 point lens, including at the limit', async t => {
  const {view} = offer(3);
  const changes: string[][] = [];
  const prompt = {type: 'card', title: 'Choose cards', buttonLabel: 'Keep', max: 2,
    cards: [...view.cardsInHand, {name: 'Fish'}, {name: 'Mine'}]};
  const form = (cards: string[]) => h(PlayForm, {view, prompt, draft: {cards}, onChange: edit => changes.push(edit.cards!)});
  const {get, tap, id, render, text} = await draw(t, form([]));
  const lens = id('details.' + media);
  const pick = id('select.' + media);
  const {width, height} = native(lens).style;
  assert.deepEqual([width, height], [44, 44]);
  const before = native(id('card.picker')).style.height;
  assert.ok(before > 0);
  assert.equal(spoken(lens), 'Inspect Media Archives');
  assert.doesNotMatch(spoken(pick), /You gain|Playable|events have/);
  await tap(pick);
  assert.deepEqual(changes, [[media]]);
  await render(form([media, 'Fish']));
  assert.equal(id('details.' + media), lens);
  assert.equal(native(id('card.picker')).style.height, before);
  assert.equal(text(id('card.picker')), 'Selected');
  await tap('details.Mine');
  assert.equal(get('[aria-label="Select card"]'), null);
  await tap(get('[aria-label="Done"]'));
  await tap(lens);
  await tap(get('[aria-label="Undo selection"]'));
  assert.deepEqual(changes, [[media], ['Fish']]);
});

test('a blocked project names each cause, separating usable credits and required tags', async t => {
  const name = 'Beam From A Thorium Asteroid';
  const {view} = offer(0, {name, calculatedCost: 32, facts: {}, savings: [],
    playCheck: {playable: false, shortfall: 26, requirements: [
      {kind: 'jovian tag', current: 0, target: 1, satisfied: false, max: false},
    ]}});
  const {get, id, tap, text} = await draw(t, play(view));
  await tap('tab.2');
  assert.match(spoken(id('details.' + name)), /0 of 1 Jovian tag.*26 more megacredits needed/);
  await tap('details.' + name);
  assert.match(text(get('aside')), /Play price32 M€.*Available 6 M€.*Still needed 26 M€/);
  assert.equal(text(id('reader.summary')).split('32').length, 2);
  assert.ok(get('aside [data-art="tag-jovian"]'));
  assert.doesNotMatch(text(get('aside')), /short|Ready|Select card/);
});

test('only the reader itemizes the printed cost, reduction and refund', async t => {
  const card = {name: 'AI Central', calculatedCost: 18,
    savings: [{name: 'Earth Catapult', amount: 2}, {name: 'Research Outpost', amount: 1}],
    rebates: [{name: 'CrediCor', amount: 4}]};
  const {get, tap, text} = await draw(t, h(CardRow, {card}));
  assert.doesNotMatch(text(), /less|after payment/);
  await tap('details.AI Central');
  assert.match(text(get('aside')), /Printed 21Earth Catapult −2Research Outpost −1.*Play price18 M€.*CrediCor after payment\+4 M€/);
});

test('a read-only printed event has its event tag, full rules and no payment claim', async t => {
  const {main, text} = await draw(t, h(CardDetails, {card: {name: 'Flooding'}, onClose() {}}));
  assert.equal(main.querySelectorAll('[data-art="tag-event"]').length, 1);
  assert.match(text(), /Place an ocean tile/);
  assert.doesNotMatch(text(), /Play price|paid|Select card|Warning/);
});

test('a verified forced loss replaces the duplicate engine warnings without removing independent safeguards', async t => {
  const name = 'Fish';
  const {view, choice} = offer(0, {name, calculatedCost: 9, savings: [],
    facts: {targets: {count: 1, unit: 'plants', onlySelf: true, eligible: 1}}});
  view.thisPlayer.megacredits = 10;
  choice.warnings = ['selfTarget', 'decreaseOwnProduction', 'deckTooSmall'];
  choice.commitWarning = 'Confirm before drawing';
  const {tap, text, id, get} = await draw(t, play(view));
  await tap('option.0');
  assert.equal(text(id('card.hint')), 'You −1');
  assert.ok(get('[data-id="card.hint"] [data-art="production box"]'));
  await tap('select.Fish');
  assert.match(text(), /Only you can lose plant production.*Yours drops by 1 step/);
  assert.doesNotMatch(text(), /target yourself|Only your production/);
  assert.match(text(), /too few cards/);
  assert.match(text(), /Confirm before drawing/);
  await tap('payment.details');
  assert.equal(text(get('aside')).split('Only you can lose').length, 2);
  assert.ok(get('aside [data-id="card.triangle"]'));
});

test('a partial cap with no code shows the ocean count and drops stale numbers on refresh', async t => {
  const {view, choice} = offer(0, {name: 'Ice Asteroid', calculatedCost: 23, savings: [],
    facts: {}, increases: [{track: 'oceans', requested: 2, guaranteed: 1}]});
  view.game.oceans = 8;
  const track = (steps: number[]) => ({steps, bonuses: []});
  view.game.globalTracks = {oceans: track([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]),
    temperature: track(Array.from({length: 20}, (_, i) => -30 + 2 * i)),
    oxygen: track(Array.from({length: 15}, (_, i) => i))};
  const {tap, text, id, get, render} = await draw(t, play(view));
  await tap('tab.2');
  assert.equal(text(id('card.hint')), '1 of 2');
  assert.ok(get('[data-id="card.hint"] [data-art="oceans"]'));
  delete choice.increases;
  await render(play(structuredClone(view)));
  assert.equal(id('card.hint'), null);
});

test('no positive Greenhouses line or unchecked Media Archives return', async t => {
  const {view} = offer(1, {name: 'Greenhouses', calculatedCost: 6, savings: [], facts: {
    result: {basis: 'cities in play', amount: 1, count: 1, when: 'play', production: false, unit: 'plants'},
  }});
  const {tap, text, id, render} = await draw(t, play(view));
  await tap('tab.2');
  assert.equal(id('card.hint'), null);
  assert.doesNotMatch(text(), /If played now|Ready/);
  const old = offer(3);
  delete old.held.playCheck;
  delete old.choice.facts;
  await render(play(old.view));
  await tap('tab.2');
  assert.equal(id('card.hint'), null);
  assert.doesNotMatch(spoken(id('details.' + media)), /You gain|Playable|If played now/);
});

test('measure whole groups and the remainder and keep hidden reasons spoken', async t => {
  const {view} = offer(0, {name: 'Fish', calculatedCost: 9, savings: [],
    facts: {targets: {unit: 'plants', count: 1, eligible: 0, onlySelf: false}},
    playCheck: {playable: false, shortfall: 3, requirements: [
      {kind: 'temperature', current: -30, max: false, target: 2, satisfied: false},
    ]}});
  screen.width = 440;
  const {tap, id, text, main} = await draw(t, play(view));
  await tap('tab.2');
  const widths = [32, 48, 40, 16, 16];
  const groups = main.querySelectorAll('[data-id="card.measure"]');
  assert.equal(groups.length, widths.length);
  await act(() => groups.forEach((item, i) => measure(item, widths[i], 16)));
  assert.match(text(id('card.hint')), /^−30°(No target\+1|\+2)$/);
  assert.match(spoken(id('details.Fish')), /No player.*3 more megacredits/);
  await act(() => measure(groups[0], 140, 16));
  assert.equal(text(id('card.hint')), 'Blocked');
});

test('opening deficits use reported counts without preventing selection or claiming a play', async t => {
  const {view, picker} = offer(0, {name: 'AI Central', savings: [], facts: {opening: true,
    requirements: [{kind: 'science tag', current: 1, max: false, satisfied: false, target: 3}],
    losses: [{unit: 'energy', current: 0, count: 1, met: false}]}});
  picker.type = 'card';
  picker.title = 'Pick projects';
  view.waitingFor = {type: 'initialCards', options: [picker], title: 'Opening', buttonLabel: 'Keep'};
  const changes: string[][] = [];
  const {tap, id} = await draw(t, h(PlayForm, {view, prompt: picker, draft: {}, opening: true,
    onChange: edit => changes.push(edit.cards!)}));
  assert.ok(id('card.hint'));
  assert.doesNotMatch(spoken(id('select.AI Central')), /Playable|Blocked/);
  await tap('select.AI Central');
  assert.deepEqual(changes, [['AI Central']]);
});

test('large rules keep a compact warning pinned and let an oversized summary scroll', async t => {
  screen.fontScale = 1.4;
  const {view} = offer(0);
  const {tap, id, get, text} = await draw(t, play(view));
  await tap('tab.2');
  await tap('details.' + media);
  const size = (summary: number) => act(() => {
    measure(id('reader.face'), 220, 550);
    measure(id('reader.summary'), 340, summary);
  });
  await size(125);
  assert.match(text(get('aside')), /Scroll for full rules/);
  assert.ok(!id('reader.scroll').contains(id('reader.summary')));
  await size(520);
  assert.ok(id('reader.scroll').contains(id('reader.summary')));
  assert.match(text(get('aside')), /Scroll.*warning/);
  assert.ok(!id('reader.scroll').contains(get('aside [aria-label="Done"]')));
  assert.match(spoken(get('aside [data-role="header"]')), /Warning.*zero megacredits/);
});

test('a historical result is read as recorded and a played card compares no price', async t => {
  const card: Card = {name: media, comparison: 5, facts: {owner: 'Luna',
    result: {when: 'played', unit: 'megacredits', amount: 3, count: 3, basis: 'events played'}}};
  const {text} = await draw(t, h(CardDetails, {card, played: true, onClose() {}}));
  assert.match(text(), /On play.*3 M€/);
  assert.doesNotMatch(text(), /Playable|paid|Play price|Current comparison|5 M€|You gain/);
});

test('a played card says what it holds once', async t => {
  const card: Card = {name: 'Pets', resources: 5, facts: {owner: 'You',
    result: {when: 'points', unit: 'VP', amount: 2, count: 5, basis: 'resources here'}}};
  const {text} = await draw(t, h(CardDetails, {card, played: true, onClose() {}}));
  assert.match(text(), /Now · 2 VP◆ 5 animals/);
  assert.doesNotMatch(text(), /resources here/);
});

test('only project evidence can change without changing the decision', () => {
  const {view, picker, choice} = offer(1);
  const key = decisionKey(view);
  choice.facts = offer(3).choice.facts;
  assert.equal(decisionKey(view), key);
  choice.isDisabled = true;
  assert.notEqual(decisionKey(view), key);
  picker.type = 'card';
  picker.title = 'Choose a card to copy';
  const copy = decisionKey(view);
  delete choice.facts;
  assert.notEqual(decisionKey(view), copy);
});

test('a lost board detail stays closed if the card reappears', async t => {
  const {Tableau} = await import('../src/Tableau.tsx');
  const {cardInfo} = await import('../src/cards.ts');
  const {view} = offer(1);
  const board = (name: string) => {
    const card = {name};
    return h(Tableau, {player: {...view.thisPlayer, tableau: [card]}, grouped: false, cards: [{card, info: cardInfo(name)}]});
  };
  const {tap, get, render} = await draw(t, board('Mine'));
  await tap('details.Mine');
  assert.ok(get('aside'));
  await render(board('Fish'));
  assert.ok(!get('aside'));
  await render(board('Mine'));
  assert.ok(!get('aside'));
});

test('refresh replaces the held card in a waiting reader even if a second project appears', async t => {
  const {view} = offer(1);
  delete view.waitingFor;
  delete view.requestId;
  const {tap, get, render, text} = await draw(t, play(view));
  await tap('tab.2');
  await tap('details.' + media);
  const next = structuredClone(view);
  next.cardsInHand.unshift({name: 'Mine'});
  next.cardsInHand[1].calculatedCost = 8;
  await render(play(next));
  assert.ok(get('aside'));
  assert.match(text(get('aside')), /Play price8 M€/);
  assert.doesNotMatch(text(get('aside')), /Teractor|event has/);
});

test('the reader and label clear old production and payment advice during a delay', async t => {
  const {view} = offer(0, {name: 'Nuclear Power', calculatedCost: 10, savings: [],
    facts: {losses: [{unit: 'megacredits', count: 2, current: -4, met: false}]},
    playCheck: {playable: false, shortfall: 7, requirements: []}});
  view.thisPlayer.megacredits = 3;
  const {tap, get, id, render, text} = await draw(t, play(view));
  await tap('tab.2');
  await tap('details.Nuclear Power');
  const reader = get('aside');
  assert.match(spoken(get('aside [data-role="header"]')), /production minus four.*7 more megacredits/);
  assert.match(text(reader), /−4.*Still needed 7 M€/);
  await render(play(view, {delayed: true}));
  assert.doesNotMatch(text(reader) + spoken(id('details.Nuclear Power')), /Have -4|minus four|Still needed 7|−4|Blocked/);
});

test('a current project and the opening purchase are priced separately', async t => {
  const {view, picker} = offer(1, {facts: {opening: true}, calculatedCost: 8, savings: []});
  picker.type = 'card';
  picker.title = 'Pick cards';
  view.thisPlayer.cardCost = 3;
  view.waitingFor = {type: 'initialCards', title: 'Opening', buttonLabel: 'Keep', options: [
    {type: 'card', cards: [{name:'CrediCor'}], title: 'Corporation', buttonLabel: 'Choose'}, picker,
  ]};
  const {tap, get, text} = await draw(t, play(view));
  await tap('details.' + media);
  assert.match(text(get('aside')), /Opening purchase · 3 M€/);
  assert.doesNotMatch(text(get('aside')), /Play price|You gain/);
});

test('a zero selection limit keeps the lens without offering a pick', async t => {
  const {view, picker} = offer(1);
  picker.type = 'card';
  picker.max = 0;
  const {tap, id, get, text} = await draw(t, h(PlayForm, {view, prompt: picker, draft: {},
    onChange: () => assert.fail('zero limit changed the draft')}));
  assert.equal(spoken(id('details.' + media)), 'Inspect Media Archives');
  await tap('select.' + media);
  assert.ok(get('aside'));
  assert.doesNotMatch(text(get('aside')), /Undo a selection|Select card/);
});

test('a narrow selected warning keeps the lens and line still with a readable border and label', async t => {
  const {CardHintLine} = await import('../src/CardHintLine.tsx');
  const {projectAdvice} = await import('../src/cardAdvice.ts');
  const {view, choice} = offer(0);
  const advice = projectAdvice(view, choice, true);
  const row = (selected: boolean) => h(CardRow, {card: choice, advice, selected, width: 110, onPress() {}});
  const {render, id, text} = await draw(t, row(false));
  const height = native(id('card.picker')).style.height;
  const lens = id('details.' + media);
  assert.equal(text(id('card.hint')), '+0');
  assert.ok(id('card.triangle'));
  await render(row(true));
  assert.equal(native(id('card.picker')).style.height, height);
  assert.ok(id('details.' + media) === lens);
  assert.equal(text(id('card.picker')), 'Selected');
  assert.equal(text(id('card.result')), '+0');
  assert.ok(id('card.triangle'));
  await render(h(CardHintLine, {width: 110, selected: true, picker: true}));
  assert.ok(native(id('card.picker').firstElementChild!).style.width >= 60);
});

test('the reader gives amounts a separate aligned column and leads visually with the current price', async t => {
  const card = {name: 'AI Central', calculatedCost: 18,
    savings: [{name: 'Earth Catapult', amount: 2}, {name: 'Research Outpost', amount: 1}],
    rebates: [{name: 'CrediCor', amount: 4}]};
  const {id} = await draw(t, h(CardDetails, {card, onClose() {}}));
  assert.equal(native(id('reader.prices').parentElement!).style.flexDirection, 'column-reverse');
  assert.equal(native(id('reader.prices').lastElementChild!).style.marginLeft, 'auto');
  const refund = id('reader.rebates').firstElementChild!;
  assert.equal(native(refund).style.justifyContent, 'space-between');
  assert.match(refund.lastElementChild!.textContent!, /4 M€/);
});

test('search gives the keyboard the space normally occupied by the floating tabs', async t => {
  const {Keyboard} = await import('react-native');
  const prior = Keyboard.addListener;
  t.after(() => {Keyboard.addListener = prior;});
  const listeners = new Map<string, () => void>();
  Object.assign(Keyboard, {addListener(event: string, fn: () => void) {
    listeners.set(event, fn);
    return {remove() {listeners.delete(event);}};
  }});
  const {id, tap} = await draw(t, play(offer(3).view));
  await tap('tab.2');
  await act(() => listeners.get('keyboardWillShow')?.());
  assert.equal(native(id('game.tabs')).style.opacity, 0);
  await act(() => listeners.get('keyboardWillHide')?.());
  assert.notEqual(native(id('game.tabs')).style.opacity, 0);
});

test('the reader separates missing tag counts from available and needed credits', async t => {
  const {view} = offer(0, {name: 'Beam From A Thorium Asteroid', calculatedCost: 32, facts: {}, savings: [],
    playCheck: {playable: false, shortfall: 26, requirements: [
      {kind: 'jovian tag', current: 0, target: 1, satisfied: false, max: false},
    ]}});
  const {id, tap} = await draw(t, play(view));
  await tap('tab.2');
  await tap('details.Beam From A Thorium Asteroid');
  assert.match(id('reader.needed').textContent!, /1 tag/);
  assert.match(id('reader.funds').lastElementChild!.textContent!, /Still needed 26 M€/);
});

test('wrapped Still needed reasons share their leading edge', async t => {
  const {view} = offer(0, {name: 'Fish', calculatedCost: 9, savings: [],
    facts: {targets: {unit: 'plants', count: 1, eligible: 0, onlySelf: false}},
    playCheck: {playable: false, requirements: [
      {kind: 'temperature', current: -30, max: false, target: 2, satisfied: false},
    ]}});
  const {tap, id} = await draw(t, play(view));
  await tap('tab.2');
  await tap('details.Fish');
  const reasons = id('reader.needed').lastElementChild!;
  assert.equal(reasons.children.length, 2);
  assert.equal(native(reasons).style.justifyContent, 'flex-start');
  assert.equal(native(reasons).style.flexWrap, 'wrap');
});

test('conflicting payouts never appear in the card, inspection sheet or payment reader', async t => {
  const {view, choice} = offer(3);
  choice.facts = offer(1).choice.facts;
  const {tap, id, get, text} = await draw(t, play(view));
  await tap('tab.2');
  assert.ok(!id('card.result'));
  await tap('details.Media Archives');
  const check = () => {
    assert.match(text(get('aside')), /Play price5 M€/);
    assert.match(text(id('reader.face')), /Gain 1 M€ for each event/);
    assert.doesNotMatch(text(id('reader.summary')), /Current value|You gain|Gain [13]|[13] events? played/);
    assert.doesNotMatch(spoken(get('aside [data-role="header"]')), /Current value|You gain|Gain [13] M€ now|[13] events? played/);
  };
  check();
  await tap(get('[aria-label="Close details"]'));
  await tap('tab.0');
  await tap('option.0');
  assert.ok(!id('card.result'));
  await tap('select.Media Archives');
  await tap('payment.details');
  check();
});

test('unsupported result units, timing and malformed values never reach a stamp or reader', async t => {
  const {id, text, render, tap, get} = await draw(t, null);
  for (const invalid of [{unit: 'unknown'}, {when: 'unknown'}, {amount: 1.2}, {when: 'points'}, {count: -1},
    {when: 'copy', limit: 'yes'}, {basis: 123, count: 1}]) {
    const result = {when: 'play', amount: 37, unit: 'megacredits', ...invalid};
    const card = {name: 'Toll Station', facts: {result}} as Card;
    await render(h(CardRow, {card}));
    assert.ok(!id('card.result'));
    await tap('details.Toll Station');
    assert.doesNotMatch(text(get('aside')) + spoken(get('aside [data-role="header"]')), /37/);
    await tap(get('[aria-label="Close details"]'));
  }
});
