import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createElement as h} from 'react';
import {draw, native, screen} from './draw.ts';
import type {PlayerView} from '../src/game.ts';
import {review} from '../src/gameReview.ts';

const {default: ReviewSheet} = await import('../src/ReviewSheet.tsx');
const explanation = 'Total time includes time away while a choice was due. Waits can overlap. Each required confirmation counts once.';

function game() {
  const players = ['blue', 'red', 'yellow', 'green'].map((color, i) => {
    const total = [40, 42, 48, 42][i];
    return {name: ['Sol', 'Atlas', 'Luna', 'Fern'][i], color, megacredits: 10,
      victoryPointsBreakdown: {total, terraformRating: 30, milestones: 0, awards: 0, greenery: 6,
        city: 4, victoryPoints: total - 40}, victoryPointsByGeneration: [30 - i, total]};
  }) as PlayerView['players'];
  players[1].computer = 'normal';
  return {players, thisPlayer: {...players[0]}, color: 'blue', game: {phase: 'end', generation: 2}} as PlayerView;
}

test('response totals follow ranked seats without changing ties, Pace or moments', () => {
  const view = game();
  const before = review(view)!;
  view.players[0].responseSummary = {elapsedMs: 0, responses: 0};
  view.players[2].responseSummary = {elapsedMs: 183729891, responses: 62};
  const after = review(view)!;
  assert.deepEqual(after.rows.map(r => [r.seat, r.rank, r.responseValues?.map(v => v.value)]), [
    [3, 1, ['2d 3h', '62']], [1, 2, undefined], [2, 2, undefined], [4, 4, ['0s', '0']],
  ]);
  assert.deepEqual(after.rows.map(r => r.values), before.rows.map(r => r.values));
  assert.deepEqual(after.notes, before.notes);
  assert.deepEqual(after.moments, before.moments);
});

test('only complete safe nonnegative pairs on public human seats qualify', () => {
  const view = game();
  const pair = {elapsedMs: 1000, responses: 1};
  Object.assign(view.thisPlayer, {responseSummary: pair});
  view.players[1].responseSummary = pair;
  view.players[2].responseSummary = pair;
  for (const key of ['elapsedMs', 'responses']) {
    for (const value of [undefined, null, -1, '1', 0.5, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1]) {
      view.players[3].responseSummary = {...pair, [key]: value};
      assert.deepEqual(review(view)!.rows.map(r => !!r.responseValues), [true, false, false, false]);
    }
  }
});

test('time uses at most two adjacent units without rounding and speaks their full names', () => {
  const view = game();
  for (const [elapsedMs, value, spoken] of [
    [0, '0s', '0 seconds'], [999, '<1s', 'less than one second'], [1000, '1s', '1 second'],
    [8999, '8s', '8 seconds'], [61000, '1m 1s', '1 minute 1 second'], [249999, '4m 9s', '4 minutes 9 seconds'],
    [3630000, '1h', '1 hour'], [3845999, '1h 4m', '1 hour 4 minutes'], [90000000, '1d 1h', '1 day 1 hour'],
    [Number.MAX_SAFE_INTEGER, '104249991d 8h', '104249991 days 8 hours'],
  ] as const) {
    view.players[2].responseSummary = {elapsedMs, responses: 1};
    assert.deepEqual(review(view)!.rows[0].responseValues?.[0], {value, spoken});
  }
});

