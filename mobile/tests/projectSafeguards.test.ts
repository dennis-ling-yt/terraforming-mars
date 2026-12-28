import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createElement as h} from 'react';
import {draw} from './draw.ts';
import {visibleCardNotes} from '../src/cardAdvice.ts';
const {cardInfo} = await import('../src/cards.ts');
import {filterCards, handDefaults} from '../src/filterCards.ts';
import {emptyPayment, type Card, type PlayerView, type Prompt} from '../src/game.ts';
import type {Plan} from '../src/moveFlow.ts';

const {choiceCard} = await import('../src/CardList.tsx');
const {CardFilters} = await import('../src/CardFilters.tsx');
const {StagedMove} = await import('../src/StagedMove.tsx');
const player = {name: 'Sol', color: 'red', tags: {}, tableau: [{name: 'Tardigrades'}]};
const pick: Prompt = {type: 'card', title: 'Choose', buttonLabel: 'Choose', cards: [{name: 'Ecology Experts'}]};
const view = {
  thisPlayer: player, players: [player], color: player.color, requestId: 'select',
  game: {generation: 1, phase: 'preludes', passedPlayers: [], spaces: [], gameOptions: {}, temperature: -30, oxygenLevel: 0, oceans: 0},
  cardsInHand: [], preludeCardsInHand: [], draftedCards: [], dealtProjectCards: [], waitingFor: pick,
} as unknown as PlayerView;

test('the final review reader keeps the standalone project warning from Ecology Experts', async t => {
  const card = {name: 'Cloud Seeding', warnings: ['decreaseOwnProduction'], calculatedCost: 11};
  const prompt: Prompt = {type: 'projectCard', title: 'Play project card', buttonLabel: 'Play', cards: [card]};
  const target: Prompt = {type: 'player', title: 'Decrease heat production', buttonLabel: 'Choose', players: [player.color],
    productionLoss: {resource: 'heat', amount: 1}};
  const payment = {...emptyPayment(), megacredits: 11};
  const plan: Plan = {name: 'Ecology Experts', actions: [{type: 'card', cards: ['Ecology Experts']},
    {type: 'projectCard', card: card.name, payment}, {type: 'player', player: player.color}],
    steps: [{prompt, draft: {cards: [card.name], counts: payment}}, {prompt: target, draft: {value: player.color}}, {draft: {}}]};
  const {get, tap, text} = await draw(t, h(StagedMove, {
    view, plan, draft: {cards: ['Ecology Experts']}, clearance: 0, paused: false, busy: false,
    recover: () => assert.fail(), refresh: async () => {}, preview: () => assert.fail(),
    update: () => assert.fail(), cancel: () => assert.fail(), submit: () => assert.fail(),
  }));
  await tap('details.Cloud Seeding');
  assert.match(text(get('aside')), /Only your production can be reduced/);
});

test('a new resource target is already played even before the preview updates the tableau', () => {
  const card = {name: 'Psychrophiles', calculatedCost: 2, facts: {owner: 'You'}};
  assert.ok(choiceCard(view, {...pick, title: 'Add microbe', cards: [card]}, card).played);
  assert.ok(!choiceCard(view, {...pick, type: 'projectCard'}, card).played);
});

test('an inconsistent Fish target never becomes a production requirement in the reader', () => {
  const target = {unit: 'plants' as const, count: 2, eligible: 0, onlySelf: false};
  assert.deepEqual(visibleCardNotes({name: 'Fish', facts: {opening: true, targets: target}}), []);
  assert.equal(visibleCardNotes({name: 'Fish', facts: {opening: true, targets: {...target, count: 1}}})[0].track, 'plants');
});

test('a partial live requirement cannot claim it is unmet', () => {
  const card = {name: 'Fish', facts: {requirements: [{kind: 'temperature', current: 6, target: 2, max: false}]}} as Card;
  assert.deepEqual(visibleCardNotes(card), []);
});

