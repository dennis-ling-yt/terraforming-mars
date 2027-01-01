import assert from 'node:assert/strict';
import {test} from 'node:test';
import {act, createElement as h} from 'react';
import {draw, measure, native, screen} from './draw.ts';
import {assertProtectedRow} from './protectedRow.ts';
import {c, layout, size} from '../src/design.ts';
import type {PlayerView} from '../src/game.ts';

const {GameHeader} = await import('../src/GameHeader.tsx');

const player = {name: 'Sol', color: 'red', terraformRating: 26, victoryPointsBreakdown: {total: 26}};
const view = {color: 'red', thisPlayer: player, players: [player, ...['blue', 'green', 'yellow', 'black'].map(color => ({...player, color}))],
  game: {generation: 2, temperature: -14, oxygenLevel: 0, oceans: 9, phase: 'drafting', gameOptions: {showVP: 'yours'}}} as unknown as PlayerView;
const keys = ['phase', 'ownScore', 'temperature', 'oxygen', 'oceans'];

function trackRow(id: (name: string) => HTMLElement) {
  return keys.map(key => id('game.' + key)).filter(Boolean);
}

function scrolls(row: HTMLElement) {
  const positions: number[] = [];
  Object.assign(row, {getInnerViewRef: () => row, scrollTo: ({x}: {x: number}) => positions.push(x)});
  return positions;
}

function checkStops(row: HTMLElement, cells: HTMLElement[], widths: number[], page: number, gap: number, tolerance = 0.01) {
  const stops: number[] = Reflect.get(native(row), 'snapToOffsets');
  assert.ok(stops?.length > 1);
  let x = Object.assign({}, ...[Reflect.get(native(row), 'contentContainerStyle')].flat()).paddingLeft ?? 0;
  const bounds = cells.map((cell, i) => {
    const style = native(cell).style;
    const left = x + (style.marginLeft ?? 0);
    const right = left + widths[i];
    x = right + (style.marginRight ?? 0) + gap;
    return {left, right};
  });
  assert.equal(stops[0], 0);
  assert.ok(Math.abs(stops.at(-1)! - (x - gap - page)) <= tolerance);
  const visible = stops.map(stop => bounds.map(({left, right}) => {
    if (right <= stop + tolerance || left >= stop + page - tolerance) return false;
    assert.ok(left >= stop - tolerance && right <= stop + page + tolerance, JSON.stringify({left, right, stop, page}));
    return true;
  }));
  assert.ok(cells.every((_, i) => visible.some(show => show[i])));
  return {stops, visible};
}

test('Draft uses the fitting Cards size only after measuring the larger tracks at 440 XXXL', async t => {
  Object.assign(screen, {width: 440, height: 956, fontScale: 1.35});
  const header = (draftRoster: boolean) => h(GameHeader, {title: 'Test', player: view.thisPlayer, view: structuredClone(view),
    busy: false, draftRoster, onBack() {}});
  const {id, render, text} = await draw(t, header(true));
  const font = () => native(id('game.phase').firstElementChild!).style.fontSize;
  const resize = (width: number, sizes: number[]) => act(() => {
    measure(id('game.stats').parentElement!, width, 52);
    trackRow(id).forEach((cell, i) => measure(cell, sizes[i], 26));
  });
  assert.equal(font(), size.head);
  await resize(367.667, [26.667, 59.667, 89.667, 105, 79]);
  assert.equal(font(), size.small);
  const compact = [21.667, 48.333, 70.333, 81, 61.667];
  await resize(367.667, compact);
  await render(header(true));
  assert.equal(font(), size.small);
  assert.ok(!id('game.overflow'));
  assert.equal(text(id('game.stats')), 'G226 VP-14°/8°0%/14%9/9');
  assert.ok(id('game.oceans').querySelector('[data-icon="checkmark-circle"]'));
  await render(header(false));
  await resize(356, compact);
  assert.ok(!id('game.overflow'));
  screen.width = 375;
  await render(header(true));
  await resize(303, [21.5, 48.5, 67.5, 78.5, 57]);
  assert.ok(!id('game.overflow') && !id('game.scoreRule'));
  Object.assign(screen, {width: 440, fontScale: 1});
  await render(header(true));
  await resize(368, [19.667, 44, 72.667, 84, 69.667]);
  assert.equal(font(), size.head);
  assert.equal(text(id('game.ownScore')), '26 VP');
  assert.equal(native(id('game.globals')).style.gap, 20.5);
  assert.ok(!id('game.overflow') && !id('game.scoreRule'));
});

