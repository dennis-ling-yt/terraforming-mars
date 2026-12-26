import assert from 'node:assert/strict';
import {test} from 'node:test';
import {act, createElement as h} from 'react';
import {draw, measure, native, screen} from './draw.ts';
import type {Card, PlayerView, Prompt} from '../src/game.ts';
import {emptyPayment} from '../src/game.ts';
import {projectAdvice} from '../src/cardAdvice.ts';
import {c} from '../src/design.ts';

const {CardDetails} = await import('../src/CardRow.tsx');
const {default: PlaySession} = await import('../src/PlaySession.tsx');
const spoken = (element: Element) => element.getAttribute('aria-label')!;
const science = {kind: 'science tag', current: 1, target: 3, satisfied: false, max: false};
const energy = {unit: 'energy', current: 0, count: 1, met: false} as const;
const central: Card = {
  name: 'AI Central', calculatedCost: 18,
  savings: [{name: 'Earth Catapult', amount: 2}, {name: 'Research Outpost', amount: 1}],
  rebates: [{name: 'CrediCor', amount: 4}],
  facts: {requirements: [science], losses: [energy]},
  playCheck: {playable: false, requirements: [science]},
};

function offer(card: Card, standard = false) {
  const player = {color: 'blue', name: 'Sol', isActive: true, tableau: [], tags: {}, megacredits: 25};
  const choice = {...card, isDisabled: card.playCheck?.playable === false};
  const prompt: Prompt = {type: 'projectCard', title: standard ? 'Standard projects' : 'Play project card',
    buttonLabel: 'Play', cards: [choice]};
  return {
    requestId: 'turn', color: player.color, thisPlayer: player, players: [player, {color: 'red', name: 'Luna', tableau: [], tags: {}}],
    cardsInHand: standard ? [] : [card], draftedCards: [], dealtProjectCards: [], preludeCardsInHand: [],
    game: {phase: 'action', generation: 6, gameOptions: {boardName: 'Tharsis', expansions: {}},
      oceans: 8, temperature: 6, oxygenLevel: 13, spaces: [], passedPlayers: []},
    waitingFor: {type: 'or', title: 'Take your next action', buttonLabel: 'Choose', options: [prompt]},
  } as unknown as PlayerView;
}

function play(view: PlayerView, moves: unknown[] = [], onPreview: React.ComponentProps<typeof PlaySession>['onPreview'] = () => assert.fail()) {
  return h(PlaySession, {view, service: 'local', account: 'sol', table: 'mars', title: 'Test', busy: false,
    save() {}, onBack() {}, onRematch() {}, async onRefresh() {}, onPreview,
    onPreviewFailure: () => assert.fail(), onSubmit: move => moves.push(move)});
}

for (const [width, height, fontScale] of [[375, 667, 1], [440, 956, 1], [375, 667, 1.8], [440, 956, 1.8]]) {
  test('AI Central separates price, refund and deficits at ' + width + ' scale ' + fontScale, async t => {
    Object.assign(screen, {width, height, fontScale});
    const moves: unknown[] = [];
    const {get, id, text, tap} = await draw(t, play(offer(central), moves));
    await tap('tab.2');
    await tap('details.AI Central');
    const face = id('reader.face');
    assert.match(text(face), /^21.*Draw 2 cards.*Requires 3 science tags.*energy production/);
    assert.ok(face.querySelector('[data-art="tag-building"]'));
    assert.doesNotMatch(text(id('reader.summary')), /Draw 2 cards|Requires|less|Ready/);
    const header = spoken(get('aside [data-role="header"]'));
    assert.match(header, /Play price 18 megacredits.*21 megacredits.*1 of 3 science tags.*energy production 0/);
    const needed = id('reader.needed');
    assert.ok(native(needed).style.borderTopWidth);
    assert.equal(text(needed), 'Still needed2 tags1 production');
    assert.ok(needed.querySelector('[data-art="tag-science"]'));
    assert.ok(needed.querySelector('[data-art="energy"]'));
    assert.equal(get('aside [aria-label="Select card"]'), null);
    const prices = id('reader.prices');
    assert.equal(native(prices).style.flexDirection, 'row');
    assert.equal(native(prices).style.flexWrap, 'wrap');
    assert.equal(text(prices), 'Printed 21 M€Earth Catapult −2Research Outpost −1');
    assert.match(text(id('reader.summary')), /Play price18 M€/);
    const terms = prices.lastElementChild!;
    assert.equal(native(terms).style.flexWrap, 'wrap');
    assert.match(spoken(terms.firstElementChild!), /Earth Catapult.*2 megacredits/);
    assert.match(spoken(terms.lastElementChild!), /Research Outpost.*1 megacredit$/);
    const refund = id('reader.rebates').firstElementChild!;
    assert.ok(refund.firstElementChild!.querySelector('[data-icon="return-down-back"]'));
    assert.equal(refund.firstElementChild!.textContent, 'CrediCor after payment');
    assert.equal(refund.lastElementChild!.textContent, '+4 M€');
    assert.equal(native(refund.lastElementChild!).style.color, c.gold);
    assert.match(spoken(refund), /CrediCor.*4 megacredits after payment/);
    if (fontScale > 1) {
      await act(() => {
        measure(face, native(face).style.width, 600);
        measure(id('reader.summary'), width - 32, 560);
      });
      assert.ok(id('reader.scroll').contains(id('reader.summary')));
      assert.ok(!id('reader.scroll').contains(get('aside [aria-label="Done"]')));
      assert.match(text(get('aside')), /Scroll for details/);
      const scroll = native(id('reader.scroll'));
      assert.ok(scroll.style.marginRight < 0);
      assert.equal(Reflect.get(scroll, 'contentContainerStyle').paddingRight, -scroll.style.marginRight);
    }
    await tap(get('aside [aria-label="Done"]'));
    assert.deepEqual(moves, []);
  });
}

