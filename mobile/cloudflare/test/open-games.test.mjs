import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {startPilot} from './stack.mjs';

async function setup(t) {
  const pilot = await startPilot({entry: 'test/open-worker.mjs'});
  t.after(pilot.close);
  const send = async (token, route, body = {}, status = 200) => {
    const reply = await fetch(pilot.url + '/' + route, {
      method: 'POST',
      headers: {'Content-Type': 'application/json', Authorization: 'Bearer ' + token},
      body: JSON.stringify(body),
    });
    const data = await reply.json();
    assert.equal(reply.status, status, route + ': ' + (data.message ?? reply.status));
    return data;
  };
  const tokens = [];
  for (const name of ['sol', 'lea', 'kai', 'zoe', 'ivy']) {
    tokens.push((await send('', 'signup', {name, password: randomUUID()})).token);
  }
  const home = token => send(token, 'home');
  const claim = (token, link, status) => send(token, 'claim', {link}, status);
  return {pilot, send, tokens, home, claim};
}

test('one expiring link fills only open seats and publishes the frozen game once', async t => {
  const {pilot, send, tokens, home, claim} = await setup(t);
  const [host, reserved, first, second, third] = tokens;
  const form = {friends: ['lea'], title: 'Mars 7W4KQ', automatic: true, draft: true, open: 2, requestId: randomUUID()};
  const newGame = patch => send(host, 'open', {...form, requestId: randomUUID(), ...patch});
  const issue = id => send(host, 'link', {id});
  assert.equal((await home(host)).supportsLinks, true);
  for (const patch of [{friends: ['unknown']}, {open: 4}, {open: 0}, {open: 0.5}, {computers: ['invalid']}]) {
    await send(host, 'open', {...form, ...patch}, 400);
  }
  const {id} = await newGame(form);
  assert.equal((await newGame(form)).id, id);
  await send(host, 'open', {...form, open: 1}, 409);
  await send(host, 'create', {...form, open: undefined}, 409);
  await send(second, 'link', {id}, 404);
  assert.deepEqual(await send(host, 'create-status', {requestId: form.requestId.toUpperCase()}), {id, state: 'open'});
  assert.deepEqual(await send(reserved, 'create-status', {requestId: form.requestId}), {});
  await send(host, 'open', {...form, automatic: false}, 409);
  const {link} = await issue(id);
  for (const method of ['HEAD', 'GET']) {
    const reply = await fetch(pilot.url + '/join#' + link, {method});
    assert.equal(reply.status, 200);
    assert.doesNotMatch(await reply.text(), /sol|lea|7W4KQ/);
  }
  await claim('', link, 401);
  assert.equal((await claim(host, link)).id, id);
  assert.equal((await home(host)).pending[0].open, 2);
  assert.deepEqual((await home(reserved)).pending, []);
  await send(first, 'view', {id}, 404);
  await claim(first, link);
  await send(host, 'revoke', {id});
  await claim(first, link);
  await claim(second, link, 404);
  const next = await issue(id);
  await fetch(pilot.url + '/expire');
  await claim(second, next.link, 404);
  const fresh = await issue(id);
  await claim(first, fresh.link);
  await fetch(pilot.url + '/disable');
  assert.equal((await home(first)).pending[0].unavailable, true);
  assert.equal((await home(host)).pending[0].unavailable, true);
  assert.deepEqual((await home(reserved)).pending, []);
  await fetch(pilot.url + '/enable');
  await pilot.restart();
  const pending = await home(first);
  assert.equal(pending.pending[0].open, 1);
  assert.doesNotMatch(JSON.stringify(pending), /lea|7W4KQ/);
  const replies = await Promise.allSettled([claim(second, fresh.link), claim(third, fresh.link)]);
  const index = replies.findIndex(r => r.status === 'fulfilled');
  assert.equal(replies.filter(r => r.status === 'fulfilled').length, 1);
  const winner = [second, third][index];
  await claim([third, second][index], fresh.link, 404);
  await claim(winner, fresh.link);
  await claim(first, fresh.link);
  await claim(first, link);
  assert.deepEqual(await send(host, 'create-status', {requestId: form.requestId}), {id, state: 'published'});
  const lobby = await home(host);
  assert.equal(lobby.games.length, 1);
  assert.equal(lobby.games[0].automatic, true);
  assert.ok(lobby.games[0].createdAt > 0);
  assert.deepEqual(
    lobby.games[0].names.map(p => p.joined),
    [1, 0, 1, 1]
  );
  assert.deepEqual(lobby.pending, []);
  await send(reserved, 'view', {id}, 403);
  await send(first, 'view', {id});
  await send(winner, 'view', {id});
  await send(host, 'cancel-open', {id}, 409);
  for (const when of ['before', 'after']) {
    const game = await newGame({open: 1, friends: [], computers: ['easy']});
    const invite = await issue(game.id);
    await fetch(pilot.url + '/' + when);
    await claim(first, invite.link, 500);
    if (when === 'after') {
      const alarm = await (await fetch(pilot.url + '/alarm/' + game.id)).json();
      assert.ok(alarm.retryAt > Date.now());
      assert.equal(alarm.accepted, 0);
      const stopped = await (await fetch(pilot.url + '/alarm/' + game.id + '?attempts=6')).json();
      assert.equal(stopped.retryAt, null);
    }
    await pilot.restart();
    assert.equal((await home(first)).pending[0].frozen, true);
    await send(host, 'revoke', game, 409);
    await send(first, 'finish-open', game);
    await claim(first, invite.link);
    assert.equal((await home(first)).games.filter(g => g.id === game.id).length, 1);
  }
  const another = await newGame({});
  const invite = await issue(another.id);
  await claim(first, invite.link);
  await send(first, 'leave-open', another);
  assert.equal((await home(host)).pending[0].open, 2);
  await send(host, 'cancel-open', another);
  await claim(second, invite.link, 404);
  assert.deepEqual((await home(host)).pending, []);
});

test('a link takes a player with a reserved seat to the game without using an open seat', async t => {
  const {send, tokens, home, claim} = await setup(t);
  const [host, reserved, late, first, stranger] = tokens;
  const {id} = await send(host, 'open', {
    friends: ['lea', 'kai'], title: 'Mars 7W4KQ', automatic: true, draft: true, open: 1, requestId: randomUUID(),
  });
  const {link} = await send(host, 'link', {id});
  assert.equal((await claim(reserved, link)).id, id);
  assert.equal((await claim(reserved, link)).id, id);
  const waiting = await home(reserved);
  assert.equal(waiting.pending[0].id, id);
  assert.equal(waiting.pending[0].host, false);
  assert.doesNotMatch(JSON.stringify(waiting), /kai|7W4KQ/);
  assert.equal((await home(host)).pending[0].open, 1);
  assert.deepEqual((await home(late)).pending, []);

  await send(reserved, 'leave-open', {id});
  assert.deepEqual((await home(reserved)).pending, []);
  await send(host, 'leave-open', {id}, 404);
  await claim(reserved, link);

  await claim(first, link);
  const joined = async token => (await home(token)).games[0].names.map(p => p.joined);
  assert.deepEqual(await joined(host), [1, 1, 0, 1]);
  await send(reserved, 'view', {id});

  await claim(stranger, link, 404);
  assert.equal((await claim(late, link)).id, id);
  assert.deepEqual(await joined(late), [1, 1, 0, 1]);
  await send(late, 'join', {id});
  assert.deepEqual(await joined(host), [1, 1, 1, 1]);
});
