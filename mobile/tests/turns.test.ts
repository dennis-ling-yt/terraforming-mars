import assert from 'node:assert/strict';
import test from 'node:test';
import {needsAction, nextAlert, payload, quiet} from '../server/turns.mjs';

test('optional prompts, waits and results never count as required turns', () => {
  assert.equal(needsAction({game: {phase: 'action'}}), false);
  assert.equal(needsAction({game: {phase: 'end'}, waitingFor: {}}), false);
  assert.equal(needsAction({game: {phase: 'research'}, waitingFor: {optional: true}}), false);
  assert.equal(needsAction({game: {phase: 'research'}, waitingFor: {type: 'initialCards'}}), true);
});
test('alert once and remind once after an unanswered day', () => {
  const day = 24 * 3600000;
  assert.equal(nextAlert(null, 0, day, 24), null);
  assert.equal(nextAlert(0, 0, 1, 24), 'turn');
  assert.equal(nextAlert(0, 1, day - 1, 24), null);
  assert.equal(nextAlert(0, 1, day, 24), 'reminder');
  assert.equal(nextAlert(0, 1, day, 0), null);
  assert.equal(nextAlert(0, 2, day * 2, 24), null);
  assert.equal(quiet(Date.UTC(2026, 1, 5, 4), 'America/New_York'), true);
  assert.equal(quiet(Date.UTC(2026, 1, 5, 13), 'America/New_York'), false);
  assert.deepEqual(payload('sample', 'table', 'turn').body.body, {table: 'table'});
});

test('each device waits the selected interval after its first accepted alert', () => {
  const hour = 3600000;
  const accepted = 36 * hour;
  for (const interval of [12, 24, 48]) {
    const due = accepted + interval * hour;
    assert.equal(nextAlert(0, 1, due - 1, interval, accepted), null);
    assert.equal(nextAlert(0, 1, due, interval, accepted), 'reminder');
    assert.equal(nextAlert(0, 2, due + hour, interval, accepted), null);
    assert.equal(nextAlert(null, 1, due, interval, accepted), null);
  }
  assert.equal(nextAlert(0, 1, accepted + 72 * hour, 0, accepted), null);
});

import {turnKey} from '../src/turnKey.ts';
import type {PlayerView} from '../src/game.ts';
test('a restored opening draft survives only identical choices and prices', () => {
  const v = {
    color: 'green',
    requestId: 'before',
    thisPlayer: {cardCost: 3},
    waitingFor: {type: 'initialCards', options: [{type: 'card', cards: [{name: 'Loan'}]}]},
  } as unknown as PlayerView;
  const saved = turnKey(v);
  assert.equal(saved, turnKey({...v, requestId: 'after'}));
  assert.notEqual(saved, turnKey({...v, thisPlayer: {...v.thisPlayer, cardCost: 2}}));
  assert.notEqual(saved, turnKey({...v, waitingFor: {...v.waitingFor!, options: []}}));
  assert.notEqual(saved, turnKey({...v, waitingFor: undefined}));
});

import {activityEntry} from '../server/log.mjs';
test('activity formats player and resource labels without disclosing seat IDs', () => {
  const event = {
    playerId: 'sample',
    timestamp: 123,
    message: '${0} gained ${1}${2}',
    data: [
      {type: 2, value: 'red'},
      {type: 0, value: 3},
      {type: 15, value: 'megacredits'},
    ],
  };
  assert.deepEqual(activityEntry(event, [{color: 'red', name: 'Alex'}]), {
    timestamp: 123,
    text: 'Alex gained 3 M€',
    private: true,
  });
});

test('a standard project that shares its name with a card keeps its link in the log', () => {
  const event = {timestamp: 1, message: '${0} used ${1} standard project', data: [{type: 2, value: 'red'}, {type: 3, value: 'Asteroid:SP'}]};
  assert.deepEqual(activityEntry(event, [{color: 'red', name: 'Alex'}]), {timestamp: 1, private: false, text: 'Alex used Asteroid:SP standard project',
    parts: [{text: 'Alex used '}, {text: 'Asteroid:SP', card: 'Asteroid:SP'}, {text: ' standard project'}]});
});
