import assert from 'node:assert/strict';
import {test} from 'node:test';
import type {Card, CardFacts, CardResult, PlayerView, PlayCheck, Prompt} from '../src/game.ts';
import {nextCards, projectCheck} from '../src/cardGuide.ts';
import {projectAdvice, projectWarnings, visibleCardNotes} from '../src/cardAdvice.ts';
import {fitBlockers} from '../src/presentation.ts';

const media = 'Media Archives';
const earnings = (amount: number): CardResult =>
  ({when: 'play', unit: 'megacredits', basis: 'events played', production: false, amount, count: amount});
const track = (min: number, max: number, step = 1) =>
  ({steps: Array.from({length: (max - min) / step + 1}, (_, i) => min + step * i), bonuses: []});

function offer(name = media, facts: CardFacts = {result: earnings(3)}, cost = 5,
  check: PlayCheck = {playable: true, requirements: []}) {
  const hand: Card = {name, calculatedCost: cost, playCheck: check, facts};
  const choice: Card = {name, calculatedCost: cost, isDisabled: !check.playable, facts: structuredClone(facts)};
  const picker: Prompt = {type: 'projectCard', title: 'Play project card', buttonLabel: 'Play card', cards: [choice]};
  const menu: Prompt = {type: 'or', title: 'Take your next action', buttonLabel: 'Take action', options: [picker]};
  const owner = {name: 'Sol', color: 'blue', isActive: true, megacredits: 6, heat: 0};
  const view = {
    requestId: 'turn', color: owner.color, thisPlayer: owner, players: [owner, {name: 'Luna', color: 'red'}],
    cardsInHand: [hand], waitingFor: menu, game: {
      phase: 'action', gameOptions: {boardName: 'Tharsis', expansions: {corpera: true, prelude: true}},
      oceans: 8, oxygenLevel: 13, temperature: 6,
      globalTracks: {temperature: track(-30, 8, 2), oxygen: track(0, 14), oceans: track(0, 9)},
    },
  } as unknown as PlayerView;
  const advice = (card = hand, current = true) => projectAdvice(view, card, current);
  return {view, hand, choice, picker, menu, advice};
}

for (const [amount, spoken] of [
  [0, 'Warning. No events have been played. You gain zero megacredits.'],
  [1, 'One event has been played. You gain 1 megacredit.'],
  [3, '3 events have been played. You gain 3 megacredits.'],
] as const) {
  test('Media Archives gives one gross result for ' + amount + ' events in either location', () => {
    const {hand, choice, advice} = offer(media, {result: earnings(amount)});
    hand.savings = [{name: 'Teractor', amount: 3}];
    hand.rebates = [{name: 'Other', amount: 1}];
    const result = advice();
    assert.deepEqual(result, advice(choice));
    assert.equal(result?.label, 'Playable. ' + spoken);
    assert.equal(result?.consequence?.kind, amount ? 'gain' : 'warning');
    assert.equal(result?.consequence?.text, 'Gain ' + amount);
    assert.deepEqual(result?.consequence?.icons, ['megacredits']);
    if (!amount) assert.equal(result?.consequence?.detail, 'No events played. This card pays 0 M€.');
    assert.deepEqual(visibleCardNotes(hand, result), []);
    assert.deepEqual(visibleCardNotes(choice), []);
    const selected = nextCards([], choice, 1);
    assert.deepEqual(selected, [media]);
    assert.deepEqual(advice(choice), result);
    assert.deepEqual(nextCards(selected, choice, 1), []);
  });
}

test('only current hand and action objects in a supported active decision supply advice', () => {
  const {view, hand, choice, advice} = offer();
  assert.equal(advice(hand, false), undefined);
  assert.equal(advice(choice, false), undefined);
  assert.equal(advice({...hand}), undefined);
  assert.equal(advice({...choice}), undefined);
  assert.equal(advice(offer().hand), undefined);
  delete hand.playCheck;
  choice.playCheck = {playable: true, requirements: []};
  assert.equal(projectCheck(view, media)?.playable, true);
  assert.equal(advice(choice), undefined);
  assert.deepEqual(visibleCardNotes(choice), []);
  delete hand.facts;
  delete choice.facts;
  delete choice.playCheck;
  assert.equal(advice(), undefined);
});

