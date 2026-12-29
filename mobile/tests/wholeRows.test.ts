import assert from 'node:assert/strict';
import {test} from 'node:test';
import {act, createElement as h} from 'react';
import {draw, measure, native, screen} from './draw.ts';
import {assertProtectedRow} from './protectedRow.ts';
import {c, layout, size} from '../src/design.ts';
import {defaults, filterCards} from '../src/filterCards.ts';
import type {PlayerView} from '../src/game.ts';

const {CardFilters} = await import('../src/CardFilters.tsx');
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

for (const mode of ['hand', 'picker'] as const) {
  test(mode + ' reveals whole tags and counts at both limits, after swipes, refresh and focus', async t => {
    screen.fontScale = mode === 'hand' ? 1.35 : 1;
    const choices = ['space', 'event', 'building', 'science', 'microbe'];
    const change = t.mock.fn();
    const filters = (count: number) => {
      const result = filterCards([], defaults, false);
      for (const tag of choices) result.counts.set(tag, tag === 'microbe' ? count : 1);
      return h(CardFilters, {mode, filters: defaults, change, result, choices, total: count, actions: false, eligible: false});
    };
    const {id, render, tap} = await draw(t, filters(1));
    const row = id('filters.tagRow');
    const cells = choices.map(tag => id('filters.tag.' + tag));
    const positions = scrolls(row);
    const widths = choices.map(() => 44);
    assertProtectedRow(row);
    assertProtectedRow(row.parentElement!);
    assert.equal(Reflect.get(native(row), 'keyboardShouldPersistTaps'), 'handled');
    await act(() => {
      measure(row.parentElement!, 206, 44);
      cells.forEach((cell, i) => measure(cell, widths[i], 44));
    });
    assert.ok(row.nextElementSibling?.querySelector('[data-icon="swap-horizontal"]'));
    assert.equal(native(row.nextElementSibling!).style.width, 16);
    for (const cell of cells) {
      assert.ok(native(cell).style.minWidth >= layout.tap && native(cell).style.minHeight >= layout.tap);
    }
    const {stops, visible} = checkStops(row, cells, widths, 190, 4);
    assert.deepEqual(visible, [[true, true, true, true, false], [false, true, true, true, true]]);
    await act(() => Reflect.get(native(row), 'onMomentumScrollEnd')({nativeEvent: {contentOffset: {x: stops.at(-1)}}}));
    await render(filters(1));
    assert.deepEqual(positions, []);
    await act(() => Reflect.get(native(cells[0]), 'onFocus')({currentTarget: cells[0]}));
    assert.equal(positions.at(-1), 0);
    await act(() => Reflect.get(native(cells[4]), 'onFocus')({currentTarget: cells[4]}));
    assert.equal(positions.at(-1), stops.at(-1));
    await render(filters(12));
    widths[4] = 52;
    await act(() => measure(cells[4], 52, 44));
    assert.equal(cells[4].getAttribute('aria-label'), 'Microbe, 12 cards');
    const refreshed = checkStops(row, cells, widths, 190, 4);
    assert.equal(positions.at(-1), refreshed.stops.at(-1));
    assert.equal(change.mock.callCount(), 0);
    await tap(cells[4]);
    assert.deepEqual(change.mock.calls[0].arguments[0].tags, ['microbe']);
    await act(() => measure(row.parentElement!, 128, 44));
    const narrow = checkStops(row, cells, widths, 112, 4);
    assert.equal(narrow.stops.length, 3);
    assert.equal(positions.at(-1), narrow.stops.at(-1));
    for (const [i, cell] of cells.entries()) {
      await act(() => Reflect.get(native(cell), 'onFocus')({currentTarget: cell}));
      assert.ok(narrow.visible[narrow.stops.indexOf(positions.at(-1)!)]?.[i]);
    }
    await act(() => measure(row.parentElement!, 271, 44));
    assert.ok(!row.nextElementSibling && !Reflect.get(native(row), 'snapToOffsets'));
    assert.ok(id('filters.search') && id('filters.sort'));
  });
}


