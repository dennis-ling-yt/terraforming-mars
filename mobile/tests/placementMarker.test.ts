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

for (const width of [375, 390, 440]) {
  test('both printed plants stay clear of the check and claim on land at ' + width, async t => {
    const spaces = [
      {id: '25', a9: 'D5', spaceType: 'land', bonus: [2, 2]},
      {id: '26', a9: 'D6', spaceType: 'land', bonus: [2]},
    ];
    const view = {players: [], game: {spaces, gameOptions: {boardName: 'Tharsis'}}} as unknown as PlayerView;
    const page = (selected?: string) => h(PlayMap, {view, allowed: ['25', '26'], selected, onPick: () => assert.fail()});
    const {id, tap, get, render} = await draw(t, page());
    await act(() => measure(id('map.board'), width - 32, 400));
    function plants() {
      const cell = id('map.25');
      const icons = cell.querySelectorAll('[data-art="plants"]');
      assert.equal(icons.length, 2);
      for (const icon of icons) assert.equal(native(icon).style.width, 10);
      const {width, height} = native(cell).style;
      const {top = 0, left = 0} = native(icons[0].parentElement!).style;
      return {x: width / 2 - 10 + left, y: height / 2 - 5 + top};
    }
    for (const color of [undefined, 'red']) {
      Object.assign(spaces[0], {color});
      for (const size of [Math.floor((width - 32) / 9), 56]) {
        await render(page());
        const before = plants();
        await render(page('25'));
        const cell = id('map.25');
        const check = native(cell.querySelector('[data-icon="checkmark"]')!.parentElement!).style;
        assert.equal(native(cell).style.width, size);
        assert.deepEqual(plants(), before);
        assert.ok(before.x + 20 < size - check.right - check.width || before.y > check.top + check.height,
          'right plant must clear the check');
        if (color) {
          const dot = native(cell.lastElementChild!).style;
          assert.ok(before.y + 10 < native(cell).style.height - dot.bottom - dot.height, 'left plant must clear the claim');
        }
        await render(page('26'));
        assert.deepEqual(plants(), before);
        await tap(get(size === 56 ? '[aria-label="Fit"]' : '[aria-label="Zoom"]'));
      }
    }
  });
}

for (const color of [undefined, 'blue']) {
  test('small land pairs keep a point of clearance when ' + (color ? 'claimed' : 'unclaimed'), async t => {
    const spaces = [
      {id: '25', a9: 'D5', spaceType: 'land', bonus: [2, 2], color},
      {id: '26', a9: 'D6', spaceType: 'land', bonus: [2]},
    ];
    const view = {players: [], game: {spaces, gameOptions: {boardName: 'Tharsis'}}} as unknown as PlayerView;
    const page = (selected?: string) => h(PlayMap, {view, allowed: ['25', '26'], selected, onPick: () => assert.fail()});
    const {id, tap, get, render} = await draw(t, page());

    for (const [width, size, print] of [[320, 32, 8], [373, 37, 8], [374, 38, 10], [320, 56, 10]]) {
      await render(page());
      await act(() => measure(id('map.board'), width - 32, 400));
      if (size === 56) await tap(get('[aria-label="Zoom"]'));
      function pair() {
        const icons = id('map.25').querySelectorAll('[data-art="plants"]');
        assert.equal(icons.length, 2);
        for (const icon of icons) assert.equal(native(icon).style.width, print);
        return native(icons[0].parentElement!).style;
      }
      const before = pair();
      await render(page('25'));
      assert.deepEqual(pair(), before);
      const cell = id('map.25');
      const check = native(cell.querySelector('[data-icon="checkmark"]')!.parentElement!).style;
      const {height} = native(cell).style;
      const right = size / 2 + print + (before.left ?? 0);
      const top = (height - print) / 2 + (before.top ?? 0);
      assert.equal(native(cell).style.width, size);
      assert.equal(native(id('map.26').querySelector('[data-art="plants"]')!).style.width, 15);
      assert.equal(check.width, 12);
      assert.ok(right + 1 <= size - check.right - check.width || top >= check.top + check.height + 1);
      if (color) {
        const dot = native(cell.lastElementChild!).style;
        assert.equal(dot.width, 13);
        assert.ok(top + print + 1 <= height - dot.bottom - dot.height);
      }
      await render(page('26'));
      assert.deepEqual(pair(), before);
    }
  });
}