for (const os of ['web', 'ios'] as const) {
  test('payment header uses whole-item stops on ' + os, async t => {
    const {Platform} = await import('react-native');
    t.mock.property(Platform, 'OS', os);
    Object.assign(screen, {width: 320, fontScale: 1});
    const {id} = await draw(t, h(GameHeader, {title: 'Test', player: view.thisPlayer, view, busy: false,
      onBack() {}, stepBack: {label: 'Back to projects', back() {}}}));
    const row = id('game.stats');
    const markers = () => Array.from(row.querySelectorAll(':scope > [aria-hidden="true"]'));
    const noWebSnap = () => {
      assert.equal(native(row).style.scrollSnapType, undefined);
      assert.equal(markers().length, 0);
    };
    noWebSnap();
    const widths = [16, 32, 49, 85, 41];
    await act(() => trackRow(id).forEach((cell, i) => measure(cell, widths[i], 26)));
    const {stops} = checkStops(row, trackRow(id), widths, 176.425, 4, 0.001);
    if (os === 'web') {
      assert.equal(native(row).style.scrollSnapType, 'x mandatory');
      assert.deepEqual(markers().map(marker => native(marker).style.left), stops);
      for (const marker of markers()) {
        assert.equal(native(marker).style.scrollSnapAlign, 'start');
        assert.equal(native(marker).style.position, 'absolute');
        assert.equal(Reflect.get(native(marker), 'pointerEvents'), 'none');
      }
    } else noWebSnap();
    await act(() => measure(id('game.oxygen'), 180, 26));
    noWebSnap();
    await act(() => measure(id('game.oxygen'), 40, 26));
    assert.ok(!id('game.overflow'));
    noWebSnap();
  });
}

test('enlarged private score keeps the first page flush at 440 pt', async t => {
  Object.assign(screen, {width: 440, fontScale: 2});
  const {id} = await draw(t, h(GameHeader, {title: 'Test', player: view.thisPlayer, view, busy: false, onBack() {}}));
  const cells = trackRow(id);
  const widths = [36, 78, 92, 112, 80];
  await act(() => cells.forEach((cell, i) => measure(cell, widths[i], 44)));
  checkStops(id('game.stats'), cells, widths, 354, 12);
});

for (const retry of [false, true]) {
  test('payment settles on whole tracks and keeps focus through resize, Retry ' + retry, async t => {
    Object.assign(screen, {width: 375, fontScale: 2});
    const {id, get} = await draw(t, h(GameHeader, {title: 'Test', player: view.thisPlayer, view, busy: false,
      onBack() {}, stepBack: {label: 'Back to projects', back() {}}, retry: retry ? () => {} : undefined}));
    const row = id('game.stats');
    const positions = scrolls(row);
    const cells = trackRow(id);
    const widths = [42, 72, 116, 138, 80];
    if (retry) {
      cells.push(...cells.splice(0, 2));
      cells.unshift(get('[aria-label="Updates delayed. Retry"]'));
      widths.push(...widths.splice(0, 2));
      widths.unshift(142);
    }
    await act(() => {
      measure(row.parentElement!, 225, 44);
      cells.forEach((cell, i) => measure(cell, widths[i], 44));
      if (retry) measure(id('game.globals'), 342, 44);
    });
    assert.ok(id('game.overflow'));
    assert.ok(!id('game.scoreRule'));
    assertProtectedRow(row.parentElement!.parentElement!);
    const {stops, visible} = checkStops(row, cells, widths, 203, retry ? 4 : 12);
    const report = Reflect.get(native(row), 'onContentSizeChange');
    await act(() => report(stops[stops.length - 1] + 203, 44));
    for (const i of [...cells.keys(), 0]) {
      await act(() => Reflect.get(native(cells[i]), 'onFocus')({currentTarget: cells[i]}));
      assert.ok(visible[stops.indexOf(positions.at(-1)!)]?.[i]);
    }
    await act(() => Reflect.get(native(cells[0]), 'onBlur')());
    await act(() => Reflect.get(native(row), 'onMomentumScrollEnd')({nativeEvent: {contentOffset: {x: stops.at(-1)}}}));
    await act(() => measure(row.parentElement!, 290, 44));
    const resized = checkStops(row, cells, widths, 268, retry ? 4 : 12);
    assert.equal(positions.at(-1), resized.stops.at(-1));
    assert.equal(id('game.oceans').getAttribute('aria-label'), '9 of 9 oceans, complete');
    assert.equal(native(get('[aria-label="Back to projects"]')).style.width, layout.tap);
  });
}