test('an inserted tag keeps the trailing page aligned while the new count is measured', async t => {
  const cards = (choices: string[]) => h(CardFilters, {mode: 'hand', filters: defaults, choices, total: 12,
    result: filterCards([], defaults, false), actions: false, eligible: false, change: () => assert.fail()});
  const tags = ['space', 'event', 'building', 'science', 'microbe'];
  const {id, render} = await draw(t, cards(tags));
  const row = id('filters.tagRow');
  const positions = scrolls(row);
  const cells = tags.map(tag => id('filters.tag.' + tag));
  await act(() => {
    measure(row.parentElement!, 206, 44);
    cells.forEach(cell => measure(cell, 44, 44));
  });
  const x = Reflect.get(native(row), 'snapToOffsets').at(-1);
  await act(() => Reflect.get(native(row), 'onMomentumScrollEnd')({nativeEvent: {contentOffset: {x}}}));
  await render(cards(['plant', ...tags]));
  const plant = id('filters.tag.plant');
  await act(() => measure(plant, 52, 44));
  const {stops} = checkStops(row, [plant, ...cells], [52, ...tags.map(() => 44)], 190, 4);
  assert.notEqual(stops.at(-1), x);
  assert.equal(positions.at(-1), stops.at(-1));
});

for (const mode of ['hand', 'picker'] as const) {
  test(mode + ' keeps a pointer target still after wheeling past a focused tag', async t => {
    const {Platform} = await import('react-native');
    const os = Platform.OS;
    Object.assign(Platform, {OS: 'web'});
    t.after(() => {Object.assign(Platform, {OS: os});});
    const choices = ['space', 'event', 'building', 'science', 'microbe'];
    const change = t.mock.fn();
    const {id, tap} = await draw(t, h(CardFilters, {mode, filters: defaults, choices, total: 12,
      result: filterCards([], defaults, false), actions: false, eligible: false, change}));
    const row = id('filters.tagRow');
    const positions = scrolls(row);
    const cells = choices.map(tag => id('filters.tag.' + tag));
    await act(() => {
      measure(row.parentElement!, 206, 44);
      cells.forEach(cell => measure(cell, 44, 44));
    });
    const wheel = (x: number) => act(() => Reflect.get(native(row), 'onScroll')?.({nativeEvent: {contentOffset: {x}}}));
    const focus = (cell: HTMLElement, visible: boolean) => act(() => {
      Object.assign(cell, {matches: (selector: string) => selector === ':focus-visible' && visible});
      Reflect.get(native(cell), 'onFocus')({currentTarget: cell});
    });
    const end = () => Reflect.get(native(row), 'snapToOffsets').at(-1);
    await focus(cells[0], true);
    assert.deepEqual(positions, [0]);
    await wheel(end());
    await act(() => measure(cells[4], 52, 44));
    assert.deepEqual(positions, [0, end()]);
    await act(() => Reflect.get(native(cells[0]), 'onBlur')());
    await focus(cells[2], false);
    assert.deepEqual(positions, [0, end()]);
    await tap(cells[2]);
    assert.equal(change.mock.callCount(), 1);
    assert.deepEqual(change.mock.calls[0].arguments[0].tags, ['building']);
    await focus(cells[0], true);
    assert.equal(positions.at(-1), 0);
  });
}

for (const mode of ['hand', 'picker'] as const) {
  for (const os of ['ios', 'web']) {
    test(mode + ' on ' + os + ' keeps whole tags when the last count loses a digit', async t => {
      const {Platform} = await import('react-native');
      const old = Platform.OS;
      Object.assign(Platform, {OS: os});
      t.after(() => {Object.assign(Platform, {OS: old});});
      const choices = ['space', 'event', 'building', 'science', 'microbe'];
      const cards = (count: number) => {
        const result = filterCards([], defaults, false);
        result.counts.set('microbe', count);
        return h(CardFilters, {mode, filters: defaults, change: () => assert.fail(),
          result, choices, total: count, actions: false, eligible: false});
      };
      const {id, render} = await draw(t, cards(10));
      const row = id('filters.tagRow');
      const cells = choices.map(tag => id('filters.tag.' + tag));
      const positions = scrolls(row);
      const widths = [44, 44, 44, 44, 52];
      const scroll = (x: number, width: number, event = os === 'web' ? 'onScroll' : 'onMomentumScrollEnd') =>
        act(() => Reflect.get(native(row), event)?.({nativeEvent: {
          contentOffset: {x}, contentSize: {width}, layoutMeasurement: {width: 200},
        }}));
      await act(() => {
        measure(row.parentElement!, 216, 44);
        cells.forEach((cell, i) => measure(cell, widths[i], 44));
      });
      const {stops} = checkStops(row, cells, widths, 200, 4);
      assert.equal(stops.at(-1), 52);
      await scroll(52, 252);
      await render(cards(9));
      await scroll(48, 248, 'onScroll');
      assert.deepEqual(positions, []);
      widths[4] = 44;
      await act(() => measure(cells[4], 44, 44));
      assert.equal(positions.at(-1), 52);
      assert.deepEqual(checkStops(row, cells, widths, 200, 4).stops, stops);
      await scroll(0, 252);
      positions.length = 0;
      await render(cards(10));
      await act(() => measure(cells[4], 52, 44));
      assert.deepEqual(positions, []);
      if (os === 'ios') {
        await scroll(0, 252, 'onScrollBeginDrag');
        await scroll(35, 252, 'onScrollEndDrag');
        await scroll(35, 252, 'onMomentumScrollBegin');
        await render(cards(9));
        await act(() => measure(cells[4], 44, 44));
        assert.deepEqual(positions, []);
        await scroll(48, 248);
        await scroll(52, 252);
        assert.deepEqual(positions, [52]);
      }
    });
  }
}

