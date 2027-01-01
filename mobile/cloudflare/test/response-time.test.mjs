import assert from 'node:assert/strict';
import {test} from 'node:test';
import {group} from './qa-group.mjs';
import {projectStep, projectTable} from '../../tests/native/projects.mjs';

const start = Date.UTC(2099, 0, 1);
const zero = {elapsedMs: 0, responses: 0};
const times = meta => meta.players.map(p => p.responseTime);
const privateOnly = data => assert.doesNotMatch(JSON.stringify(data), /"response(Summary|Time|Revision)"|"elapsedMs"/);

async function setup(t) {
  const {api, stack} = await group(t, ['sol', 'luna', 'max'], 'test/response-time-worker.mjs', {pilot: true});
  const fixture = (id, data = {}) => api(null, 'fixture', {id, ...data});
  return {api, stack, fixture};
}

async function projects(t, draft = true, fastMode) {
  const {api, stack, fixture} = await setup(t);
  await api(1, 'preferences', {reminder: 12, sleep: false, zone: 'UTC'});
  await api(1, 'simulation', {enabled: true, zone: 'UTC'});
  const {id} = await api(0, 'create', {title: projectTable, friends: ['luna'], draft, fastMode});
  const at = (ms, options) => fixture(id, {at: start + ms, ...options});
  const view = seat => api(seat, 'view', {id, supportsStackRanking: draft === 'stack'});
  const step = async revision => {
    const views = [await view(0), await view(1)];
    const {seat, response} = projectStep(views, revision);
    return {seat, move: {id, requestId: views[seat].requestId, action: response}};
  };
  await api(1, 'view', {id, supportsStackRanking: draft === 'stack'}, 403);
  await at(10);
  await api(1, 'join', {id, supportsStackRanking: draft === 'stack'});
  await at(20);
  await api(1, 'join', {id, supportsStackRanking: draft === 'stack'});
  for (let i = 0; i < 6; i++) {
    await at(30 + i * 10);
    const {seat, move} = await step(i);
    privateOnly(await api(seat, 'move', move));
  }
  return {api, stack, id, at, view, step};
}

test('overlapping waits include time away and count only the committed staged answer', async t => {
  const {api, stack, at, id, step, view} = await projects(t);
  const {move} = await step(6);
  const actions = [move.action];
  const preview = {id, requestId: move.requestId, actions};
  const before = await at(90);
  assert.equal(before.responseRevision, 6);
  const result = await api(0, 'preview', preview);
  privateOnly(result);
  move.action = {type: 'staged', actions};
  await api(0, 'move', move, 400);
  await stack.restart();
  assert.deepEqual(await at(100, {fire: true}), before);
  const {color} = await view(1);
  const index = result.prompt.options.findIndex(o => o.loss?.target === color);
  actions.push({type: 'or', index, response: {type: 'option'}});
  privateOnly(await api(0, 'preview', preview));
  await at(120);
  await api(0, 'move', move, 504);
  const committed = [await view(0), await view(1)];
  assert.ok(committed[0].recap?.entries.length);
  await stack.restart();
  await at(150);
  await api(0, 'move', move, 409);
  for (const [seat, prior] of committed.entries()) {
    const current = await view(seat);
    privateOnly(current);
    assert.ok(prior.turnWindow);
    assert.deepEqual(current.turnWindow, prior.turnWindow);
    assert.deepEqual(current.recap, prior.recap);
  }
  privateOnly(await api(0, 'home'));
  const after = await at(160);
  assert.equal(after.responseRevision, 8);
  assert.deepEqual(times(after), [
    {elapsedMs: 50, responses: 4, startedAt: start + 80},
    {elapsedMs: 50, responses: 3},
  ]);
  const next = await step(8);
  await api(next.seat, 'move', next.move);
  const reminded = await at(160 + 12 * 3600000, {fire: true});
  assert.deepEqual(reminded.players[1].alerts.map(a => a.kind), ['reminder', 'turn', 'turn', 'turn']);
  assert.deepEqual(times(reminded), [
    {elapsedMs: 130, responses: 5},
    {elapsedMs: 50, responses: 3, startedAt: start + 160},
  ]);
});

