import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createElement as h} from 'react';
import {draw, native, screen} from './draw.ts';
import type {GridScroll} from '../src/Mosaic.tsx';
import {defaults, filterCards} from '../src/filterCards.ts';

const {CardFilters} = await import('../src/CardFilters.tsx');

test('search keeps Done below the seat strip when the keyboard leaves room for both rows', async t => {
  screen.fontScale = 1.6;
  let viewport = 206;
  const anchor = {offset: 132};
  const node = {
    getInnerViewRef: () => node,
    measure: (done: (...values: number[]) => void) => done(0, 0, 375, viewport),
    scrollTo: ({y}: {y: number}) => {anchor.offset = y;},
  };
  const scroll = {ref: {current: node}, anchor, clearance: 8} as unknown as GridScroll;
  const {id, tap} = await draw(t, h(CardFilters, {mode: 'played', rival: true, scroll, filters: defaults,
    choices: ['building'], actions: false, eligible: false, total: 0, result: filterCards([], defaults, false), change() {}}));
  await tap('filters.search');
  const input = id('filters.query');
  Object.assign(input, {
    isFocused: () => true,
    measureLayout: (_: unknown, done: (...values: number[]) => void) => done(0, 186, 284, 44),
    getBoundingClientRect: () => ({top: 201 + 186 - anchor.offset}),
  });
  Object.assign(id('filters.done'), {getBoundingClientRect: () => ({top: 201 + 133 - anchor.offset})});
  const focus = Reflect.get(native(input), 'onFocus');
  focus();
  assert.ok(anchor.offset >= 132 && anchor.offset <= 133, String(anchor.offset));
  anchor.offset = 164.5;
  focus();
  assert.equal(anchor.offset, 133);
  viewport = 90;
  focus();
  assert.equal(anchor.offset, 186);
});
