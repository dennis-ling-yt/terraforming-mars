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
import type {ActivityEntry, PlayerView} from '../src/game.ts';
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

for (const [message, data, text, icon] of [
  ['${0} added ${1}${2} to ${3}', [{type: 1, value: '2'}, {type: 17, value: 'Animal'}, {type: 3, value: 'Fish'}],
    'Alex added 2 Animal to Fish', 'res-animal'],
  ['${0} removed ${1}${2} from ${3}\'s ${4}', [{type: 1, value: '1'}, {type: 17, value: 'Microbe'}, {type: 2, value: 'red'}, {type: 3, value: 'Tardigrades'}],
    'Alex removed 1 Microbe from Tardigrades', 'res-microbe'],
  ['${0} removed ${1}${2} from ${3}\'s ${4}', [{type: 1, value: '1'}, {type: 17, value: 'Microbe'}, {type: 2, value: 'blue'}, {type: 3, value: 'Tardigrades'}],
    'Alex removed 1 Microbe from Sam\'s Tardigrades', 'res-microbe'],
  ['${0} removed a:cr:science: from ${1} to draw a card', [{type: 3, value: 'Olympus Conference'}],
    'Alex removed a science from Olympus Conference to draw a card', 'res-science'],
] as const) {
  test('activity marks the card resource in ' + text, () => {
    const players = [{color: 'red', name: 'Alex'}, {color: 'blue', name: 'Sam'}];
    const entry: ActivityEntry = activityEntry({timestamp: 123, message, data: [{type: 2, value: 'red'}, ...data]}, players, true);
    assert.equal(entry.text, text);
    assert.equal(entry.parts!.map(part => part.text).join(''), text);
    assert.equal(entry.parts![1].icon, icon);
    assert.ok(entry.parts!.some(part => part.card));
  });
}

for (const [message, unit, named] of [
  ['${3} stole ${1} ${2} from ${0}', 15, {text: 'Sam', player: 'blue'}],
  ['${0} lost ${1}${2} because of ${3}', 15, {text: 'Alex', player: 'red'}],
  ['${0} removed ${1}${2} from ${3}\'s card', 17, {text: 'Alex', player: 'red'}],
] as const) {
  test('activity marks only the player after the start of ' + message, () => {
    const players = [{color: 'red', name: 'Alex'}, {color: 'blue', name: 'Sam'}];
    const data = [{type: 2, value: 'blue'}, {type: 1, value: '2'}, {type: unit, value: 'steel'}, {type: 2, value: 'red'}];
    const entry: ActivityEntry = activityEntry({timestamp: 123, message, data}, players, true);
    assert.equal(entry.parts!.map(part => part.text).join(''), entry.text);
    assert.deepEqual(entry.parts!.filter(part => part.player), [named]);
  });
}
