import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
import {test, type TestContext} from 'node:test';
import {setImmediate as settle} from 'node:timers/promises';
import type {Table} from '../src/client.ts';
import type {PlayerView} from '../src/game.ts';
import {SessionDrafts, tableKey} from '../src/turnDraft.ts';

const hooks = registerHooks({
  resolve(name, context, next) {
    if (name === 'react-native') return {shortCircuit: true, url: 'data:text/javascript,export const Platform={OS:"ios"}'};
    if (name === 'expo-secure-store') return {shortCircuit: true, url: 'data:text/javascript,export {}'};
    return next(name, context);
  },
});
const {checkNextGame} = await import('../src/nextGameSwitch.ts');
const {endpoint, RequestFailure} = await import('../src/client.ts');
hooks.deregister();

const account = 'sol';
const here: Table = {
  id: 'here', title: 'First', host: account, joined: true, muted: false, phase: 'action', generation: 2, turn: false,
  names: [{name: account, joined: 1}, {name: 'luna', joined: 1}],
};
const next = {...here, id: 'next', title: 'Second', turn: true, generation: 4,
  names: [{name: account, joined: 1}, {name: 'mars', joined: 1}]};
const later = {...next, id: 'later'};
const home = {name: account, games: [here, next, later]};
const decision = {...home, games: [later, {...here, turn: true}]};

function view(table: Table, color: string): PlayerView {
  const self = {name: account, color, isActive: table.turn, tableau: []};
  const opponent = {name: table.names[1].name, color: 'blue', isActive: !table.turn, tableau: []};
  return {
    color, thisPlayer: {...self}, players: [opponent, self],
    game: {phase: table.phase, generation: table.generation, passedPlayers: [], spaces: [], gameOptions: {}},
    cardsInHand: [], preludeCardsInHand: [], dealtCorporationCards: [], dealtProjectCards: [], dealtPreludeCards: [],
    draftedCards: [], pickedCorporationCard: [],
    ...(table.turn && {waitingFor: {type: 'option', title: 'Pass', buttonLabel: 'Confirm'}, requestId: table.id + '-turn'}),
  } as unknown as PlayerView;
}
const source = view(here, 'red');
const prompt = view({...here, turn: true}, 'red');
const destination = view(next, 'green');
const reads = [home, destination, source, home];
const failed = {kind: 'failed', source: false};
const key = tableKey(endpoint, account, next.id);

function tap(t: TestContext) {
  const controller = new AbortController();
  const state = {current: true, blocked: new Set<string>(), drafts: new SessionDrafts()};
  const calls: {url: string; init: RequestInit; reply: (value: unknown, status: number) => void}[] = [];
  t.mock.method(globalThis, 'fetch', (url: string, init: RequestInit) => new Promise<Response>(resolve => {
    calls.push({url, init, reply: (value, status) => resolve(Response.json(value, {status}))});
  }));
  const result = checkNextGame({
    token: 'local', account, id: here.id, source, first: next.id, signal: controller.signal,
    current: () => state.current,
    canSwitch: (id, candidate) => !state.blocked.has(id) && state.drafts.canSwitch(tableKey(endpoint, account, id), candidate),
  });
  t.after(() => assert.equal(calls.length, 0));
  async function reply(id: string | undefined, data: unknown, status = 200) {
    assert.equal(calls.length, 1);
    const call = calls.shift()!;
    assert.equal(call.url, endpoint + (id ? '/view' : '/home'));
    assert.deepEqual(JSON.parse(String(call.init.body)), id ? {id, supportsStackRanking: true} : {});
    assert.equal(new Headers(call.init.headers).get('Authorization'), 'Bearer local');
    call.reply(data, status);
    await settle();
  }
  const ids = [undefined, next.id, here.id, undefined];
  async function until(stage: number) {
    for (let i = 0; i < stage; i++) await reply(ids[i], reads[i]);
  }
  return {state, controller, result, calls, reply, until, ids};
}

test('only the same first game opens after the four reads, even when the count changes twice', async t => {
  const {result, reply} = tap(t);
  await reply(undefined, {...home, games: [next, here]});
  await reply(next.id, destination);
  await reply(here.id, {...source, players: source.players.toReversed()});
  const updated = {...next, muted: true, names: next.names.toReversed()};
  await reply(undefined, {...home, games: [here, updated, later]});
  assert.deepEqual(await result, {kind: 'open', table: updated, view: destination});
});

for (const stage of [0, 3]) {
  test('lobby read ' + stage + ' treats a missing response as a local failure', async t => {
    const {result, reply, until} = tap(t);
    await until(stage);
    await reply(undefined, null);
    assert.deepEqual(await result, failed);
  });

  for (const games of [[here, later, next], [here]]) {
    test('lobby read ' + stage + ' refreshes a replaced or empty queue of size ' + (games.length - 1), async t => {
      const {result, reply, until} = tap(t);
      await until(stage);
      await reply(undefined, {...home, games});
      assert.deepEqual(await result, {kind: 'changed', count: games.length - 1, first: games[1]?.id});
    });
  }

  test('lobby read ' + stage + ' gives a new source decision priority over a replacement', async t => {
    const {result, reply, until} = tap(t);
    await until(stage);
    await reply(undefined, decision);
    await reply(here.id, prompt);
    assert.deepEqual(await result, {kind: 'source', view: prompt});
  });

  test('lobby read ' + stage + ' rejects account changes before any source follow-up', async t => {
    const {result, reply, until} = tap(t);
    await until(stage);
    await reply(undefined, {...decision, name: 'mars'});
    assert.deepEqual(await result, failed);
  });

  test('lobby read ' + stage + ' cannot change the destination roster', async t => {
    const {result, reply, until} = tap(t);
    await until(stage);
    await reply(undefined, {...home, games: [here, {...next, names: here.names}]});
    if (!stage) await reply(next.id, destination);
    assert.deepEqual(await result, failed);
  });
}

