import assert from 'node:assert/strict';
import {assertProtectedRow} from './protectedRow.ts';
import {test} from 'node:test';
import {act, createElement as h} from 'react';
import type {PlayerView, PublicPlayer} from '../src/game.ts';
import {c, playerColors} from '../src/design.ts';
import {draw, measure, native, screen} from './draw.ts';

const {PlayerComparison} = await import('../src/PlayerComparison.tsx');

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

const label = (element: Element) => element.getAttribute('aria-label');
const comparison = (view: PlayerView) => h(PlayerComparison, {view});

test('current public values use the authorized score, hand counts and signed stock pairs', async t => {
  const {main, text, id, get} = await draw(t, comparison(game()));
  assert.match(text(), /PlayersStock and productionGen 8/);
  assert.equal(text(id('comparison.labels')), 'Gen 8VPTRIn handM€SteelTitaniumPlantsEnergyHeat');
  assert.deepEqual(Array.from(main.querySelectorAll('i'), icon => icon.dataset.art),
    ['tr', 'cards', 'megacredits', 'steel', 'titanium', 'plants', 'energy', 'heat']);
  assert.equal(get('button'), null);
  assert.equal(native(id('comparison.scroll')).style.flexGrow, 0);
  assert.equal(get('[data-icon="swap-horizontal"]'), null);
  assert.equal(text(id('comparison.red.vp')), '0');
  assert.equal(text(id('comparison.green.vp')), '751');
  assert.equal(text(id('comparison.red.tr')), '28');
  assert.equal(text(id('comparison.red.cards')), '0');
  assert.equal(text(id('comparison.green.cards')), '1');
  assert.equal(label(id('comparison.red.tr')), 'Sol, Terraform rating, 28');
  assert.equal(label(id('comparison.red.cards')), 'Sol, Cards in hand, 0');
  assert.doesNotMatch(main.innerHTML, /Private card|750/);
  const pairs = [
    ['megacredits', 'Megacredits', 23, '-1', c.hot], ['steel', 'Steel', 4, '+2', c.mint],
    ['titanium', 'Titanium', 0, '+0', c.white], ['plants', 'Plants', 5, '+3', c.mint],
    ['energy', 'Energy', 1, '+1', c.mint], ['heat', 'Heat', 8, '+2', c.mint],
  ] as const;
  for (const [key, name, amount, production, color] of pairs) {
    const cell = id('comparison.red.' + key);
    assert.equal(text(cell), amount + production);
    assert.equal(label(cell), 'Sol, ' + name + ', stock ' + amount + ', production ' + production);
    assert.equal(native(cell.querySelector('span:last-child')!).style.color, color);
  }
});

test('private scores stay out of both visible and spoken values when the viewer changes', async t => {
  const view = game(2);
  view.game.gameOptions.showVP = 'yours';
  const {main, id, text, render} = await draw(t, comparison(view));
  assert.equal(text(id('comparison.red.vp')), '0');
  assert.equal(text(id('comparison.green.vp')), 'Hidden');
  assert.equal(label(id('comparison.green.vp')), 'Nova, Victory points, Hidden');
  assert.doesNotMatch(main.innerHTML, /750|751/);
  await render(comparison({...view, color: 'green', thisPlayer: view.players[1]}));
  assert.equal(text(id('comparison.green.vp')), '751');
  assert.equal(text(id('comparison.red.vp')), 'Hidden');
  assert.doesNotMatch(main.innerHTML, /750/);
  view.game.gameOptions.showVP = 'none';
  await render(comparison(view));
  assert.equal(id('comparison.red.vp'), null);
  assert.doesNotMatch(main.innerHTML, /VP|Victory points|Hidden|750|751/);
});

test('a replacement in the same color never inherits the former private score', async t => {
  const view = game(2);
  view.players[0].name = 'Replacement';
  view.thisPlayer.victoryPointsBreakdown.total = 915;
  view.game.gameOptions.showVP = 'yours';
  const {main, id, text, render} = await draw(t, comparison(view));
  assert.equal(text(id('comparison.red.vp')), 'Hidden');
  assert.doesNotMatch(main.innerHTML, /915|750/);
  view.game.gameOptions.showVP = 'all';
  await render(comparison(view));
  assert.equal(label(id('comparison.red.vp')), 'Replacement, Victory points, 750');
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
  const {id, text} = await draw(t, comparison(view));
  for (const key of ['vp', 'cards', 'tr']) {
    const cell = id('comparison.green.' + key);
    assert.equal(text(cell), '?');
    assert.match(label(cell)!, /unavailable/);
  }
  assert.equal(text(id('comparison.green.steel')), '4?');
  assert.equal(text(id('comparison.green.titanium')), '?+0');
  assert.equal(label(id('comparison.green.titanium')), 'Nova, Titanium, stock unavailable, production +0');
  assert.equal(label(id('comparison.green.steel')), 'Nova, Steel, stock 4, production unavailable');
});

