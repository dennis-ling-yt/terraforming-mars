import assert from 'node:assert/strict';
import {test} from 'node:test';
import {defaults, filterCards, toggleTag, type Filters} from '../src/filterCards.ts';
import type {ActionStatus} from '../src/cardGuide.ts';

function row(name: string, tags: string[], ready = false, hasAction = false, status?: ActionStatus) {
  return {card: {name}, info: {type: 'active', description: '', requirements: '', tags, hasAction}, ready, status};
}
const hand = [
  row('Research', ['science', 'science'], true),
  row('AI Central', ['science', 'building']),
  row('Space Elevator', ['space', 'building'], true),
  row('Asteroid', ['space']),
];
function listed(changes: Partial<Filters>, eligible = true) {
  return filterCards(hand, {...defaults, ...changes}, eligible);
}
test('multi-tag matches a card once even with duplicated symbols and overlapping choices', () => {
  const science = toggleTag([], 'science');
  const both = toggleTag(science, 'building');
  const results = listed({tags: both});
  assert.equal(results.counts.get('science'), 2);
  assert.equal(results.counts.get('building'), 2);
  assert.equal(results.visible.length, 3);
  assert.equal(listed({tags: []}).visible.length, 4);
  assert.deepEqual(results.visible, hand.slice(0, 3));
  assert.deepEqual(toggleTag(both, 'building'), science);
  assert.deepEqual(science, ['science']);
});
test('tag filters include name and playability while grouped counts include tags and name', () => {
  const result = listed({tags: ['building'], group: 'ready', query: '  AI  '});
  assert.equal(result.visible.length, 0);
  assert.equal(result.byGroup('all'), 1);
  assert.equal(result.byGroup('ready'), 0);
  assert.equal(listed({tags: ['science'], group: 'ready', query: 'AI'}).visible.length, 0);
  assert.deepEqual(listed({tags: ['building'], query: '  ai  '}).visible, [hand[1]]);
  assert.equal(listed({tags: ['building'], group: 'ready'}).counts.get('science'), 1);
});
test('a pending Ready filter never silently broadens while the opponent plays', () => {
  const filters = {tags: ['space'], group: 'ready', order: 'ready'} as const;
  const saved: Filters = {...filters, query: '', tags: [...filters.tags]};
  const waiting = listed(saved, false);
  assert.equal(waiting.paused, true);
  assert.deepEqual(waiting.visible, []);
  assert.equal(waiting.sort, 'original');
  assert.deepEqual(listed(saved).visible, [hand[2]]);
  assert.equal(listed(saved).sort, 'ready');
});
test('My board uses actions rather than card color, and retains play order', () => {
  const board = [row('Robinson Industries', [], false, true, 'Used this generation'),
    row('Space Station', ['space']), row('Space Elevator', ['space'], true, true, 'Action ready')];
  const result = filterCards(board, defaults, true);
  assert.deepEqual(result.visible, board);
  assert.equal(result.byGroup('all'), 3);
  assert.equal(result.byGroup('actions'), 2);
  assert.equal(result.byGroup('ready'), 1);
  assert.equal(result.byGroup('used'), 1);
  assert.deepEqual(filterCards(board, {...defaults, group: 'used'}, true).visible, [board[0]]);
});
