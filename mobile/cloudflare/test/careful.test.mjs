import assert from 'node:assert/strict';
import {test} from 'node:test';
import {setTimeout as delay} from 'node:timers/promises';
import {group} from './qa-group.mjs';

const opening = ({waitingFor}) => ({type: 'initialCards', responses:
  waitingFor.options.map(o => ({type: 'card', cards: o.cards.slice(0, o.min).map(c => c.name)}))});

test('a table whose last move was lost plays the next one in small batches, until one succeeds', async t => {
  const {api} = await group(t, ['west'], 'test/speed-worker.mjs');
  const {id} = await api(0, 'create', {title: 'Lost', friends: [], computers: ['normal', 'hard']});
  const {id: other} = await api(0, 'create', {title: 'Other', friends: [], computers: ['normal', 'hard']});
  const fixture = data => api(null, 'fixture', {id, ...data});
  const move = {id, action: opening(await api(0, 'view', {id})), requestId: (await api(0, 'view', {id})).requestId};
  await fixture({lost: {call: 'throw'}});
  await api(0, 'move', move, 500);
  await fixture({lost: {call: 503}});
  await api(0, 'move', move, 503);
  await api(0, 'move', {...move, requestId: 'old'}, 409);
  let view = await api(0, 'move', move);
  while (view.computerStatus === 'playing') {
    await delay(20);
    view = await api(0, 'view', {id});
  }
  const {preludeCardsInHand: [prelude]} = view;
  await api(0, 'move', {id, requestId: view.requestId, action: {type: 'card', cards: [prelude.name]}});
  assert.deepEqual((await fixture()).filter(r => r.path === '/move').map(r => r.careful), [false, true, true, true, false]);
  view = await api(0, 'view', {id: other});
  await api(0, 'move', {id: other, requestId: view.requestId, action: opening(view)});
  assert.equal((await fixture({id: other})).at(-1).careful, false);
});

test('an alarm that lost a large batch repeats it in small ones', async t => {
  const {api} = await group(t, ['west'], 'test/speed-worker.mjs');
  const {id} = await api(0, 'create', {title: 'Alarm', friends: [], computers: ['normal', 'hard']});
  const fixture = data => api(null, 'fixture', {id, ...data});
  await fixture({computers: true, lost: {write: true}});
  let runs;
  for (let i = 0; i < 100; i++) {
    runs = (await fixture()).filter(r => r.path === 'alarm' && r.choices !== undefined);
    if (runs.length > 2) break;
    await delay(100);
  }
  const [lost, retry, next] = runs;
  assert.deepEqual([lost.retry, retry.retry, next.retry], [false, true, false]);
  assert.equal(lost.choices, 0);
  assert.ok(retry.choices > 0 && retry.choices <= 12 && retry.restores > retry.choices);

  // One restore for the whole batch and one to prove its save.
  assert.ok(next.choices > 12);
  assert.equal(next.restores, 2);
});
