import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
import {test} from 'node:test';
import {act, createElement as h} from 'react';
import {draw, measure, native} from './draw.ts';
import type {PlayerView} from '../src/game.ts';

const {default: PlaySession} = await import('../src/PlaySession.tsx');
const hooks = registerHooks({
  resolve(name, context, next) {
    if (name === 'expo-secure-store') return {url: 'data:text/javascript,', shortCircuit: true};
    return next(name, context);
  },
});
const {default: Activity} = await import('../src/Activity.tsx');
hooks.deregister();

const historyTab = (generation: number) => ({
  thisPlayer: {color: 'red', name: 'Sol'}, color: 'red',
  players: [{color: 'red', name: 'Sol'}, {color: 'blue', name: 'Luna'}],
  game: {generation, phase: 'action', gameOptions: {}},
} as PlayerView);

const props = {
  visible: true, foreground: true, id: 'one', token: 'local', view: historyTab(1), revision: '1:2',
  clearance: 0, names: {}, spaces: [], locate() {}, expired: () => assert.fail('unexpected expiry'),
};
const row = (text: string) => ({text, timestamp: 1, private: true});

test('History reuses loaded rows on return and reads a changed marker only when visible', async t => {
  let reads = 0;
  t.mock.method(globalThis, 'fetch', async () => Response.json([row('event ' + ++reads)]));
  const {render, text, id} = await draw(t, h(Activity, props));
  const list = id('history.entries');
  await act(() => measure(list, 375, 330));
  for (const visible of [false, true, false, true]) await render(h(Activity, {...props, visible}));
  assert.equal(reads, 1);
  assert.match(text(), /event 1/);
  const changed = {...props, revision: '2:2'};
  await render(h(Activity, {...changed, visible: false}));
  assert.equal(reads, 1);
  await render(h(Activity, changed));
  assert.match(text(), /event 2/);
  await render(h(Activity, {...changed, view: historyTab(2)}));
  assert.match(text(), /event 3/);
  await render(h(Activity, {...changed, view: historyTab(2), revision: '3:2'}));
  assert.equal(reads, 3);
  assert.equal(id('history.entries'), list);
});

test('empty History is reusable but the unversioned view fallback is not', async t => {
  let reads = 0;
  t.mock.method(globalThis, 'fetch', async () => { reads++; return Response.json([]); });
  const {render, text} = await draw(t, h(Activity, props));
  await render(h(Activity, {...props, visible: false}));
  await render(h(Activity, props));
  assert.equal(reads, 1);
  assert.match(text(), /No activity yet/);
  const view = {} as PlayerView;
  for (const revision of [view.marker || view, '']) {
    const before: number = reads;
    for (const visible of [true, false, true]) await render(h(Activity, {...props, revision, visible}));
    assert.equal(reads, before + 2);
  }
  const before: number = reads;
  const unversioned = {...view, marker: ''};
  await render(h(Activity, {...props, revision: unversioned}));
  await render(h(Activity, {...props, revision: {...unversioned}}));
  assert.equal(reads, before + 2);
});

test('the generation menu closes a reader without rebuilding unchanged History rows', async t => {
  const entry = {text: 'Birds', timestamp: 1, parts: [{text: 'Birds', card: 'Birds'}]};
  t.mock.method(globalThis, 'fetch', async () => Response.json([entry]));
  const {id, get, tap} = await draw(t, h(Activity, props));
  const first = native(id('history.entry'));
  await tap(get('[aria-label="Birds"]'));
  assert.ok(id('reader.face'));
  await tap(get('[aria-label="Generation 1"]'));
  assert.ok(!id('reader.face'));
  await tap(get('[aria-label="Go to generation 1"]'));
  assert.ok(!id('reader.face'));
  assert.equal(native(id('history.entry')), first);
});

test('the date label gains its year when returning in January', async t => {
  const timestamp = new Date(2026, 11, 31, 12).getTime();
  t.mock.timers.enable({apis: ['Date'], now: timestamp});
  t.mock.method(globalThis, 'fetch', async () => Response.json([{...row('draw'), timestamp}]));
  const {render, text} = await draw(t, h(Activity, props));
  assert.doesNotMatch(text(), /2026/);
  await render(h(Activity, {...props, visible: false}));
  t.mock.timers.tick(86400000);
  await render(h(Activity, props));
  assert.match(text(), /2026/);
});

test('Retry rechecks a previous marker after failed reads', async t => {
  let reads = 0;
  t.mock.method(globalThis, 'fetch', async () => {
    reads++;
    return reads === 2 || reads === 3 ? Response.json({}, {status: 503}) : Response.json([row('event ' + reads)]);
  });
  const {render, tap, get, text} = await draw(t, h(Activity, props));
  await render(h(Activity, {...props, revision: '2:2'}));
  await render(h(Activity, props));
  await tap(get('[aria-label="Retry"]'));
  assert.match(text(), /event 4/);
});

