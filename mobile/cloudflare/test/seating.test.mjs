import {test} from 'node:test';
import assert from 'node:assert/strict';
import {seatOrder} from '../../server/turns.mjs';

test('every seating order occurs exactly once across all possible shuffle draws', () => {
  for (const size of [2, 3, 4, 5]) {
    const invites = Object.freeze(['a', 'b', 'c', 'd', 'e'].slice(0, size));
    const seen = new Set();
    function draw(picks) {
      if (picks.length === size) {
        let index = 0;
        const seats = seatOrder(invites, {nextInt(limit) {
          assert.equal(limit, size - index);
          return picks[index++];
        }});
        assert.deepEqual([...seats].sort(), invites);
        seen.add(seats.join(''));
        return;
      }
      for (let i = 0; i < size - picks.length; i++) draw([...picks, i]);
    }
    draw([]);
    assert.equal(seen.size, [2, 6, 24, 120][size - 2]);
  }
});