for (const mode of ['hand', 'picker', 'header'] as const) {
  test(mode + ' waits for a drag to settle when a value changes width', async t => {
    const choices = ['space', 'event', 'building', 'science', 'microbe'];
    const header = mode === 'header';
    screen.fontScale = header ? 2 : 1;
    const {id} = await draw(t, header ?
      h(GameHeader, {title: 'Test', player: view.thisPlayer, view, busy: false, onBack() {}}) :
      h(CardFilters, {mode, filters: defaults, choices, total: 12, result: filterCards([], defaults, false),
        actions: false, eligible: false, change: () => assert.fail()}));
    const row = id(header ? 'game.stats' : 'filters.tagRow');
    const positions = scrolls(row);
    const cells = header ? trackRow(id) : choices.map(tag => id('filters.tag.' + tag));
    const widths = header ? [42, 72, 116, 138, 80] : [44, 44, 44, 44, 44];
    const page = header ? 203 : 190;
    const last = widths.length - 1;
    const original = widths[last];
    const send = (type: string, x: number) => act(() => Reflect.get(native(row), type)?.({nativeEvent: {contentOffset: {x}}}));
    const sizeLast = (width: number) => act(() => {
      widths[last] = width;
      measure(cells[last], width, 44);
    });
    const end = () => Reflect.get(native(row), 'snapToOffsets').at(-1);
    await act(() => {
      measure(row.parentElement!, header ? 225 : 206, 44);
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
    if (!header) {
      positions.length = 0;
      const oldEnd = end();
      await send('onScrollBeginDrag', 0);
      await send('onScrollEndDrag', 30);
      await send('onMomentumScrollBegin', 30);
      await sizeLast(original + 8);
      assert.deepEqual(positions, []);
      await send('onMomentumScrollEnd', oldEnd);
      assert.deepEqual(positions, [end()]);
    }
    if (header) await act(() => Reflect.get(native(row), 'onContentSizeChange')(end() + page, 44));
    const {stops, visible} = checkStops(row, cells, widths, page, header ? 12 : 4);
    for (const i of [0, last]) {
      await act(() => Reflect.get(native(cells[i]), 'onFocus')({currentTarget: cells[i]}));
      assert.ok(visible[stops.indexOf(positions.at(-1)!)]?.[i]);
    }
  });
}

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

test('a crowded search row shares spare space between tags without indenting the first one', async t => {
  const choices = ['earth', 'space', 'event', 'plant', 'science', 'building', 'jovian', 'power', 'animal', 'microbe'];
  const {id, tap} = await draw(t, h(CardFilters, {mode: 'hand', filters: defaults, choices, total: 10,
    result: filterCards([], defaults, false), actions: false, eligible: false, change: () => assert.fail()}));
  await tap('filters.search');
  const row = id('filters.tagRow');
  const cells = choices.map(tag => id('filters.tag.' + tag));
  await act(() => {
    measure(row.parentElement!, 343, 44);
    cells.forEach(cell => measure(cell, 44, 44));
  });
  assert.equal(native(cells[0]).style.marginLeft, 0);
  checkStops(row, cells, choices.map(() => 44), 327, 4);
});

test('removing the last tag keeps keyboard focus on its own page', async t => {
  const choices = ['space', 'event', 'building', 'science', 'microbe'];
  const cards = (tags: string[]) => h(CardFilters, {mode: 'hand', filters: {...defaults, tags}, choices, total: 12,
    result: filterCards([], defaults, false), actions: false, eligible: false, change: () => assert.fail()});
  const {id, render} = await draw(t, cards(['space', 'microbe']));
  const row = id('filters.tagRow');
  const positions = scrolls(row);
  const cells = choices.map(tag => id('filters.tag.' + tag));
  await act(() => {
    measure(row.parentElement!, 206, 44);
    cells.forEach(cell => measure(cell, 44, 44));
  });
  await act(() => Reflect.get(native(cells[4]), 'onFocus')({currentTarget: cells[4]}));
  assert.equal(positions.at(-1), 0);
  await render(cards(['space']));
  assert.equal(positions.at(-1), Reflect.get(native(row), 'snapToOffsets').at(-1));
});

test('tags that do not fit keep one gap between them and never show a part of a tag', async () => {
  const {evenPages} = await import('../src/Players.tsx');
  for (const [widths, viewport] of [
    [[44, 44, 44, 44, 44, 44], 227],
    [[44, 44, 44, 44, 44, 44, 44], 300],
    [[44, 52, 44, 44, 44, 52, 44, 44, 44], 227],
    [[44, 44, 44, 44, 52], 190],
    [[58, 58, 70, 58, 58, 58, 58, 58, 70, 58], 230],
    [[50.7, 44, 44, 44, 44, 44, 44], 190],
  ] as const) {
    const names = widths.map((_, i) => String(i));
    const pages = evenPages(names, Object.fromEntries(widths.map((width, i) => [i, width])), viewport, 4)!;
    const gaps = names.slice(0, -1).map(name => Number(pages.styles[name].marginRight) + 4);
    assert.ok(Math.max(...gaps) - Math.min(...gaps) <= 4, JSON.stringify([widths, gaps]));
    assert.ok(Math.max(...gaps) < 44, JSON.stringify([widths, gaps]));
    for (const stop of pages.stops) {
      let left = 0;
      for (const [i, width] of widths.entries()) {
        const cut = left + width > stop + 0.01 && left < stop - 0.01 || left < stop + viewport - 0.01 && left + width > stop + viewport + 0.01;
        assert.ok(!cut, JSON.stringify([widths, gaps, stop, i]));
        left += width + (gaps[i] ?? 0);
      }
    }
  }
});

test('a chosen tag comes first in a crowded row', async t => {
  const choices = ['space', 'event', 'building', 'science', 'microbe'];
  const {id} = await draw(t, h(CardFilters, {mode: 'hand', filters: {...defaults, tags: ['microbe', 'building']}, choices, total: 12,
    result: filterCards([], defaults, false), actions: false, eligible: false, change: () => assert.fail()}));
  const order = Array.from(id('filters.tagRow').querySelectorAll('[data-id^="filters.tag."]'), cell => cell.getAttribute('data-id')!.slice(12));
  assert.deepEqual(order, ['microbe', 'building', 'space', 'event', 'science']);
});

test('a tag chosen on a later page stays in view while its new width is measured', async t => {
  const choices = ['space', 'event', 'building', 'science', 'plant', 'animal', 'microbe'];
  const cards = (tags: string[]) => h(CardFilters, {mode: 'hand', filters: {...defaults, tags}, choices, total: 12,
    result: filterCards([], defaults, false), actions: false, eligible: false, change: () => assert.fail()});
  const {id, render} = await draw(t, cards([]));
  const row = id('filters.tagRow');
  const positions = scrolls(row);
  await act(() => {
    measure(row.parentElement!, 206, 44);
    choices.forEach(tag => measure(id('filters.tag.' + tag), 44, 44));
  });
  const x = Reflect.get(native(row), 'snapToOffsets').at(-1);
  await act(() => Reflect.get(native(row), 'onMomentumScrollEnd')({nativeEvent: {contentOffset: {x}}}));
  await render(cards(['microbe']));
  await act(() => measure(id('filters.tag.microbe'), 50.7, 44));
  assert.equal(positions.at(-1), 0);
});
