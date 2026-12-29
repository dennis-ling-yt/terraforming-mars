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
const reads = [home, destination, source];
const failed = {kind: 'failed', source: false};
const key = tableKey(endpoint, account, next.id);

function tap(t: TestContext) {
  const controller = new AbortController();
  const state = {current: true, blocked: new Set<string>(), drafts: new SessionDrafts(), refused: [] as string[]};
  const calls: {url: string; init: RequestInit; reply: (value: unknown, status: number) => void}[] = [];
  let count = 0;
  t.mock.method(globalThis, 'fetch', (url: string, init: RequestInit) => new Promise<Response>(resolve => {
    count++;
    calls.push({url, init, reply: (value, status) => resolve(Response.json(value, {status}))});
  }));
  const result = checkNextGame({
    token: 'local', account, id: here.id, source, first: next.id, signal: controller.signal,
    current: () => state.current,
    canSwitch: (id, candidate) => !state.blocked.has(id) && state.drafts.canSwitch(tableKey(endpoint, account, id), candidate),
    onRefused: id => state.refused.push(id),
  });
  assert.equal(calls.length, 3);
  t.after(() => {
    assert.ok(count <= 4 && calls.every(call => call.init.signal?.aborted));
  });
  async function reply(id: string | undefined, data: unknown, status = 200) {
    const body = JSON.stringify(id ? {id, supportsStackRanking: true} : {});
    const index = calls.findIndex(({url, init}) => url === endpoint + (id ? '/view' : '/home') && init.body === body);
    assert.ok(index >= 0);
    const [call] = calls.splice(index, 1);
    assert.equal(new Headers(call.init.headers).get('Authorization'), 'Bearer local');
    call.reply(data, status);
    await settle();
  }
  const ids = [undefined, next.id, here.id];
  async function until(stage: number) {
    for (let i = 0; i < stage; i++) await reply(ids[i], reads[i]);
  }
  return {state, controller, result, calls, reply, until, ids};
}

for (const order of [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]]) {
  test('only the same first game opens after three reads that answer in the order ' + order, async t => {
    const {result, reply, ids} = tap(t);
    const updated = {...next, muted: true, names: next.names.toReversed()};
    const answers = [{...home, games: [updated, here]}, destination, {...source, players: source.players.toReversed()}];
    for (const read of order) await reply(ids[read], answers[read]);
    assert.deepEqual(await result, {kind: 'open', table: updated, view: destination});
  });
}

test('a refused game is reported when the lobby then names another first game', async t => {
  const {state, result, reply} = tap(t);
  await reply(next.id, {}, 403);
  await reply(undefined, {...home, games: [here, later, next]});
  assert.equal((await result)?.kind, 'changed');
  assert.deepEqual(state.refused, [next.id]);
});

for (const stage of [0, 2]) {
  const when = stage ? 'last' : 'first';
  const earlier = async ({reply}: ReturnType<typeof tap>) => {
    if (!stage) return;
    await reply(next.id, destination);
    await reply(here.id, source);
  };
  test('a lobby that answers ' + when + ' treats a missing response as a local failure', async t => {
    const check = tap(t);
    const {result, reply} = check;
    await earlier(check);
    await reply(undefined, null);
    assert.deepEqual(await result, failed);
  });

  for (const games of [[here, later, next], [here]]) {
    test('a lobby that answers ' + when + ' refreshes a replaced or empty queue of size ' + (games.length - 1), async t => {
      const check = tap(t);
      const {result, reply} = check;
      await earlier(check);
      await reply(undefined, {...home, games});
      assert.deepEqual(await result, {kind: 'changed', count: games.length - 1, first: games[1]?.id});
    });
  }

  test('a lobby that answers ' + when + ' gives a new source decision priority over a replacement', async t => {
    const check = tap(t);
    const {result, reply} = check;
    await earlier(check);
    await reply(undefined, decision);
    await reply(here.id, prompt);
    assert.deepEqual(await result, {kind: 'source', view: prompt});
  });

  test('a lobby that answers ' + when + ' rejects account changes before any source follow-up', async t => {
    const check = tap(t);
    const {result, reply} = check;
    await earlier(check);
    await reply(undefined, {...decision, name: 'mars'});
    assert.deepEqual(await result, failed);
  });

  test('a lobby that answers ' + when + ' cannot change the destination roster', async t => {
    const check = tap(t);
    const {result, reply} = check;
    await earlier(check);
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
      const {result, reply, until, ids} = tap(t);
      await until(stage);
      await reply(ids[stage], {...snapshot, ...partial});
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
  const {result, reply} = tap(t);
  await reply(here.id, source);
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
  await until(3);
  assert.equal((await result)?.kind, 'open');
  assert.equal(state.drafts.restore(key, destination), draft);
});

test('a blocked replacement never becomes an offer', async t => {
  const {state, result, reply} = tap(t);
  state.blocked.add(later.id);
  await reply(undefined, {...home, games: [here, later, next]});
  assert.deepEqual(await result, {kind: 'blocked', id: later.id});
});

for (const [stage, name] of ['home', 'destination', 'source'].entries()) {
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

  test(name + ' refusal names the game it was about', async t => {
    const {result, until, reply, ids} = tap(t);
    await until(stage);
    await reply(ids[stage], {}, 403);
    const answer = await result;
    assert.equal(answer?.kind, stage ? 'refused' : 'failed');
    if (answer?.kind === 'refused') assert.equal(answer.id, ids[stage]);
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
