import {openBoard} from './openBoard.ts';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {test} from 'node:test';
import {Children, act, createElement as h} from 'react';
import {draw, measure, native, screen} from './draw.ts';
import {c, display, size} from '../src/design.ts';
import type {PlayerView} from '../src/game.ts';

const {default: PlaySession} = await import('../src/PlaySession.tsx');
const {nameWidths} = createRequire(import.meta.url)('../scripts/face.cjs');
const zero = {
  megacredits: 0, steel: 0, titanium: 0, plants: 0, energy: 0, heat: 0, steelValue: 2, titaniumValue: 3,
  megacreditProduction: 0, steelProduction: 0, titaniumProduction: 0, plantProduction: 0, energyProduction: 0, heatProduction: 0,
};

function game() {
  const players = ['green', 'yellow', 'blue', 'black', 'red'].map((color, i) => ({
    ...zero, color, name: ['North_Observatory', 'Io', 'Solis', 'Iris', 'Nova'][i],
    cardsInHandNbr: 1, cardCost: 3, terraformRating: 20, victoryPointsBreakdown: {total: 20},
    tags: {}, tableau: [{name: 'Mine'}],
  }));
  const owner = players[4];
  Object.assign(owner, {
    megacredits: 108, steel: 12, titanium: 4, plants: 8, heat: 16, steelValue: 3, titaniumValue: 4,
    megacreditProduction: -3, steelProduction: 2, titaniumProduction: 1, plantProduction: 4, heatProduction: 12,
    cardsInHandNbr: 5, terraformRating: 26, victoryPointsBreakdown: {total: 26},
  });
  Object.assign(players[0], {megacredits: 20, titanium: 10, titaniumValue: 4, plants: 2, plantProduction: 1,
    energyProduction: 4, tableau: [{name: 'PhoboLog'}, {name: 'Biofuels'}, {name: 'Power Generation'}]});
  return {
    color: owner.color, thisPlayer: owner, players, draftedCards: [], preludeCardsInHand: [], dealtProjectCards: [],
    cardsInHand: ['Titanium Mine', 'Asteroid', 'Release of Inert Gases', 'Viral Enhancers', 'Hired Raiders'].map(name => ({name})),
    game: {phase: 'action', generation: 2, gameOptions: {showVP: 'yours', boardName: 'Tharsis'},
      temperature: -14, oxygenLevel: 0, oceans: 9, spaces: [], awards: [], milestones: [], passedPlayers: []},
  } as unknown as PlayerView;
}

function play(view: PlayerView) {
  return h(PlaySession, {view, service: 'local', account: 'nova', table: 'one', title: 'Game', busy: false,
    save() {}, onBack() {}, onRematch() {}, async onRefresh() {}, onSubmit: () => assert.fail('Unexpected move'),
    onPreview: () => assert.fail(), onPreviewFailure: () => assert.fail()});
}

const props = (node: Element) => native(node) as ReturnType<typeof native> & {
  accessible: boolean; focusable: boolean; tabIndex: number; horizontal: boolean; scrollEnabled: boolean;
  contentContainerStyle: {gap: number; flexWrap?: string};
  allowFontScaling?: boolean; maxFontSizeMultiplier?: number; numberOfLines?: number;
  onContentSizeChange: (width: number, height: number) => void;
  onFocus: (event: {currentTarget: Element}) => void;
};
const label = (node: Element) => node.getAttribute('aria-label');

function groups(stock: Element) {
  const items = Array.from(stock.querySelectorAll('[aria-label*=", stock "]'));
  assert.equal(items.length, 6);
  if (stock.getAttribute('data-id') === 'game.stock') assert.equal(stock.getAttribute('data-role'), 'button');
  else assert.ok(!stock.closest('button'));
  assert.ok(!stock.querySelector('button'));
  return items;
}

