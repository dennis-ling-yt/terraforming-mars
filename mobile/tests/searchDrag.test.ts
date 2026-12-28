import assert from 'node:assert/strict';
import {test} from 'node:test';
import {act, createElement as h} from 'react';
import {draw, native, screen} from './draw.ts';
import {defaults, filterCards} from '../src/filterCards.ts';
import type {GridScroll} from '../src/Mosaic.tsx';

const {CardFilters} = await import('../src/CardFilters.tsx');

for (const [width, full, typing] of [[375, 401, 215], [440, 618, 371]]) {
  const offset = 184.5;
  test('the first drag can move past the resting search position on ' + width, async t => {
    Object.assign(screen, {width, fontScale: 1.6});
    let height = 0;
    const anchor = {offset: 0};
    const node = {
      getInnerViewRef: () => node, getBoundingClientRect: () => ({height: full}),
      measure: (done: (...values: number[]) => void) => done(0, 0, width, typing),
      scrollTo: ({y}: {y: number}) => {anchor.offset = y;},
    };
    const scroll = {ref: {current: node}, anchor, clearance: 0,
      setSearchHeight: (h: number) => {height = h;}} as unknown as GridScroll;
    const {id, tap} = await draw(t, h(CardFilters, {mode: 'picker', filters: defaults, scroll, choices: [],
      actions: false, eligible: false, total: 0, change() {}, result: filterCards([], defaults, false)}));
    await tap('filters.search');
    const input = id('filters.query');
    Object.assign(input, {
      isFocused: () => true, getBoundingClientRect: () => ({top: 53}),
      measureLayout: (_: unknown, done: (...values: number[]) => void) => done(0, 184.5, 240, 44),
    });
    await act(() => Reflect.get(native(input), 'onFocus')());
    assert.equal(anchor.offset, offset);
    assert.ok(height - full >= offset + 14.5, 'keyboard resize would reverse the first 14.5 pt of the drag');
  });
}
