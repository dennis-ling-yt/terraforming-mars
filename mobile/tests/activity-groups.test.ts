import {test} from 'node:test';
import assert from 'node:assert/strict';
import {groups} from '../src/activityGroups.ts';
import type {ActivityEntry} from '../src/game.ts';

const entry = (text: string, action: string, actor = 'red', turn = 't'): ActivityEntry => ({
  text,
  private: false,
  timestamp: 101,
  history: {actor, turn, action},
});

const history = {turn: 't', actor: 'red', action: '1'};
const root: ActivityEntry = {...entry('Sol played Mine', '1'), history: {...history, role: 'action'}};
const gain: ActivityEntry = {...entry('Sol gained 2 steel because of Mine', '1'), history: {...history, role: 'result'}};

test('reused IDs and identical starts keep their own stable visible ordinals, even with reversed clocks', () => {
  const second = {...root, text: 'Sol played Fish', timestamp: 90};
  const result = {...gain, text: 'Sol gained 1 TR from Fish', timestamp: 80};
  const snapshot = [result, second, gain, gain, root];
  const original = structuredClone(snapshot);
  const list = groups(snapshot);
  assert.deepEqual(list, [
    {key: 4, root: second, results: [result]},
    {key: 1, root, results: [gain, gain]},
  ]);
  assert.deepEqual(snapshot, original);
  assert.deepEqual(groups([result, ...snapshot])[0], {...list[0], results: [result, result]});
  assert.deepEqual(groups([root, ...snapshot]).slice(1), list);
  assert.deepEqual(groups([root, root]).map(group => group.key), [2, 1]);
});

test('private, pending, legacy and interrupted rows never start or resume a run', () => {
  for (const boundary of [
    entry('Sol passed', '1'), entry('Sol ended turn', '1'), entry('Sol gained 4 M€', '1'),
    {...gain, history: undefined}, {...gain, history: {actor: 'red'}}, {...gain, private: true},
    {...gain, history: {...gain.history, actor: 'blue'}}, {...gain, history: {...gain.history, turn: 'u'}},
    {...gain, history: {...gain.history, action: '2'}},
  ]) {
    assert.deepEqual(groups([gain, boundary, gain, root]), [
      {key: 4, root: gain, results: []},
      {key: 3, root: boundary, results: []},
      {key: 1, root, results: [gain]},
    ]);
  }
  for (const start of [{...root, private: true}, {...root, history}, {...root, history: {actor: 'red'}}]) {
    assert.equal(groups([gain, start]).length, 2);
  }
  for (const field of ['turn', 'action', 'actor']) {
    for (const value of ['', undefined, 1]) {
      const malformed = (row: ActivityEntry) => ({...row, history: {...row.history, [field]: value}});
      assert.equal(groups([malformed(gain), malformed(root)]).length, 2);
    }
  }
});

test('legacy actions keep their visible names and resource icons in newest-first order', () => {
  const events = [
    entry('Sol played Fish', '2'),
    {...entry('Sol gained 2 plants', '1'), parts: [{text: 'Sol gained 2 '}, {text: 'plants', icon: 'plants'}]},
    entry('Sol played Mine', '1'),
  ];
  assert.deepEqual(groups(events).map(group => group.root), events);
  assert.ok(groups(events).every(group => group.results.length === 0));
});

test('timestamp ties keep newest actions and direct results first across private rows', () => {
  const latest = {...gain, text: 'Sol gained heat'};
  const log = [entry('late', '4', 'blue'), {...entry('private', '3'), private: true}, latest, gain, root];
  const original = structuredClone(log);
  assert.deepEqual(groups(log).map(({root, results}) => [root, ...results]), [[log[0]], [log[1]], [root, latest, gain]]);
  assert.deepEqual(log, original);
});
