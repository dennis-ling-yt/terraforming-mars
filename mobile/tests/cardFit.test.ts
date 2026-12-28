import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createElement as h} from 'react';
import {draw, native, screen} from './draw.ts';
import {smallCard} from '../src/design.ts';

const {CardDetails, CardRow, ProjectAdvice} = await import('../src/CardRow.tsx');

for (const width of [375, 440]) {
  test('a wrapped Prelude and a standard project measure only their contents at ' + width, async t => {
    screen.width = width;
    const {id, render} = await draw(t, null);
    for (const name of ['Ecology Experts', 'Power Plant:SP']) {
      await render(h(CardRow, {card: {name}, width: (width - 44) / 3, measurements: smallCard}));
      const body = id('details.' + name).parentElement!;
      assert.ok(!native(body).style.flexGrow);
      assert.ok(!native(body.lastElementChild!).style.flexGrow);
    }
  });
}

test('reader groups printed cost and discounts with the quote and separates the refund', async t => {
  const card = {name: 'AI Central', calculatedCost: 18,
    savings: [{name: 'Earth Catapult', amount: 2}, {name: 'Research Outpost', amount: 1}],
    rebates: [{name: 'CrediCor', amount: 4}]};
  const {id, text} = await draw(t, h(CardDetails, {card, onClose() {}}));
  const prices = id('reader.prices');
  assert.ok(prices);
  assert.equal(String(native(prices).style.flexWrap), 'wrap');
  assert.equal(text(prices), 'Printed 21Earth Catapult −2Research Outpost −1');
  assert.equal(prices.firstElementChild!.getAttribute('aria-label'), 'Printed price 21 megacredits');
  assert.match(text(id('reader.summary')), /Play price18 M€/);
  assert.doesNotMatch(text(prices), /after payment/);
  assert.ok(native(id('reader.rebates')).style.borderTopWidth);
});

test('standalone drafted cards, opening review and Prelude offers suppress stale notes', async t => {
  const card = {name: 'AI Central', facts: {requirements: [
    {kind: 'science tag', current: 1, target: 3, max: false, satisfied: false},
  ]}};
  const {render, id, text} = await draw(t, null);
  for (const current of [true, false]) {
    const value = current ? new Map() : undefined;
    await render(h(ProjectAdvice, {value}, h(CardRow, {card})));
    assert.equal(id('details.AI Central').getAttribute('aria-label')!.includes('Not met'), current);
    await render(h(ProjectAdvice, {value}, h(CardDetails, {card, onClose() {}})));
    assert.equal(text().includes('Not met'), current);
  }
});

test('board filters keep the same small icons and named touch targets as the hand', async t => {
  const {CardFilters} = await import('../src/CardFilters.tsx');
  const {filterCards, defaults} = await import('../src/filterCards.ts');
  const {id, text} = await draw(t, h(CardFilters, {
    mode: 'played', total: 0, result: filterCards([], defaults, true), choices: ['earth'],
    filters: defaults, eligible: true, actions: true, change() {},
  }));
  assert.ok(!id('filters.tags'));
  for (const name of ['search', 'sort', 'ready', 'actions']) {
    const button = id('filters.' + name);
    assert.ok(button.querySelector('[data-icon]'));
    assert.ok(button.getAttribute('aria-label'));
    assert.ok(native(button).style.minWidth >= 44);
    assert.doesNotMatch(text(button), /[A-Za-z]/);
  }
});

test('stale boards and action pickers retain prior use without claiming an action is ready', async t => {
  const {CardList} = await import('../src/CardList.tsx');
  const cards = [{name: 'Fish'}, {name: 'Birds'}, {name: 'Earth Catapult'}];
  const player = {name: 'Sol', color: 'blue', tableau: cards, tags: {}, actionsThisGeneration: ['Birds']};
  const prompt = {type: 'card', title: 'Use action', selectBlueCardAction: true, cards: cards.slice(0, 1)};
  const view = {thisPlayer: player, players: [player], color: player.color, game: {phase: 'action'},
    waitingFor: {type: 'or', title: 'Take your next action', options: [prompt]}} as unknown as import('../src/game').PlayerView;
  const {render, id} = await draw(t, null);
  for (const current of [true, false]) {
    const provider = {value: current ? new Map() : undefined};
    await render(h(ProjectAdvice, provider, h(CardList, {mode: 'played', view, cards, draft: {}})));
    assert.equal(id('details.Fish').getAttribute('aria-label')!.includes('Action ready'), current);
    assert.match(id('details.Birds').getAttribute('aria-label')!, /Used this generation/);
    assert.equal(!!id('filters.ready'), current);
    assert.ok(id('cards.played').querySelector('[data-art="tag-earth"]'));
    assert.deepEqual(Reflect.get(native(id('details.Earth Catapult')), 'accessibilityActions'),
      [{name: 'earth', label: 'Toggle earth filter'}]);
    await render(h(ProjectAdvice, provider, h(CardList, {mode: 'picker', view, cards: prompt.cards, selected: [],
      onChange() {}, warnings: () => null, prompt: view.waitingFor!.options![0]})));
    assert.equal(id('select.Fish').getAttribute('aria-label')!.includes('Action ready'), current);
  }
});