// The draw harness has no layout engine. Use the bundled font advances and round each text box up.
function line(items: Element[]) {
  const row = items[0].parentElement!;
  const style = props(row).contentContainerStyle;
  assert.ok(props(row).horizontal, 'all groups share one horizontal scroll view');
  assert.notEqual(style.flexWrap, 'wrap');
  let width = style.gap * (items.length - 1);
  for (const item of items) {
    assert.equal(item.parentElement, row);
    const unit = native(item).style;
    assert.equal(unit.flexDirection, 'row');
    assert.notEqual(unit.flexWrap, 'wrap');
    assert.equal(unit.width, undefined);
    assert.ok(style.gap > unit.gap);
    const [symbol, stock, production] = item.children;
    assert.ok(native(production).style.fontSize < native(stock).style.fontSize);
    width += (unit.paddingRight ?? 0) + native(symbol.querySelector('i')!).style.width + unit.gap * 2;
    for (const text of [stock, production]) {
      const p = props(text);
      assert.equal(p.style.fontFamily, display.fontFamily);
      assert.notEqual(p.allowFontScaling, false);
      assert.equal(p.maxFontSizeMultiplier, undefined);
      assert.equal(p.numberOfLines, undefined);
      const advances: number[] = nameWidths(text.textContent);
      width += Math.ceil(advances.reduce((a, b) => a + b) * p.style.fontSize * screen.fontScale);
    }
  }
  const panel = native(row.closest('[data-id="game.stock"]')!).style;
  assert.equal(panel.backgroundColor, undefined);
  assert.equal(panel.borderWidth, undefined);
  const lines = native(row.closest('[data-id="game.stockLines"]')!).style;
  assert.equal(lines.borderTopWidth, 1);
  assert.equal(lines.borderBottomWidth, 1);
  const available = screen.width - 2 * panel.marginHorizontal;
  assert.equal(available, screen.width - 32);
  assert.equal(native(row.parentElement!).style.marginHorizontal, undefined);
  return {row, width, available};
}

