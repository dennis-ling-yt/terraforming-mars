import assert from 'node:assert/strict';
import {test, type TestContext} from 'node:test';
import {act, createElement as h} from 'react';
import {draw, measure, native, screen} from './draw.ts';
import type {PublicPlayer} from '../src/game.ts';

const {Inventory} = await import('../src/Players.tsx');

async function strip(t: TestContext, widths: number[]) {
  Object.assign(screen, {width: 375, height: 667, fontScale: 1.35});
  const player = {name: 'Sol', color: 'red', megacredits: 108, steel: 12, titanium: 4, plants: 8, energy: 0, heat: 16} as PublicPlayer;
  const {main} = await draw(t, h(Inventory, {player, rival: false}));
  const cells = Array.from(main.querySelectorAll('[aria-label*=", stock "]'));
  const row = cells[0].parentElement!;
  const positions: number[] = [];
  Object.assign(row, {scrollTo: ({x}: {x: number}) => positions.push(x)});
  await act(() => {
    measure(row.parentElement!, 325, 54);
    cells.forEach((cell, i) => measure(cell, widths[i], 30));
  });
  const event = (name: string, x: number, width: number) => Reflect.get(native(row), name)?.({
    nativeEvent: {contentOffset: {x}, contentSize: {width}, layoutMeasurement: {width: 309}},
  });
  const resize = (width: number) => act(() => measure(cells[5], width, 30));
  return {row, positions, event, resize, cells};
}

test('compact spacing fits all six before reserving the overflow arrow', async t => {
  const {row} = await strip(t, [56, 52, 50, 50, 50, 50]);
  assert.equal(Reflect.get(native(row), 'scrollEnabled'), false);
  assert.equal(Reflect.get(native(row), 'contentContainerStyle').gap, 3);
});

test('the Heat stop follows changed amounts and leaves a reverse drag alone', async t => {
  const {event, resize, positions} = await strip(t, [69, 59.5, 51.5, 57, 57, 63.5]);
  await act(() => {
    event('onScroll', 72, 381);
    event('onMomentumScrollEnd', 72, 381);
  });
  await resize(78.5);
  assert.deepEqual(positions, [134.5]);
  await act(() => event('onScrollBeginDrag', 134.5, 443.5));
  await resize(63.5);
  await act(() => {
    event('onScrollEndDrag', 0, 381);
    event('onMomentumScrollEnd', 0, 381);
  });
  await resize(78.5);
  assert.deepEqual(positions, [134.5]);
});

test('accessibility focus back on Megacredits replaces the remembered Heat stop', async t => {
  const {row, event, cells, positions, resize} = await strip(t, [69, 59.5, 51.5, 57, 57, 63.5]);
  Object.assign(row, {getInnerViewRef: () => row});
  const first = cells[0];
  Object.assign(first, {measureLayout: (_: Element, done: (x: number, y: number, w: number) => void) => done(0, 0, 69)});
  await act(() => {
    event('onMomentumScrollEnd', 72, 381);
    Reflect.get(native(first), 'onFocus')({currentTarget: first});
  });
  await resize(78.5);
  assert.deepEqual(positions, [0]);
});
