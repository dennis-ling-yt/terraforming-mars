import {emptyPayment} from '../../src/game.ts';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {group} from './qa-group.mjs';
import {projectStep, projectTable} from '../../tests/native/projects.mjs';

test('staged payments are read-only until confirmed, with one durable result after a lost reply', async t => {
  const {api, stack} = await group(t, ['sol', 'luna', 'max']);
  const {id} = await api(0, 'create', {title: projectTable, friends: ['luna']});
  const read = () => Promise.all([0, 1].map(i => api(i, 'view', {id})));
  await api(1, 'preview', {id, actions: []}, 403);
  await api(2, 'preview', {id, actions: []}, 404);
  await api(1, 'join', {id});
  for (let i = 0; i < 6; i++) {
    const views = await read();
    const {seat, response} = projectStep(views, i);
    await api(seat, 'move', {id, requestId: views[seat].requestId, action: response});
  }
  const views = await read();
  const {requestId, marker} = views[0];
  const {response} = projectStep(views, 6);
  const preview = {id, requestId, actions: [response]};
  await api(1, 'preview', preview, 409);
  await api(0, 'preview', {...preview, requestId: 'outdated'}, 409);
  const {prompt, player} = await api(0, 'preview', preview);
  assert.equal(prompt.sourceCard, 'Asteroid');
  assert.equal(player.megacredits, 24);
  assert.equal(player.id, undefined);
  const move = {id, requestId, action: {type: 'staged', actions: [response]}};
  await api(0, 'move', move, 400);
  assert.equal((await api(0, 'view', {id})).marker, marker);
  assert.equal((await api(1, 'view', {id})).marker, views[1].marker);
  await stack.restart();
  assert.equal((await api(0, 'view', {id})).thisPlayer.megacredits, 33);
  assert.deepEqual(await api(0, 'preview', preview), {prompt, player});

  const index = prompt.options.findIndex(item => item.loss?.target === views[1].color);
  assert.notEqual(index, -1);
  const action = {type: 'or', index, response: {type: 'option'}};
  move.action.actions.push(action);
  const before = await api(0, 'preview', {...preview, actions: move.action.actions});
  assert.equal(before.prompt, undefined);
  assert.equal((await api(1, 'view', {id})).thisPlayer.plants, 2);
  await api(0, 'move', move, 504);
  await stack.restart();
  await api(0, 'move', move, 409);
  await api(0, 'preview', preview, 409);
  const after = await read();
  projectStep(after, 8);
  assert.notEqual(after[0].requestId, requestId);
  assert.notEqual(after[0].marker, marker);
});

for (const staged of [false, true]) {
  test('native fixture verifies every Asteroid input and expires the session after ' +
      (staged ? 'a staged payment and target' : 'a legacy payment'), async t => {
    const {api, users, tokens, stack} = await group(t, ['sol', 'luna'], '../tests/native/wifi-recovery.mjs', {pilot: true});
    const progress = async () => (await fetch(stack.url + '/qa')).json();
    const create = {title: projectTable, friends: ['luna'], requestId: crypto.randomUUID()};
    await api(0, 'preferences', {reminder: 12, sleep: false, zone: 'UTC'});
    await api(0, 'create', create, 500);
    const {id} = await api(0, 'create', create);
    await api(1, 'join', {id});
    const read = () => Promise.all([0, 1].map(i => api(i, 'view', {id})));
    for (let i = 0; i < 6; i++) {
      const views = await read();
      const {seat, response} = projectStep(views, i);
      await api(seat, 'move', {id, requestId: views[seat].requestId, action: response});
    }
    const views = await read();
    const {requestId} = views[0];
    const {response} = projectStep(views, 6);
    let action = response;
    if (staged) {
      const {prompt} = await api(0, 'preview', {id, requestId, actions: [response]});
      const index = prompt.options.findIndex(item => item.loss?.target === views[1].color);
      assert.notEqual(index, -1);
      const target = {type: 'or', index, response: {type: 'option'}};
      action = {type: 'staged', actions: [response, target]};
      const wrong = {type: 'staged', actions: [response, {...target, index: index + 1}]};
      await api(0, 'move', {id, requestId, action: wrong}, 500);
      assert.equal((await progress()).revision, 6);
    }
    await api(0, 'move', {id, requestId, action});
    assert.equal((await progress()).revision, staged ? 8 : 7);
    await api(0, 'home', {}, 401);
    for (const i of [0, 1]) tokens[i] = (await api(null, 'login', users[i])).token;
    assert.equal((await api(0, 'home')).reminder, 12);
    if (!staged) {
      const post = await read();
      const {response} = projectStep(post, 7);
      await api(0, 'move', {id, requestId: post[0].requestId, action: response});
    }
    assert.equal((await progress()).revision, 8);
    projectStep(await read(), 8);
  });
}

test('a Director preview can be canceled before confirming the paid discard exactly once', async t => {
  const {api, stack} = await group(t, ['sol', 'luna'], '../tests/native/wifi-worker.mjs', {pilot: true});
  const body = {title: 'Director shortfall', friends: ['luna'], requestId: crypto.randomUUID()};
  await api(0, 'create', body, 500);
  const table = await api(0, 'create', body);
  await api(1, 'join', table);
  const before = await api(0, 'view', table);
  assert.equal(before.waitingFor.director.shortfall, 3);
  assert.equal(before.waitingFor.cards[0].facts?.result, undefined);
  const actions = [{type: 'card', cards: ['Industrial Complex']}];
  const request = {...table, requestId: before.requestId, actions};
  assert.equal((await api(0, 'preview', request)).prompt.type, 'payment');
  actions.push({type: 'payment', payment: {...emptyPayment(), megacredits: 12}});
  assert.equal((await api(0, 'preview', request)).player.megacredits, 27);
  await stack.restart();
  const canceled = await api(0, 'view', table);
  assert.equal(canceled.requestId, before.requestId);
  assert.equal(canceled.thisPlayer.megacredits, 24);
  assert.equal(canceled.thisPlayer.tableau.find(c => c.name === 'Board of Directors').resources, 4);
  const commit = {...table, requestId: before.requestId, action: {type: 'staged', actions}};
  const after = await api(0, 'move', commit);
  assert.equal(after.thisPlayer.megacredits, 27);
  assert.equal(after.thisPlayer.tableau.find(c => c.name === 'Board of Directors').resources, 3);
  assert.ok(!after.thisPlayer.tableau.some(c => c.name === 'Industrial Complex'));
  await api(0, 'move', commit, 409);
  assert.equal((await (await fetch(stack.url + '/qa')).json()).status, 'shortfallComplete');
});