test('a paused Playable search never describes an old result as blocked now', async t => {
  const filters = {...handDefaults, query: 'Fish', group: 'ready' as const};
  const rows = [{card: {name: 'Fish'}, ready: false, info: cardInfo('Fish')}];
  const page = (eligible: boolean) => h(CardFilters, {
    mode: 'hand', filters, eligible, result: filterCards(rows, filters, true),
    total: 1, choices: [], actions: false, change() {},
  });
  const {text, render} = await draw(t, page(true));
  assert.match(text(), /can’t be played now/);
  await render(page(false));
  assert.doesNotMatch(text(), /can’t be played now|Include blocked cards/);
});

test('a resource target without a quote history does not offer to play the newly placed card again', () => {
  const card = {name: 'Psychrophiles', calculatedCost: 2, resources: 0};
  const target = {type: 'card', title: 'Select card to add a microbe', buttonLabel: 'Add microbe', cards: [card, player.tableau[0]]};
  assert.ok(choiceCard(view, target, card).played);
  assert.ok(!choiceCard(view, {...target, type: 'projectCard'}, card).played);
});

test('an empty resource counter on a discard keeps the hand price and hides delayed advice', async t => {
  const card = {name: 'Fish', resources: 0, calculatedCost: 7, facts: {targets: {unit: 'plants' as const, count: 1, eligible: 2, onlySelf: false}}};
  const discard = {...pick, title: 'Select a card to discard', buttonLabel: 'Discard', cards: [card]};
  const row = choiceCard({...view, cardsInHand: [card]}, discard, card);
  assert.ok(!row.played);
  const {CardRow, ProjectAdvice} = await import('../src/CardRow.tsx');
  const {get} = await draw(t, h(ProjectAdvice, {value: undefined}, h(CardRow, row)));
  const label = get('[aria-label^="Fish,"]').getAttribute('aria-label')!;
  assert.match(label, /Play price 7 megacredits/);
  assert.doesNotMatch(label, /players can lose/);
});

test('partial or contradictory targets cannot give prospective loss advice', () => {
  const target = {unit: 'plants' as const, count: 1, eligible: 2, onlySelf: false};
  for (const patch of [{count: 2}, {eligible: -1}, {gainFirst: true}]) {
    assert.deepEqual(visibleCardNotes({name: 'Fish', facts: {targets: {...target, ...patch}}}), []);
  }
});

test('unknown requirement directions and missing loss checks cannot give advice', () => {
  const card = {name: 'Designed Microorganisms', facts: {
    requirements: [{kind: 'temperature', current: -10, target: -14, satisfied: false}],
    losses: [{unit: 'plants', current: 1, count: 1}],
  }} as Card;
  assert.deepEqual(visibleCardNotes(card), []);
});

test('staged production loss uses the same short computer name as the target picker', async t => {
  const rival = {...view.players[0], name: 'Atlas · Hard CPU', color: 'blue'};
  const target: Prompt = {type: 'player', title: 'Decrease heat production', buttonLabel: 'Choose', players: [rival.color],
    productionLoss: {resource: 'heat', amount: 1}};
  const plan: Plan = {name: 'Cloud Seeding', actions: [{type: 'projectCard', card: 'Cloud Seeding', payment: emptyPayment()},
    {type: 'player', player: rival.color}], steps: [{prompt: target, draft: {value: rival.color}}, {draft: {}}]};
  const {text, get} = await draw(t, h(StagedMove, {
    view: {...view, players: [...view.players, rival]}, plan, draft: {}, clearance: 0, paused: false, busy: false,
    recover: () => assert.fail(), refresh: async () => {}, preview: () => assert.fail(),
    update: () => assert.fail(), cancel: () => assert.fail(), submit: () => assert.fail(),
  }));
  const loss = get('[aria-label="Atlas loses 1 Heat production"]');
  assert.equal(text(loss), 'Atlas · −1');
  assert.ok(loss.querySelector('[data-art="heat"]'));
  assert.doesNotMatch(text(), /Hard CPU/);
});
