import assert from 'node:assert/strict';
import {test} from 'node:test';
import {act, createElement as h} from 'react';
import type {PlayerView} from '../src/game.ts';
import {draw, measure, native} from './draw.ts';

const {default: PlayMap} = await import('../src/PlayMap.tsx');

for (const width of [375, 440]) {
  test('E5 leaves space below the D5 seat at Fit and Zoom on ' + width, async t => {
    const spaces = Array.from({length: 61}, (_, i) => {
      const id = String(i + 3);
      if (id === '25') return {id, a9: 'D5', spaceType: 'land', bonus: [], tileType: 3, color: 'red'};
      if (id === '33') return {id, a9: 'E5', spaceType: 'ocean', bonus: [2, 2]};
      return {id, spaceType: 'land', bonus: []};
    });
    const view = {players: [{name: 'sol', color: 'red'}], game: {spaces, gameOptions: {boardName: 'Tharsis'}}} as unknown as PlayerView;
    const {id, tap, get} = await draw(t, h(PlayMap, {
      view, allowed: ['33'], selected: '33', contributors: ['25'], onPick: () => assert.fail(),
    }));
    await act(() => measure(id('map.board'), width - 32, 400));
    function check(size: number) {
      const seat = id('map.25').lastElementChild!;
      const ocean = id('map.33');
      const badge = native(ocean.querySelector('[data-icon="checkmark"]')!.parentElement!).style;
      assert.equal(native(ocean).style.width, size);
      assert.equal(seat.textContent, '1');
      assert.equal(ocean.querySelectorAll('[data-art="plants"]').length, 2);
      assert.ok(native(seat).style.bottom + badge.top >= 2, 'separate the seat rim and check');
      assert.ok(badge.top + badge.height <= native(ocean).style.height / 2, 'stay above the printed plants');
    }
    check(Math.floor((width - 32) / 9));
    await tap(get('[aria-label="Zoom"]'));
    check(56);
  });
}
