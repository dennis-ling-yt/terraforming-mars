import assert from 'node:assert/strict';
import {test, type TestContext} from 'node:test';
import {act, createElement as h} from 'react';
import {draw, measure, native, screen} from './draw.ts';
import {c} from '../src/design.ts';
import type {PublicPlayer} from '../src/game.ts';

const {Inventory} = await import('../src/Players.tsx');

async function strip(t: TestContext, widths: number[]) {
  Object.assign(screen, {width: 375, height: 667, fontScale: 1.35});
  const player = {name: 'Sol', color: 'red', megacredits: 108, steel: 12, titanium: 4, plants: 8, energy: 0, heat: 16} as PublicPlayer;
  const {main, render} = await draw(t, h(Inventory, {player, rival: false}));
  const cells = Array.from(main.querySelectorAll('[aria-label*=", stock "]'));
  const row = cells[0].parentElement!;
  const positions: number[] = [];
  Object.assign(row, {scrollTo: ({x}: {x: number}) => positions.push(x)});
  await act(() => {
    measure(row.parentElement!, 325, 54);
    cells.forEach((cell, i) => measure(cell, widths[i], 30));
  });
  const event = (name: string, x: number, width: number) => Reflect.get(native(row), name)?.({
    nativeEvent: {contentOffset: {x}, contentSize: {width}, layoutMeasurement: {width: 309}},
  });
  const resize = (width: number) => act(() => measure(cells[5], width, 30));
  return {row, positions, event, resize, cells, player, render};
}

test('compact spacing fits all six before reserving the overflow arrow', async t => {
  const {row} = await strip(t, [56, 52, 50, 50, 50, 50]);
  assert.equal(Reflect.get(native(row), 'scrollEnabled'), false);
  assert.equal(Reflect.get(native(row), 'contentContainerStyle').gap, 3);
});

test('the Heat stop follows changed amounts and leaves a reverse drag alone', async t => {
  const {event, resize, positions} = await strip(t, [69, 59.5, 51.5, 57, 57, 63.5]);
  await act(() => {
    event('onScroll', 72, 381);
    event('onMomentumScrollEnd', 72, 381);
  });
  await resize(78.5);
  assert.deepEqual(positions, [134.5]);
  await act(() => event('onScrollBeginDrag', 134.5, 443.5));
  await resize(63.5);
  await act(() => {
    event('onScrollEndDrag', 0, 381);
    event('onMomentumScrollEnd', 0, 381);
  });
  await resize(78.5);
  assert.deepEqual(positions, [134.5]);
});

test('accessibility focus back on Megacredits replaces the remembered Heat stop', async t => {
  const {row, event, cells, positions, resize} = await strip(t, [69, 59.5, 51.5, 57, 57, 63.5]);
  Object.assign(row, {getInnerViewRef: () => row});
  const first = cells[0];
  Object.assign(first, {measureLayout: (_: Element, done: (x: number, y: number, w: number) => void) => done(0, 0, 69)});
  await act(() => {
    event('onMomentumScrollEnd', 72, 381);
    Reflect.get(native(first), 'onFocus')({currentTarget: first});
  });
  await resize(78.5);
  assert.deepEqual(positions, [0]);
});