for (const change of [
  ({view}) => { delete view.requestId; },
  ({view}) => { delete view.waitingFor; },
  ({view}) => { view.thisPlayer.isActive = false; },
  ({view}) => { view.color = 'red'; },
  ({view}) => { view.players.pop(); },
  ({view}) => { view.game.phase = 'drafting'; },
  ({view}) => { view.game.gameOptions.expansions.ares = true; },
  ({view}) => { view.cardsInHand = []; },
  ({menu}) => { menu.title = 'Choose a card'; },
  ({picker}) => { picker.title = 'Standard projects'; },
  ({picker}) => { picker.cards = []; },
  ({picker}) => { picker.max = 0; },
  ({choice}) => { choice.playCheck = {playable: false, requirements: []}; },
  ({choice}) => { choice.isDisabled = true; },
  ({choice}) => { choice.name = 'Greenhouses'; },
  ({choice}) => { choice.calculatedCost = 8; },
  ({choice}) => { choice.facts = {owner: 'Luna', result: earnings(3)}; },
  ({hand}) => { hand.comparison = 4; },
  ({hand}) => { hand.facts = {opening: true, result: earnings(3)}; },
  ({hand}) => { hand.isDisabled = true; },
  ({hand}) => { hand.playCheck = {playable: false, requirements: []}; },
  ({hand}) => { hand.playCheck = {playable: true, requirements: [science]}; },
  ({hand}) => { delete hand.calculatedCost; },
] satisfies Array<(fixture: ReturnType<typeof offer>) => void>) {
  test('no current result after ' + change, () => {
    const fixture = offer();
    change(fixture);
    assert.equal(fixture.advice(), undefined);
    assert.equal(fixture.advice(fixture.choice), undefined);
    assert.equal(visibleCardNotes(fixture.hand).some(note => note.tone === 'result'), false);
  });
}

for (const invalid of [
  {amount: -1, count: -1}, {amount: 1.2, count: 1.2}, {amount: 2 ** 53, count: 2 ** 53},
  {amount: 0}, {count: undefined}, {basis: 'cities in play'}, {production: true}, {production: undefined},
  {unit: 'plants'}, {when: 'action'}, {when: 'copy'}, {limit: true},
] satisfies Partial<CardResult>[]) {
  test('ignores malformed Media Archives result ' + Object.keys(invalid).join('/') + ' ' + JSON.stringify(invalid), () => {
    const {hand, advice} = offer(media, {result: {...earnings(3), ...invalid}});
    assert.equal(advice()?.consequence, undefined);
    assert.deepEqual(visibleCardNotes(hand), []);
  });
}

test('a missing or different result on either side is silent, recorded gains survive', () => {
  const {hand, choice, advice} = offer();
  choice.facts = {result: earnings(1)};
  assert.equal(advice()?.consequence, undefined);
  delete choice.facts;
  assert.equal(advice(choice)?.consequence, undefined);
  delete hand.facts;
  assert.equal(advice()?.consequence, undefined);
  const played = {name: media, facts: {owner: 'Luna', result: {...earnings(1), when: 'played' as const}}};
  assert.match(visibleCardNotes(played)[0].detail, /On play.*1 M€.*1 event played/);
  assert.equal(advice(played), undefined);
});

test('only zero cities warn for Greenhouses, other variable stock and production stay off the grid', () => {
  const zero = {...earnings(0), basis: 'cities in play', unit: 'plants' as const};
  const {hand, advice} = offer('Greenhouses', {result: zero});
  assert.equal(advice()?.consequence?.text, 'Gain 0');
  assert.deepEqual(advice()?.consequence?.icons, ['plants']);
  assert.deepEqual(visibleCardNotes(hand, advice()), []);
  assert.equal(offer('Greenhouses', {result: {...zero, amount: 1, count: 1}}).advice()?.consequence, undefined);
  assert.equal(offer('Greenhouses', {result: {...zero, count: 1}}).advice()?.consequence, undefined);
  assert.equal(offer('Greenhouses', {result: {...zero, production: true}}).advice()?.consequence, undefined);
  assert.equal(offer('Worms', {result: zero}).advice()?.consequence, undefined);
});