for (const width of [375, 440]) {
  test('five columns keep seat order, pinned labels and focused values in reach at ' + width, async t => {
    screen.width = width;
    const view = game(5);
    view.players.push(view.players.shift()!);
    const {id, get, text, render} = await draw(t, comparison(view));
    const scroll = id('comparison.scroll');
    const names = () => Array.from(scroll.querySelectorAll('[data-id$=".name"]'), node => node.textContent);
    assert.deepEqual(names(), ['Sol', 'Nova', 'Luna', 'lunar_cartographer', 'Iris']);
    assert.equal(view.players[0].color, 'green');
    assert.equal(native(id('comparison.red.name').firstElementChild!).style.backgroundColor, playerColors.red);
    assert.equal(Reflect.get(native(id('comparison.blue.name').querySelector('span')!), 'numberOfLines'), undefined);
    assert.ok(get('[data-icon="swap-horizontal"]'));
    assert.ok(!scroll.contains(id('comparison.labels')));
    assert.ok(native(id('comparison.labels')).style.width >= 100);
    const props = native(scroll) as ReturnType<typeof native> & {
      horizontal: boolean; scrollEnabled: boolean;
    };
    assert.ok(props.horizontal && props.scrollEnabled);
    const table = id('comparison.table');
    assert.ok(table.contains(scroll));
    assertProtectedRow(table);
    const cell = id('comparison.black.heat');
    const column = native(cell.parentElement!).style.width;
    assert.ok(column >= 72);
    const offsets: number[] = [];
    Object.assign(scroll, {getInnerViewRef: () => scroll, scrollTo: ({x}: {x: number}) => offsets.push(x)});
    Object.assign(cell, {measureLayout: (_: Element, done: (x: number, y: number, w: number) => void) =>
      done(4 * column, 0, column)});
    const target = native(cell) as ReturnType<typeof native> & {focusable: boolean; onFocus(event: {currentTarget: Element}): void};
    assert.ok(target.focusable);
    target.onFocus({currentTarget: cell});
    assert.ok(offsets[0] > 0 && offsets[0] <= 4 * column && offsets[0] + width - 32 - 120 >= 5 * column);
    view.players.reverse();
    view.game.generation++;
    await render(comparison(view));
    assert.equal(id('comparison.scroll'), scroll);
    assert.deepEqual(names(), ['Sol', 'Nova', 'Luna', 'lunar_cartographer', 'Iris']);
    assert.match(text(id('comparison.labels')), /Gen 9/);
  });

  test('1.8 type stacks five full sets of labeled values at ' + width, async t => {
    Object.assign(screen, {width, fontScale: 1.8});
    const view = game(5);
    view.game.gameOptions.showVP = 'yours';
    const {main, id, text} = await draw(t, comparison(view));
    assert.equal(id('comparison.scroll'), null);
    assert.match(text(), /Gen 8/);
    for (const player of view.players) {
      const seat = id('comparison.' + player.color);
      assert.ok(text(seat).startsWith(player.name));
      assert.match(text(seat), /VP.*TR.*In hand.*M€.*Steel.*Titanium.*Plants.*Energy.*Heat/);
      assert.equal(seat.querySelectorAll('[aria-label*=", stock "]').length, 6);
    }
    assert.doesNotMatch(main.innerHTML, /75[0-4]/);
  });
}

test('wide values grow the columns, then stack when even one column cannot fit or type reaches 1.5', async t => {
  const view = game();
  view.players[1].megacredits = 123456;
  view.players[1].megacreditProduction = 1234;
  const {id, text, get, render} = await draw(t, comparison(view));
  assert.ok(get('[data-icon="swap-horizontal"]'));
  assert.ok(native(id('comparison.green')).style.width > 100);
  assert.equal(text(id('comparison.green.megacredits')), '123456+1234');
  screen.width = 265;
  await render(comparison(view));
  assert.equal(id('comparison.scroll'), null);
  assert.match(text(), /M€123456\+1234/);
  Object.assign(screen, {width: 440, fontScale: 1.5});
  await render(comparison(game(2)));
  assert.equal(id('comparison.scroll'), null);
});

test('a lost seat clears the comparison until the roster returns', async t => {
  const view = game();
  const {render, id, text} = await draw(t, comparison(view));
  await render(comparison({...view, players: []}));
  assert.ok(!id('comparison.red'));
  assert.doesNotMatch(text(), /Sol|Luna/);
  await render(comparison(view));
  assert.ok(id('comparison.red'));
});