test('large Retry text wraps within the payment page so tracks start at the next stop', async t => {
  screen.fontScale = 2;
  const {id, get} = await draw(t, h(GameHeader, {title: 'Test', player: view.thisPlayer, view, busy: false,
    onBack() {}, stepBack: {label: 'Back to projects', back() {}}, retry() {}}));
  const retry = get('[aria-label="Updates delayed. Retry"]');
  const row = id('game.stats');
  const page = 203;
  const width = Math.min(245, native(retry).style.maxWidth ?? Infinity);
  const cells = trackRow(id);
  const widths = [42, 72, 116, 138, 80];
  await act(() => {
    measure(retry, width, 72);
    cells.forEach((cell, i) => measure(cell, widths[i], 44));
    measure(id('game.globals'), 342, 44);
  });
  assert.equal(width + native(retry).style.marginRight, page);
  assert.equal(native(retry.firstElementChild!).style.flexShrink, 1);
  checkStops(row, [retry, ...cells.slice(2), ...cells.slice(0, 2)], [width, ...widths.slice(2), ...widths.slice(0, 2)], page, 4);
});

test('a returning Retry starts at the first stop even after scrolling normal stats to the end', async t => {
  screen.fontScale = 2;
  const header = (delayed: boolean) => h(GameHeader, {title: 'Test', player: view.thisPlayer, view, busy: false,
    onBack() {}, retry: delayed ? () => {} : undefined});
  const {id, get, render} = await draw(t, header(true));
  const stats = () => trackRow(id).forEach((cell, i) => measure(cell, [42, 72, 116, 138, 80][i], 44));
  await act(() => {
    stats();
    measure(get('[aria-label="Updates delayed. Retry"]'), 185, 44);
    measure(id('game.globals'), 342, 44);
  });
  await render(header(false));
  await act(stats);
  const normal = native(id('game.stats'));
  const end = Reflect.get(normal, 'snapToOffsets').at(-1);
  await act(() => Reflect.get(normal, 'onMomentumScrollEnd')({nativeEvent: {contentOffset: {x: end}}}));
  await render(header(true));
  const row = id('game.stats');
  const positions = scrolls(row);
  await act(() => measure(row.parentElement!, 285, 44));
  assert.equal(positions.at(-1) ?? 0, 0);
});

for (const retryWidth of [110, 142]) {
  test('the last Retry stop starts at the first track at ' + retryWidth, async t => {
    screen.fontScale = 1.01;
    const {id, get} = await draw(t, h(GameHeader, {title: 'Test', player: view.thisPlayer, view, busy: false,
      onBack() {}, retry() {}}));
    const row = id('game.stats');
    const retry = get('[aria-label="Updates delayed. Retry"]');
    const positions = scrolls(row);
    const globals = 150;
    const page = 269;
    await act(() => {
      measure(retry, retryWidth, 44);
      trackRow(id).forEach((cell, i) => measure(cell, [16, 36, 47, 51, 44][i], 30));
      measure(id('game.globals'), globals, 44);
    });
    const start = retryWidth + 4 + globals > page ? page + 4 : page - globals;
    const padding = Object.assign({}, ...Reflect.get(native(row), 'contentContainerStyle')).paddingRight;
    const total = start + globals + 4 + 16 + 4 + 36 + padding;
    assert.equal(total - page, start);
    await act(() => Reflect.get(native(row), 'onContentSizeChange')(total, 44));
    assert.deepEqual(Reflect.get(native(row), 'snapToOffsets'), [0, start]);
    await act(() => Reflect.get(native(id('game.phase')), 'onFocus')());
    assert.equal(positions.at(-1), start);
    await act(() => Reflect.get(native(retry), 'onFocus')({currentTarget: retry}));
    assert.equal(positions.at(-1), 0);
  });
}