test('five complete balances keep their Heat stop and point to a hidden change without scrolling', async t => {
  t.mock.timers.enable({apis: ['Date'], now: 1000});
  const widths = [69, 59.5, 51.5, 57, 59, 63.5];
  const {row, cells, event, positions, render, player} = await strip(t, widths);
  const show = (resources: {heat?: {stock: number}; megacredits?: {stock: number}}, rival = false) =>
    render(h(Inventory, {player: {...player, heat: 6, heatProduction: 6}, rival, changes: {resources, expiresAt: 4000}}));
  const heat = {heat: {stock: 3}};
  const money = {megacredits: {stock: -2}};
  const overflowIcon = () => {
    const cue = row.nextElementSibling!;
    assert.equal(cue.getAttribute('data-icon'), 'swap-horizontal');
    assert.equal(cue.getAttribute('data-color'), c.muted);
  };
  const arrow = (direction: 1 | -1) => {
    const slot = row.nextElementSibling!;
    assert.equal(slot.getAttribute('aria-hidden'), 'true');
    assert.equal(Reflect.get(native(slot), 'pointerEvents'), 'none');
    assert.equal(native(slot).style.width, 16);
    const shaft = slot.firstElementChild!;
    const heads = Array.from(shaft.children);
    assert.deepEqual(native(shaft).style.transform, [{scaleX: direction}]);
    assert.equal(heads.length, 2);
    for (const stroke of [shaft, ...heads]) {
      const style = native(stroke).style;
      assert.equal(style.backgroundColor, c.gold);
      assert.ok(style.height > 0 && style.height <= 1.5 && !style.borderRadius);
    }
    heads.forEach((head, i) => {
      const side = i === 0 ? -1 : 1;
      assert.ok(native(head).style.top * side > 0);
      assert.deepEqual(native(head).style.transform, [{rotate: -side * Math.atan2(5, 6) + 'rad'}]);
    });
  };
  function bounds() {
    const gap = Reflect.get(native(row), 'contentContainerStyle').gap;
    assert.equal(gap, 3);
    let end = 0;
    const edges = cells.map((cell, i) => {
      const s = native(cell).style;
      assert.equal(s.paddingRight ?? s.paddingHorizontal ?? s.padding ?? 0, 0);
      const left = end + (s.marginLeft ?? 0);
      const right = left + widths[i];
      end = right + (s.marginRight ?? 0) + gap;
      return {left, right};
    });
    assert.equal(edges.filter(edge => edge.right <= 309).length, 5);
    assert.equal(edges[4].right, 308);
    assert.equal(edges[5].left, 309);
    assert.equal(end - gap - 309, 70);
  }
  bounds();
  await show(heat);
  bounds();
  arrow(1);
  assert.equal(cells[5].getAttribute('aria-label'), 'Heat, stock 6, production +6, change in stock +3');
  await act(() => event('onScroll', 70, 379));
  overflowIcon();
  await show(money);
  arrow(-1);
  await act(() => event('onScroll', 0, 379));
  overflowIcon();
  await show({...heat, ...money});
  overflowIcon();
  await show(heat, true);
  overflowIcon();
  assert.doesNotMatch(cells[5].getAttribute('aria-label')!, /change in/);
  await show(heat);
  arrow(1);
  assert.deepEqual(positions, []);
  Object.assign(row, {getInnerViewRef: () => row});
  Object.assign(cells[5], {measureLayout: (_: Element, done: (x: number, y: number, w: number) => void) => done(309, 0, 63.5)});
  await act(() => Reflect.get(native(cells[5]), 'onFocus')({currentTarget: cells[5]}));
  overflowIcon();
  await act(() => event('onScroll', 0, 379));
  arrow(1);
  t.mock.timers.tick(3000);
  await show({...heat, ...money});
  bounds();
  overflowIcon();
  assert.doesNotMatch(cells[5].getAttribute('aria-label')!, /change in/);
  assert.equal(positions.length, 1);
});

test('Energy highlight ends at the next page and a roomy strip needs no cue', async t => {
  const {row, cells, render, player} = await strip(t, [69, 59.5, 51.5, 57, 59, 63.5]);
  await render(h(Inventory, {player, rival: false, changes: {resources: {energy: {stock: 1}}, expiresAt: Date.now() + 3000}}));
  const inset = () => native(cells[4].querySelector('[data-id="stock.highlight"]')!).style.right;
  assert.equal(inset(), -1);
  await act(() => measure(row.parentElement!, 440, 54));
  assert.equal(row.nextElementSibling, null);
  assert.equal(inset(), -2);
});

