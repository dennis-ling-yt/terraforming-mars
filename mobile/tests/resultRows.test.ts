import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createElement as h} from 'react';
import type {PlayerView, PublicPlayer} from '../src/game.ts';
import {draw, native, screen} from './draw.ts';

const {AllPlayers} = await import('../src/PlayerComparison.tsx');
const {Waiting} = await import('../src/Players.tsx');

for (const width of [375, 440]) {
  for (const fontScale of [1, 2.35]) {
    test('final scores and Compare players at ' + width + ' and scale ' + fontScale, async t => {
      Object.assign(screen, {width, fontScale});
      const players = ['blue', 'green', 'yellow', 'red'].map((color, i) => ({
        color, name: ['Sol', 'Ceres', 'Atlas', 'Moonlit Expedition'][i], terraformRating: 31 + i,
        victoryPointsBreakdown: {total: 51 - i}, megacredits: 10,
      } as PublicPlayer));
      const view = {players, color: 'blue', thisPlayer: players[0], game: {phase: 'end'}} as PlayerView;
      const boards: Array<string> = [];
      const select = (player?: PublicPlayer) => boards.push(player?.color ?? 'all');
      const {id, render, tap, main, get} = await draw(t, h(Waiting, {
        view, onPlayers: select, onCards: assert.fail, onActivity: assert.fail, onMars: assert.fail, onRematch: assert.fail,
      }));
      function check(place: string) {
        const row = id('player.red');
        assert.equal(row.getAttribute('aria-label'), place + 'Moonlit Expedition, Seat 1, 34 TR, 48 VP');
        assert.equal(main.querySelectorAll('[data-id="player.red"]').length, 1);
        assert.equal(row.querySelector('button'), null);
        const [title, tr, vp] = row.querySelectorAll('span');
        assert.equal(title.textContent, place + 'Moonlit Expedition');
        assert.equal(tr.textContent, '34 TR');
        assert.equal(vp.textContent, '48 VP');
        assert.equal(tr.parentElement, vp.parentElement);
        assert.equal(title.parentElement === tr.parentElement, fontScale === 1);
        if (fontScale > 1) assert.notEqual(native(vp).style.maxWidth, '42%');
      }
      check('#4  ');
      assert.ok(get('[aria-label="Rematch"]') && get('[aria-label="View players"]'));
      await tap('player.red');
      assert.deepEqual(boards, ['red']);
      await render(h(AllPlayers, {view, select}));
      await tap('comparison.sort.tr');
      assert.equal(get('[data-id^="comparison.row."]'), id('comparison.row.red'));
      assert.match(id('comparison.row.red').getAttribute('aria-label')!, /Moonlit Expedition, Seat 1, Terraform rating 34/);
      await render(h(AllPlayers, {view: {...view, color: ''}, select}));
      assert.equal(Reflect.get(native(id('comparison.row.red')), 'accessibilityState').disabled, true);
      await tap('comparison.row.red');
      assert.deepEqual(boards, ['red']);
    });
  }
}
