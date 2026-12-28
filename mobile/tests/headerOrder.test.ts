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
      const ring = id('order.ring.' + player.color);
      const passed = player.color === 'green' && ['action', 'production'].includes(phase);
      assert.equal(text(ring), passed ? '' : String(i + 1));
      assert.equal(!!ring.querySelector('[data-id="seat.check"]'), passed);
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

for (const count of [2, 3, 5]) {
  test('a pass keeps the strip height and the order at ' + count + ' players', async t => {
    screen.width = 440;
    const view = game(count);
    const row = () => h(Seats, {view, player: view.thisPlayer});
    const {id, render, text} = await draw(t, row());
    const size = () => native(id('seat.red')).style;
    const before = size();
    view.game.passedPlayers = ['red', 'yellow'];
    await render(row());
    assert.deepEqual(size(), before);
    assert.ok(before.paddingBottom === 2 && !before.paddingTop);
    assert.doesNotMatch(text(), /Passed/);
    const ring = id('order.ring.red');
    assert.ok(ring.querySelector('[data-id="seat.check"]'));
    assert.ok(!native(ring).style.opacity);
    assert.equal(native(ring.nextElementSibling!).style.opacity, 0.76);
    assert.match(id('seat.red').getAttribute('aria-label')!, /you.*Passed/);
    assert.match(id('seat.yellow').getAttribute('aria-label')!, /Passed/);
    assert.doesNotMatch(id('seat.yellow').getAttribute('aria-label')!, /victory/);
    view.game.passedPlayers = [];
    view.game.generation++;
    await render(row());
    assert.doesNotMatch(text(), /Passed/);
    assert.equal(text(id('order.ring.red')), '1');
  });
}

test('the public score key follows the scores without a pass line', async t => {
  screen.width = 440;
  const view = game(5);
  view.game.gameOptions.showVP = 'all';
  view.game.passedPlayers = ['yellow'];
  const {id} = await draw(t, h(Seats, {view, player: view.thisPlayer}));
  assert.equal(native(id('game.scoreKey')).style.marginBottom, 7);
});

test('inline public scores center their key with the player line', async t => {
  screen.width = 440;
  const view = game(2);
  view.game.gameOptions.showVP = 'all';
  const {id} = await draw(t, h(Seats, {view, player: view.thisPlayer}));
  assert.equal(String(native(id('game.scoreKey')).style.alignSelf), 'center');
});

const {GameHeader} = await import('../src/GameHeader.tsx');
for (const [width, count] of [[375, 4], [375, 5], [440, 4], [440, 5]]) {
  test('at ' + width + ' private VP replaces You and fits above TR and stays out of the globals with ' + count + ' players', async t => {
    Object.assign(screen, {width, fontScale: 1});
    const view = game(count);
    view.thisPlayer.terraformRating = 48;
    view.thisPlayer.victoryPointsBreakdown.total = 88;
    const header = (roster = false) => h(GameHeader, {view, player: view.thisPlayer, title: 'Game', busy: false, roster, onBack() {}});
    const {id, render, text} = await draw(t, header());
    assert.ok(!id('game.ownScore') && !id('cards.overflow'));
    assert.match(text(id('seat.red')), /88 VP48 TR/);
    let used = (count - 1) * 2;
    for (const seat of view.players) {
      const cell = id('seat.' + seat.color);
      used += native(cell).style.width;
      if (seat.color === 'red') continue;
      assert.ok(native(cell).style.width >= 70 * width / 440);
      assert.match(text(cell), new RegExp(seat.name.slice(0, 3)));
      assert.doesNotMatch(cell.getAttribute('aria-label')!, /victory/);
    }
    assert.ok(used <= width - 32);
    await render(header(true));
    assert.ok(!id('game.ownScore'));
    await render(h(Seats, {view, player: view.thisPlayer, draft: {ordered: true}}));
    assert.match(text(id('seat.red')), /88 VP48 TR/);
    assert.ok(!id('cards.overflow'));
  });
}

