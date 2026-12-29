import assert from 'node:assert/strict';
import {test} from 'node:test';
import './draw.ts';
import {emptyPayment, type PlayerView, type Prompt} from '../src/game.ts';

const {paymentPlan, decide} = await import('../src/decisions.ts');
const units = {megacredits: 0, steel: 0, titanium: 0, heat: 0, plants: 0, energy: 0};
const stock = {megacredits: 10, steel: 4, titanium: 4, heat: 5, steelValue: 2, titaniumValue: 3};
const view = {thisPlayer: stock} as unknown as PlayerView;
const fee: Prompt = {type: 'payment', title: 'Pay', buttonLabel: 'Confirm', amount: 5, paymentOptions: {steel: true}};
const pay = (megacredits: number, extra = {}) => ({...emptyPayment(), megacredits, ...extra});

test('steel fills without waste before cash or a small overpayment', () => {
  const plan = paymentPlan(view, fee, {});
  assert.deepEqual(plan.splits, [pay(1, {steel: 2}), pay(5), pay(0, {steel: 3})]);
  assert.deepEqual(decide(view, fee, {}).response, {type: 'payment', payment: plan.splits[0]});
  assert.equal(paymentPlan(view, fee, {split: plan.splits[2]}).short, -1);
});

test('titanium uses the offered rate and exact cover has no duplicate', () => {
  const offer = {...fee, amount: 6, paymentOptions: {titanium: true}};
  assert.deepEqual(paymentPlan(view, offer, {}).splits, [pay(0, {titanium: 2}), pay(6)]);
  const reduced = {...fee, amount: 6, paymentOptions: {lunaTradeFederationTitanium: true}};
  assert.deepEqual(paymentPlan(view, reduced, {}).splits, [pay(0, {titanium: 3}), pay(6)]);
});

test('both metals use the discounted quote and reserve stock before ranking alternatives', () => {
  const card = {name: 'Space Elevator', calculatedCost: 8, reserveUnits: {...units, steel: 3}};
  const offer = {...fee, type: 'projectCard' as const, cards: [card]};
  const plan = paymentPlan(view, offer, {cards: [card.name]}, card);
  assert.deepEqual(plan.splits, [pay(0, {steel: 1, titanium: 2}), pay(8), pay(2, {titanium: 2})]);
});

test('a milestone starts on cash and keeps the heat split second', () => {
  const offer = {...fee, title: 'Select how to pay for milestone', amount: 8, paymentOptions: {heat: true}};
  const plan = paymentPlan(view, offer, {});
  assert.deepEqual(plan.splits, [pay(8), pay(3, {heat: 5})]);
  assert.equal(plan.selected, plan.splits[0]);
  assert.deepEqual(decide(view, offer, {}).response, {type: 'payment', payment: pay(8)});
  assert.deepEqual(decide(view, offer, {split: plan.splits[1]}).response, {type: 'payment', payment: pay(3, {heat: 5})});
});

test('a standard project saves heat when cash covers its discounted cost', () => {
  const card = {name: 'Power Plant:SP', calculatedCost: 8, standardProjectCanPayWith: {}};
  const offer: Prompt = {...fee, type: 'projectCard', title: 'Standard projects', cards: [card], paymentOptions: {heat: true}};
  const plan = paymentPlan(view, offer, {cards: [card.name]}, card);
  assert.deepEqual(plan.payment, pay(8));
  assert.deepEqual(plan.splits, [pay(8), pay(3, {heat: 5})]);
});

test('a card spends metal before cash and uses only the heat needed after both', () => {
  const card = {name: 'Asteroid', calculatedCost: 14};
  const offer: Prompt = {...fee, type: 'projectCard', cards: [card], paymentOptions: {heat: true}};
  const draft = {cards: [card.name]};
  assert.deepEqual(paymentPlan(view, offer, draft, card).payment, pay(2, {titanium: 4}));
  const short = {...card, reserveUnits: {...units, megacredits: 9}};
  const plan = paymentPlan(view, offer, draft, short);
  assert.deepEqual(plan.payment, pay(1, {titanium: 4, heat: 1}));
  assert.deepEqual(plan.splits, [plan.payment, pay(0, {titanium: 4, heat: 2})]);
});

test('a cash shortage uses the least heat and leaves the larger heat spend selectable', () => {
  const offer = {...fee, amount: 12, paymentOptions: {heat: true}};
  const plan = paymentPlan(view, offer, {});
  assert.deepEqual(plan.splits, [pay(10, {heat: 2}), pay(7, {heat: 5})]);
  assert.deepEqual(plan.payment, plan.splits[0]);
});

test('heat covers a cash shortage and reserved cash remains untouched', () => {
  const offer = {...fee, paymentOptions: {heat: true}, reserveUnits: {...units, megacredits: 9, heat: 1}};
  const plan = paymentPlan(view, offer, {});
  assert.deepEqual(plan.splits, []);
  assert.deepEqual(plan.payment, pay(1, {heat: 4}));
  assert.deepEqual(paymentPlan(view, {...offer, reserveUnits: units}, {}).splits, [pay(5), pay(0, {heat: 5})]);
});

test('a sole exact mix applies without a choice and insufficient stock shows the actual shortfall', () => {
  const offer = {...fee, amount: 8, reserveUnits: {...units, megacredits: 10}};
  const only = paymentPlan(view, offer, {});
  assert.deepEqual(only.splits, []);
  assert.deepEqual(only.payment, pay(0, {steel: 4}));
  assert.equal(decide(view, {...offer, amount: 10}, {}).issue, 'Add 2 M€ to pay.');
  assert.deepEqual(paymentPlan(view, {...fee, paymentOptions: {}}, {}).splits, []);
  assert.deepEqual(paymentPlan(view, {...fee, amount: 0}, {}).payment, pay(0));
});

test('changed offers reject stale choices and clamp Custom against fresh stock', () => {
  const split = pay(1, {steel: 2});
  const refresh = {...fee, paymentOptions: {titanium: true}};
  assert.deepEqual(paymentPlan(view, refresh, {split}).payment, pay(2, {titanium: 1}));
  assert.deepEqual(paymentPlan(view, fee, {counts: {steel: 5}}).payment, pay(0, {steel: 4}));
});

test('large stock with several methods ranks at most three affordable choices', () => {
  const offer = {...fee, amount: 55, spireScience: 100, paymentOptions: {steel: true, titanium: true, heat: true, spireScience: true}};
  const rich = {thisPlayer: {...stock, steel: 100, titanium: 100, heat: 100, megacredits: 60}} as unknown as PlayerView;
  const {splits} = paymentPlan(rich, offer, {});
  assert.equal(splits.length, 3);
  assert.equal(splits[0].steel * 2 + splits[0].titanium * 3, 55);
  assert.deepEqual(splits[1], pay(55));
});