test('375 XXXL fits Energy at the gutter and keeps focus and its highlight inside the page', async t => {
  const widths = [74, 60, 61.5, 61.5, 61.5, 47.5];
  const {row, cells, event, positions, player, render} = await strip(t, widths);
  await act(() => measure(row.parentElement!, 343, 60));
  const gap = Reflect.get(native(row), 'contentContainerStyle').gap;
  const page = 343 - 16;
  const space = page - widths.slice(0, 4).reduce((a, b) => a + b) - 3 * gap;
  assert.equal(space, 64);
  assert.equal(widths[4] + gap, 63.5);
  assert.equal(native(cells[0]).style.marginLeft, 0);
  Object.assign(row, {getInnerViewRef: () => row});
  let x = 0;
  for (const [i, cell] of cells.entries()) {
    const start = x;
    if (i === 5) assert.equal(start, page + 1.5);
    assert.ok(start + widths[i] <= (i < 5 ? page : 403));
    Object.assign(cell, {measureLayout: (_: Element, done: (x: number, y: number, w: number) => void) => done(start, 0, widths[i])});
    x += widths[i] + native(cell).style.marginRight + (i === 5 ? 0 : gap);
  }
  assert.equal(x - page, 76);
  assert.deepEqual(positions, []);
  await render(h(Inventory, {player, rival: false, changes: {resources: {energy: {stock: 1}}, expiresAt: Date.now() + 3000}}));
  assert.equal(native(cells[4].querySelector('[data-id="stock.highlight"]')!).style.right, -0.5);
  await act(() => event('onMomentumScrollEnd', x - page, x));
  await act(() => Reflect.get(native(cells[0]), 'onFocus')({currentTarget: cells[0]}));
  assert.deepEqual(positions, [0]);
  await act(() => measure(cells[4], space - gap, 40));
  assert.equal(native(cells[0]).style.marginLeft, 0);
  assert.equal(native(cells[4]).style.marginRight, 0);
  await act(() => measure(cells[0], 71, 40));
  assert.equal(native(cells[0]).style.marginLeft, 0);
});

test('panning an unchanged stock row keeps the balances still until the scroll settles', async t => {
  const {row, cells, event, resize, positions} = await strip(t, [69, 59.5, 51.5, 57, 57, 63.5]);
  const balance = native(cells[0]);
  await act(() => event('onScroll', 40, 381));
  assert.ok(native(cells[0]) === balance);
  await act(() => event('onMomentumScrollEnd', 72, 381));
  await resize(78.5);
  assert.deepEqual(positions, [134.5]);
  assert.ok(row.contains(cells[5]));
});

test('a wheel-only pan before a Heat change keeps just the visible highlight until expiry', async t => {
  const {row, cells, player, event, positions, render} = await strip(t, [69, 59.5, 51.5, 57, 59, 63.5]);
  const show = (expiresAt: number) => render(h(Inventory, {player: {...player, heat: 19}, rival: false,
    changes: {resources: {heat: {stock: 3}}, expiresAt}}));
  await act(() => event('onScroll', 70, 379));
  await show(Infinity);
  const ordinary = () => row.nextElementSibling!.getAttribute('data-icon');
  assert.equal(ordinary(), 'swap-horizontal');
  assert.match(cells[5].getAttribute('aria-label')!, /change in stock \+3/);
  await act(() => event('onScroll', 0, 379));
  assert.deepEqual(native(row.nextElementSibling!.firstElementChild!).style.transform, [{scaleX: 1}]);
  await show(0);
  assert.equal(ordinary(), 'swap-horizontal');
  assert.doesNotMatch(cells[5].getAttribute('aria-label')!, /change in/);
  assert.deepEqual(positions, []);
});

for (const os of ['ios', 'web']) {
  test('a narrower Heat total cannot dislodge the last stop on ' + os, async t => {
    const {Platform} = await import('react-native');
    const old = Platform.OS;
    Object.assign(Platform, {OS: os});
    t.after(() => {Object.assign(Platform, {OS: old});});
    const {event, resize, positions} = await strip(t, [69, 59.5, 51.5, 57, 59, 63.5]);
    await act(() => event(os === 'web' ? 'onScroll' : 'onMomentumScrollEnd', 70, 379));
    await resize(53.5);

    // Content can shrink before the trailing space catches up.
    await act(() => event('onScroll', 60, 369));
    await resize(78.5);
    assert.equal(positions.at(-1), 132.5);
    await act(() => {
      event('onScroll', 0, 441.5);
      if (os === 'ios') event('onMomentumScrollEnd', 0, 441.5);
    });
    positions.length = 0;
    await resize(63.5);
    assert.deepEqual(positions, []);
  });
}

