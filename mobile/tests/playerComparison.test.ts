import assert from 'node:assert/strict';
import {test} from 'node:test';
import {act, createElement as h} from 'react';
import type {PlayerView, PublicPlayer} from '../src/game.ts';
import {c, playerColors} from '../src/design.ts';
import {review} from '../src/gameReview.ts';
import {serviceClock} from '../src/serviceClock.ts';
import {draw, native, renders, screen} from './draw.ts';

const {AllPlayers} = await import('../src/PlayerComparison.tsx');

function game(count = 3) {
  const players = ['red', 'green', 'yellow', 'blue', 'black'].slice(0, count).map((color, i) => ({
    color, name: ['Sol', 'Nova', 'Luna', 'lunar_cartographer', 'Iris'][i],
    victoryPointsBreakdown: {total: 750 + i}, terraformRating: 28 + i, cardsInHandNbr: i,
    megacredits: 23, steel: 4, titanium: 0, plants: 5, energy: 1, heat: 8,
    megacreditProduction: -1, steelProduction: 2, titaniumProduction: 0,
    plantProduction: 3, energyProduction: 1, heatProduction: 2,
  } as PublicPlayer));
  return {players, color: 'red', thisPlayer: {...players[0], victoryPointsBreakdown: {total: 0}},
    cardsInHand: [{name: 'Private card'}], game: {generation: 8, phase: 'action', gameOptions: {showVP: 'all'}},
  } as PlayerView;
}

const label = (element: Element) => element.closest('[data-role="button"]')!.getAttribute('aria-label')!;
const comparison = (view: PlayerView) => h(AllPlayers, {view, select() {}});

test('current public values use the authorized score, hand counts and signed stock pairs', async t => {
  const {main, text, id, tap} = await draw(t, comparison(game()));
  assert.equal(text(id('comparison.overview')), 'Overview');
  assert.equal(text(id('comparison.resources')), 'Resources');
  assert.equal(text(id('comparison.tags')), 'Tags');
  assert.equal(text(id('comparison.red.vp')), '0');
  assert.equal(text(id('comparison.green.vp')), '751');
  assert.equal(text(id('comparison.red.tr')), '28');
  assert.equal(text(id('comparison.red.hand')), '0');
  assert.equal(text(id('comparison.green.hand')), '1');
  assert.match(label(id('comparison.red.tr')), /^Sol .*Terraform rating 28/);
  assert.match(label(id('comparison.red.hand')), /^Sol .*Cards in hand 0/);
  assert.doesNotMatch(main.innerHTML, /Private card|750/);
  await tap('comparison.resources');
  const pairs = [
    ['megacredits', 'Megacredits', 23, '-1', c.hot], ['steel', 'Steel', 4, '+2', c.mint],
    ['titanium', 'Titanium', 0, '+0', c.white], ['plants', 'Plants', 5, '+3', c.mint],
    ['energy', 'Energy', 1, '+1', c.mint], ['heat', 'Heat', 8, '+2', c.mint],
  ] as const;
  for (const [key, name, amount, production, color] of pairs) {
    const cell = id('comparison.red.' + key);
    assert.equal(text(cell), amount + production);
    assert.ok(label(cell).includes(name + ', stock ' + amount + ', production ' + production));
    assert.equal(native(cell.querySelector('span:last-child')!).style.color, color);
  }
});

test('the score column stays away while scores are private, whoever looks', async t => {
  const view = game(2);
  view.game.gameOptions.showVP = 'yours';
  const {main, id, text, render} = await draw(t, comparison(view));
  const none = () => assert.doesNotMatch(main.innerHTML, /comparison\.[a-z]+\.vp|Victory points|Hidden|750|751/);
  none();
  await render(comparison({...view, color: 'green', thisPlayer: view.players[1]}));
  none();
  view.game.gameOptions.showVP = 'none';
  await render(comparison(view));
  none();
  view.game.phase = 'end';
  await render(comparison({...view}));
  assert.equal(text(id('comparison.green.vp')), '751');
});

