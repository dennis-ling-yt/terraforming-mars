import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createElement as h} from 'react';
import type {PlayerView} from '../src/game.ts';
import {draw, native, screen} from './draw.ts';

const {Platform} = await import('react-native');
const {AllPlayers} = await import('../src/PlayerComparison.tsx');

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
    const {id, text, render} = await draw(t, h(AllPlayers, {view, select() {}}));
    for (const fontScale of [1, 1.6, 2, 1]) {
      screen.fontScale = fontScale;
      await render(h(AllPlayers, {view, select() {}}));
      for (const key of ['tr', 'hand', 'played', 'megacredits', 'vp']) {
        const heading = id('comparison.sort.' + key);
        for (const color of colors) {
          const cell = id('comparison.' + color + '.' + key);
          assert.equal(native(cell).style.width, native(heading).style.width);
          assert.equal(native(cell).style.alignItems, 'center');
          assert.equal(native(cell).style.justifyContent, 'center');
          assert.ok(native(heading).style.width >= 44);
        }
      }
      assert.equal(text(id('comparison.green.vp')), 'Hidden');
      assert.equal(text(id('comparison.black.vp')), '26');
    }
  });
}
