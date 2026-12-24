import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {mkdtemp, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {after, before, test} from 'node:test';
import {setTimeout as delay} from 'node:timers/promises';
import {bundle} from '../build.mjs';
import {group} from './qa-group.mjs';

let engine, dir;
before(async () => {
  dir = await mkdtemp(join(tmpdir(), 'terraformars-cpu-'));
  await bundle(dir, 'test/computer-game.mjs');
  engine = await import(join(dir, 'worker.mjs'));
});
after(() => rm(dir, {recursive: true, force: true}));

test('only human seats get memberships and invites, and a retry preserves the exact roster', async t => {
  const {api, stack} = await group(t, ['west', 'east', 'south'], 'worker.mjs');
  const body = {title: 'Mars', friends: ['east'], computers: ['hard', 'easy', 'normal'], requestId: randomUUID()};
  for (const computers of [null, {}, ['unknown'], ['__proto__'], [1], ['easy', 'easy', 'easy', 'easy']]) {
    await api(0, 'create', {...body, computers}, 400);
  }
  await api(0, 'create', {...body, friends: [], computers: []}, 400);
  const {id} = await api(0, 'create', body);
  const home = await api(0, 'home');
  assert.equal(home.games.length, 1);
  const roster = home.games[0].names;
  assert.deepEqual(roster.map(p => p.joined), [1, 0, 1, 1, 1]);
  assert.deepEqual(roster.slice(2).map(p => p.computer), body.computers);
  assert.equal((await api(2, 'home')).games.length, 0);
  await api(2, 'view', {id}, 404);
  const first = await api(0, 'view', {id});
  assert.deepEqual(first.invitedNames, ['east']);
  assert.equal(first.marker, '3:4');
  assert.ok(first.players.every(p => !p.id && !p.cardsInHand && !p.waitingFor));
  await api(1, 'join', {id});
  await stack.restart();
  assert.deepEqual(await api(0, 'create', body), {id});
  await api(0, 'create', {...body, computers: ['normal']}, 409);
  await api(0, 'retry-computer', {id, marker: first.marker}, 409);
  const west = await api(0, 'view', {id});
  assert.equal(west.requestId, first.requestId);
  const east = await api(1, 'view', {id});
  const action = engine.choices(east, 'normal')[0];
  await api(1, 'move', {id, requestId: east.requestId, action});
  assert.equal((await api(0, 'view', {id})).requestId, west.requestId);
  await api(1, 'move', {id, requestId: east.requestId, action}, 409);
});

test('each controller receives a single private hand and replay produces the same move', () => {
  const state = engine.create(['Host', 'Computer']);
  const v = engine.computerViews(state, [1])[0];
  assert.equal(v.id, undefined);
  assert.equal(v.game.spectatorId, undefined);
  assert.ok(v.players.every(p => !p.id && !p.dealtProjectCards && !p.cardsInHand));
  assert.equal(v.dealtProjectCards.length, 10);
  for (const level of ['easy', 'normal', 'hard']) {
    const cmd = engine.choices(v, level)[0];
    assert.deepEqual(engine.choices(engine.computerViews(structuredClone(state), [1])[0], level)[0], cmd);
    const next = engine.play(state, 1, cmd);
    assert.equal(next.requestIds[0], state.requestIds[0]);
    assert.equal(next.revision, 1);
  }
  assert.deepEqual(engine.advance(state, [{}, {}]), {state});
});

test('one human against four computers reaches scoring through the real Worker, alarms and cold starts', async t => {
  const {api, stack} = await group(t, ['west'], 'worker.mjs');
  const {id} = await api(0, 'create', {title: 'Solo', friends: [], draft: true,
    computers: ['easy', 'hard', 'normal', 'hard']});
  let v = await api(0, 'view', {id});
  assert.equal(v.marker, '4:5');
  let recaps = 0;
  for (let n = 0; n < 500 && v.game.phase !== 'end'; n++) {
    if (n === 5) await stack.restart();
    if (!v.waitingFor || v.waitingFor.optional) {
      assert.equal(v.computerStatus, 'playing');
      await delay(50);
      v = await api(0, 'view', {id});
      continue;
    }
    const body = {id, requestId: v.requestId, action: engine.choices(v, 'normal')[0]};
    v = await api(0, 'move', body);
    if (v.recap?.sinceMove && v.recap.entries.length) recaps++;
    if (n === 0) await api(0, 'move', body, 409);
    assert.notEqual(v.computerStatus, 'paused');
  }
  assert.equal(v.game.phase, 'end');
  assert.ok(recaps > 0);
  assert.ok(v.players.every(p => p.victoryPointsBreakdown.total > 0));
  await stack.restart();
  assert.equal((await api(0, 'view', {id})).marker, v.marker);
});

test('a paused computer preserves accepted moves and retries only the outstanding seat', () => {
  const state = engine.create(['Host', 'A', 'B']);
  const ready = {strategyVersion: 1, computer: 'normal'};
  const players = [{}, ready, {...ready, strategyVersion: 999}];
  const paused = engine.advance(state, players);
  assert.equal(paused.status, 'paused');
  assert.equal(paused.category, 'initialCards');
  assert.equal(paused.state.revision, 1);
  assert.equal(paused.state.requestIds[0], state.requestIds[0]);
  assert.equal(paused.state.requestIds[2], state.requestIds[2]);
  const resumed = engine.advance(structuredClone(paused.state), [{}, ready, ready]);
  assert.equal(resumed.status, undefined);
  assert.equal(resumed.state.revision, 2);
  assert.equal(resumed.state.requestIds[0], state.requestIds[0]);
});

test('all simultaneous picks wait for batch capacity and computers ignore optional draft revisions', () => {
  const players = [{}, ...Array(4).fill({computer: 'hard', strategyVersion: 1})];
  const start = engine.create(['Player', 'A', 'B', 'C', 'D'], true);
  const deferred = engine.advance(start, players, 3);
  assert.equal(deferred.status, 'playing');
  assert.equal(deferred.state.revision, 0);
  const opening = engine.advance(deferred.state, players);
  assert.equal(opening.state.revision, 4);
  let state = opening.state;
  for (let n = 0; n < 200; n++) {
    const batch = engine.advance(state, players);
    assert.notEqual(batch.status, 'paused');
    state = batch.state;
    if (batch.status === 'playing') continue;
    const [host] = engine.computerViews(state, [0]);
    if (host.game.phase === 'drafting') {
      assert.ok(host.waitingFor && !host.waitingFor.optional);
      const computers = engine.computerViews(state, [1, 2, 3, 4]);
      assert.ok(computers.every(view => view.waitingFor?.optional));
      assert.equal(engine.advance(structuredClone(state), players).state.revision, state.revision);
      return;
    }
    state = engine.play(state, 0, engine.choices(host, 'normal')[0]);
  }
  assert.fail('Did not reach drafting');
});

test('saved Hard and new Hard use their respective policies after a cold start', () => {
  const roster = [{}, {computer: 'hard', strategyVersion: 1}, {computer: 'hard', strategyVersion: 2}];
  const start = engine.create(['Human', 'West', 'East']);
  const views = engine.computerViews(start, [1, 2]);
  const actions = views.map((view, i) => engine.choices(view, 'hard', i + 1)[0]);
  assert.deepEqual(actions[0], engine.choices(views[0], 'hard')[0]);
  const deferred = engine.advance(start, roster, 1);
  assert.equal(deferred.status, 'playing');
  assert.equal(deferred.state.revision, 0);
  const next = engine.advance(JSON.parse(JSON.stringify(deferred.state)), roster);
  assert.equal(next.status, undefined);
  assert.equal(next.state.revision, 2);
  assert.equal(next.state.requestIds[0], start.requestIds[0]);
  const after = engine.computerViews(next.state, [1, 2]);
  for (const [i, action] of actions.entries()) {
    assert.equal(next.state.saved.players[i+1].pickedCorporationCard, action.responses[0].cards[0]);
    assert.deepEqual(after[i].preludeCardsInHand.map(c => c.name), action.responses[1].cards);
    assert.deepEqual(after[i].cardsInHand.map(c => c.name), action.responses[2].cards);
  }
  assert.equal(engine.advance(structuredClone(next.state), roster).state.revision, 2);
  const invalid = engine.advance(start, [{}, {}, {computer: 'easy', strategyVersion: 2}]);
  assert.equal(invalid.status, 'paused');
  assert.equal(invalid.state.revision, 0);
});