test('a replacement in the same color never inherits the former private score', async t => {
  const view = game(2);
  view.players[0].name = 'Replacement';
  view.thisPlayer.victoryPointsBreakdown.total = 915;
  view.game.gameOptions.showVP = 'yours';
  const {main, id, text, render} = await draw(t, comparison(view));
  assert.ok(!id('comparison.red.vp'));
  assert.doesNotMatch(main.innerHTML, /915|750/);
  view.game.gameOptions.showVP = 'all';
  await render(comparison(view));
  assert.match(label(id('comparison.red.vp')), /^Replacement, .*Victory points 750/);
  assert.doesNotMatch(main.innerHTML, /915/);
});

test('missing values differ from hidden scores, zero stock and zero production', async t => {
  const view = game();
  const rival = view.players[1];
  Reflect.deleteProperty(rival, 'victoryPointsBreakdown');
  Reflect.deleteProperty(rival, 'cardsInHandNbr');
  rival.terraformRating = NaN;
  rival.steelProduction = Infinity;
  Reflect.deleteProperty(rival, 'titanium');
  const {id, text, tap} = await draw(t, comparison(view));
  for (const key of ['vp', 'hand', 'tr']) {
    const cell = id('comparison.green.' + key);
    assert.equal(text(cell), '?');
    assert.match(label(cell)!, /unavailable/);
  }
  await tap('comparison.resources');
  assert.equal(text(id('comparison.green.steel')), '4?');
  assert.equal(text(id('comparison.green.titanium')), '?+0');
  assert.match(label(id('comparison.green.titanium')), /Titanium, stock unavailable, production \+0/);
  assert.match(label(id('comparison.green.steel')), /Steel, stock 4, production unavailable/);
});

for (const width of [375, 440]) {
  test('all five players keep aligned stock and production at normal and large type at ' + width, async t => {
    screen.width = width;
    const view = game(5);
    view.players[2].steel = 100;
    view.players[3].steelProduction = -12;
    view.game.gameOptions.showVP = 'yours';
    const {id, main, text, tap, render} = await draw(t, comparison(view));
    await tap('comparison.resources');
    for (const fontScale of [1, 1.35, 1.8, 1]) {
      screen.fontScale = fontScale;
      await render(comparison(view));
      const keys = ['megacredits', 'steel', 'titanium', 'plants', 'energy', 'heat'];
      for (const key of keys) {
        const column = native(id('comparison.sort.' + key)).style.width;
        const widths = (color: string) => {
          const cell = id('comparison.' + color + '.' + key);
          const numbers = [...cell.querySelectorAll('span')];
          assert.equal(numbers.length, 2);
          assert.equal(native(cell.parentElement!).style.width, column);
          for (const number of numbers) assert.equal(native(number).style.textAlign, 'right');
          assert.ok(label(cell).includes('production '));
          return numbers.map(number => native(number).style.width);
        };
        const first = widths('red');
        assert.ok(first[0] + first[1] + 8 <= column, 'reserve the pair gap and both column edges');
        for (const player of view.players) assert.deepEqual(widths(player.color), first);
      }
      assert.match(label(id('comparison.blue.steel')), /lunar_cartographer.*Steel, stock 4, production -12/);
      const identity = id('comparison.row.red').firstElementChild!;
      assert.equal(native(identity.firstElementChild!.firstElementChild!).style.backgroundColor, playerColors.red);
      assert.equal(text(id('comparison.yellow.steel')), '100+2');
      assert.doesNotMatch(main.innerHTML, /75[0-4]|Private card/);
      assert.ok(!id('comparison.scroll'));
    }
  });
}