test('a view tells the length of the game and each total, and keeps its version while the clock runs', async t => {
  const {api, stack, id, at, view} = await projects(t);
  const taken = ({players}) => Object.fromEntries(players.map(p => [p.name, p.timeTaken]));
  const first = await view(0);
  const expected = {sol: {total: 50, since: start + 80}, luna: {total: 50}};
  assert.deepEqual(taken(first), expected);

  // The engine dates a new game by the real clock, which this table does not replace.
  const age = Date.now() - first.game.startedAt;
  assert.ok(age >= 0 && age < 60000, String(age));
  assert.equal(first.game.endedAt, undefined);
  await at(5000);
  await stack.restart();
  await at(9000);
  for (const seat of [0, 1]) assert.deepEqual(taken(await view(seat)), expected);
  assert.equal((await view(0)).version, first.version);

  // One record that cannot be trusted hides that player's time, and a game without records hides all.
  const meta = await at(9000);
  const broken = structuredClone(meta);
  broken.players[0].pending = 'stale';
  await at(9000, {meta: broken});
  assert.deepEqual(taken(await view(1)), {sol: undefined, luna: {total: 50}});
  const lost = structuredClone(meta);
  lost.players[0].pending = null;
  delete lost.players[0].responseTime.startedAt;
  await at(9000, {meta: lost});
  assert.deepEqual(taken(await view(1)), {sol: undefined, luna: {total: 50}});
  await at(9000, {meta: {...meta, responseRevision: undefined}});
  assert.deepEqual(taken(await view(1)), {sol: undefined, luna: undefined});
  await at(9000, {meta});

  await at(20000, {final: true});
  const {requestId} = await view(0);
  const end = await api(0, 'move', {id, requestId, action: {type: 'or', index: 1, response: {type: 'option'}}});
  assert.deepEqual(taken(end), {sol: undefined, luna: undefined});
  const sol = end.players.find(p => p.name === 'sol');
  assert.equal(sol.responseSummary.elapsedMs, 50 + 20000 - 80);
  assert.equal(end.game.startedAt, first.game.startedAt);
  assert.equal(end.game.endedAt, start + 20000);
  await at(90000);
  await stack.restart();
  assert.equal((await view(1)).game.endedAt, start + 20000);
});

test('separate confirmations each count and an optional draft change leaves the wait closed', async t => {
  const {api, id, at, step, view} = await projects(t);
  for (const revision of [6, 7]) {
    const {move} = await step(revision);
    await at(revision * 10 + 30);
    await api(0, 'move', move);
  }
  const separate = await at(105);
  assert.equal(separate.responseRevision, 8);
  assert.deepEqual(times(separate).map(time => time.responses), [5, 3]);
  for (const seat of [0, 1]) {
    const {requestId, waitingFor} = await view(seat);
    const index = waitingFor.options.findIndex(o => o.title === 'Pass for this generation');
    await at(110 + seat * 10);
    await api(seat, 'move', {id, requestId, action: {type: 'or', index, response: {type: 'option'}}});
  }
  for (const optional of [false, true]) {
    const {requestId, waitingFor} = await view(0);
    assert.equal(!!waitingFor.optional, optional);
    const cards = waitingFor.cards.filter(c => !c.isDisabled).slice(0, waitingFor.min).map(c => c.name);
    await at(optional ? 200 : 130);
    await api(0, 'move', {id, requestId, action: {type: 'card', cards}});
  }
  assert.deepEqual(times(await at(210)), [
    {elapsedMs: 90, responses: 7},
    {elapsedMs: 50, responses: 4, startedAt: start + 110},
  ]);
});