const plants = {unit: 'plants', count: 1, eligible: 1, onlySelf: true} as const;
for (const [name, unit, count] of [
  ['Fish', 'plants', 1], ['Birds', 'plants', 2], ['Small Animals', 'plants', 1], ['Herbivores', 'plants', 1],
  ['Biomass Combustors', 'plants', 1], ['Heat Trappers', 'heat', 2], ['Cloud Seeding', 'heat', 1],
] as const) {
  test(name + ' warns for the exact mandatory sole loss', () => {
    const targets = {...plants, unit, count};
    const {advice, hand, choice} = offer(name, {targets});
    assert.deepEqual(advice(), advice(choice));
    assert.equal(advice()?.consequence?.text, 'You −' + count);
    assert.deepEqual(advice()?.consequence?.icons, [unit]);
    assert.equal(advice()?.consequence?.production, true);
    assert.equal(advice()?.label, 'Playable. Warning. Only you can lose ' + (unit === 'plants' ? 'plant' : unit) +
      ' production. Yours drops by ' + count + (count === 1 ? ' step.' : ' steps.'));
    assert.deepEqual(visibleCardNotes(hand, advice()), []);
    assert.deepEqual(visibleCardNotes(hand), []);
    choice.facts = {targets: {...targets, eligible: 2, onlySelf: false}};
    assert.equal(advice()?.consequence, undefined);
    assert.equal(offer(name, {targets: {...targets, count: 3}}).advice()?.consequence, undefined);
  });
}

test('ordinary costs, optional effects, unverified and rival targets never warn', () => {
  for (const targets of [{...plants, gainFirst: true}, {...plants, eligible: 0}, {...plants, onlySelf: false},
    {...plants, eligible: 2}, {...plants, unit: 'energy' as const}, {...plants, optional: true}]) {
    assert.equal(offer('Fish', {targets}).advice()?.consequence, undefined);
  }
  assert.equal(offer('Mining Expedition', {targets: plants}).advice()?.consequence, undefined);
  const losses = [{unit: 'energy' as const, count: 1, current: 2, met: true}];
  assert.equal(offer('Building Industries', {losses}).advice()?.consequence, undefined);
});

for (const [name, unit] of [
  ['Energy Tapping', 'energy'], ['Power Supply Consortium', 'energy'],
  ['Great Escarpment Consortium', 'steel'], ['Asteroid Mining Consortium', 'titanium'],
] as const) {
  test(name + ' explains a mandatory transfer without an alarming loss or a gain', () => {
    const {hand, advice} = offer(name, {targets: {...plants, unit}});
    assert.equal(advice()?.consequence?.kind, 'neutral');
    assert.equal(advice()?.consequence?.detail, 'No net production change.');
    assert.doesNotMatch(advice()!.label, /Warning|gain/i);
    assert.deepEqual(visibleCardNotes(hand, advice()), []);
    if (unit === 'energy') {
      assert.equal(offer(name, {targets: {...plants, unit, gainFirst: true}}).advice()?.consequence?.kind, 'neutral');
    }
  });
}

type Increase = NonNullable<Card['increases']>[number];
function increases(name: string, ...values: Increase[]) {
  const fixture = offer(name, {});
  fixture.hand.increases = values;
  fixture.choice.increases = structuredClone(values);
  return fixture;
}
const ocean: Increase = {track: 'oceans', requested: 2, guaranteed: 1};
const temperature: Increase = {...ocean, track: 'temperature'};
test('direct steps must agree with the picker, known project, published track and actual remaining capacity', () => {
  const {view, choice, advice} = increases('Ice Asteroid', ocean);
  assert.equal(advice()?.consequence?.text, '1 of 2');
  assert.deepEqual(advice()?.consequence?.icons, ['oceans']);
  view.game.oceans = 7;
  assert.equal(advice()?.consequence, undefined);
  view.game.oceans = 8;
  choice.increases = [{...ocean, guaranteed: 0}];
  assert.equal(advice()?.consequence, undefined);
  delete choice.increases;
  assert.equal(advice()?.consequence, undefined);
  choice.increases = [ocean];
  view.game.globalTracks!.oceans.steps.pop();
  assert.equal(advice()?.consequence, undefined);
  delete view.game.globalTracks;
  assert.equal(advice()?.consequence, undefined);
  for (const value of [{...ocean, requested: 3}, {...ocean, guaranteed: -1}, {...ocean, guaranteed: 0.5}]) {
    assert.equal(increases('Ice Asteroid', value).advice()?.consequence, undefined);
  }
  assert.equal(increases('Mangrove', {...ocean, track: 'oxygen'}).advice()?.consequence, undefined);
  assert.equal(increases('Ice Asteroid', ocean, ocean).advice()?.consequence, undefined);
});

