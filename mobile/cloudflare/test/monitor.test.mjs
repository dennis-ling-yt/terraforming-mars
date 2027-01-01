import assert from 'node:assert/strict';
import {test} from 'node:test';
import {alarmFailure, checkProgress, deliveryFailure, tableFailure} from '../monitor.mjs';

const id = '7e7331ab-a7f5-4c27-93b5-99bd85a2d544';
function capture(t) {
  const log = [];
  t.mock.method(console, 'warn', item => log.push(item));
  return log;
}

test('only a joined unfinished table with no pending player looks stalled', t => {
  const log = capture(t);
  const player = {joined: true, name: 'Private', pending: null, profile: {reminder: 24}};
  const table = {id, generation: 7, phase: 'action', players: [player, player]};
  checkProgress({...table, phase: 'end'});
  checkProgress({...table, players: [player, {...player, joined: false}]});
  checkProgress({...table, players: [player, {...player, pending: 'waiting for days'}]});
  assert.equal(log.length, 0);
  checkProgress(table);
  assert.deepEqual(log, [{service: 'mars-table', game: id, event: 'no_pending_decision', generation: 7, seats: 2}]);
});

test('move and recovery diagnostics omit request data and ignore stale submissions', t => {
  const log = capture(t);
  tableFailure(id, '/move', 409);
  tableFailure(id, '/move', 401);
  tableFailure(id, '/move', 400);
  tableFailure(id, '/move', 500);
  tableFailure(id, '/view', 503);
  tableFailure('not a table id', 'private text', 500);
  alarmFailure(id);
  assert.deepEqual(log.map(x => x.event), [
    'move_rejected', 'move_failed', 'incompatible_save', 'table_unavailable', 'alarm_failed',
  ]);
  assert.equal(log[3].game, undefined);
  assert.ok(!JSON.stringify(log).includes('private'));
});

test('notification failures distinguish retries, exhausted attempts, removals and rejection', t => {
  const log = capture(t);
  for (const outcome of ['accepted', 'retry', 'remove', 'rejected'])
    deliveryFailure(id, 'reminder', outcome, 1, 8);
  deliveryFailure(id, 'turn', 'retry', 8, 8);
  assert.deepEqual(log.map(x => x.event), ['push_retry', 'push_registration_removed', 'push_rejected', 'push_exhausted']);
  assert.deepEqual(log.at(-1), {service: 'mars-table', game: id, event: 'push_exhausted', attempt: 8, kind: 'turn'});
});

test('a broken diagnostic sink cannot change the delivery workflow', t => {
  t.mock.method(console, 'warn', () => { throw Error('unavailable'); });
  assert.doesNotThrow(() => deliveryFailure(id, 'turn', 'retry', 1, 8));
});

test('a failed game record reports only the table ID', async t => {
  const {recordFailed} = await import('../monitor.mjs');
  const log = capture(t);
  recordFailed(id);
  assert.deepEqual(log, [{service: 'mars-table', event: 'record_failed', game: id}]);
});