test('changing tokens drops the previous error and ignores late private replies and expiry', async t => {
  const pending: Array<(response: Response) => void> = [];
  t.mock.method(globalThis, 'fetch', () => new Promise<Response>(resolve => pending.push(resolve)));
  const {render, text} = await draw(t, h(Activity, props));
  await act(() => pending.shift()!(Response.json({}, {status: 503})));
  assert.match(text(), /Couldn’t load history/);
  for (const token of ['old', 'expired', 'new']) {
    await render(h(Activity, {...props, token}));
    assert.doesNotMatch(text(), /Couldn’t load history/);
  }
  await act(() => pending[2](Response.json([row('new draw')])));
  await act(() => pending[0](Response.json([row('old draw')])));
  await act(() => pending[1](Response.json({}, {status: 401})));
  assert.match(text(), /new draw/);
  assert.doesNotMatch(text(), /old draw/);
});

test('failed and canceled reads cannot validate a revision or overwrite a later response', async t => {
  const late = Promise.withResolvers<Response>();
  let reads = 0;
  t.mock.method(globalThis, 'fetch', async () => {
    reads++;
    if (reads === 2) return Response.json({}, {status: 503});
    if (reads === 3) return late.promise;
    return Response.json([row('event ' + reads)]);
  });
  const {render, text, get} = await draw(t, h(Activity, props));
  const next = {...props, revision: '2:2'};
  await render(h(Activity, next));
  assert.match(text(), /Couldn’t load history.*event 1/);
  await act(() => get('[aria-label="Retry"]').click());
  await render(h(Activity, {...next, foreground: false}));
  await render(h(Activity, next));
  await act(() => late.resolve(Response.json([row('late')])));
  assert.match(text(), /event 4/);
  assert.doesNotMatch(text(), /late|Couldn’t/);
  await render(h(Activity, {...next, visible: false}));
  await render(h(Activity, next));
  assert.equal(reads, 4);
});

test('private History never crosses a table, account, seat or signed-in session at the same marker', async t => {
  const players = ['blue', 'red'].map(color => ({color, name: color, tableau: [], tags: {}}));
  const view = {
    color: 'blue', thisPlayer: players[0], players, cardsInHand: [], preludeCardsInHand: [], draftedCards: [],
    game: {generation: 1, phase: 'action', gameOptions: {}, passedPlayers: [], spaces: [], milestones: [], awards: []},
  } as unknown as PlayerView;
  const pending: Array<(response: Response) => void> = [];
  t.mock.method(globalThis, 'fetch', () => new Promise<Response>(resolve => pending.push(resolve)));
  const session = (account: string, table: string, seat: number, token: string) => {
    const current = {...view, color: players[seat].color, thisPlayer: view.players[seat]};
    return h(PlaySession, {
      view: current, account, table, service: 'local',
      title: 'Game', busy: false, onBack() {}, onRematch() {}, save() {}, async onRefresh() {},
      onSubmit: () => assert.fail(), onPreview: () => assert.fail(), onPreviewFailure: () => assert.fail(),
      history: route => h(Activity, {...props, ...route, view: current, id: table, token}),
    });
  };
  const {render, main, tap, id} = await draw(t, null);
  let n = 0;
  for (const page of [session('sol', 'one', 0, 'a'), session('sol', 'two', 0, 'a'),
    session('luna', 'two', 0, 'a'), session('luna', 'two', 1, 'a'), session('luna', 'two', 1, 'b'),
    null, session('luna', 'two', 1, 'b')]) {
    await render(page);
    if (!page) continue;
    if (!id('history.entries')) await tap('tab.3');
    assert.doesNotMatch(main.textContent!, /private draw/);
    assert.equal(pending.length, 1);
    await act(() => pending.shift()!(Response.json([row('private draw ' + ++n)])));
    assert.ok(main.textContent!.includes('private draw ' + n));
  }
});

test('an earlier generation is read once until the service is updated, also when History is opened again', async t => {
  const reads: number[] = [];
  t.mock.method(globalThis, 'fetch', async (_: string, {body}: RequestInit) => {
    const {generation} = JSON.parse(String(body));
    return Response.json([row('event ' + reads.push(generation))]);
  });
  const at = (version: string, visible = true) => h(Activity, {...props, visible, revision: version, view: {...historyTab(2), version}});
  const {render, tap, get} = await draw(t, at('aaaaaaaa1'));
  await tap(get('[aria-label="Previous generation"]'));
  assert.deepEqual(reads, [2, 1]);
  for (const version of ['aaaaaaaa1', 'aaaaaaaa2']) for (const visible of [false, true]) await render(at(version, visible));
  assert.deepEqual(reads, [2, 1]);
  await render(at('bbbbbbbb2'));
  assert.deepEqual(reads, [2, 1, 1]);
});
