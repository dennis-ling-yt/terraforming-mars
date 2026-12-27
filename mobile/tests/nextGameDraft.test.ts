import assert from 'node:assert/strict';
import {test} from 'node:test';
import type {PlayerView} from '../src/game.ts';
import {PressGuard, pressContact, pressStart, SessionDrafts, tableKey} from '../src/turnDraft.ts';

const table = tableKey('local', 'sol', 'next');
const player = {name: 'sol', color: 'green'};
const view = {
  color: 'green', thisPlayer: player, players: [player], game: {phase: 'drafting', generation: 2},
  requestId: 'pick', draftedCards: [],
  waitingFor: {type: 'card', title: 'Keep a card', buttonLabel: 'Draft', cards: [{name: 'Mine'}]},
} as unknown as PlayerView;
const pick = {step: 0, draft: {cards: ['Mine']}};

test('checking a destination never consumes a saved pick, even on a mismatch', () => {
  const drafts = new SessionDrafts();
  assert.ok(drafts.canSwitch(table));
  assert.ok(drafts.canSwitch(table, view));
  drafts.save(table, view, pick);
  assert.ok(drafts.canSwitch(table));
  for (const next of [
    {...view, requestId: 'another'},
    {...view, waitingFor: undefined},
    {...view, players: []},
    {...view, waitingFor: {...view.waitingFor!, cards: [{name: 'Mine', isDisabled: true}]}},
  ]) {
    assert.equal(drafts.canSwitch(table, next), false);
    assert.ok(drafts.canSwitch(table, structuredClone(view)));
    assert.equal(drafts.restore(table, view), pick);
  }
});

test('a plan awaiting a preview blocks only its own table before and after the read', () => {
  const drafts = new SessionDrafts();
  const action = {...view, game: {...view.game, phase: 'action'}};
  const plan = {name: 'Mine', actions: [{type: 'card', cards: ['Mine']}], steps: [{draft: {}}]};
  const pending = {...pick, plan: {...plan, steps: []}};
  drafts.save(table, action, pending);
  assert.equal(drafts.canSwitch(table), false);
  assert.equal(drafts.canSwitch(table, action), false);
  assert.ok(drafts.canSwitch(tableKey('local', 'sol', 'here'), action));
  assert.equal(drafts.restore(table, action), pending);
  const ready = {...pick, plan};
  drafts.save(table, action, ready);
  assert.ok(drafts.canSwitch(table));
  assert.ok(drafts.canSwitch(table, action));
  assert.equal(drafts.restore(table, action), ready);
});

const point = {pageX: 260, pageY: 620};
const other = {pageX: 60, pageY: 320};
type Press = Parameters<typeof pressStart>[0];

test('a switch rejects a held submit repeat and guards the original point again after slow reads', t => {
  let now = 100;
  t.mock.method(performance, 'now', () => now);
  const guard = new PressGuard();
  guard.record(9000, other, 'action');
  assert.equal(guard.acceptSwitch(9800, point, 9100), undefined);
  const tap = {...point};
  const commit = guard.acceptSwitch(10000, tap, 9900);
  assert.ok(commit);
  assert.equal(guard.acceptSwitch(10100, other), undefined);
  tap.pageX = 0;
  now += 1800;
  commit();
  const repeat = {nativeEvent: {...point, timestamp: 12149}} as Press;
  assert.ok(guard.captureRepeat(repeat));
  assert.equal(guard.accept(12149, other), false);
  assert.equal(guard.accept(12500, other, 11799), false);
  assert.equal(guard.accept(12500, other, 12149), false);
  assert.ok(guard.accept(12500, other, 12150));
});

test('selecting at a new point cannot shorten the switch guard', t => {
  t.mock.method(performance, 'now', () => 100);
  const guard = new PressGuard();
  guard.acceptSwitch(1000, point)!();
  guard.record(1100, other);
  assert.equal(guard.accept(1200, point), false);
  assert.equal(guard.accept(1500, point, 1349), false);
  assert.ok(guard.accept(1500, point, 1350));
});

test('a held keyboard activation and a timestamp-free accessibility click respect the switch', t => {
  let now = 80000;
  t.mock.method(performance, 'now', () => now);
  const guard = new PressGuard();
  const commit = guard.acceptSwitch(1000);
  assert.ok(commit);
  now += 2000;
  commit();
  const key = pressContact({nativeEvent: {key: ' ', timeStamp: 3200}} as unknown as Press);
  const click = {nativeEvent: {timeStamp: 3800, detail: 0}} as unknown as Press;
  assert.equal(guard.accept(3800, undefined, pressStart(click, key)), false);
  now += 349;
  assert.equal(guard.accept(), false);
  now++;
  assert.ok(guard.accept());
  now += 100;
  assert.equal(guard.accept(), false);
  assert.equal(guard.accept(3450, other), false);
});

test('an accessibility switch without a timestamp follows the submitting touch clock', t => {
  let now = 500;
  t.mock.method(performance, 'now', () => now);
  const guard = new PressGuard();
  guard.accept(50000, point);
  now += 100;
  assert.equal(guard.acceptSwitch(), undefined);
  now += 400;
  const commit = guard.acceptSwitch();
  assert.ok(commit);
  now += 1000;
  commit();
  assert.equal(guard.accept(51849, other), false);
  assert.ok(guard.accept(51850, other));
});
