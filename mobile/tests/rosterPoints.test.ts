import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createElement as h} from 'react';
import {draw, native, screen} from './draw.ts';
import type {PlayerView} from '../src/game.ts';

const {BoardSummary, Waiting} = await import('../src/Players.tsx');
const {GameHeader} = await import('../src/GameHeader.tsx');
const {AllPlayers} = await import('../src/PlayerComparison.tsx');
const {default: ReviewSheet} = await import('../src/ReviewSheet.tsx');

test('My board uses the public final score after reopening and never falls back to private points', async t => {
  const seat = {name: 'Luna', color: 'blue', terraformRating: 26, cardsInHandNbr: 2};
  const points = {total: 47, terraformRating: 26, milestones: 0, awards: 0, greenery: 0, city: 0, victoryPoints: 21};
  const player = {...seat, victoryPointsBreakdown: {...points, total: 915}};
  const view = {color: 'blue', players: [seat], thisPlayer: player,
    game: {phase: 'action', gameOptions: {showVP: 'yours'}, passedPlayers: []}} as unknown as PlayerView;
  const board = () => h(BoardSummary, {view, player: view.thisPlayer, select() {}});
  const {render, text} = await draw(t, board());
  assert.match(text(), /My board.*915 VP/);
  view.game.phase = 'end';
  await render(board());
  assert.match(text(), /VP unavailable/);
  assert.doesNotMatch(text(), /915|Score breakdown/);
  await render(null);
  view.players[0].victoryPointsBreakdown = points;
  await render(board());
  assert.match(text(), /My board.*47 VP.*Score breakdown.*21 VP/);
  assert.doesNotMatch(text(), /915/);
  view.players[0].name = 'Fern';
  await render(board());
  assert.doesNotMatch(text(), /My board|47 VP|915|Score breakdown/);
});

for (const width of [375, 440]) {
  test('reopened boards show a complete final breakdown or just the public total at ' + width, async t => {
    screen.width = width;
    const points = {total: 47, terraformRating: 30, milestones: 5, awards: 0, greenery: 6, city: 7, victoryPoints: -1};
    const owner = {name: 'Luna', color: 'blue', terraformRating: 30, cardsInHandNbr: 2, victoryPointsBreakdown: points};
    const view = {color: 'blue', thisPlayer: {...owner}, players: [owner, {...owner, name: 'Fern', color: 'green'}],
      game: {phase: 'end'}} as unknown as PlayerView;
    const {render, text, main, get, id} = await draw(t, null);
    for (const player of [view.thisPlayer, view.players[1]]) {
      const seat = view.players.find(p => p.color === player.color)!;
      const board = () => h(BoardSummary, {view, player, select() {}});
      const review = () => h(ReviewSheet, {view, close() {}});
      await render(review());
      assert.ok(get('[aria-label="' + seat.name + ', Cards, -1 VP"]'));
      assert.ok(get('[aria-label="' + seat.name + ', Awards, 0 VP"]'));
      await render(board());
      assert.match(text(), /47 VP.*Score breakdown.*Awards0 VP.*Cards-1 VP/);
      for (const city of [undefined, 6.5, 27]) {
        await render(null);
        seat.victoryPointsBreakdown = {...points};
        Object.assign(seat.victoryPointsBreakdown, {city});
        await render(board());
        assert.match(text(), /47 VP/);
        assert.equal(text().split('Breakdown unavailable').length, 2);
        const labels = [...main.querySelectorAll('[aria-label]')].map(node => node.getAttribute('aria-label'));
        assert.doesNotMatch(text() + labels.join(), /Score breakdown|Cities|Cards|Milestones|point sources|undefined VP|NaN/);
        await render(review());
        const cells = main.querySelectorAll<HTMLElement>('[aria-label^="' + seat.name + ', "][aria-label$=", Unavailable"]');
        assert.deepEqual([...cells].map(cell => cell.getAttribute('aria-label')),
          ['Terraform rating', 'Milestones', 'Awards', 'Greenery', 'Cities', 'Cards']
            .map(category => seat.name + ', ' + category + ', Unavailable'));
        for (const cell of cells) {
          assert.equal(text(cell), '?');
          assert.equal(Reflect.get(native(cell), 'tabIndex'), 0);
          assert.ok(!cell.querySelector('[aria-label]'));
          assert.equal(Reflect.get(native(cell.firstElementChild!), 'tabIndex'), undefined);
        }
        assert.equal(text().split(seat.name + ' · Breakdown unavailable').length, 2);
        assert.ok(get('[aria-label="' + seat.name + ', Total VP, 47"]'));
        screen.fontScale = 2;
        await render(review());
        assert.equal(text(id('review.' + seat.color)).split('Breakdown unavailable').length, 2);
        assert.ok(!main.querySelector('[aria-label$=", Unavailable"]'));
        screen.fontScale = 1;
      }
      seat.victoryPointsBreakdown = points;
      await render(null);
    }
  });

  test('a reassigned seat shows only valid public totals at ' + width, async t => {
    screen.width = width;
    const player = {name: 'Luna', color: 'blue', megacredits: 10, terraformRating: 26, cardsInHandNbr: 2,
      victoryPointsBreakdown: {total: 47}};
    const view = {
      color: player.color, thisPlayer: {...player, name: 'Sol', victoryPointsBreakdown: {total: 915}},
      players: [player, {...player, name: 'Fern', color: 'green', victoryPointsBreakdown: {total: 42}}],
      game: {phase: 'action', gameOptions: {showVP: 'yours'}, passedPlayers: []},
    } as unknown as PlayerView;
    const {id, text, render} = await draw(t, null);
    async function check(total: 'Hidden' | 'unavailable' | '47', source = view) {
      await render(h(GameHeader, {view: source, player: source.thisPlayer, title: 'Test', busy: false, onBack() {}}));
      const label = id('seat.blue').getAttribute('aria-label')!;
      if (total === 'Hidden') assert.doesNotMatch(label, /victory points|915|47/);
      else assert.match(label, total === '47' ? /47 victory points/ : /victory points unavailable/);
      assert.doesNotMatch(text(), /47\.5|915/);
      await render(h(AllPlayers, {view: source, select() {}}));
      const cell = id('comparison.blue.vp');
      assert.ok(id('comparison.row.blue').getAttribute('aria-label')!.includes('Victory points ' + total));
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