for (const [width, height] of [[375, 667], [440, 956]]) {
  test('Heat keeps all the complete neighbors that fit at ' + width, async t => {
    Object.assign(screen, {width, height, fontScale: 1.35});
    const positions: number[] = [];
    const prototype = window.HTMLElement.prototype;
    const previous = prototype.scrollTo;
    Object.assign(prototype, {scrollTo: ({x}: {x: number}) => positions.push(x)});
    t.after(() => {prototype.scrollTo = previous;});
    const {id, tap} = await draw(t, play(game()));
    const cells = groups(id('game.stock'));
    const {row, available} = line(cells);
    const viewport = available - 16;
    const widths = width === 375 ? [69, 59.5, 51.5, 57, 57, 63.5] : [83, 71, 62, 68, 68, 76];
    await act(() => {
      measure(row.parentElement!, available, 54);
      cells.forEach((item, i) => measure(item, widths[i], 30));
    });
    const gap = props(row).contentContainerStyle.gap;
    let total = 0;
    const bounds = cells.map((item, i) => {
      const start = total + (native(item).style.marginLeft ?? 0);
      const end = start + widths[i];
      total = end + (native(item).style.marginRight ?? 0) + (i === cells.length - 1 ? 0 : gap);
      return {start, end};
    });
    const last = total - viewport;
    const totalWidth = widths.reduce((sum, value) => sum + value);
    assert.ok(last > 0 && last < viewport);
    for (const offset of [0, last]) {
      const visible = bounds.filter(({start, end}) => end > offset && start < offset + viewport);
      assert.equal(visible.length, 5);
      assert.equal(visible[0].start, offset);
      const spacing = Math.floor((viewport - Math.max(totalWidth - widths[0], totalWidth - widths[5])) / 4);
      visible.slice(1).forEach(({start}, i) => assert.equal(start - visible[i].end, spacing));
      assert.ok(visible.every(({start, end}) => start >= offset && end <= offset + viewport));
    }
    assert.ok(!id('cards.overflow'));
    screen.fontScale = 2;
    await tap('tab.2');
    assert.ok(id('cards.overflow'));
    const seat = id('seat.red');
    const stride = native(seat).style.width + 2;
    assert.equal(Reflect.get(native(id('cards.seats')), 'snapToInterval'), stride);
    assert.ok(positions.at(-1)! > 0);
    assert.ok(Math.abs(positions.at(-1)! / stride - Math.round(positions.at(-1)! / stride)) < 0.01);
    assert.ok(Math.abs(Math.round((width - 46) / stride) * stride - (width - 46)) < 1);
  });

  test('the five-card Hand fits all six signed balances after reopening at ' + width, async t => {
    Object.assign(screen, {width, height});
    const view = game();
    const {main, tap, id, text, render} = await draw(t, play(view));
    for (let visit = 0; visit < 3; visit++) {
      if (visit) {
        await render(null);
        await render(play(view));
      }
      await tap('tab.2');
      assert.match(text(), /Hand · 5/);
      assert.equal(main.querySelectorAll('[data-id="game.stock"]').length, 1);
      const stock = id('game.stock');
      const items = groups(stock);
      for (const item of items) {
        assert.equal(item.getAttribute('data-role'), 'text');
        assert.ok(props(item).accessible && props(item).focusable);
        assert.equal(props(item).tabIndex, 0);
      }
      assert.deepEqual(items.map(label), [
        'Megacredits, stock 108, production -3', 'Steel, stock 12, production +2, worth 3 megacredits each',
        'Titanium, stock 4, production +1, worth 4 megacredits each', 'Plants, stock 8, production +4',
        'Energy, stock 0, production +0', 'Heat, stock 16, production +12',
      ]);
      assert.deepEqual(items.map(item => item.firstElementChild!.querySelector('i')!.getAttribute('data-art')),
        ['megacredits', 'steel', 'titanium', 'plants', 'energy', 'heat']);
      assert.deepEqual(items.map(item => item.textContent), ['108-3', '×312+2', '×44+1', '8+4', '0+0', '16+12']);
      assert.deepEqual(items.map(item => native(item.lastElementChild!).style.color), [c.hot, c.mint, c.mint, c.mint, c.white, c.mint]);
      for (const item of [items[1], items[2]]) {
        const badge = item.firstElementChild!.querySelector('span')!;
        assert.notEqual(props(badge).allowFontScaling, false);
        assert.equal(native(badge).style.backgroundColor, c.multiplier);
        assert.equal(native(badge).style.marginTop, -native(item.firstElementChild!.querySelector('i')!).style.width * 0.46);
        assert.equal(native(badge.parentElement!).style.alignItems, 'center');
        assert.equal(native(item).style.alignItems, 'flex-start');
      }
      const {row, width: used, available} = line(items);
      assert.ok(used <= available, used + ' exceeds ' + available);
      await act(() => {
        measure(row.parentElement!, available, 30);
        props(row).onContentSizeChange(available, 30);
      });
      assert.equal(props(row).scrollEnabled, false);
      assert.ok(!stock.querySelector('[data-icon="swap-horizontal"]'));
    }
  });

  test('enlarged late balances all fit without paging at ' + width, async t => {
    Object.assign(screen, {width, height, fontScale: 1.35});
    const view = game();
    Object.assign(view.thisPlayer, {megacredits: 135, megacreditProduction: 27, steel: 35, steelProduction: 12, titanium: 13, titaniumProduction: 7,
      plants: 18, plantProduction: 11, energy: 15, energyProduction: 14, heat: 43, heatProduction: 12});
    const {id} = await draw(t, play(view));
    const items = groups(id('game.stock'));
    const {width: used, available} = line(items);
    assert.ok(used <= available, used + ' exceeds ' + available);
    const shown = native(items[0].children[1]).style.fontSize * 1.35;
    assert.ok(shown >= size.stock * width / 440 * 0.9, 'never far below the usual size');
  });

  test('zero opening and unknown production stay distinct at ' + width, async t => {
    Object.assign(screen, {width, height});
    const view = game();
    Object.assign(view.thisPlayer, zero, {cardsInHandNbr: 0, tableau: []});
    view.cardsInHand = [];
    Object.assign(view.game, {generation: 1, phase: 'research'});
    view.waitingFor = {type: 'initialCards', title: 'Opening', buttonLabel: 'Start', options: [
      {type: 'card', title: 'Corporation', buttonLabel: 'Choose', cards: [{name: 'ThorGate'}], min: 1, max: 1},
      {type: 'card', title: 'Projects', buttonLabel: 'Choose', cards: [{name: 'Mine'}], min: 0, max: 1},
    ]};
    const {id, text, render} = await draw(t, play(view));
    assert.match(text(), /Opening deal/);
    const items = groups(id('game.stock'));
    assert.deepEqual(items.map(item => item.textContent), ['0+0', '×20+0', '×30+0', '0+0', '0+0', '0+0']);
    for (const item of items) assert.equal(native(item.lastElementChild!).style.color, c.white);
    const {width: used, available} = line(items);
    assert.ok(used <= available);
    const partial = structuredClone(view);
    Reflect.deleteProperty(partial.thisPlayer, 'steelProduction');
    Reflect.deleteProperty(partial.thisPlayer, 'steelValue');
    partial.thisPlayer.steel = NaN;
    await render(play(partial));
    const steel = groups(id('game.stock'))[1];
    assert.equal(label(steel), 'Steel, stock unavailable, production unavailable, worth unavailable');
    assert.equal(steel.textContent, '×???');
  });

  test('own inventory stays pinned through a public board refresh and return from Players at ' + width, async t => {
    Object.assign(screen, {width, height});
    const view = game();
    Object.assign(view.thisPlayer, zero, {megacredits: 72, steel: 2, terraformRating: 22});
    Object.assign(view.game, {generation: 1, oceans: 2});
    const {id, tap, text, get, render} = await draw(t, play(view));
    await tap('tab.2');
    assert.match(text(id('seat.' + view.color)), /You22 TR/);
    assert.equal(text(id('game.ownScore')), '26 VP');
    await openBoard(tap, 'green');
    const stock = () => id('game.stock');
    const rival = () => id('board.stock.green');
    assert.match(label(id('players.menu'))!, /North_Observatory, Position 1 of 5/);
    assert.equal(text(id('players.menu')), '1North_Observatory');
    assert.deepEqual(groups(rival()).map(i => i.textContent), ['20+0', '×20+0', '×410+0', '2+1', '0+4', '0+0']);
    assert.equal(label(groups(rival())[2]), 'North_Observatory, Titanium, stock 10, production +0, worth 4 megacredits each');
    assert.equal(text(id('game.ownScore')), '26 VP');
    assert.match(text(), /1 in hand/);
    assert.ok(!id('board.green').querySelector('[data-id="score.summary"]'));
    assert.ok(id('details.PhoboLog') && !id('cards.side.hand'));
    assert.ok(id('cards.scroll').closest('[aria-hidden="true"]'));
    assert.doesNotMatch(text(), /HIRED RAIDERS|TITANIUM MINE/);
    const fresh = structuredClone(view);
    Object.assign(fresh.players[0], {titanium: 9, titaniumProduction: -2, titaniumValue: 5});
    await render(play(fresh));
    const titanium = groups(rival())[2];
    assert.equal(label(titanium), 'North_Observatory, Titanium, stock 9, production -2, worth 5 megacredits each');
    assert.equal(native(titanium.lastElementChild!).style.color, c.hot);
    assert.equal(label(groups(stock())[2]), 'Titanium, stock 0, production +0, worth 3 megacredits each');
    await tap('players.menu');
    await tap('players.switch.yellow');
    assert.match(label(id('players.menu'))!, /Io, Position 2 of 5/);
    assert.ok(get('[aria-label^="Io, Titanium, stock"]'));
    await tap('players.menu');
    await tap('players.switch.green');
    assert.equal(label(groups(rival())[2]), 'North_Observatory, Titanium, stock 9, production -2, worth 5 megacredits each');
    await tap('tab.2');
    await tap('cards.side.board');
    assert.match(text(), /My board/);
    assert.equal(label(groups(stock())[2]), 'Titanium, stock 0, production +0, worth 3 megacredits each');
    assert.deepEqual(groups(stock()).map(item => item.textContent), ['72+0', '×22+0', '×30+0', '0+0', '0+0', '0+0']);
  });

  for (const fontScale of [1, 2]) {
    test('overflow settles on whole groups without covering metal rates at ' + width + ', scale ' + fontScale, async t => {
      Object.assign(screen, {width, height, fontScale});
      const view = game();
      Object.assign(view.thisPlayer, {plants: 1234, plantProduction: 112, heat: 10011});
      const {id} = await draw(t, play(view));
      const items = groups(id('game.stock'));
      const {row, available} = line(items);
      const widths = [90, 74, 83, 103, 58, 112].map(w => w * fontScale);
      await act(() => {
        measure(row.parentElement!, available, 54);
        items.forEach((item, i) => measure(item, widths[i], 50));
      });
      const cue = id('game.stock').querySelector('[data-icon="swap-horizontal"]');
      assert.ok(cue && props(row).scrollEnabled);
      assert.equal(Reflect.get(native(row), 'showsHorizontalScrollIndicator'), false);
      assert.equal(Reflect.get(native(row), 'pagingEnabled'), true);

      // The web lays out the direct children of a paged row.
      assert.ok(Children.count(Reflect.get(native(row), 'children')) >= 6);
      const gap = props(row).contentContainerStyle.gap;
      const page = available - 16;
      const positions: number[] = [];
      Object.assign(row, {getInnerViewRef: () => row, scrollTo: ({x}: {x: number}) => positions.push(x)});
      let x = 0;
      const left: number[] = [];
      for (const [i, item] of items.entries()) {
        x += native(item).style.marginLeft ?? 0;
        left.push(x);
        const start = Math.floor(x / page) * page;
        assert.ok(x + widths[i] <= start + page, label(item)!);
        Object.assign(item, {measureLayout: (_: Element, done: (x: number, y: number, w: number) => void) => done(x, 0, widths[i])});
        await act(() => props(item).onFocus({currentTarget: item}));
        assert.equal(positions.at(-1), start);
        x += widths[i] + (native(item).style.marginRight ?? 0) + (i < items.length - 1 ? gap : 0);
      }
      const end = x - page;
      const first = left.findIndex(start => start >= end);
      assert.equal(end, left[first]);
      assert.ok(left.slice(first).every((start, i) => start + widths[first + i] <= x));
      left.slice(first + 1).forEach((start, i) => assert.ok(start - left[first + i] - widths[first + i] <= 4));
      const suffix = widths.slice(first - 1);
      assert.ok(suffix.reduce((sum, w) => sum + w) + gap * (suffix.length - 1) > page);
      await act(() => measure(items[0], available + 20, 50));
      assert.ok(props(row).scrollEnabled && !Reflect.get(native(row), 'pagingEnabled'));
      await act(() => items.forEach(item => measure(item, 42, 30)));
      assert.equal(props(row).scrollEnabled, false);
      assert.ok(!id('game.stock').querySelector('[data-icon="swap-horizontal"]'));
    });

    test('overflow reveals focused resources at ' + width + ', scale ' + fontScale, async t => {
      Object.assign(screen, {width, height, fontScale});
      const view = game();
      Object.assign(view.thisPlayer, {megacredits: 123456789.25, heatProduction: -123456.75});
      const {id, render, tap} = await draw(t, play(view));
      const stock = id('game.stock');
      const items = groups(stock);
      assert.equal(items[0].textContent, '123456789.25-3');
      assert.equal(label(items[5]), 'Heat, stock 16, production -123456.75');
      const {row, width: used, available} = line(items);
      assert.ok(used > available);
      await act(() => {
        measure(row.parentElement!, available, 50);
        props(row).onContentSizeChange(used, 50);
      });
      assert.ok(stock.querySelector('[data-icon="swap-horizontal"]'));
      assert.equal(props(row).scrollEnabled, true);
      const positions: number[] = [];
      Object.assign(row, {getInnerViewRef: () => row, scrollTo: ({x}: {x: number}) => positions.push(x)});
      for (const [i, x, w] of [[5, used - 90, 90], [0, 0, 90], [0, 0, available + 50]]) {
        Object.assign(items[i], {measureLayout: (_: Element, done: (x: number, y: number, w: number) => void) => done(x, 0, w)});
        await act(() => props(items[i]).onFocus({currentTarget: items[i]}));
      }
      assert.ok(positions[0] >= used - available);
      assert.equal(positions[1], 0);
      assert.equal(positions[2], 0, 'start a wider group at its icon');
      screen.fontScale = 1;
      await render(play(game()));
      await act(() => props(row).onContentSizeChange(available, 28));
      assert.ok(!stock.querySelector('[data-icon="swap-horizontal"]'));
      assert.equal(props(row).scrollEnabled, false);
      await tap('tab.2');
      Object.assign(id('cards.seats'), {scrollTo() {}});
      screen.fontScale = 3;
      await openBoard(tap, 'green');
      const rival = groups(id('board.stock.green'))[0].parentElement!;
      assert.notEqual(rival, row);
      assert.equal(groups(stock)[0].parentElement, row);
      const name = id('players.menu');
      assert.match(label(name)!, /North_Observatory, Position 1 of 5/);
      assert.equal(name.textContent, '1North_Observatory');
      assert.ok(!name.parentElement!.contains(rival), 'the selector stays outside the scrolling inventory');
    });
  }
}

