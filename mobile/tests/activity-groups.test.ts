import {test} from 'node:test';
import assert from 'node:assert/strict';
import {groups, newestFirst} from '../src/activityGroups.ts';
import type {ActivityEntry} from '../src/game.ts';

const entry = (text: string, action: string, actor = 'red', turn = 't'): ActivityEntry => ({
  text,
  private: false,
  timestamp: 101,
  history: {actor, turn, action},
});

test('group only contiguous public events for at most two actions, in resolution order', () => {
  const a = entry('played', '1'),
    b = entry('gain', '1'),
    c = entry('draw', '2');
  assert.deepEqual(groups([c, b, a])[0].actions, [[a, b], [c]]);
  for (const boundary of [
    {...c, private: true},
    {...c, history: undefined},
    entry('next', '2', 'blue'),
    entry('next', '2', 'red', 'u'),
  ]) {
    assert.equal(groups([boundary, b, a]).length, 2);
  }
  assert.equal(groups([entry('late', '3'), c, b, a]).length, 2);
});

test('history preserves newest-first order across turns, effects, private rows and timestamp ties', () => {
  const log = [entry('late', '4', 'blue'), {...entry('private', '3'), private:true},
    entry('payout', '2'), entry('second', '2'), entry('first', '1')];
  const original = structuredClone(log);
  const history = newestFirst(log);
  assert.deepEqual(history.flatMap(group => group.actions.flat()), original);
  assert.deepEqual(history[2].actions, [[original[2],original[3]], [original[4]]]);
  assert.equal(history[2].latest.text, 'payout');
  assert.deepEqual(log, original);
});
