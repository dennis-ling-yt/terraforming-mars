import assert from 'node:assert/strict';
import {test, type TestContext} from 'node:test';
import {act, createElement as h} from 'react';
import {draw, measure, native, screen} from './draw.ts';
import {defaults, filterCards} from '../src/filterCards.ts';
import {contentWidth} from '../src/presentation.ts';

const {CardFilters} = await import('../src/CardFilters.tsx');
const {cardInfo} = await import('../src/cards.ts');
type Props = React.ComponentProps<typeof CardFilters>;
const all = ['plant', 'building', 'space', 'animal', 'science', 'microbe', 'jovian', 'earth', 'city', 'power', 'event', 'wild'];
const phones = [
  [375, 667, 1],
  [440, 956, 1],
  [375, 667, 1.6],
  [440, 956, 1.6],
  [375, 667, 3],
] as const;

function row(count: number, props: Partial<Props> = {}, cards = 1) {
  const choices = all.slice(0, count);
  const result = filterCards([], defaults, false);
  const printed = new Map(choices.map((tag, i) => [tag, i ? cards : 12]));
  for (const [tag, n] of printed) result.counts.set(tag, n);
  Object.defineProperty(result, 'printed', {value: printed});
  return h(CardFilters, {mode: 'hand', filters: defaults, choices, total: 14, result, actions: false, eligible: false,
    change: () => assert.fail(), ...props});
}

/* Where each tag stands, wrapped as the phone does, and what is left of the last line. */
function places(id: (name: string) => HTMLElement, width = contentWidth(screen.width)) {
  const room = width + 1e-9;
  const tags = [...id('filters.tagRow').querySelectorAll<HTMLElement>('[data-id^="filters.tag."]')];
  let x = 0;
  let line = 0;
  const found = tags.map(tag => {
    const {width, paddingLeft, minHeight, marginRight} = native(tag).style;
    assert.ok(width > 0 && minHeight >= 44);
    if (x + width + marginRight > room) [x, line] = [0, line + 1];
    x += width + marginRight;
    assert.ok(x <= room, tag.dataset.id);
    return {id: tag.dataset.id, line, left: x - width - marginRight + paddingLeft, right: x};
  });
  return {found, lines: line + 1, rest: room - x};
}

/* True when the tags or anything around them can be scrolled sideways. */
const scrollsSideways = (row: Element) => [row, ...row.querySelectorAll('div')].some(node => Reflect.get(native(node) ?? {}, 'horizontal'));

async function shown(t: TestContext, node: React.ReactNode, [width, height, fontScale]: readonly [number, number, number]) {
  Object.assign(screen, {width, height, fontScale});
  return draw(t, node);
}

for (const phone of phones) {
  for (const mode of ['hand', 'played', 'picker'] as const) {
    test(mode + ' shows every tag in even columns without scrolling at ' + phone.join(' x '), async t => {
      for (let count = 1; count <= all.length; count++) {
        const boardTotals = mode === 'played' ? Object.fromEntries(all.slice(0, count).map(tag => [tag, 3])) : undefined;
        const {id, get, close} = await shown(t, row(count, {mode, boardTotals}), phone);
        const {found, lines} = places(id);
        assert.equal(found.length, count);
        assert.ok(!get('[data-icon="swap-horizontal"]'));
        assert.ok(!scrollsSideways(id('filters.tagRow')));
        if (lines > 1) {
          const columns = found.filter(tag => tag.line === 0);
          for (const line of [...Array(lines).keys()]) {
            for (const [i, tag] of found.filter(tag => tag.line === line).entries()) {
              assert.ok(Math.abs(tag.left - columns[i].left) < 0.01, count + ' ' + tag.id);
            }
          }
        }
        await close();
      }
    });
  }
}

test('few tags stand beside the icons, more get a line of their own, and the last of two lines leaves room for the icons', async t => {
  for (const [count, lines, beside] of [
    [3, 1, true],
    [5, 1, true],
    [8, 1, false],
    [11, 2, true],
  ] as const) {
    const {id, close} = await shown(t, row(count, {}, 1), [375, 667, 1]);
    const place = places(id);
    assert.equal(place.lines, lines, count + ' tags');
    assert.equal(place.rest >= 3 * 44, beside, count + ' tags');
    await close();
  }
});

test('tags above a title share their lines evenly', async t => {
  for (const [count, phone, lines] of [
    [11, [375, 667, 1], [6, 5]],
    [10, [440, 956, 1.235], [5, 5]],
    [10, [440, 956, 1.353], [5, 5]],
    [8, [402, 874, 2.643], [4, 4]],
    [8, [430, 932, 2.643], [4, 4]],
    [8, [440, 956, 2.643], [4, 4]],
  ] as const) {
    const {id, close} = await shown(t, row(count, {mode: 'played', rival: true, heading: 'Played · 12',
      boardTotals: Object.fromEntries(all.slice(0, count).map(tag => [tag, 3]))}), phone);
    const {found} = places(id);
    assert.deepEqual([0, 1].map(line => found.filter(tag => tag.line === line).length), lines, phone.join());
    await close();
  }
});

test('a browser whose scrollbar takes width keeps the columns', async t => {
  const {Platform} = await import('react-native');
  t.mock.property(Platform, 'OS', 'web');
  const {id} = await shown(t, row(11), [375, 667, 1]);
  const room = contentWidth(375) - 15;
  await act(() => measure(id('filters.tagRow'), room, 88));
  const {found, lines} = places(id, room);
  assert.equal(lines, 2);
  assert.ok(Math.abs(found.find(tag => tag.line === 1)!.left - found[0].left) < 0.01);
});

test('a chosen tag, a filter that lowers the counts and an open search move no tag', async t => {
  const {id, tap, render} = await shown(t, row(9), [375, 667, 1]);
  const before = places(id);
  const choices = all.slice(0, 9);
  await render(row(9, {filters: {...defaults, tags: ['science', 'city']}}));
  assert.deepEqual(places(id), before);
  assert.ok(id('filters.tag.science').querySelector('[data-icon="checkmark"]'));
  assert.ok(!id('filters.tag.plant').querySelector('[data-icon="checkmark"]'));
  const result = filterCards([], defaults, false);
  Object.defineProperty(result, 'printed', {value: new Map(choices.map((tag, i) => [tag, i ? 1 : 12]))});
  await render(row(9, {result, filters: {...defaults, group: 'ready'}}));
  assert.deepEqual(places(id), before);
  await tap('filters.search');
  assert.deepEqual(places(id), before);
});

test('printed counts ignore every filter', () => {
  const items = ['Mine', 'Research', 'Asteroid'].map(name => ({card: {name}, info: cardInfo(name), ready: false, cost: 0}));
  const result = filterCards(items as unknown as Parameters<typeof filterCards>[0], {...defaults, query: 'mine', group: 'ready'}, true);
  assert.equal(result.counts.size, 0);
  assert.equal(result.printed.get('science'), 1);
  assert.equal(result.printed.get('building'), 1);
});