test('known zeroes give exact counts and a separate cash gap, missing facts stay unknown', async t => {
  const requirements = [{...science, current: 0}];
  const card = {...central, facts: {requirements, losses: [energy]}, playCheck: {playable: false, requirements, shortfall: 18}};
  const view = offer(card);
  view.thisPlayer.megacredits = 0;
  const {get, id, render, text} = await draw(t, h(CardDetails, {card, advice: projectAdvice(view, card, true), onClose() {}}));
  assert.equal(text(id('reader.needed')), 'Still needed3 tags1 production');
  assert.match(text(id('reader.funds')), /available 0 M€.*still needed 18 M€/);
  assert.match(spoken(get('[data-role="header"]')), /0 of 3 science tags.*energy production 0.*18 more megacredits/);
  const partial = {name: central.name, rebates: central.rebates, facts: {
    requirements: [{kind: 'science tag', target: 3}], losses: [{unit: 'energy', count: 1}],
  }} as Card;
  await render(h(CardDetails, {card: partial, onClose() {}}));
  assert.match(text(id('reader.face')), /Requires 3 science tags/);
  assert.doesNotMatch(text(id('reader.summary')) + spoken(get('[data-role="header"]')),
    /undefined|NaN|Not met|0 of 3|Have 0|after payment|Play price|Blocked/);
});

test('partial prices and outcomes keep only known amounts and sources', async t => {
  const card = {name: 'Fish', calculatedCost: 7, savings: [{name: 'Earth Catapult'}, {name: 'Research Outpost', amount: 1}],
    rebates: [{name: 'CrediCor'}], facts: {targets: {unit: 'plants', count: 1}, result: {when: 'points', unit: 'VP'}}} as Card;
  const {id, text, render, get} = await draw(t, h(CardDetails, {card, onClose() {}}));
  assert.doesNotMatch(text(id('reader.summary')) + spoken(get('[data-role="header"]')),
    /undefined|NaN|No player|Earth Catapult|CrediCor/);
  assert.match(text(id('reader.prices')), /Research Outpost −1/);
  await render(h(CardDetails, {card: {...central, calculatedCost: NaN}, onClose() {}}));
  assert.doesNotMatch(text(id('reader.summary')) + spoken(get('[data-role="header"]')), /NaN|Play price|after payment/);
});

test('negative production and usable funds are independent of the printed cost', async t => {
  const card: Card = {name: 'Nuclear Power', calculatedCost: 10,
    facts: {losses: [{unit: 'megacredits', count: 2, current: -4, met: false}]},
    playCheck: {playable: false, requirements: [], shortfall: 7}};
  const view = offer(card);
  view.thisPlayer.megacredits = 3;
  const {id, get, text} = await draw(t, h(CardDetails, {card, advice: projectAdvice(view, card, true), onClose() {}}));
  assert.match(text(id('reader.needed')), /production −4.*−3 needed/);
  assert.match(text(id('reader.funds')), /available 3 M€.*still needed 7 M€/);
  assert.match(spoken(get('[data-role="header"]')), /production minus four.*7 more megacredits/);
});

