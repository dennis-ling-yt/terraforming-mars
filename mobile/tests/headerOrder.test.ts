import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createElement as h} from 'react';
import {draw, native, screen} from './draw.ts';
import type {PlayerView} from '../src/game.ts';

const {Seats} = await import('../src/Players.tsx');

function game(count: number) {
  const players = ['red', 'yellow', 'green', 'black', 'blue'].slice(0, count).map((color, i) => ({
    color, name: ['sol', 'luna', 'ares', 'terra', 'atlas'][i], terraformRating: 20 + i, victoryPointsBreakdown: {total: 31 + i},
  }));
  return {players, color: 'red', thisPlayer: players[0], game: {generation: 1, phase: 'action',
    gameOptions: {showVP: 'yours'}, passedPlayers: []}} as unknown as PlayerView;
}

test('header positions follow generation order, including players who already passed', async t => {
  const view = game(5);
  const row = () => h(Seats, {view, player: view.thisPlayer});
  const {id, text, render} = await draw(t, row());
  for (const phase of ['action', 'production', 'research', 'drafting', 'end']) {
    view.game.phase = phase;
    view.game.passedPlayers = ['green'];
    await render(row());
    for (const [i, player] of view.players.entries()) {
      assert.equal(text(id('order.ring.' + player.color)), String(i + 1));
      assert.match(id('seat.' + player.color).getAttribute('aria-label')!, new RegExp('Position ' + (i + 1) + ' of 5'));
    }
    view.players.push(view.players.shift()!);
    view.game.generation++;
  }
});

test('the whole strip uses a single line only when every identity and score fits', async t => {
  screen.width = 440;
  const row = (view: PlayerView) => h(Seats, {view, player: view.thisPlayer});
  const view = game(2);
  const {id, render} = await draw(t, row(view));
  async function check(view: PlayerView, inline: boolean) {
    await render(row(view));
    for (const player of view.players) {
      const seat = id('seat.' + player.color);
      assert.equal(String(native(seat).style.flexDirection) === 'row', inline);
      assert.ok(native(seat).style.minHeight >= 44);
      if (player.color !== 'red') assert.doesNotMatch(seat.getAttribute('aria-label')!, /victory/);
    }
  }
  await check(view, true);
  await check(game(5), false);
  screen.fontScale = 1.8;
  await check(view, false);
});