test('equal Draft seats keep the arrows equally clear of the circles on each side', async t => {
  Object.assign(screen, {width: 440, fontScale: 1});
  const view = game(5);
  const draft = {ordered: true, recipient: view.players[1]};
  const {id} = await draw(t, h(Seats, {view, player: view.thisPlayer, draft}));
  const gaps = view.players.slice(1).flatMap((next, i) => {
    const arrow = native(id('draft.arrow.' + i)).style;
    const left = native(id('seat.' + view.players[i].color)).style.width / 2 - arrow.width - arrow.right;
    const right = native(id('seat.' + next.color)).style.width / 2 + arrow.right;
    return [left, right];
  });
  assert.ok(Math.max(...gaps) - Math.min(...gaps) <= 1);
});

test('three enlarged seats keep the check inside the circle', async t => {
  Object.assign(screen, {width: 440, fontScale: 1.6});
  const view = game(3);
  view.game.passedPlayers = ['yellow'];
  const {id} = await draw(t, h(Seats, {view, player: view.thisPlayer}));
  const ring = id('order.ring.yellow');
  const mark = native(ring.querySelector('[data-id="seat.check"]')!).style;
  assert.ok(mark.borderBottomWidth >= native(ring).style.borderWidth);
  assert.equal(mark.borderBottomWidth, mark.borderLeftWidth);
  assert.ok(Math.hypot(mark.width, mark.height) < native(ring).style.width - 2 * native(ring).style.borderWidth);
  assert.ok(!id('pass.yellow'));
});

for (const width of [375, 440]) {
  test('the player strip leaves the distinguishing digits visible after a common prefix at ' + width, async t => {
    const view = game(5);
    view.game.gameOptions.showVP = 'all';
    view.players[1].name = 'alexandramontgomery1';
    view.players[2].name = 'alexandramontgomery2';
    const row = () => h(Seats, {view, player: view.thisPlayer});
    screen.width = width;
    const {id, text, render} = await draw(t, row());
    for (const fontScale of [1, 1.6]) {
      screen.fontScale = fontScale;
      await render(row());
      assert.match(text(id('seat.yellow')), /^2al…y1/);
      assert.match(text(id('seat.green')), /^3al…y2/);
      assert.match(id('seat.yellow').getAttribute('aria-label')!, /^alexandramontgomery1,/);
      assert.match(id('seat.green').getAttribute('aria-label')!, /^alexandramontgomery2,/);
    }
  });
}

for (const width of [375, 440]) {
  test('private points replace You beside the ring at both text settings at ' + width, async t => {
    const view = game(2);
    const row = () => h(GameHeader, {view, player: view.thisPlayer, title: 'Table', busy: false, onBack() {}});
    const {id, render, text} = await draw(t, row());
    for (const fontScale of [1, 1.6]) {
      Object.assign(screen, {width, fontScale});
      for (const policy of ['yours', 'all', 'none'] as const) {
        view.game.gameOptions.showVP = policy;
        await render(row());
        const mine = id('seat.red');
        assert.equal(id('order.ring.red').nextElementSibling!.textContent, policy === 'yours' ? '31 VP' : 'You');
        assert.match(mine.getAttribute('aria-label')!, /sol .*you/i);
        assert.equal(text(mine).includes('31'), policy !== 'none');
        assert.equal(text(id('seat.yellow')).includes('32'), policy === 'all');
        assert.doesNotMatch(text(id('game.stats')), /You|VP/);
        assert.equal(native(mine).style.flexDirection, native(id('seat.yellow')).style.flexDirection);
        if (fontScale === 1) assert.equal(native(mine).style.flexDirection, 'row');
      }
    }
  });
}

test('enlarged Draft reserves the overflow icon before its font loads', async t => {
  Object.assign(screen, {width: 440, fontScale: 1.6});
  const view = game(5);
  const draft = {ordered: true, recipient: view.players[4]};
  const {id} = await draw(t, h(Seats, {view, player: view.thisPlayer, draft}));
  assert.equal(native(id('cards.overflow')).style.width, 16);
  const stride = Reflect.get(native(id('cards.seats')), 'snapToInterval');
  const gap = stride - native(id('seat.red')).style.width;
  assert.ok(gap + native(id('draft.arrow.1')).style.right >= 2);
});