for (const count of [0, 1, 3]) {
  test('Media Archives separates its gross payout from Teractor through payment at ' + count + ' events', async t => {
    const view = offer({name: 'Media Archives', calculatedCost: 5, savings: [{name: 'Teractor', amount: 3}],
      playCheck: {playable: true, requirements: []}, facts: {result: {
        unit: 'megacredits', production: false, when: 'play', count, amount: count, basis: 'events played',
      }}});
    const moves: unknown[] = [];
    const {get, id, tap, text, render} = await draw(t, play(view, moves));
    await tap('tab.2');
    assert.equal(text(id('card.hint')), 'Gain ' + count);
    await tap('details.Media Archives');
    function check() {
      assert.equal(text(id('reader.prices')), 'Printed 8 M€Teractor −3');
      assert.match(text(id('reader.summary')), /Play price5 M€/);
      assert.equal(!!get('aside [data-icon="warning"]'), count === 0);
      assert.ok(text(get('aside')).includes(count ? 'You gain ' + count + ' megacredit' : 'This card pays 0 M€'));
      assert.match(spoken(get('aside [data-role="header"]')), count ? /Playable.*You gain/ : /Warning.*zero megacredits/);
    }
    check();
    await tap(get('aside [aria-label="Close details"]'));
    await tap('tab.0');
    await tap('option.0');
    await tap('details.Media Archives');
    check();
    await tap(get('aside [aria-label="Select card"]'));
    assert.match(text(), /Pay 5 M€/);
    assert.equal(spoken(id('payment.details')), 'Media Archives · Pay 5 M€');
    await tap('payment.details');
    check();
    assert.doesNotMatch(text(get('aside')), /Select card|Undo/);
    const next = structuredClone(view);
    delete next.cardsInHand[0].facts;
    await render(play(next, moves));
    assert.ok(get('aside'));
    assert.doesNotMatch(text(get('aside')), /This card pays|You gain/);
    assert.deepEqual(moves, []);
  });
}

function setTracks(view: PlayerView) {
  const track = (steps: number[]) => ({steps, bonuses: []});
  view.game.globalTracks = {oceans: track(Array.from({length: 10}, (_, i) => i)),
    temperature: track(Array.from({length: 20}, (_, i) => -30 + 2 * i)), oxygen: track(Array.from({length: 15}, (_, i) => i))};
}

let touch = Date.now();
for (const name of ['Media Archives', 'Giant Ice Asteroid']) {
  test('staged review keeps verified consequences for ' + name + ' until a refresh', async t => {
    const media = name === 'Media Archives';
    const card: Card = {name, calculatedCost: media ? 8 : 36, playCheck: {playable: true, requirements: []}};
    if (media) card.facts = {result: {unit: 'megacredits', production: false, when: 'play',
      count: 3, amount: 3, basis: 'events played'}};
    else card.increases = [{track: 'oceans', requested: 2, guaranteed: 1}, {track: 'temperature', requested: 2, guaranteed: 1}];
    const view = offer(card);
    Object.assign(view.waitingFor!.options![0].cards![0], {stage: true, warnings: ['deckTooSmall']});
    view.thisPlayer.megacredits = 48;
    setTracks(view);
    const moves: unknown[] = [];
    const {get, id, tap, text, render} = await draw(t, play(view, moves, async () => ({})));
    await tap('option.0');
    await tap('select.' + name);
    await act(async () => {
      touch = Math.max(touch, Date.now()) + 500;
      Reflect.get(native(id('turn.submit')), 'onPress')({nativeEvent: {timestamp: touch}});
    });
    assert.ok(id('stage.confirm'));
    await tap(get('[data-id="stage.screen"] [data-id="details.' + name + '"]'));
    const detail = media ? /You gain 3 megacredits/ : /Place 1 ocean and raise temperature 1 step/;
    assert.match(text(get('aside')), detail);
    assert.match(text(get('aside')), /too few cards/);
    assert.ok(get('aside [aria-label="Done"]') && !id('card.start'));
    delete card.increases;
    delete card.facts;
    await render(play(structuredClone(view), moves));
    assert.doesNotMatch(text(get('aside')), detail);
    assert.deepEqual(moves, []);
  });
}

