import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createElement as h} from 'react';
import type {PlayerView, PublicPlayer} from '../src/game.ts';
import {c, playerColors} from '../src/design.ts';
import {draw, native, screen} from './draw.ts';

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

test('private scores stay out of both visible and spoken values when the viewer changes', async t => {
  const view = game(2);
  view.game.gameOptions.showVP = 'yours';
  const {main, id, text, render} = await draw(t, comparison(view));
  assert.equal(text(id('comparison.red.vp')), '0');
  assert.equal(text(id('comparison.green.vp')), 'Hidden');
  assert.match(label(id('comparison.green.vp')), /^Nova, .*Victory points Hidden/);
  assert.doesNotMatch(main.innerHTML, /750|751/);
  await render(comparison({...view, color: 'green', thisPlayer: view.players[1]}));
  assert.equal(text(id('comparison.green.vp')), '751');
  assert.equal(text(id('comparison.red.vp')), 'Hidden');
  assert.doesNotMatch(main.innerHTML, /750/);
  view.game.gameOptions.showVP = 'none';
  await render(comparison(view));
  assert.equal(text(id('comparison.red.vp')), 'Hidden');
  assert.equal(text(id('comparison.green.vp')), 'Hidden');
  assert.doesNotMatch(main.innerHTML, /Victory points [0-9]|750|751/);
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
    score('Sol', '26');
    score('Luna', 'Hidden');
    score('Nova', 'Hidden');
    for (const cell of main.querySelectorAll<HTMLElement>('[aria-label*=", Victory points "]')) {
      assert.doesNotMatch(text(cell.querySelector('[data-id$=".vp"]')!), /31|751/);
    }
    view.players.push({...view.players[0]});
    await render(comparison(view));
    score('Sol', 'Hidden');
    assert.ok(!get('[aria-label$="Victory points 26"]'));
  });

  test('an incomplete Overview seat has no invented number or private score at ' + size, async t => {
    Object.assign(screen, {width, fontScale});
    const view = game();
    view.game.gameOptions.showVP = 'yours';
    Reflect.deleteProperty(view.players[0], 'name');
    Reflect.deleteProperty(view.players[0], 'color');
    const {get, text} = await draw(t, comparison(view));
    const unknown = get('[aria-label^="Unknown player"][aria-label*="Victory points Hidden"]');
    assert.ok(unknown);
    assert.doesNotMatch(label(unknown) + text(), /undefined|Seat 0/);
  });
}