test('the widest balance reserves space for its production and shrinks when the value changes', async t => {
  const view = game();
  view.players[1].megacredits = 123456;
  view.players[1].megacreditProduction = 1234;
  const {id, text, tap, render} = await draw(t, comparison(view));
  await tap('comparison.resources');
  const width = () => native(id('comparison.sort.megacredits')).style.width;
  const wide = width();
  assert.equal(text(id('comparison.green.megacredits')), '123456+1234');
  await render(comparison(game(2)));
  assert.ok(width() < wide);
});

test('a lost roster clears the comparison until the players return', async t => {
  const view = game();
  const {render, id, text} = await draw(t, comparison(view));
  await render(comparison({...view, players: []}));
  assert.ok(!id('comparison.row.red'));
  assert.doesNotMatch(text(), /Sol|Luna/);
  await render(comparison(view));
  assert.ok(id('comparison.row.red'));
});

for (const [width, fontScale] of [[375, 1], [375, 1.6], [440, 1], [440, 1.6]]) {
  const size = width + ' scale ' + fontScale;
  test('Overview separates same-color names and their spoken and visible scores at ' + size, async t => {
    Object.assign(screen, {width, fontScale});
    const view = game();
    view.players[2].color = view.color;
    view.thisPlayer.victoryPointsBreakdown.total = 26;
    view.players[2].victoryPointsBreakdown.total = 31;
    const {render, text, get, main} = await draw(t, comparison(view));
    function score(player: string, value: string) {
      const node = get('[aria-label^="' + player + '"][aria-label*="Victory points ' + value + '"]');
      assert.ok(node, player + ' must announce ' + value);
      assert.ok(text(node.querySelector('[data-id$=".vp"]')!).endsWith(value), player + ' must show ' + value);
    }
    score('Sol', '26');
    score('Luna', '31');
    view.game.gameOptions.showVP = 'yours';
    await render(comparison(view));
    assert.doesNotMatch(main.innerHTML, /\.vp"|Victory points|751/);
    view.players.push({...view.players[0]});
    await render(comparison(view));
    assert.doesNotMatch(main.innerHTML, /\.vp"|Victory points|751/);
  });

  test('an incomplete Overview seat has no invented number or private score at ' + size, async t => {
    Object.assign(screen, {width, fontScale});
    const view = game();
    view.game.gameOptions.showVP = 'yours';
    Reflect.deleteProperty(view.players[0], 'name');
    Reflect.deleteProperty(view.players[0], 'color');
    const {get, text} = await draw(t, comparison(view));
    const unknown = get('[aria-label^="Unknown player"]');
    assert.ok(unknown);
    assert.doesNotMatch(label(unknown) + text(), /undefined|Seat 0/);
  });
}

const now = Date.UTC(2027, 0, 1);
const minute = 60000;

function timed() {
  const view = game();
  Object.assign(view.game, {startedAt: now - 2885 * minute, passedPlayers: []});
  view.players[0].timeTaken = {total: 134 * minute + 59000};
  view.players[1].computer = 'normal';
  view.players[2].timeTaken = {total: 132 * minute, since: now - 30000};
  return view;
}

test('Overview tells the length of the game and the time each person has taken, and keeps both current', async t => {
  t.mock.timers.enable({apis: ['Date', 'setTimeout'], now});
  screen.width = 375;
  const {id, text, tap} = await draw(t, comparison(timed()));
  const column = () => ['red', 'green', 'yellow'].map(color => text(id('comparison.' + color + '.time')));
  assert.deepEqual(column(), ['2h 14m', '?', '2h 12m']);
  assert.equal(text(id('comparison.length')), 'Game length 2d');
  assert.match(label(id('comparison.red.time')), /Time taken 2 hours 14 minutes/);
  assert.match(label(id('comparison.green.time')), /Time taken unavailable/);

  // Only the row of the player who is waited for and the length change with the clock.
  renders.length = 0;
  await act(async () => t.mock.timers.tick(29999));
  assert.deepEqual(renders, []);
  await act(async () => t.mock.timers.tick(1));
  assert.deepEqual(column(), ['2h 14m', '?', '2h 13m']);
  assert.match(label(id('comparison.yellow.time')), /Time taken 2 hours 13 minutes/);
  assert.ok(!renders.some(({name}) => name === 'AllPlayers'));
  assert.equal(renders.filter(({name}) => name === 'Clock').length, 1);

  // Sorted by time, the rows change places when one player passes another.
  const order = () => [...id('comparison').querySelectorAll('[data-id^="comparison.row."]')].map(row => row.getAttribute('data-id')!.slice(15));
  await tap('comparison.sort.time');
  assert.deepEqual(order(), ['red', 'yellow', 'green']);
  for (let i = 0; i < 3; i++) await act(async () => t.mock.timers.tick(minute));
  assert.deepEqual(order(), ['yellow', 'red', 'green']);
  for (let i = 0; i < 60; i++) await act(async () => t.mock.timers.tick(minute));
  assert.equal(text(id('comparison.length')), 'Game length 2d 1h');
});

test('a first minute shows seconds, and a phone whose clock is behind never shows less than none', async t => {
  t.mock.timers.enable({apis: ['Date', 'setTimeout'], now});
  const view = timed();
  view.game.startedAt = now + 5000;
  view.players[0].timeTaken = {total: 0, since: now + 5000};
  const {id, text} = await draw(t, comparison(view));
  assert.equal(text(id('comparison.red.time')), '0s');
  assert.equal(text(id('comparison.length')), 'Game length 0s');
  for (let i = 0; i < 8; i++) await act(async () => t.mock.timers.tick(1000));
  assert.equal(text(id('comparison.red.time')), '3s');
});

test('a phone whose clock is behind waits for it, also when one player is about to pass another', async t => {
  t.mock.timers.enable({apis: ['Date', 'setTimeout'], now});
  const view = timed();
  view.players[0].timeTaken = {total: 2 * minute - 1, since: now + 5000};
  const {id, text, tap} = await draw(t, comparison(view));
  await tap('comparison.sort.time');
  renders.length = 0;
  for (let i = 0; i < 4999; i += 100) await act(async () => t.mock.timers.tick(100));
  assert.ok(!renders.some(({name, within}) => name === 'AllPlayers' || name === 'Text' && within?.dataset.id === 'comparison.red.time'));
  assert.equal(text(id('comparison.red.time')), '1m');
  await act(async () => t.mock.timers.tick(200));
  assert.equal(text(id('comparison.red.time')), '2m');
});

test('times follow the clock of the service when this phone is minutes off', async t => {
  t.mock.timers.enable({apis: ['Date', 'setTimeout'], now});
  const answer = (ahead: number) => serviceClock.read(new Date(Date.now() + ahead).toUTCString());
  t.after(() => answer(0));
  const view = timed();
  view.players[2].timeTaken = {total: 0, since: now - 30000};
  answer(-3 * minute);
  const behind = await draw(t, comparison(view));
  assert.equal(behind.text(behind.id('comparison.yellow.time')), '0s');
  await behind.close();
  answer(3 * minute);
  const ahead = await draw(t, comparison(view));
  assert.equal(ahead.text(ahead.id('comparison.yellow.time')), '3m');
  await ahead.close();
  answer(2000);
  const close = await draw(t, comparison(view));
  assert.equal(close.text(close.id('comparison.yellow.time')), '30s');
});

test('a finished game tells the times of its review', async t => {
  const view = timed();
  view.game.phase = 'end';
  view.game.endedAt = view.game.startedAt! + 90 * minute;
  for (const player of view.players) delete player.timeTaken;
  view.players[0].responseSummary = {elapsedMs: 192000, responses: 4};
  const {id, text} = await draw(t, comparison(view));
  const [time] = review(view)!.rows.find(row => row.color === 'red')!.responseValues!;
  assert.equal(time.value, '3m 12s');
  assert.equal(text(id('comparison.red.time')), time.value);
  assert.equal(text(id('comparison.yellow.time')), '?');
  assert.equal(text(id('comparison.length')), 'Game length 1h 30m');
});

test('without times from the service Overview stays as it was', async t => {
  const view = timed();
  const order = () => [...id('comparison').querySelectorAll('[data-id^="comparison.row."]')].map(row => row.getAttribute('data-id'));
  const {id, main, render, tap} = await draw(t, comparison(view));
  const seats = order();
  await tap('comparison.sort.time');
  assert.notDeepEqual(order(), seats);
  const {startedAt, ...untimed} = view.game;
  await render(comparison({...view, game: untimed} as typeof view));
  assert.equal(main.querySelector('[data-id="comparison.sort.time"]'), null);
  assert.equal(main.querySelector('[data-id="comparison.length"]'), null);
  assert.deepEqual(order(), seats);
  await render(comparison({...view, players: view.players.map(({timeTaken, ...player}) => player)} as typeof view));
  assert.equal(main.querySelector('[data-id="comparison.sort.time"]'), null);
  assert.ok(id('comparison.length'));
});

// The last number is how many columns the first part has.
for (const [width, fontScale, times, letters, columns] of [
  [375, 1, true, 10, 5], [375, 1, false, 10, 4], [375, 1.35, true, 8, 3], [375, 1.35, false, 8, 4],
  [440, 1, true, 12, 5], [440, 1.35, true, 8, 3], [440, 1.35, false, 8, 4], [440, 1.65, false, 8, 2],
] as const) {
  test(`names get the room of a private score at ${width} scale ${fontScale} ${times ? 'with' : 'without'} times`, async t => {
    t.mock.timers.enable({apis: ['Date'], now});
    Object.assign(screen, {width, fontScale});
    const view = game();
    view.game.gameOptions.showVP = 'yours';
    view.game.startedAt = now;
    view.players[1].name = 'bartholomew_whitlock';
    if (times) for (const player of view.players) player.timeTaken = {total: 1439 * minute};
    const {id, text} = await draw(t, comparison(view));
    const name = text(id('comparison.green.name'));
    assert.ok(name.replace('…', '').length >= letters, name);
    assert.equal(id('comparison.reset').parentElement!.children.length - 1, columns);
  });
}

test('a time of 100 days or more tells only the days', async t => {
  const view = timed();
  view.players[0].timeTaken = {total: 124 * 1440 * minute + 23 * 60 * minute};
  const {id, text} = await draw(t, comparison(view));
  assert.equal(text(id('comparison.red.time')), '124d');
  assert.match(label(id('comparison.red.time')), /124 days 23 hours/);
});

test('five players keep their time in one table on a small phone', async t => {
  t.mock.timers.enable({apis: ['Date'], now});
  Object.assign(screen, {width: 375, fontScale: 1});
  const view = game(5);
  view.game.startedAt = now;
  for (const player of view.players) player.timeTaken = {total: 1439 * minute};
  const {id, main, text} = await draw(t, comparison(view));
  assert.equal(text(id('comparison.red.time')), '23h 59m');
  assert.equal(main.querySelectorAll('[data-id^="comparison.row."]').length, 5);
});

test('Overview on screen follows a correction of the clock', async t => {
  t.mock.timers.enable({apis: ['Date', 'setTimeout'], now});
  const answer = (ahead: number) => serviceClock.read(new Date(Date.now() + ahead).toUTCString());
  t.after(() => act(() => answer(0)));
  const view = timed();
  view.players[2].timeTaken = {total: 0, since: now + 3 * minute};
  const {id, text} = await draw(t, comparison(view));
  assert.equal(text(id('comparison.yellow.time')), '0s');
  await act(() => answer(3 * minute));
  await act(async () => t.mock.timers.tick(5000));
  assert.equal(text(id('comparison.yellow.time')), '5s');
});
