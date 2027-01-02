import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {startPilot} from './stack.mjs';

function requests(url) {
  return async (token, route, body = {}, status = 200) => {
    const response = await fetch(url + '/' + route, {
      method: 'POST',
      headers: {'Content-Type': 'application/json', Authorization: 'Bearer ' + token},
      body: JSON.stringify(body),
    });
    const data = await response.json();
    assert.equal(response.status, status, route + ' returned HTTP ' + response.status + ' ' + (data.message ?? ''));
    return data;
  };
}

test('only the host can close an active game, stopping further moves and joins', async t => {
  const stack = await startPilot();
  t.after(stack.close);
  const send = requests(stack.url);

  const host = (await send('', 'signup', {name: 'sol', password: randomUUID()})).token;
  const guest = (await send('', 'signup', {name: 'luna', password: randomUUID()})).token;
  const outsider = (await send('', 'signup', {name: 'kai', password: randomUUID()})).token;

  const initialHome = await send(host, 'home');
  assert.equal(initialHome.supportsClose, true);

  const {id} = await send(host, 'create', {title: 'Test close', friends: ['luna'], draft: false});
  await send(guest, 'join', {id});

  const beforeView = await send(host, 'view', {id});
  assert.ok(beforeView.waitingFor);
  assert.ok(beforeView.requestId);

  // Outsider gets 404, non-host member gets 403.
  await send(outsider, 'close', {id}, 404);
  await send(guest, 'close', {id}, 403);

  // Host closes the game; retrying is idempotent.
  await send(host, 'close', {id});
  await send(host, 'close', {id});

  // Both lobbies see the game as closed with no turn pending.
  for (const token of [host, guest]) {
    const lobby = await send(token, 'home');
    const row = lobby.games.find(g => g.id === id);
    assert.equal(row.closed, true);
    assert.equal(row.turn, false);
    assert.equal(row.waiting, undefined);
  }

  // View is read-only (no waitingFor or requestId) and moves are rejected with 409.
  const afterView = await send(host, 'view', {id});
  assert.equal(afterView.closed, true);
  assert.equal(afterView.waitingFor, undefined);
  assert.equal(afterView.requestId, undefined);
  assert.notEqual(afterView.marker, beforeView.marker);

  await send(host, 'move', {id, requestId: beforeView.requestId, action: {type: 'option'}}, 409);

  // Closing a game before an invitee accepts blocks /join with 409.
  const {id: unjoinedId} = await send(host, 'create', {title: 'Unjoined close', friends: ['luna'], draft: false});
  await send(host, 'close', {id: unjoinedId});
  await send(guest, 'join', {id: unjoinedId}, 409);
  const guestLobby = await send(guest, 'home');
  const unjoinedRow = guestLobby.games.find(g => g.id === unjoinedId);
  assert.equal(unjoinedRow.closed, true);
  assert.equal(unjoinedRow.joined, false);
});