test('Giant Ice Asteroid groups equal caps, prioritizes the lower fraction and explains both', () => {
  const {view, advice} = increases('Giant Ice Asteroid', temperature, ocean);
  assert.equal(advice()?.consequence?.text, '1 of 2');
  assert.deepEqual(advice()?.consequence?.icons, ['temperature', 'oceans']);
  assert.match(advice()!.label, /1 ocean.*temperature.*1 step.*Plant removal stays optional/);
  const full = increases('Giant Ice Asteroid', temperature, {...ocean, guaranteed: 0});
  full.view.game.oceans = 9;
  assert.equal(full.advice()?.consequence?.text, '0 of 2');
  assert.deepEqual(full.advice()?.consequence?.icons, ['oceans']);
  assert.match(full.advice()!.label, /0 of 2 oceans/);
  assert.match(full.advice()!.label, /1 of 2 temperature steps/);
  view.game.temperature = 5;
  assert.deepEqual(advice()?.consequence?.icons, ['oceans']);
});

test('Flooding keeps its VP loss, Strip Mine its production and Towing A Comet its plants', () => {
  const flood = increases('Flooding', {...ocean, requested: 1, guaranteed: 0});
  assert.equal(flood.advice()?.consequence, undefined);
  flood.view.game.oceans = 9;
  assert.equal(flood.advice()?.consequence?.detail, 'All oceans are placed. No adjacent player loses credits. You still lose 1 VP.');
  assert.match(flood.advice()!.label, /All nine oceans.*1 victory point/);
  const strip = increases('Strip Mine', {...ocean, track: 'oxygen'});
  assert.match(strip.advice()!.label, /Oxygen rises 1 of 2 steps. Production still changes/);
  const towing = increases('Towing A Comet', ...(['oxygen', 'oceans'] as const).map(track => ({track, requested: 1, guaranteed: 0})));
  towing.view.game.oxygenLevel = 14;
  towing.view.game.oceans = 9;
  assert.match(towing.advice()!.label, /2 plants/);
  assert.deepEqual(towing.advice()?.consequence?.icons, ['oxygen', 'oceans']);
});

test('covered project codes never repeat or create effects and unrelated safeguards survive', () => {
  const {hand, choice, advice} = increases('Ice Asteroid', ocean);
  choice.warnings = ['maxoceans', 'deckTooSmall', 'removeOwnPlants', 'maxoxygen-reduce'];
  choice.commitWarning = 'Choose after payment';
  assert.deepEqual(projectWarnings(choice), ['deckTooSmall', 'removeOwnPlants', 'maxoxygen-reduce']);
  delete hand.increases;
  assert.equal(advice()?.consequence, undefined);
  assert.equal(choice.commitWarning, 'Choose after payment');
  assert.deepEqual(projectWarnings({name: 'Fish', warnings: ['decreaseOwnProduction']}), []);
  assert.deepEqual(projectWarnings({name: 'Asteroid Mining Consortium', warnings: ['selfTarget']}), []);
  assert.deepEqual(projectWarnings({name: 'Aquifer', warnings: ['maxoceans']}), ['maxoceans']);
});

test('legacy full-track payment warnings require a live matching track without the new counts', () => {
  const {view, choice, advice} = offer('Ice Asteroid', {});
  choice.warnings = ['maxoceans', 'deckTooSmall'];
  assert.deepEqual(advice()?.warnings, ['deckTooSmall']);
  view.game.oceans = 9;
  assert.deepEqual(advice()?.warnings, ['maxoceans', 'deckTooSmall']);
  assert.equal(advice()?.consequence, undefined);
  assert.deepEqual(projectWarnings(choice), ['deckTooSmall']);
});

