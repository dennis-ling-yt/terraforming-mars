import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createElement as h} from 'react';
import {draw, native, screen} from './draw.ts';
import type {PlayerView} from '../src/game.ts';

const {BoardSummary, Waiting} = await import('../src/Players.tsx');
const {GameHeader} = await import('../src/GameHeader.tsx');
const {PlayerComparison} = await import('../src/PlayerComparison.tsx');

for (const width of [375, 440]) {
  test('a reassigned seat shows only valid public totals at ' + width, async t => {
    screen.width = width;
    const player = {name: 'Luna', color: 'blue', megacredits: 10, terraformRating: 26, cardsInHandNbr: 2,
      victoryPointsBreakdown: {total: 47}};
    const view = {
      color: player.color, thisPlayer: {...player, name: 'Sol', victoryPointsBreakdown: {total: 915}},
      players: [player, {...player, name: 'Fern', color: 'green', victoryPointsBreakdown: {total: 42}}],
      game: {phase: 'action', gameOptions: {showVP: 'yours'}, passedPlayers: []},
    } as unknown as PlayerView;
    const {id, text, render, get} = await draw(t, null);
    async function check(total: 'Hidden' | 'unavailable' | '47', source = view) {
      await render(h(GameHeader, {view: source, player: source.thisPlayer, title: 'Test', busy: false, onBack() {}}));
      const label = id('seat.blue').getAttribute('aria-label')!;
      if (total === 'Hidden') assert.doesNotMatch(label, /victory points|915|47/);
      else assert.match(label, total === '47' ? /47 victory points/ : /victory points unavailable/);
      assert.doesNotMatch(text(), /47\.5|915/);
      await render(h(PlayerComparison, {view: source}));
      const cell = get('[aria-label="Luna, Victory points, ' + total + '"]');
      assert.equal(text(cell), total === 'unavailable' ? '?' : total);
    }

    await check('Hidden');
    view.game.gameOptions.showVP = 'all';
    await check('47');
    view.game.phase = 'end';
    await check('47');
    player.victoryPointsBreakdown.total = 47.5;
    await check('unavailable');

    const fail = () => assert.fail('unavailable seat opened');
    await render(h(Waiting, {view, onPlayers: fail, onCards: fail, onMars: fail, onRematch: fail, onActivity: fail}));
    assert.ok(!id('review.open'));
    assert.match(text(), /Ranking unavailable/);
    assert.doesNotMatch(text(), /wins|tied|#1|47\.5|915/);
    assert.ok(Reflect.get(native(id('player.blue')), 'accessibilityState').disabled);
    await render(h(BoardSummary, {view, player: view.players[0], select: fail}));
    assert.match(text(), /VP unavailable/);
    assert.doesNotMatch(text(), /47\.5|915|Score breakdown/);
    assert.ok(!id('score.summary'));

    const rival = {...view, color: 'green', thisPlayer: {...view.thisPlayer, ...view.players[1]}};
    await check('unavailable', rival);
    player.victoryPointsBreakdown.total = 47;
    await check('47', rival);
  });
}