test('large Draft keeps the first balance at the gutter and five whole balances at each limit', async t => {
  Object.assign(screen, {width: 375, height: 667, fontScale: 1.35});
  const {id} = await draw(t, play(game()));
  const items = groups(id('game.stock'));
  const {row, available} = line(items);
  const widths = [74, 60, 61.5, 61.5, 61.5, 47.5];
  await act(() => {
    measure(row.parentElement!, available, 59.5);
    items.forEach((item, i) => measure(item, widths[i], 40.5));
  });
  const gap = props(row).contentContainerStyle.gap;
  const page = available - 16;
  let x = 0;
  const bounds = items.map((item, i) => {
    const style = native(item).style;
    const start = x + (style.marginLeft ?? 0);
    const end = start + widths[i];
    x = end + (style.marginRight ?? 0) + gap;
    return {start, end};
  });
  assert.equal(bounds[0].start, 0);
  const last = x - gap - page;
  assert.ok(last > 0);
  for (const offset of [0, last]) {
    const visible = bounds.filter(({start, end}) => end > offset && start < offset + page);
    assert.equal(visible.length, 5);
    assert.ok(visible.every(({start, end}) => start >= offset && end <= offset + page));
    visible.slice(1).forEach(({start}, i) => assert.ok(start - visible[i].end >= 2));
  }
});

test('the enlarged rival Board leaves space after production on the narrow phone', async t => {
  Object.assign(screen, {width: 375, fontScale: 1.6});
  const {Inventory} = await import('../src/Players.tsx');
  const {get} = await draw(t, h(Inventory, {player: game().players[1], owner: 'Rival', rival: false}));
  const items = groups(get('[data-id="stock.megacredits"]').parentElement!);
  const row = items[0].parentElement!;
  await act(() => {
    measure(row.parentElement!, 327, 46);
    items.forEach((item, i) => measure(item, [87, 73, 66, 76, 70, 73][i], 34));
  });
  const gap = props(row).contentContainerStyle.gap;
  for (const item of items.slice(0, -1)) {
    assert.ok(gap + (native(item).style.marginRight ?? 0) >= 8);
  }
});