function blocked(name: string, cost: number, facts: CardFacts, check: Partial<PlayCheck> = {}) {
  return offer(name, facts, cost, {playable: false, requirements: facts.requirements ?? [], ...check});
}
const science = {kind: 'science tag', current: 1, target: 3, max: false, satisfied: false};
const energy = {unit: 'energy', current: 0, count: 1, met: false} as const;

test('AI Central shows only deficient science, energy production and usable credits in order', () => {
  const {advice, hand, choice, menu} = blocked('AI Central', 18,
    {requirements: [science], losses: [energy]}, {shortfall: 12});
  const result = advice();
  assert.deepEqual(result, advice(choice));
  assert.deepEqual(result?.blockers.map(b => [b.text, b.icons, !!b.production]), [
    ['1', ['tag-science'], false], ['0', ['energy'], true], ['−12', ['megacredits'], false],
  ]);
  assert.match(result!.label, /1 of 3 science tags.*energy production.*12 more megacredits needed/);
  assert.deepEqual(visibleCardNotes(hand, result), []);
  menu.options = [];
  assert.deepEqual(advice(), result);
  assert.equal(advice(choice), undefined);
  const met = {...science, current: 3, satisfied: true};
  assert.deepEqual(blocked('AI Central', 21, {requirements: [met], losses: [energy]}).advice()?.blockers.map(b => b.text), ['0']);
  assert.deepEqual(blocked('AI Central', 21, {requirements: [science], losses: [{...energy, met: true, current: 1}]})
    .advice()?.blockers.map(b => b.text), ['1']);
});

test('Beam uses verified usable value for cash, titanium, mixed and Helion payments without subtracting refunds', () => {
  for (const [megacredits, titanium, heat] of [[6, 0, 0], [0, 2, 0], [3, 1, 0], [0, 0, 6]]) {
    const {view, hand, picker, advice} = blocked('Beam From A Thorium Asteroid', 32,
      {requirements: [{...science, kind: 'jovian tag', current: 0, target: 1}]}, {shortfall: 26});
    Object.assign(view.thisPlayer, {megacredits, titanium, titaniumValue: 3, heat});
    picker.paymentOptions = {heat: heat > 0};
    hand.rebates = [{name: 'CrediCor', amount: 4}];
    const result = advice();
    assert.deepEqual(result?.blockers.map(b => [b.text, b.icons]), [['0', ['tag-jovian']], ['−26', ['megacredits']]]);
    assert.match(result!.label, /0 of 1 Jovian tag.*26 more megacredits needed/);
    const detail = result!.blockers[1].detail;
    assert.match(detail, /^(Available|Usable for this card) 6 M€ · Still needed 26 M€$/);
    if (megacredits !== 6) assert.match(detail, /Usable for this card/);
    assert.doesNotMatch(detail, /heat|titanium/);
  }
});

test('verified reserves show deficient stock only, with no double spending or invented unit', () => {
  const {view, choice, advice} = blocked('Local Heat Trapping', 1, {}, {reserveMissing: true});
  view.thisPlayer.heat = 3;
  choice.reserveUnits = {megacredits: 0, heat: 5, steel: 0, titanium: 0, energy: 0, plants: 0};
  assert.deepEqual(advice()?.blockers.map(b => [b.text, b.icons, !!b.production]), [['3', ['heat'], false]]);
  assert.match(advice()!.label, /3 of 5 heat/);
  delete choice.reserveUnits;
  assert.deepEqual(advice()?.blockers[0].icons, []);
  const cash = blocked('Local Heat Trapping', 1, {}, {shortfall: 1});
  cash.view.thisPlayer.heat = 5;
  cash.view.thisPlayer.megacredits = 0;
  assert.equal(cash.advice()?.blockers[0].text, '−1');
  assert.match(cash.advice()!.label, /1 more megacredit needed/);
});

test('Nuclear Power separates signed current production from the missing payment', () => {
  const losses = [{unit: 'megacredits' as const, current: -4, count: 2, met: false}];
  const {advice} = blocked('Nuclear Power', 10, {losses}, {shortfall: 7});
  assert.deepEqual(advice()?.blockers.map(b => [b.text, b.icons, !!b.production]), [
    ['−4', ['megacredits'], true], ['−7', ['megacredits'], false],
  ]);
  assert.match(advice()!.label, /current megacredit production minus four.*7 more megacredits needed/i);
});