test('a Fast mode turn whose first action asks a question is three answers and one wait', async t => {
  const {api, id, at, step, view} = await projects(t, true, true);
  const before = times(await at(80));
  for (const revision of [6, 7]) {
    const {seat, move} = await step(revision);
    assert.equal(seat, 0);
    await api(0, 'move', move);
  }
  assert.deepEqual(times(await at(90)), [{...before[0], responses: before[0].responses + 2}, before[1]]);
  const {waitingFor} = await view(0);
  assert.equal(waitingFor.title, 'Take your next action');
  assert.ok(!waitingFor.options.some(o => o.title === 'End Turn'));
  await api(0, 'move', (await step(8)).move);
  assert.deepEqual(times(await at(100)), [
    {elapsedMs: before[0].elapsedMs + 10, responses: before[0].responses + 3},
    {...before[1], startedAt: start + 90},
  ]);
});

test('each locked pack counts once and only the last lock ends that player\'s wait', async t => {
  const {api, id, at, step, view} = await projects(t, 'stack');
  for (const revision of [6, 7]) {
    const {move} = await step(revision);
    await at(revision * 10 + 30);
    await api(0, 'move', move);
  }
  for (const seat of [0, 1]) {
    const {requestId, waitingFor} = await view(seat);
    const index = waitingFor.options.findIndex(o => o.title === 'Pass for this generation');
    await at(110 + seat * 10);
    await api(seat, 'move', {id, requestId, action: {type: 'or', index, response: {type: 'option'}}});
  }
  const before = times(await at(120));
  const lock = async seat => {
    const {requestId, waitingFor: {generation, index, cards}} = await view(seat);
    const action = {type: 'rankPack', generation, index, cards: cards.map(c => c.name)};
    privateOnly(await api(seat, 'move', {id, requestId, action}));
  };
  await at(200);
  await lock(0);
  const {startedAt} = before[0];
  assert.deepEqual(times(await at(210))[0], {...before[0], responses: before[0].responses + 1});
  await lock(0);
  const locked = {elapsedMs: before[0].elapsedMs + start + 210 - startedAt, responses: before[0].responses + 2};
  assert.deepEqual(times(await at(300)), [locked, before[1]]);
  await lock(1);
  await lock(1);
  const settled = times(await at(310));
  assert.deepEqual(settled[0], {...locked, startedAt: start + 300});
  assert.equal(settled[1].responses, before[1].responses + 2);
});

test('the final answer and reopened views expose only validated human pairs in generation order', async t => {
  const {api, stack, id, at, view} = await projects(t);
  await at(120, {final: true});
  const final = await view(0);
  privateOnly(final);
  const action = {type: 'or', index: 1, response: {type: 'option'}};
  assert.ok(final.waitingFor && !final.waitingFor.optional);
  const before = (await at(120)).players[0].responseTime;
  assert.deepEqual(before, {elapsedMs: 50, responses: 3, startedAt: start + 80});
  const end = await api(0, 'move', {id, requestId: final.requestId, action});
  await stack.restart();
  await api(2, 'view', {id}, 404);
  await api(null, 'view', {id}, 401);
  const expected = [['luna', {elapsedMs: 50, responses: 3}], ['sol', {elapsedMs: 90, responses: 4}]];
  for (const result of [end, await view(1), await view(0)]) {
    assert.equal(result.game.phase, 'end');
    assert.deepEqual(result.players.map(p => [p.name, p.responseSummary]), expected);
    privateOnly(result.thisPlayer);
  }
  privateOnly(await api(0, 'home'));
  const meta = await at(140);
  assert.equal(meta.responseRevision, 7);
  for (const bad of [{...zero, responses: meta.responseRevision + 1}, undefined, {}, {elapsedMs: -1, responses: 1}, {...zero, responses: 1.5},
    {...zero, startedAt: start}, {...zero, elapsedMs: Number.MAX_SAFE_INTEGER + 1}]) {
    const copy = structuredClone(meta);
    copy.players[0].responseTime = bad;
    await at(150, {meta: copy});
    assert.deepEqual((await view(1)).players.map(p => p.responseSummary), [expected[0][1], undefined]);
  }
  for (const patch of [{responseRevision: 6}, {responseRevision: undefined}]) {
    await at(160, {meta: {...meta, ...patch}});
    privateOnly(await view(0));
  }
  for (const patch of [{computer: 'easy'}, {joined: false}, {joined: 'false'}, {pending: 'stale'},
    {pending: 'stale', responseTime: {startedAt: start, elapsedMs: 90, responses: meta.responseRevision}}]) {
    const copy = structuredClone(meta);
    Object.assign(copy.players[0], patch);
    await at(170, {meta: copy});
    assert.deepEqual((await view(1)).players.map(p => p.responseSummary), [expected[0][1], undefined]);
  }
});

