import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {test} from 'node:test';
import {group} from './qa-group.mjs';

test('an old link client cannot take a ranked seat, but can still play classic and no-draft games', async t => {
  const {api} = await group(t, ['sol','lea'], 'test/open-worker.mjs', {pilot: true});
  for (const draft of ['stack', true, false]) {
    const {id} = await api(0, 'open', {title: 'Invite', friends: [], open: 1, draft, requestId: randomUUID()});
    const {link} = await api(0, 'link', {id});
    const support = draft === 'stack' ? {supportsStackRanking: true} : {};
    if (draft === 'stack') {
      assert.match((await api(1, 'claim', {link}, 409)).message, /Update Terraformars/);
      await api(1, 'claim', {link, supportsStackRanking: 'true'}, 409);
    }
    assert.equal((await api(1, 'claim', {link, ...support})).id, id);
    assert.ok((await api(1, 'view', {id, ...support})).waitingFor);
  }
});
