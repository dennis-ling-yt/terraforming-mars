import assert from 'node:assert/strict';
import {test} from 'node:test';
import {act, createElement as h} from 'react';
import {draw, measure, native} from './draw.ts';
import type {Card, CardResult, Prompt} from '../src/game.ts';
import type {CardAdvice} from '../src/cardAdvice.ts';

const {CardRow, ProjectAdvice} = await import('../src/CardRow.tsx');
const {RankPack} = await import('../src/RankPack.tsx');

const toll: Card = {name: 'Toll Station', facts: {result: {
  when: 'play', unit: 'megacredits', amount: 6, production: true, basis: 'rival space tags', count: 6,
}}};

function strip(button: HTMLElement) {
  const {width, height} = native(button).style;
  assert.deepEqual([width, height], ['100%', 28]);
  assert.ok(button.querySelector('[data-icon="information-circle-outline"]'));
}

test('a full-width strip inspects a selection without unchecking it, even at the limit', async t => {
  let picks = 0;
  const row = (selected: boolean, limit = false) => h(CardRow, {
    card: toll, width: 110, selected, limit, onPress: () => { picks++; },
  });
  const {id, tap, render, text, get} = await draw(t, row(false));
  const lens = id('details.Toll Station');
  strip(lens);
  assert.equal(id('card.checked'), null);
  await tap('select.Toll Station');
  assert.equal(picks, 1);
  await render(row(true));
  assert.equal(lens, id('details.Toll Station'));
  assert.ok(id('card.checked').querySelector('[data-icon="checkmark"]'));
  assert.match(id('select.Toll Station').getAttribute('aria-label')!, /Undo selection/);
  assert.equal(text(id('card.result')), '+6prod.');
  assert.ok(id('card.result').querySelector('[data-art="megacredits"]'));
  await tap(lens);
  assert.ok(get('aside'));
  await tap(get('[aria-label="Close details"]'));
  assert.ok(id('card.checked'));
  await render(row(false, true));
  await tap(lens);
  assert.equal(get('[aria-label="Select card"]'), null);
  assert.equal(picks, 1);
});

test('a known zero keeps its warning on selection and disappears when stale', async t => {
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
  assert.equal(native(id('card.result')).style.backgroundColor, '#fff0c7');
  assert.ok(id('card.triangle'));
  const status = id('card.hint');
  await act(() => measure(status, 104, 30));
  await render(row(false));
  assert.equal(id('card.result'), null);
  assert.equal(id('card.triangle'), null);
  assert.equal(native(status).style.minHeight, 30);
  assert.equal(id('details.Media Archives'), lens);
  assert.ok(id('card.checked'));
});

test('a result preserves limits, timing, and blocked status without promising a move', async t => {
  const row = (result: CardResult, fresh = true) => h(ProjectAdvice, {value: fresh ? new Map() : undefined},
    h(CardRow, {card: {name: 'Power Infrastructure', facts: {result}}, width: 110,
      advice: {playable: false, label: 'Blocked', blockers: []}}));
  const result: CardResult = {unit: 'megacredits', when: 'action', limit: true, amount: 2};
  const {id, text, render} = await draw(t, row(result));
  assert.equal(text(id('card.result')), 'ActionUp to+2');
  assert.equal(text(id('card.hint')), 'Blocked');
  assert.equal(id('card.picker'), null);
  await render(row({...result, when: 'copy', production: true, limit: false}));
  assert.equal(text(id('card.result')), 'Copy+2prod.');
  await render(row({...result, amount: NaN}));
  assert.equal(id('card.result'), null);
  await render(row({...result, when: 'played', limit: false}, false));
  assert.equal(text(id('card.result')), 'On play · 2 M€');
});

test('ranking shares the payout and independent inspection strip without changing the order', async t => {
  const prompt: Prompt = {type: 'rankPack', title: 'Rank your top pick first', buttonLabel: 'Lock pack',
    index: 0, total: 2, generation: 1, cards: [toll, {name: 'Mine'}]};
  const changes: string[][] = [];
  const {id, tap, text, get} = await draw(t, h(RankPack, {
    prompt, order: [], active: true, clearance: 0, busy: false, refresh: undefined,
    change: next => changes.push(next), submit: () => assert.fail('Unexpected submission'),
  }));
  strip(id('details.Toll Station'));
  assert.equal(text(id('card.result')), '+6prod.');
  await tap('details.Toll Station');
  await tap(get('[aria-label="Close details"]'));
  assert.deepEqual(changes, []);
  await tap('rank.Toll Station');
  assert.deepEqual(changes, [['Toll Station']]);
});