test('final progress rejects impossible counts before the revision can catch up', async t => {
  const {api, stack, id, at, view} = await projects(t);
  const meta = await at(120, {final: true});
  meta.players[1].responseTime.responses = meta.responseRevision + 1;
  await at(120, {meta});
  const {requestId} = await view(0);
  const action = {type: 'or', index: 1, response: {type: 'option'}};
  const end = await api(0, 'move', {id, requestId, action});
  await stack.restart();
  for (const result of [end, await view(1)]) {
    assert.deepEqual(result.players.map(p => p.responseSummary), [undefined, {elapsedMs: 90, responses: 4}]);
  }
});

for (const [label, damage] of [
  ['stale request', seat => seat.pending = 'stale'],
  ['future clock', seat => seat.responseTime.startedAt = start + 1000],
  ['overflowing interval', seat => seat.responseTime.elapsedMs = Number.MAX_SAFE_INTEGER],
]) {
  test(label + ' cannot consume another seat’s revision budget', async t => {
    const {api, id, at, view} = await projects(t);
    const meta = await at(120, {final: true});
    assert.equal(meta.players[0].responseTime.startedAt, start + 80);
    damage(meta.players[0]);
    meta.players[0].responseTime.responses = meta.responseRevision;
    await at(120, {meta});
    const {requestId} = await view(0);
    const action = {type: 'or', index: 1, response: {type: 'option'}};
    const end = await api(0, 'move', {id, requestId, action});
    assert.deepEqual(end.players.map(p => p.responseSummary), [{elapsedMs: 50, responses: 3}, undefined]);
  });
}

test('counts that only exceed the revision together cannot be attributed reliably', async t => {
  const {api, id, at, view} = await projects(t);
  const meta = await at(120, {final: true});
  meta.players[1].responseTime.responses++;
  await at(120, {meta});
  const {requestId} = await view(0);
  const action = {type: 'or', index: 1, response: {type: 'option'}};
  privateOnly(await api(0, 'move', {id, requestId, action}));
  privateOnly(await view(1));
});

test('claims and host start at publication, invitations wait for join', async t => {
  const {api, fixture} = await setup(t);
  const {id} = await api(0, 'open', {title: 'Link', friends: ['luna'], open: 1, requestId: crypto.randomUUID()});
  const {link} = await api(0, 'link', {id});
  await api(2, 'claim', {link});
  assert.deepEqual(times(await fixture(id)), [{...zero, startedAt: start}, zero, {...zero, startedAt: start}]);
});

test('computer retries and alarms save automatic revisions without answering for a waiting human', async t => {
  const {api, fixture} = await setup(t);
  for (const {fire, gap, closed} of [{fire: false}, {fire: true}, {fire: true, gap: true}, {fire: true, closed: true}]) {
    const {id} = await api(0, 'create', {title: 'Paused', friends: [], computers: ['easy']});
    const {marker} = await api(0, 'view', {id});
    const meta = await fixture(id);
    meta.players[1].strategyVersion = 1;
    if (gap) meta.responseRevision = 1;
    if (closed) {
      meta.players[0].pending = null;
      delete meta.players[0].responseTime.startedAt;
    }
    if (fire) meta.computerStatus = 'playing';
    await fixture(id, {at: start + 20, meta, fire});
    if (!fire) await api(0, 'retry-computer', {id, marker});
    const after = await fixture(id);
    assert.equal(after.responseRevision, gap ? undefined : 1);
    assert.deepEqual(times(after), [gap || closed ? undefined : {...zero, startedAt: start}, undefined]);
  }
});