test('mixed Scores keep response rows distinct from VP and omit unsupported stacks', async t => {
  const view = game();
  const close = t.mock.fn();
  const {get, id, text, render, tap} = await draw(t, h(ReviewSheet, {view, close}));
  assert.doesNotMatch(text(), /Time to respond|Responses|Total time includes/);
  view.players[2].victoryPointsBreakdown.city++;
  view.players[2].responseSummary = {elapsedMs: 500, responses: 1};
  view.players[0].responseSummary = {elapsedMs: 0, responses: 0};
  await render(h(ReviewSheet, {view: {...view}, close}));
  assert.match(text(id('review.labels')), /Total VPTime to respondResponses$/);
  assert.ok(text().includes(explanation + 'Key moments'));
  assert.ok(get('[aria-label="Luna, Cards, Unavailable"]'));
  const total = get('[aria-label="Luna, Total VP, 48"]');
  for (const [label, value] of [
    ['Luna, Time to respond, less than one second', '<1s'], ['Luna, Responses, 1 response', '1'],
    ['Sol, Time to respond, 0 seconds', '0s'], ['Sol, Responses, 0 responses', '0'],
    ['Atlas, Time to respond, Not tracked for computers', 'N/A'], ['Atlas, Responses, Not tracked for computers', 'N/A'],
    ['Fern, Time to respond, Unavailable', '?'], ['Fern, Responses, Unavailable', '?'],
  ]) {
    const cell = get('[aria-label="' + label + '"]');
    assert.equal(text(cell), value);
    assert.notEqual(native(cell).style.backgroundColor, native(total).style.backgroundColor);
    assert.ok(native(cell.firstElementChild!).style.fontSize < native(total.firstElementChild!).style.fontSize);
  }
  Object.assign(view.players[3].victoryPointsBreakdown, {total: undefined});
  await render(h(ReviewSheet, {view: {...view}, close}));
  assert.equal(text(get('[aria-label="Fern, Total VP, Unavailable"]')), '?');
  screen.fontScale = 2.4;
  await render(h(ReviewSheet, {view: {...view}, close}));
  assert.match(text(id('review.yellow')), /Breakdown unavailableTotal VP48Time to respond<1sResponses1/);
  assert.match(text(id('review.blue')), /Total VP40Time to respond0sResponses0/);
  for (const color of ['red', 'green']) assert.doesNotMatch(text(id('review.' + color)), /Responses|Time to respond/);
  assert.equal(text().split(explanation).length, 2);
  await tap('review.tab.pace');
  assert.doesNotMatch(text(), /Time to respond|Responses|Total time includes/);
  await tap('review.close');
  assert.equal(close.mock.callCount(), 1);
});

test('long response values fit a single grid line and focusing the last value reveals its column', async t => {
  Object.assign(screen, {width: 440, fontScale: 1.49});
  const view = game();
  view.players[0].responseSummary = {elapsedMs: 124 * 86400000 - 1, responses: 123};
  const {id, get, text, render} = await draw(t, h(ReviewSheet, {view, close() {}}));
  const scroller = id('review.columns');
  const column = native(id('review.blue')).style.width;
  const viewport = screen.width - 32 - native(id('review.labels')).style.width;
  assert.ok(column >= 8 * 11 * screen.fontScale && column <= viewport);
  const time = get('[aria-label="Sol, Time to respond, 123 days 23 hours"]');
  const count = get('[aria-label="Sol, Responses, 123 responses"]');
  assert.equal(text(time), '123d 23h');
  const offsets: number[] = [];
  Object.assign(scroller, {getInnerViewRef: () => scroller, scrollTo: ({x}: {x: number}) => offsets.push(x)});
  for (const cell of [time, count]) {
    assert.equal(Reflect.get(native(cell.firstElementChild!), 'numberOfLines'), 1);
    Object.assign(cell, {measureLayout: (_: Element, done: (x: number, y: number, w: number) => void) =>
      done(3 * column, 0, column)});
    Reflect.get(native(cell), 'onFocus')({currentTarget: cell});
  }
  assert.deepEqual(offsets, [3 * column, 3 * column]);
  screen.fontScale = 1;
  view.players[0].responseSummary = {elapsedMs: 0, responses: Number.MAX_SAFE_INTEGER};
  await render(h(ReviewSheet, {view: {...view}, close() {}}));
  assert.ok(native(id('review.blue')).style.width >= 16 * 11);
  assert.equal(text(get('[aria-label="Sol, Responses, 9007199254740991 responses"]')), '9007199254740991');
});
