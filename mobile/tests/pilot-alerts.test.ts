import assert from 'node:assert/strict';
import test from 'node:test';
import {reconcile} from '../cloudflare/alerts.mjs';

type Seat = Parameters<typeof reconcile>[1][number];
const hour = 3600000;
const seat: Seat = {
  name: 'alex',
  requestId: 'opening',
  joined: true,
  muted: false,
  enabled: true,
  reminder: 24,
  sleep: false,
  zone: 'America/New_York',
};

test('pilot sends once per decision and keeps the earliest alarm across restarts', () => {
  const seats: Seat[] = [seat, {...seat, name: 'joel', reminder: 12, suppressInitial: true}];
  const first = reconcile(null, seats, 0);
  assert.deepEqual(first.sent, [{name: 'alex', kind: 'turn', at: 0}]);
  assert.equal(first.due, 12 * hour);
  const persisted = JSON.stringify(first.jobs);
  const same = reconcile(JSON.parse(persisted), seats.toReversed(), hour);
  assert.deepEqual(same.sent, []);
  assert.equal(same.due, 12 * hour);
  const earlier = reconcile(same.jobs, seats, 12 * hour);
  assert.deepEqual(earlier.sent, [{name: 'joel', kind: 'reminder', at: 12 * hour}]);
  assert.equal(earlier.due, 24 * hour);
  assert.equal(same.jobs[0].reminded, false, 'previous snapshot must be unchanged');
  const later = reconcile(earlier.jobs, seats, 24 * hour);
  assert.deepEqual(later.sent, [{name: 'alex', kind: 'reminder', at: 24 * hour}]);
  assert.equal(later.due, null);
  const repeated = reconcile(JSON.parse(JSON.stringify(later.jobs)), seats, 72 * hour);
  assert.deepEqual(repeated.sent, []);
  assert.equal(repeated.due, null);
});

test('pilot cancels stale alarms when a seat acts, leaves, or gets a different decision', () => {
  const first = reconcile(null, [seat], 0);
  for (const seats of [[], [{...seat, joined: false}], [{...seat, requestId: null}]]) {
    assert.deepEqual(reconcile(first.jobs, seats, 24 * hour), {jobs: [], due: null, sent: []});
  }
  // Even without a snapshot of the gap, the new ID replaces the old decision.
  const next = {...seat, requestId: 'prelude-selection'};
  const changed = reconcile(first.jobs, [next], 24 * hour);
  assert.deepEqual(changed.sent, [{name: 'alex', kind: 'turn', at: 24 * hour}]);
  assert.equal(changed.due, 48 * hour);
  const payment = {...seat, requestId: 'payment', suppressInitial: true};
  const shown = reconcile(changed.jobs, [payment], 25 * hour);
  assert.deepEqual(shown.sent, []);
  assert.equal(shown.due, 49 * hour);
  const later = reconcile(shown.jobs, [{...payment, suppressInitial: false}], 48 * hour);
  assert.deepEqual(later.sent, []);
  assert.equal(later.due, 49 * hour);
});

test('pilot suspends muted or disabled alerts and recomputes deadlines from current preferences', () => {
  for (const paused of [{...seat, muted: true}, {...seat, enabled: false}]) {
    const initial = reconcile(null, [paused], 0);
    assert.deepEqual(initial.sent, []);
    assert.equal(initial.due, null);
    const first = reconcile(initial.jobs, [seat], 48 * hour);
    assert.deepEqual(first.sent, [{name: 'alex', kind: 'turn', at: 48 * hour}]);
    assert.equal(first.due, 72 * hour);
    const asleep = reconcile(first.jobs, [paused], 51 * hour);
    assert.deepEqual(asleep.sent, []);
    assert.equal(asleep.due, null);
    const resumed = reconcile(asleep.jobs, [{...seat, reminder: 48}], 53 * hour);
    assert.deepEqual(resumed.sent, []);
    assert.equal(resumed.due, 96 * hour);
    const disabled = reconcile(resumed.jobs, [{...seat, reminder: 0}], 96 * hour);
    assert.deepEqual(disabled.sent, []);
    assert.equal(disabled.due, null);
  }
});

test('pilot wakes at exactly 8 am locally across both New York clock changes', () => {
  const sleeping = {...seat, sleep: true};
  for (const [night, morning] of [
    [Date.UTC(2026, 2, 8, 3), Date.UTC(2026, 2, 8, 12)],
    [Date.UTC(2026, 10, 1, 2), Date.UTC(2026, 10, 1, 13)],
  ]) {
    const before = reconcile(null, [sleeping], night - 1);
    assert.equal(before.sent[0].kind, 'turn');
    const held = reconcile(null, [sleeping], night);
    assert.deepEqual(held.sent, []);
    assert.equal(held.due, morning);
    assert.equal(reconcile(held.jobs, [sleeping], morning - 1).due, morning);
    const awake = reconcile(held.jobs, [sleeping], morning);
    assert.deepEqual(awake.sent, [{name: 'alex', kind: 'turn', at: morning}]);
    assert.equal(awake.due, morning + 24 * hour);
  }
});

test('pilot checks quiet hours again after a delayed wake and schedules from actual delivery', () => {
  const sleeping: Seat = {...seat, sleep: true, reminder: 12, zone: 'Asia/Kathmandu'};
  const night = Date.UTC(2026, 6, 3, 16, 15); // 10 pm
  const held = reconcile(null, [sleeping], night);
  assert.equal(held.due, night + 10 * hour);
  const late = night + 37 * hour; // 11 am after a missed wake
  const turn = reconcile(held.jobs, [sleeping], late);
  assert.deepEqual(turn.sent, [{name: 'alex', kind: 'turn', at: late}]);
  assert.equal(turn.due, late + 21 * hour); // The 11 pm reminder waits for 8 am.
  const missed = reconcile(turn.jobs, [sleeping], late + 36 * hour);
  assert.deepEqual(missed.sent, []);
  assert.equal(missed.due, late + 45 * hour);
  const changed = reconcile(turn.jobs, [{...sleeping, sleep: false}], late + 36 * hour);
  assert.deepEqual(changed.sent, [{name: 'alex', kind: 'reminder', at: late + 36 * hour}]);
  assert.equal(changed.due, null);
});