test('old writers and inconsistent or overflowing records lose tracking without blocking moves', async t => {
  const {api, fixture} = await setup(t);
  for (const patch of [
    {responseRevision: undefined}, {responseRevision: 9},
    {host: {responseTime: {...zero, startedAt: start, responses: 1}}},
    {host: {responseTime: zero}}, {host: {pending: 'wrong'}}, {host: {responseTime: undefined}},
    {host: {responseTime: {elapsedMs: 0, startedAt: start}}},
    {host: {responseTime: {...zero, startedAt: start + 100}}},
    {host: {responseTime: {...zero, startedAt: start, elapsedMs: Number.MAX_SAFE_INTEGER}}},
    {host: {responseTime: {...zero, startedAt: start, responses: Number.MAX_SAFE_INTEGER}}},
  ]) {
    const {id} = await api(0, 'create', {title: projectTable, friends: ['luna']});
    const meta = await fixture(id);
    if (patch.host) Object.assign(meta.players[0], patch.host);
    else Object.assign(meta, patch);
    await fixture(id, {meta, at: start + 10});
    await api(1, 'join', {id});
    for (const i of [0, 1]) {
      const views = [await api(0, 'view', {id}), await api(1, 'view', {id})];
      const {response} = projectStep(views, i);
      await api(i, 'move', {id, requestId: views[i].requestId, action: response});
    }
    const after = await fixture(id);
    assert.equal(after.phase, 'preludes');
    assert.equal(after.players[0].responseTime, undefined);
    if (patch.host) assert.deepEqual(after.players[1].responseTime, {elapsedMs: 0, responses: 1});
    else assert.equal(after.responseRevision, undefined);
  }
});

for (const inflated of [false, true]) {
  test('a missing final greenery wait is excluded before counting ' + (inflated ? 'inflated' : 'ordinary') + ' answers', async t => {
    const {api, stack, id, at, view} = await projects(t);
    const meta = await at(120, {final: true});
    const seat = meta.players[0];
    seat.pending = null;
    delete seat.responseTime.startedAt;
    if (inflated) seat.responseTime.responses = meta.responseRevision;
    await at(120, {meta});
    await stack.restart();
    const {requestId, waitingFor} = await view(0);
    assert.ok(waitingFor && !waitingFor.optional);
    const action = {type: 'or', index: 1, response: {type: 'option'}};
    const end = await api(0, 'move', {id, requestId, action});
    await stack.restart();
    for (const result of [end, await view(1), await view(0)]) {
      assert.equal(result.game.phase, 'end');
      assert.deepEqual(result.players.map(p => p.responseSummary), [{elapsedMs: 50, responses: 3}, undefined]);
    }
  });
}

test('a concurrent required wait cannot be silently restarted by another seat', async t => {
  const {api, fixture} = await setup(t);
  const {id} = await api(0, 'create', {title: projectTable, friends: ['luna']});
  await api(1, 'join', {id});
  const meta = await fixture(id);
  meta.players[1].pending = null;
  delete meta.players[1].responseTime.startedAt;
  await fixture(id, {at: start + 23, meta});
  const views = [await api(0, 'view', {id}), await api(1, 'view', {id})];
  assert.ok(views.every(v => v.waitingFor && !v.waitingFor.optional));
  const {response} = projectStep(views, 0);
  await api(0, 'move', {id, requestId: views[0].requestId, action: response});
  assert.deepEqual(times(await fixture(id)), [{elapsedMs: 23, responses: 1}, undefined]);
});