test('the amber warning explains both limited effects only while verified', async t => {
  const card: Card = {name: 'Giant Ice Asteroid', calculatedCost: 36, playCheck: {playable: true, requirements: []},
    increases: [{track: 'oceans', requested: 2, guaranteed: 1}, {track: 'temperature', requested: 2, guaranteed: 1}]};
  const view = offer(card);
  view.thisPlayer.megacredits = 48;
  setTracks(view);
  const {id, get, render, tap, text} = await draw(t, play(view));
  await tap('tab.2');
  await tap('details.Giant Ice Asteroid');
  assert.equal(id('reader.face').querySelectorAll('[data-art="tag-event"]').length, 1);
  assert.ok(id('reader.summary').querySelector('[data-icon="warning"]'));
  assert.match(text(id('reader.summary')), /Place 1 ocean and raise temperature 1 step.*Plant removal stays optional/);
  assert.ok(get('aside [aria-label="Play card"]'));
  delete card.increases;
  await render(play(structuredClone(view)));
  assert.ok(!id('reader.summary').querySelector('[data-icon="warning"]'));
  assert.doesNotMatch(text(id('reader.summary')), /Place 1 ocean/);
});

test('the Standard project reader keeps Power Plant distinct and refunds only after the full payment', async t => {
  const card = {name: 'Power Plant:SP', calculatedCost: 8, standardProjectCanPayWith: {},
    savings: [{name: 'ThorGate', amount: 3}], rebates: [{name: 'Standard Technology', amount: 3}]};
  const view = offer(card, true);
  const moves: unknown[] = [];
  const {get, tap, id, text, render} = await draw(t, play(view, moves));
  await tap('option.0');
  await tap('select.Power Plant:SP');
  assert.equal(spoken(id('payment.details')), 'Power Plant · Pay 8 M€');
  await tap('payment.details');
  assert.match(text(id('reader.face')), /^11.*Increase energy production one step/);
  assert.match(text(id('reader.summary')), /ThorGate −3.*Play price8 M€/);
  assert.equal(text(id('reader.rebates')), 'Standard Technology after payment+3 M€');
  assert.ok(!get('aside [aria-label="Select card"]'));
  await tap(get('aside [aria-label="Done"]'));
  assert.deepEqual(moves, []);
  const submit = native(id('turn.submit')) as unknown as {onPress: (event: {nativeEvent: {timestamp: number}}) => void};
  const timestamp = Date.now() + 500;
  await act(() => {
    submit.onPress({nativeEvent: {timestamp}});
    submit.onPress({nativeEvent: {timestamp: timestamp + 20}});
  });
  assert.deepEqual(moves, [{type: 'or', index: 0, response: {type: 'projectCard', card: card.name,
    payment: {...emptyPayment(), megacredits: 8}}}]);
  await render(h(CardDetails, {card: {name: 'Power Plant'}, onClose() {}}));
  assert.match(spoken(get('[data-role="header"]')), /Printed price 4 megacredits/);
  assert.equal(text(id('reader.summary')), '');
});

test('opening purchases cannot inherit the hand quote or refund', async t => {
  const card = {...central, comparison: 18};
  const {id, text} = await draw(t, h(CardDetails, {card, openingPrice: 3, onClose() {}}));
  assert.match(text(id('reader.summary')), /Opening purchase · 3 M€/);
  assert.doesNotMatch(text(id('reader.summary')), /Play price|after payment|Earth Catapult/);
});

test('public comparisons and historical payouts cannot inherit a private payment', async t => {
  const board: Card = {name: 'Media Archives', calculatedCost: 5, rebates: central.rebates, facts: {owner: 'Luna',
    result: {when: 'played', amount: 2, count: 2, basis: 'events played', unit: 'megacredits'}}};
  const view = offer(central);
  view.players[1].tableau = [board];
  const moves: unknown[] = [];
  const {get, id, text, render, tap} = await draw(t, play(view, moves));
  await tap('tab.2');
  await tap('seat.red');
  assert.equal(id('cards.side.hand'), null);
  await tap('details.Media Archives');
  for (const comparison of [undefined, 6]) {
    board.comparison = comparison;
    await render(play(structuredClone(view), moves));
    assert.match(text(id('reader.summary')), /Current board · Luna.*On play.*2 M€/);
    assert.match(spoken(get('aside [data-role="header"]')), comparison ? /Current comparison 6/ : /Printed price 8/);
    assert.doesNotMatch(text(), /AI CENTRAL|Play price|5 M€|after payment|You gain|Select card|Play card/);
  }
  await tap(get('aside [aria-label="Done"]'));
  assert.deepEqual(moves, []);
  await render(h(CardDetails, {card: {name: central.name}, onClose() {}}));
  assert.equal(text(id('reader.summary')), '');
  assert.match(spoken(get('[data-role="header"]')), /Printed price 21 megacredits/);
});
