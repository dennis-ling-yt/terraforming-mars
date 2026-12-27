import assert from 'node:assert/strict';
import {test} from 'node:test';
import {act, createElement as h} from 'react';
import type {PlayerView} from '../src/game.ts';
import {draw, measure, native, screen} from './draw.ts';

const {Platform, StyleSheet} = await import('react-native');
const {PlayerComparison} = await import('../src/PlayerComparison.tsx');

for (const width of [375, 440]) {
  test('web Overview aligns every seat and label as text grows and shrinks at ' + width, async t => {
    const original = Platform.OS;
    Object.assign(Platform, {OS: 'web'});
    t.after(() => {Object.assign(Platform, {OS: original});});
    Object.assign(screen, {width, fontScale: 1});
    const colors = ['red', 'green', 'yellow', 'blue', 'black'];
    const players = colors.map((color, i) => ({color, name: ['atlas', 'alexandramontgomery', 'terra', 'ares', 'sol'][i],
      victoryPointsBreakdown: {total: 26}, terraformRating: 20, cardsInHandNbr: 4}));
    const view = {players, color: 'black', thisPlayer: players[4], game: {phase: 'action', gameOptions: {showVP: 'yours'}}} as PlayerView;
    const {id, text, render} = await draw(t, h(PlayerComparison, {view}));
    const columns = ['labels', ...colors].map(key => Array.from(id('comparison.' + key).children).slice(1));
    const minimum = width === 375 ? 27 : 31;
    for (const height of [32, 20]) {
      await act(() => {
        columns.forEach((column, seat) => {
          assert.equal(column.length, 9);
          column.forEach((cell, i) => {
            const value = i === 0 && seat < 5 ? height - 4 : height;
            const content = cell.firstElementChild!;
            if (typeof native(content).onLayout === 'function') measure(content, 100, seat ? value : i === 3 ? height + 2 : height - 5);
          });
        });
      });
      for (const column of columns) {
        column.forEach((cell, i) => {
          const extra = i === 2 ? StyleSheet.hairlineWidth : i === 3 ? 2 : 0;
          assert.equal(native(cell).style.minHeight, Math.max(minimum, height + extra));
        });
      }
      assert.equal(text(id('comparison.green.vp')), 'Hidden');
      assert.equal(text(id('comparison.black.vp')), '26');
    }
    const middle = columns[3][1].firstElementChild!;
    for (const height of [39, 20]) {
      await act(() => measure(middle, 100, height));
      for (const column of columns) assert.equal(native(column[1]).style.minHeight, Math.max(minimum, height));
    }
    for (const height of [31.4, 20]) {
      Object.assign(middle, {getBoundingClientRect: () => ({height})});
      const event = {nativeEvent: {target: middle, layout: {width: 100, height: Math.round(height)}}};
      await act(() => native(middle).onLayout(event));
      for (const column of columns) assert.equal(native(column[1]).style.minHeight, Math.max(minimum, Math.ceil(height)));
    }
    screen.fontScale = 1.6;
    await render(h(PlayerComparison, {view}));
    assert.equal(id('comparison.scroll'), null);
    assert.equal(native(id('comparison.black.tr').lastElementChild!).onLayout, undefined);
    Object.assign(Platform, {OS: 'ios'});
    screen.fontScale = 1;
    await render(h(PlayerComparison, {view}));
    assert.equal(native(id('comparison.black.tr').firstElementChild!).onLayout, undefined);
    assert.equal(native(id('comparison.black.tr')).style.minHeight, minimum);
  });
}
