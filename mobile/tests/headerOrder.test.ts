import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createElement as h} from 'react';
import {draw, native, screen} from './draw.ts';
import type {PlayerView} from '../src/game.ts';

const {Seats} = await import('../src/Players.tsx');
const {phoneScale} = await import('../src/design.ts');
const {nameWidth} = await import('../src/shortName.ts');

function game(count: number) {
  const players = ['red', 'yellow', 'green', 'black', 'blue'].slice(0, count).map((color, i) => ({
    color, name: ['sol', 'luna', 'ares', 'terra', 'atlas'][i], terraformRating: 20 + i, victoryPointsBreakdown: {total: 31 + i},
  }));
  return {players, color: 'red', thisPlayer: players[0], game: {generation: 1, phase: 'action',
    gameOptions: {showVP: 'yours'}, passedPlayers: []}} as unknown as PlayerView;
}

test('header positions follow generation order, including players who already passed', async t => {
  const view = game(5);
  const row = () => h(Seats, {view: structuredClone(view), player: view.thisPlayer});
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
  await check(view, true);
  screen.fontScale = 2;
  await check(view, false);
});

for (const count of [2, 3, 5]) {
  test('a pass keeps the strip height and the order at ' + count + ' players', async t => {
    screen.width = 440;
    const view = game(count);
    const row = () => h(Seats, {view: structuredClone(view), player: view.thisPlayer});
    const {id, render, text} = await draw(t, row());
    const size = () => native(id('seat.red')).style;
    const before = size();
    view.game.passedPlayers = ['red', 'yellow'];
    await render(row());
    assert.deepEqual(size(), before);
    assert.ok(before.paddingBottom === (String(before.flexDirection) === 'row' ? 24 : 22) && !before.paddingTop);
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

for (const [width, fontScale, showVP] of [
  [375, 1, 'yours'],
  [375, 1.353, 'yours'],
  [440, 1.353, 'all'],
] as const) {
  test('names fit beside their circles at ' + width + ', text ' + fontScale + ', VP ' + showVP, async t => {
    Object.assign(screen, {width, fontScale});
    const view = game(5);
    view.game.gameOptions.showVP = showVP;
    ['Brave', 'First', 'Fourth', 'Fifth'].forEach((name, i) => Object.assign(view.players[i + 1], {name: 'Alexanderthe' + name}));
    const {id} = await draw(t, h(Seats, {view, player: view.thisPlayer}));
    for (const {color} of view.players) {
      const ring = id('order.ring.' + color);
      const name = native(ring.nextElementSibling!);
      const room = native(id('seat.' + color)).style.width - native(ring).style.width - 3;
      assert.ok(nameWidth(ring.nextElementSibling!.textContent!) * name.style.fontSize * phoneScale(width) * fontScale <= room);
    }
  });
}

for (const [name, scrolls] of [['Alexandertheold', true], ['borealis', false], ['mmonster', false]] as const) {
  test('large text ' + (scrolls ? 'scrolls the strip before it squeezes look-alike names' : 'keeps every seat in view with one ' + name), async t => {
    Object.assign(screen, {width: 375, fontScale: 1.353});
    const view = game(5);
    if (scrolls) view.players[2].name = 'AlexandertheGreat';
    view.players[1].name = name;
    const {id} = await draw(t, h(Seats, {view, player: view.thisPlayer}));
    assert.equal(!!id('cards.overflow'), scrolls);
    assert.match(id('order.ring.yellow').nextElementSibling!.textContent!, scrolls ? /^Al.*….+/ : /^(bo.*…|mm…?)$/);
  });
}

test('the public score key follows the scores without a pass line', async t => {
  screen.width = 440;
  const view = game(5);
  view.game.gameOptions.showVP = 'all';
  view.game.passedPlayers = ['yellow'];
  const {id} = await draw(t, h(Seats, {view, player: view.thisPlayer}));
  assert.equal(native(id('game.scoreKey')).style.marginBottom, native(id('seat.red')).style.paddingBottom + 2);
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
  test('at ' + width + ' private VP follows generation and You stays above TR with ' + count + ' players', async t => {
    Object.assign(screen, {width, fontScale: 1});
    const view = game(count);
    view.thisPlayer.terraformRating = 48;
    view.thisPlayer.victoryPointsBreakdown.total = 88;
    const header = (roster = false) => h(GameHeader, {view, player: view.thisPlayer, title: 'Game', busy: false, roster, onBack() {}});
    const {id, render, text} = await draw(t, header());
    assert.ok(!id('cards.overflow'));
    assert.equal(text(id('game.ownScore')), '88 VP');
    assert.match(text(id('seat.red')), /You48 TR/);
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
    assert.equal(text(id('game.ownScore')), '88 VP');
    await render(h(Seats, {view, player: view.thisPlayer, draft: {ordered: true}}));
    assert.match(text(id('seat.red')), /You48 TR/);
    assert.ok(!id('cards.overflow'));
  });
}

test('unordered Draft seats inset the divider at both ends', async t => {
  const view = game(2);
  const {id} = await draw(t, h(Seats, {view, player: view.thisPlayer, draft: {ordered: false}}));
  const divider = native(id('seat.yellow').firstElementChild!).style;
  assert.equal(divider.top, 4);
  assert.equal(divider.bottom, 4);
});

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
    const row = () => h(Seats, {view: structuredClone(view), player: view.thisPlayer});
    screen.width = width;
    const {id, text, render} = await draw(t, row());
    for (const fontScale of [1, 1.6]) {
      screen.fontScale = fontScale;
      await render(row());
      assert.match(text(id('seat.yellow')), /^2a.*…y1/);
      assert.match(text(id('seat.green')), /^3a.*…y2/);
      assert.match(id('seat.yellow').getAttribute('aria-label')!, /^alexandramontgomery1,/);
      assert.match(id('seat.green').getAttribute('aria-label')!, /^alexandramontgomery2,/);
    }
  });
}

for (const width of [375, 440]) {
  test('private points follow generation beside the tracks at both text settings at ' + width, async t => {
    const view = game(2);
    const row = () => h(GameHeader, {view: structuredClone(view), player: view.thisPlayer, title: 'Table', busy: false, onBack() {}});
    const {id, render, text} = await draw(t, row());
    for (const fontScale of [1, 1.6]) {
      Object.assign(screen, {width, fontScale});
      for (const policy of ['yours', 'all', 'none'] as const) {
        view.game.gameOptions.showVP = policy;
        await render(row());
        const mine = id('seat.red');
        assert.equal(id('order.ring.red').nextElementSibling!.textContent, 'You');
        assert.match(mine.getAttribute('aria-label')!, /sol .*you/i);
        assert.equal(text(mine).includes('31'), policy === 'all');
        assert.equal(text(id('seat.yellow')).includes('32'), policy === 'all');
        assert.equal(!!id('game.ownScore'), policy === 'yours');
        assert.equal(mine.getAttribute('aria-label')!.includes('victory points'), policy === 'all');
        if (policy === 'yours') {
          assert.equal(id('game.phase').nextElementSibling, id('game.ownScore'));
          assert.equal(text(id('game.ownScore')), '31 VP');
          assert.equal(id('game.ownScore').getAttribute('aria-label'), 'Your score, 31 victory points');
        }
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

test('zero is a private score, missing points and a missing seat leave no score field', async t => {
  Object.assign(screen, {width: 375, fontScale: 1});
  const view = game(5);
  view.game.generation = 12;
  const row = () => h(GameHeader, {view: structuredClone(view), player: view.thisPlayer, title: 'Table', busy: false, onBack() {}});
  view.thisPlayer.victoryPointsBreakdown.total = 128;
  const {id, text, render} = await draw(t, row());
  assert.match(text(id('game.stats')), /^G12128 VP/);
  view.thisPlayer.victoryPointsBreakdown.total = 0;
  await render(row());
  assert.equal(text(id('game.ownScore')), '0 VP');
  view.thisPlayer.victoryPointsBreakdown.total = NaN;
  await render(row());
  assert.ok(!id('game.ownScore'));
  assert.match(text(id('seat.red')), /You20 TR/);
  view.thisPlayer.victoryPointsBreakdown.total = 128;
  view.players = view.players.slice(1);
  await render(row());
  assert.ok(!id('game.ownScore'));
});