test('pinned labels and stacked player rows also keep drags inside Overview', async t => {
  const {id, render} = await draw(t, comparison(game(5)));
  for (const scale of [1, 1.8]) {
    screen.fontScale = scale;
    await render(comparison(game(5)));
    const table = id('comparison.table');
    assert.ok(table?.contains(id(scale === 1 ? 'comparison.labels' : 'comparison.black.heat')));
    assertProtectedRow(table);
  }
});

test('the widest player name has room for a whole word beside the seat mark', async t => {
  const view = game(5);
  view.players[3].name = 'Moonlit Expedition';
  const {id, text} = await draw(t, comparison(view));
  assert.ok(native(id('comparison.blue')).style.width >= 100);
  assert.equal(text(id('comparison.blue.name')), 'Moonlit Expedition');
});

for (const [width, fontScale, room, visible] of [[375, 1.35, 337, 1], [440, 1, 401, 2]]) {
  test('measured Overview fits whole columns at both ends and after focus at ' + width, async t => {
    Object.assign(screen, {width, fontScale});
    const view = game(5);
    view.game.gameOptions.showVP = 'yours';
    const {id, get, main, render} = await draw(t, comparison(view));
    const table = id('comparison.table');
    const scroll = id('comparison.scroll');
    const offsets: number[] = [];
    Object.assign(scroll, {scrollTo: ({x}: {x: number}) => offsets.push(x)});
    const resize = (w: number) => act(() => measure(table, w, 400));
    await resize(room);
    const viewport = room - native(id('comparison.labels')).style.width;
    const column = viewport / visible;
    assert.equal(Reflect.get(native(scroll), 'snapToInterval'), column);
    assert.ok(!scroll.contains(id('comparison.labels')) && get('[data-icon="swap-horizontal"]'));
    const end = (5 - visible) * column;
    for (const [i, seat] of ['red', 'green', 'yellow', 'blue', 'black'].entries()) {
      assert.equal(native(id('comparison.' + seat)).style.width, column);
      const cell = id('comparison.' + seat + (i % 2 ? '.name' : '.steel'));
      Reflect.get(native(cell), 'onFocus')({currentTarget: cell});
      const x = offsets.at(-1)!;
      assert.equal(x % column, 0);
      assert.ok(x >= 0 && x <= end && x <= i * column && x + viewport >= (i + 1) * column);
      if (i === 0 || i === 4) assert.equal(x, i === 0 ? 0 : end);
    }
    await resize(room - 10);
    assert.equal(offsets.at(-1), (5 - visible) * (viewport - 10) / visible);
    await render(comparison({...view, color: 'green', thisPlayer: view.players[1]}));
    assert.equal(label(id('comparison.green.vp')), 'Nova, Victory points, 751');
    assert.equal(label(id('comparison.red.vp')), 'Sol, Victory points, Hidden');
    assert.doesNotMatch(main.innerHTML, /750|752|753|754/);
    await resize(240);
    assert.ok(!id('comparison.scroll'));
    for (const key of ['vp', 'steel', 'megacredits']) {
      const pair = native(id('comparison.green.' + key).lastElementChild!).style;
      assert.equal(pair.justifyContent, 'center');
      assert.equal(pair.flexGrow, 1);
    }
    await resize(room);
    assert.ok(id('comparison.scroll'));
  });
}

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
      const node = get('[aria-label="' + player + ', Victory points, ' + value + '"]');
      assert.ok(node, player + ' must announce ' + value);
      assert.ok(text(node).endsWith(value), player + ' must show ' + value);
    }
    score('Sol', '26');
    score('Luna', '31');
    view.game.gameOptions.showVP = 'yours';
    await render(comparison(view));
    score('Sol', '26');
    score('Luna', 'Hidden');
    score('Nova', 'Hidden');
    for (const cell of main.querySelectorAll<HTMLElement>('[aria-label*=", Victory points, "]')) {
      assert.doesNotMatch(text(cell), /31|751/);
    }
    view.players.push({...view.players[0]});
    await render(comparison(view));
    score('Sol', 'Hidden');
    assert.ok(!get('[aria-label$="Victory points, 26"]'));
  });

  test('an incomplete Overview seat has no invented number or private score at ' + size, async t => {
    Object.assign(screen, {width, fontScale});
    const view = game();
    view.game.gameOptions.showVP = 'yours';
    Reflect.deleteProperty(view.players[0], 'name');
    Reflect.deleteProperty(view.players[0], 'color');
    const {get, text} = await draw(t, comparison(view));
    assert.ok(get('[aria-label="Unknown player, Victory points, Hidden"]'));
    assert.ok(get('[aria-label="Unknown player"][data-role="header"]'));
    assert.doesNotMatch(text(), /undefined|Seat 0/);
  });
}