test('the header waits for a drag to settle when a value changes width', async t => {
  screen.fontScale = 2;
  const {id} = await draw(t, h(GameHeader, {title: 'Test', player: view.thisPlayer, view, busy: false, onBack() {}}));
  const row = id('game.stats');
  const positions = scrolls(row);
  const cells = trackRow(id);
  const widths = [42, 72, 116, 138, 80];
  const page = 203;
  const last = widths.length - 1;
  const original = widths[last];
  const send = (type: string, x: number) => act(() => Reflect.get(native(row), type)?.({nativeEvent: {contentOffset: {x}}}));
  const sizeLast = (width: number) => act(() => {
    widths[last] = width;
    measure(cells[last], width, 44);
  });
  const end = () => Reflect.get(native(row), 'snapToOffsets').at(-1);
  await act(() => {
    measure(row.parentElement!, 225, 44);
    cells.forEach((cell, i) => measure(cell, widths[i], 44));
  });
  await send('onMomentumScrollEnd', end());
  await send('onScrollBeginDrag', end());
  await sizeLast(original + 8);
  assert.deepEqual(positions, []);
  await send('onScrollEndDrag', 30);
  await send('onMomentumScrollBegin', 30);
  await sizeLast(original);
  assert.deepEqual(positions, []);
  await send('onMomentumScrollEnd', 0);
  await sizeLast(original + 8);
  assert.deepEqual(positions, []);
  await send('onScrollBeginDrag', 0);
  await send('onScrollEndDrag', end());
  await sizeLast(original);
  assert.deepEqual(positions, [end()]);
  await act(() => Reflect.get(native(row), 'onContentSizeChange')(end() + page, 44));
  const {stops, visible} = checkStops(row, cells, widths, page, 12);
  for (const i of [0, last]) {
    await act(() => Reflect.get(native(cells[i]), 'onFocus')({currentTarget: cells[i]}));
    assert.ok(visible[stops.indexOf(positions.at(-1)!)]?.[i]);
  }
});

for (const [width, height, fontScale] of [[375, 667, 1], [375, 667, 1.35], [440, 956, 1], [440, 956, 1.35]]) {
  test('Draft keeps the top line still on Cards at ' + width + ' scale ' + fontScale, async t => {
    Object.assign(screen, {width, height, fontScale});
    const active = {...view, waitingFor: {type: 'card' as const, title: 'Draft', buttonLabel: 'Draft'}};
    const header = (draftRoster: boolean) => h(GameHeader, {
      title: 'Test', player: active.thisPlayer, view: active, busy: false, draftRoster, onBack() {}, select() {},
    });
    const {id, render, text} = await draw(t, header(true));
    const geometry = () => {
      const toolbar = native(id('game.stats').parentElement!.parentElement!).style;
      return [toolbar.paddingLeft, toolbar.paddingTop, ...trackRow(id).map(cell => native(cell.querySelector('span')!).style.fontSize)];
    };
    const first = geometry();
    assert.deepEqual(first.slice(0, 2), [4, 4]);
    assert.ok(!id('cards.seats'));
    await render(header(false));
    assert.deepEqual(geometry(), first);
    assert.ok(!id('game.underline'));
    assert.equal(native(id('order.ring.red').nextElementSibling!).style.color, c.cyan);
    assert.match(id('seat.red').getAttribute('aria-label')!, /you/i);
    assert.match(text(id('seat.red')), /You26 TR/);
    assert.equal(text(id('game.ownScore')), '26 VP');
    await render(header(true));
    assert.deepEqual(geometry(), first);
    assert.ok(!id('cards.seats'));
  });
}
