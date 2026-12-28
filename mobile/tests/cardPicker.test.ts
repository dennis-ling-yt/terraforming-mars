import assert from 'node:assert/strict';
import {test} from 'node:test';
import {act, createElement as h} from 'react';
import {draw, measure, native} from './draw.ts';
import {layout} from '../src/design.ts';
import type {Card, CardResult} from '../src/game.ts';
import type {CardAdvice} from '../src/cardAdvice.ts';

const {CardRow, ProjectAdvice} = await import('../src/CardRow.tsx');

const toll: Card = {name: 'Toll Station', facts: {result: {
  when: 'play', unit: 'megacredits', amount: 6, production: true, basis: 'rival space tags', count: 6,
}}};

test('a payout stays beside the Selected label and the separate magnifier, even at the limit', async t => {
  let picks = 0;
  const row = (selected: boolean, limit = false) => h(CardRow, {
    card: toll, width: 110, selected, limit, onPress: () => { picks++; },
  });
  const {id, tap, render, text, get} = await draw(t, row(false));
  const lens = id('details.Toll Station');
  assert.deepEqual([native(lens).style.width, native(lens).style.height], [layout.tap, layout.tap]);
  assert.equal(text(id('card.result')), '+6');
  assert.ok(id('card.result').querySelector('[data-art="production box"]'));
  assert.ok(id('card.result').querySelector('[data-art="megacredits"]'));
  assert.ok(!id('card.picker').contains(id('card.result')));
  await tap('select.Toll Station');
  assert.equal(picks, 1);
  await render(row(true));
  assert.equal(lens, id('details.Toll Station'));
  assert.equal(text(id('card.picker')), 'Selected');
  assert.equal(text(id('card.result')), '+6');
  assert.ok(id('card.result').querySelector('[data-art="production box"]'));
  await tap(lens);
  assert.ok(get('aside'));
  await tap(get('[aria-label="Close details"]'));
  assert.equal(text(id('card.picker')), 'Selected');
  await render(row(false, true));
  await tap(lens);
  assert.equal(get('[aria-label="Select card"]'), null);
  assert.equal(picks, 1);
});

test('a known zero keeps its warning on selection, and expiry does not move the card', async t => {
  const card: Card = {name: 'Media Archives', facts: {result: {
    when: 'play', amount: 0, count: 0, unit: 'megacredits', production: false, basis: 'events played',
  }}};
  const advice: CardAdvice = {playable: true, label: 'Warning. No events have been played.', blockers: [],
    consequence: {kind: 'warning', text: 'Gain 0', icons: ['megacredits'], detail: 'No events played.'}};
  const row = (current: boolean) => h(ProjectAdvice, {value: current ? new Map() : undefined},
    h(CardRow, {card, width: 110, selected: true, onPress() {}, advice: current ? advice : undefined}));
  const {id, text, render, main} = await draw(t, row(true));
  const lens = id('details.Media Archives');
  assert.equal(main.querySelectorAll('[data-id="card.result"]').length, 1);
  assert.equal(text(id('card.result')), '+0');
  assert.ok(id('card.result').contains(id('card.triangle')));
  const area = id('card.hint');
  await act(() => measure(area, 104, 52));
  await render(row(false));
  assert.equal(id('card.result'), null);
  assert.equal(id('card.triangle'), null);
  assert.equal(native(area).style.minHeight, 52);
  assert.equal(id('details.Media Archives'), lens);
  assert.equal(text(id('card.picker')), 'Selected');
});

test('a result preserves limits, timing and blocked status without promising a move', async t => {
  const row = (result: CardResult, fresh = true) => h(ProjectAdvice, {value: fresh ? new Map() : undefined},
    h(CardRow, {card: {name: 'Power Infrastructure', facts: {result}}, width: 110,
      advice: {playable: false, label: 'Blocked', blockers: []}}));
  const result: CardResult = {unit: 'megacredits', when: 'action', limit: true, amount: 2};
  const {id, text, render} = await draw(t, row(result));
  assert.equal(text(id('card.result')), 'ActionUp to+2');
  assert.equal(text(id('card.hint')), 'Blocked');
  assert.equal(id('card.picker'), null);
  await render(row({...result, when: 'copy', production: true, limit: false}));
  assert.equal(text(id('card.result')), 'Copy+2');
  assert.ok(id('card.result').querySelector('[data-art="production box"]'));
  await render(row({...result, amount: NaN}));
  assert.equal(id('card.result'), null);
  await render(row({...result, when: 'played', limit: false}, false));
  assert.equal(text(id('card.result')), 'On play · 2 M€');
});

test('a recorded production change preserves its timing and uses the printed box', async t => {
  const card = {...toll, facts: {result: {...toll.facts!.result!, when: 'played' as const}}};
  const {id, text} = await draw(t, h(CardRow, {card, width: 110, played: true}));
  assert.equal(text(id('card.result')), 'On play+6');
  assert.ok(id('card.result').querySelector('[data-art="production box"]'));
});