for (const stage of [1, 2]) {
  test('a partial ' + (stage === 1 ? 'destination' : 'source') + ' cannot reach Play', async t => {
    const snapshot = stage === 1 ? destination : source;
    for (const partial of [
      {game: {...snapshot.game, gameOptions: null}}, {thisPlayer: {...snapshot.thisPlayer, tableau: null}},
      {players: [{...snapshot.players[0], tableau: null}, snapshot.thisPlayer]}, {draftedCards: [null]},
    ]) {
      const {result, reply, until, ids, calls, controller} = tap(t);
      t.after(() => controller.abort());
      await until(stage);
      await reply(ids[stage], {...snapshot, ...partial});
      assert.equal(calls.length, 0);
      assert.deepEqual(await result, failed);
    }
  });
}

test('a source prompt returned during verification discards the destination', async t => {
  const {result, reply, until} = tap(t);
  await until(2);
  await reply(here.id, prompt);
  assert.deepEqual(await result, {kind: 'source', view: prompt});
});

for (const [reason, view] of [
  ['optional choice', {...prompt, waitingFor: {...prompt.waitingFor!, optional: true}}],
  ['paused computer', {...source, computerStatus: 'paused'}],
  ['finished game', {...source, game: {...source.game, phase: 'end'}}],
] as const) {
  test('the source takes priority on ' + reason, async t => {
    const {result, reply, until} = tap(t);
    await until(2);
    await reply(here.id, view);
    assert.deepEqual(await result, {kind: 'source', view});
  });
}

test('a late source decision still needs a current authenticated source read', async t => {
  const {result, reply, until} = tap(t);
  await until(3);
  await reply(undefined, decision);
  await reply(here.id, {}, 503);
  assert.deepEqual(await result, {kind: 'failed', source: true});
});

test('a new source prompt cannot replace the owner with another seat', async t => {
  const {result, reply} = tap(t);
  await reply(undefined, decision);
  await reply(here.id, view({...here, turn: true}, 'green'));
  assert.deepEqual(await result, failed);
});

test('a changed source seat cannot authorize the switch', async t => {
  const {result, reply, until} = tap(t);
  await until(2);
  await reply(here.id, view(here, 'green'));
  assert.deepEqual(await result, failed);
});

test('a destination with a contradictory owner cannot open', async t => {
  const {result, reply, until} = tap(t);
  await until(1);
  await reply(next.id, {...destination, color: 'red'});
  assert.deepEqual(await result, failed);
});

test('a stale choice blocks the first row without consuming the draft', async t => {
  const {state, result, until} = tap(t);
  const old = {...destination, requestId: 'old'};
  const draft = {step: 0, draft: {}};
  state.drafts.save(key, old, draft);
  await until(2);
  assert.deepEqual(await result, {kind: 'blocked', id: next.id});
  assert.equal(state.drafts.restore(key, old), draft);
});

test('a matching saved choice can resume untouched', async t => {
  const {state, result, until} = tap(t);
  const draft = {step: 0, draft: {}};
  state.drafts.save(key, destination, draft);
  await until(4);
  assert.equal((await result)?.kind, 'open');
  assert.equal(state.drafts.restore(key, destination), draft);
});

test('a blocked replacement never becomes an offer', async t => {
  const {state, result, reply} = tap(t);
  state.blocked.add(later.id);
  await reply(undefined, {...home, games: [here, later, next]});
  assert.deepEqual(await result, {kind: 'blocked', id: later.id});
});

for (const [stage, name] of ['initial home', 'destination', 'source', 'final home'].entries()) {
  test(name + ' respects a local block without trying another game', async t => {
    const {state, result, until, reply, ids} = tap(t);
    await until(stage);
    state.blocked.add(next.id);
    await reply(ids[stage], reads[stage]);
    assert.deepEqual(await result, {kind: 'blocked', id: next.id});
  });

  test(name + ' failure can mark only a failed source read delayed', async t => {
    const {result, until, reply, ids} = tap(t);
    await until(stage);
    await reply(ids[stage], {}, 503);
    assert.deepEqual(await result, {kind: 'failed', source: stage === 2});
  });

  test(name + ' propagates a current 401', async t => {
    const {result, until, reply, ids} = tap(t);
    await until(stage);
    const expired = assert.rejects(result, error => error instanceof RequestFailure && error.status === 401);
    await reply(ids[stage], {}, 401);
    await expired;
  });

  for (const status of [200, 401]) {
    test(name + ' ignores a superseded ' + status, async t => {
      const {state, result, until, reply, ids} = tap(t);
      await until(stage);
      state.current = false;
      await reply(ids[stage], reads[stage], status);
      assert.equal(await result, undefined);
    });
  }

  test(name + ' releases the guard before a cancelled transport replies', async t => {
    const {controller, calls, result, until, reply, ids} = tap(t);
    await until(stage);
    controller.abort();
    assert.ok(calls[0].init.signal?.aborted);
    assert.equal(await Promise.race([result, settle('still busy')]), undefined);
    await reply(ids[stage], {}, 401);
  });
}
