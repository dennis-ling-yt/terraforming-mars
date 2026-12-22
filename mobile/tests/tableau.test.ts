import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {test} from 'node:test';
import {byType, cardHeight, cardWidths, pointsLabel, splitColumns} from '../src/cardGuide.ts';
import type {Info} from '../src/cards.ts';
import {faceLayout, smallCard} from '../src/design.ts';

const cards: Record<string, Info> = createRequire(import.meta.url)('../src/card-data.json');
const item = (name: string) => ({card: {name}, info: cards[name]});

for (const width of [320, 340, 344, 364, 365, 375, 440]) {
  for (const scale of [0.8, 1, 1.3]) {
    test('card widths at ' + width + ' and text scale ' + scale, () => {
      const wide = width >= 365 && scale <= 1;
      assert.deepEqual(cardWidths(width, scale), wide
        ? {columns: 3, across: 2, board: (width - 24) / 3, hand: (width - 24) / 2}
        : {columns: 2, across: 1, board: (width - 20) / 2, hand: width - 16});
    });
  }
}

test('wide windows use the page width before choosing the layout', () => {
  assert.deepEqual(cardWidths(1200, 1), cardWidths(620, 1));
  assert.deepEqual(cardWidths(1200, 2), cardWidths(620, 2));
});

test('columns fill from the left and prefer the earliest equally good cuts', () => {
  const height = () => 20;
  assert.deepEqual(splitColumns([], height, 3), [[], [], []]);
  assert.deepEqual(splitColumns([1], height, 3), [[1], [], []]);
  assert.deepEqual(splitColumns([1, 2], height, 3), [[1], [2], []]);
  assert.deepEqual(splitColumns([1, 2, 3, 4], height, 3), [[1], [2], [3, 4]]);
  const sixty = Array.from({length: 60}, (_, i) => i);
  const columns = splitColumns(sixty, height, 3);
  assert.deepEqual(columns.map(run => run.length), [20, 20, 20]);
  assert.deepEqual(columns.flat(), sixty);
});

function tallest(columns: Array<Array<number>>) {
  return Math.max(...columns.map(run => run.reduce((sum, value) => sum + value + 4, -4)));
}

for (const count of [2, 3] as const) {
  test('best ordered split including gaps for ' + count + ' columns', () => {
    for (const heights of [[30, 9, 9, 9, 20, 7], [8, 1, 2, 1], [7, 7, 18, 2, 10, 3, 16], [40, 5, 6]]) {
      let best = Infinity;
      for (let a = 1; a < heights.length; a++) {
        for (let b = a + 1; b <= heights.length; b++) {
          const runs = [heights.slice(0, a), heights.slice(a, b)];
          if (b < heights.length) runs.push(heights.slice(b));
          if (runs.length === count) best = Math.min(best, tallest(runs));
        }
      }
      const columns = splitColumns(heights, value => value, count);
      assert.deepEqual(columns.flat(), heights);
      assert.equal(columns.length, count);
      assert.equal(tallest(columns), best);
    }
  });
}

test('type grouping preserves play order and unknown cards', () => {
  const unknown = {card: {name: 'Unknown'}, info: {...cards.Loan, type: ''}};
  const input = ['Asteroid', 'Mining Rights', 'Space Mirrors', 'Solar Power', 'Pets', 'Imported GHG'].map(item);
  assert.deepEqual(byType([unknown, ...input]), [input[2], input[4], input[1], input[3], input[0], input[5], unknown]);
});

test('an unknown card with a long word still participates in balancing', () => {
  const unknown = {card: {name: 'InterplanetaryTransportation'}, info: {
    type: '', tags: [], description: '', requirements: '',
  }};
  const height = cardHeight(unknown, cardWidths(375, 1).board, 1);
  assert.ok(Number.isFinite(height) && height > 0);
});

for (const name of ['Business Network', "Inventors' Guild", 'Protected Habitats']) {
  test('column includes the caption for ' + name, () => {
    const active = item(name);
    const plain = {...active, info: {...active.info, type: 'automated'}};
    assert.ok(cardHeight(active, 138, 1) >= cardHeight(plain, 138, 1) + 14);
  });
}

test('card heights follow what each card draws', () => {
  const base = {card: {name: 'Loan'}, info: {type: 'automated', tags: [], description: '', requirements: '', w: [2.4]}};
  const plain = cardHeight(base, 138, 1);
  const row = smallCard.icon + faceLayout.rowGap;
  assert.equal(plain, 8 + 20 + 4 + 16 + 6);
  assert.equal(cardHeight({...base, card: {name: 'Loan', resources: 1}}, 138, 1), plain + row);
  assert.equal(cardHeight({...base, card: {name: 'Loan', bonusResource: ['steel']}}, 138, 1), plain + row);
  assert.equal(cardHeight({...base, status: 'Action ready'}, 138, 1), plain + row);
  assert.equal(cardHeight({...base, info: {...base.info, face: {vp: 1}}}, 138, 1), plain + row);
  assert.equal(cardHeight({...base, info: {...base.info, tags: ['space', 'earth'], face: {req: [{i: 'oceans', n: 3}]}}}, 138, 1), plain - 2);
  assert.equal(cardHeight(base, 138, 1.5), plain + 8);
  assert.equal(cardHeight(base, 138, 3), cardHeight(base, 138, 1.5));
});

test('a caption adds one line height for each line it needs', () => {
  const active = item('Business Network');
  const extra = (scale: number) => cardHeight(active, 138, scale) -
    cardHeight({...active, info: {...active.info, type: 'automated'}}, 138, scale) - faceLayout.rowGap;
  assert.equal(extra(1) % faceLayout.captionLine, 0);
  assert.ok(extra(1) >= 2 * faceLayout.captionLine);
  assert.ok(extra(1.5) > extra(1));
});

test('printed points are spelled out', () => {
  for (const [name, expected] of [
    ['Mangrove', '1 VP'],
    ['Pets', '1 VP per 2 animals here'],
    ['Search For Life', '3 VP with science here'],
    ['Capital', '1 VP per adjacent ocean'],
    ['Commercial District', '1 VP per adjacent city'],
    ['Immigration Shuttles', '1 VP per 3 cities'],
    ['Water Import From Europa', '1 VP per jovian tag'],
    ['Loan', undefined],
  ] as const) assert.equal(pointsLabel(cards[name].face?.vp), expected, name);
});

test('the reference board with four stand-ins leaves 487pt for the rows above the columns', () => {
  const names = [
    'Aquifer Pumping', 'Mars University', 'Underground Detonations', 'Search For Life', 'Space Mirrors',
    'Mining Rights', 'Solar Power', 'Titanium Mine', 'Greenhouses', 'Industrial Microbes', 'Toll Station',
    'Carbonate Processing', 'Black Polar Dust', 'Indentured Workers', 'Imported GHG',
    'Regolith Eaters', 'Development Center', 'Farming', 'Asteroid',
  ];
  const played = byType(names.map(name => ({info: cards[name], card: {
    name,
    resources: name === 'Search For Life' || name === 'Regolith Eaters' ? 1 : 0,
    bonusResource: name === 'Mining Rights' ? ['steel' as const] : undefined,
  }})));
  const {board, columns} = cardWidths(440, 1);
  const heights = played.map(entry => cardHeight(entry, board, 1));
  assert.equal(heights[0], 76);
  assert.equal(heights[1], 98);
  assert.equal(heights[2], 88);
  assert.ok(tallest(splitColumns(heights, value => value, columns)) <= 661);
});
