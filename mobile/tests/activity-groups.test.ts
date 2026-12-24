import {test} from 'node:test';
import assert from 'node:assert/strict';
import {groups, shortLine} from '../src/activityGroups.ts';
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

test('only hide the repeated name when the exact visible actor is available and preserve effects', () => {
  const e = {...entry('sol gained 2 plants', '7'), parts: [{text: 'sol gained 2 '}, {text: 'plants', icon: 'plants'}]};
  assert.equal(shortLine(e, 'sol').text, 'Gained 2 plants');
  assert.equal(shortLine(e, 'sol').parts?.[1].icon, 'plants');
  assert.equal(shortLine(e, 'luna'), e);
  assert.equal(shortLine({...e, private: true}, 'sol').text, e.text);
  assert.equal(shortLine({...e, history: undefined}, 'sol').text, e.text);
});