for (const [width, widths] of [
  [375, [77.046875, 67.296875, 62.921875, 60.4375, 60.4375, 60.4375]],
  [440, [89.703125, 78.0625, 72.9375, 70.21875, 70.21875, 70.21875]],
] as const) {
  test('enlarged web balances stay whole at both limits starting at the gutter on ' + width, async t => {
    const {Platform} = await import('react-native');
    t.mock.property(Platform, 'OS', 'web');
    const {row, cells, player, render} = await strip(t, [...widths]);
    Object.assign(screen, {width, fontScale: 1});
    await render(h(Inventory, {player, rival: false}));
    await act(() => measure(row.parentElement!, width - 32, 54));
    const gap = Reflect.get(native(row), 'contentContainerStyle').gap;
    const page = width - 48;
    let x = 0;
    const bounds = cells.map((cell, i) => {
      const style = native(cell).style;
      const left = x + style.marginLeft;
      const right = left + widths[i];
      x = right + gap + style.marginRight;
      return {left, right};
    });
    assert.equal(bounds[0].left, 0);
    const end = x - gap - page;
    for (const start of [0, Math.round(end)]) {
      const visible = bounds.filter(b => b.right > start && b.left < start + page);
      assert.ok(visible.length >= (width === 440 ? 5 : 4));
      assert.ok(visible.every(b => b.left >= start && b.right <= start + page));
    }
    assert.ok(bounds[5].right <= Math.round(end) + page);
  });
}

test('growing cash keeps the gutter and four whole balances at either limit', async t => {
  const widths = [74, 60, 61.5, 61.5, 61.5, 47.5];
  const {row, cells, positions} = await strip(t, widths);
  await act(() => measure(row.parentElement!, 343, 60));
  assert.equal(native(cells[0]).style.marginLeft, 0);
  widths[0] = 82;
  await act(() => measure(cells[0], widths[0], 40));
  const gap = Reflect.get(native(row), 'contentContainerStyle').gap;
  const page = 327;
  let end = 0;
  const bounds = cells.map((cell, i) => {
    const {marginLeft, marginRight} = native(cell).style;
    const left = end + marginLeft;
    const right = left + widths[i];
    end = right + marginRight + gap;
    return {left, right};
  });
  for (const offset of [0, end - gap - page]) {
    const visible = bounds.filter(b => b.right > offset && b.left < offset + page);
    assert.equal(visible[0].left, offset);
    assert.equal(visible.length, 4);
    assert.ok(visible.at(-1)!.right <= offset + page);
    visible.slice(1).forEach(({left}, i) => assert.equal(left - visible[i].right, 20));
  }
  assert.deepEqual(positions, []);
});

test('low cash leaves room for five complete balances beside a wider Heat total', async t => {
  const widths = [52, 59.5, 51.5, 57, 57, 63.5];
  const {row, cells} = await strip(t, widths);
  await act(() => measure(row.parentElement!, 343, 54));
  const gap = Reflect.get(native(row), 'contentContainerStyle').gap;
  assert.equal(gap, 9);
  assert.equal(native(cells[0]).style.marginLeft, 0);
  let end = 0;
  const bounds = cells.map((cell, i) => {
    const left = end;
    const right = left + widths[i];
    end = right + native(cell).style.marginRight + gap;
    return {left, right};
  });
  const last = end - gap - 327;
  assert.equal(bounds[1].left, last);
  assert.ok(bounds[4].right <= 327 && bounds[5].left >= 327);
  assert.ok(bounds[5].right <= last + 327);
  assert.ok(last + 327 - bounds[5].right < 4);
});