test('a single production step reads in the singular and an unpriced deficit has no equation', () => {
  const {advice, hand, choice} = blocked('Great Escarpment Consortium', 6,
    {requirements: [{...science, kind: 'steel production', current: 0, target: 1}]}, {shortfall: 2});
  assert.match(advice()!.label, /0 of 1 steel production step\./);
  delete hand.calculatedCost;
  delete choice.calculatedCost;
  assert.equal(advice()?.blockers.at(-1)?.detail, '2 more megacredits needed.');
});

test('only verified deficits survive inconsistent facts', () => {
  const {hand, advice} = blocked('AI Central', 21, {
    requirements: [science], losses: [{...energy, current: 1}],
  }, {requirements: [{...science, current: 3, satisfied: true}], shortfall: 15});
  assert.deepEqual(advice()?.blockers.map(b => b.text), ['−15']);
  hand.playCheck!.shortfall = 0;
  assert.equal(advice()?.label, 'Blocked.');
});

test('verified target absence and stock follow requirements, with no stale payable gain or loss', () => {
  const {hand, advice} = blocked('Fish', 9, {
    requirements: [{...science, kind: 'temperature', current: -30, target: 2}],
    targets: {...plants, eligible: 0, onlySelf: false},
  }, {shortfall: 3});
  hand.warnings = ['decreaseOwnProduction'];
  assert.deepEqual(advice()?.blockers.map(b => b.text), ['−30°', 'No target', '−3']);
  assert.equal(advice()?.consequence, undefined);
  const stock = blocked('Nitrophilic Moss', 8, {
    requirements: [{...science, kind: 'oceans'}], losses: [{...energy, unit: 'plants', stock: true, count: 2}],
  }, {shortfall: 2});
  assert.deepEqual(stock.advice()?.blockers.map(b => [b.text, b.icons, !!b.production]),
    [['1', ['oceans'], false], ['0', ['plants'], false], ['−2', ['megacredits'], false]]);
  const held = blocked(media, 8, {result: earnings(3)}, {shortfall: 2});
  assert.equal(held.advice()?.consequence, undefined);
  assert.doesNotMatch(held.advice()!.label, /event|gain|warning/i);
  assert.deepEqual(visibleCardNotes(held.hand, held.advice()), []);
});

test('Advanced Ecosystems uses one distinct count for the three printed tags including wilds', () => {
  const requirements = [{...science, kind: 'tag types', current: 2, wild: 1}];
  const result = blocked('Advanced Ecosystems', 11, {requirements}, {combinedTagsMissing: true}).advice();
  assert.deepEqual(result?.blockers.map(b => [b.text, b.icons]), [['2/3', ['tag-plant', 'tag-animal', 'tag-microbe']]]);
  assert.match(result!.label, /2 of 3.*plant.*animal.*microbe/i);
});

test('unknown, waived, satisfied and malformed conditions never create deficits', () => {
  for (const shortfall of [undefined, 0, -1, 22, 0.5, Infinity]) {
    const {advice} = blocked('AI Central', 21, {requirements: [
      {...science, waived: true}, {...science, kind: 'unknown'}, {...science, current: NaN},
      {...science, satisfied: true}, {...science, current: 3},
    ]}, {shortfall});
    assert.deepEqual(advice()?.blockers, []);
    assert.equal(advice()?.label, 'Blocked.');
  }
});

test('whole blockers fit with the measured remainder or fall back to Blocked', () => {
  const widths = [33, 50, 29];
  const measure = (count: number) => count ? 18 : 0;
  assert.deepEqual(fitBlockers(134, widths, measure, 11), {count: 3, more: 0});
  assert.deepEqual(fitBlockers(123, widths, measure, 11), {count: 2, more: 1});
  assert.deepEqual(fitBlockers(102, widths, measure, 11), {count: 1, more: 2});
  assert.deepEqual(fitBlockers(61, widths, measure, 11), {count: 0, more: 0});
  assert.deepEqual(fitBlockers(123, [], measure, 11), {count: 0, more: 0});
});
