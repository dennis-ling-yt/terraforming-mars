// This Mac-only rehearsal uses loopback and simulated
// delivery even if the Mac has a valid Apple signing configuration.
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {test} from 'node:test';
import {partner} from './device-alerts.mjs';

async function opening(t) {
  const {port, command, close} = await partner();
  t.after(close);
  let session;
  async function phone(path, data = {}, expected = 200) {
    const response = await fetch('http://127.0.0.1:' + port + path, {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(20000),
      headers: {'Content-Type': 'application/json', ...(session && {Authorization: 'Bearer ' + session})},
      body: JSON.stringify(data),
    });
    assert.equal(response.status, expected, 'Unexpected status for ' + path);
    return response.json();
  }
  const player = {name: 'luna', password: randomUUID()};
  const device = {environment: 'development', bundleId: 'com.dennisling.marstable.qa',
    token: randomUUID().replaceAll('-', '')};
  await phone('/qa/control', {fire: true}, 403);
  await phone('/signup', {name: 'sol'}, 403);
  session = (await phone('/signup', {...player, invite: 'test'})).token;
  const home = await phone('/home');
  assert.equal(home.enabled, false);
  assert.equal(home.games.length, 1);
  const [{id, title}] = home.games;
  assert.equal(title, 'Orbital exchange');
  await phone('/device', {device: {...device, environment: 'production'}}, 403);
  await phone('/device', {device: {...device, bundleId: 'com.dennisling.marstable'}}, 403);
  await phone('/preferences', {reminder: 12, sleep: true, zone: 'UTC'});
  await phone('/device', {device});
  await phone('/join', {id});
  const view = await phone('/view', {id});
  const card = (...cards) => ({type: 'card', cards});
  await phone('/move', {id, requestId: view.requestId, action: {type: 'initialCards', responses: [
    card('CrediCor'), card('Biofuels', 'Terraforming Deal'), card('Hired Raiders', 'Release of Inert Gases'),
  ]}});
  assert.equal((await command('status')).revision, 2);
  assert.equal((await command('expire')).enabled, false);
  await phone('/home', {}, 401);
  session = (await phone('/login', player)).token;
  assert.equal((await phone('/home')).enabled, false);
  return {phone, command, id, device, signIn: async (profile) => {
    session = (await phone('/signup', {...profile, invite: 'test'})).token;
  }};
}

test('recovered phone receives one turn and one reminder, respecting quiet hours and mute', async t => {
  const {command, phone, device, id} = await opening(t);
  // Stand in for the phone returning its APNs registration after sign-in.
  await phone('/device', {device});
  assert.equal((await command('status')).enabled, true);
  await command('night');
  const waiting = await command('handoff');
  assert.equal(waiting.pending, true);
  assert.equal(waiting.ready, null);
  await assert.rejects(command('turn'), /No eligible/);
  await phone('/mute', {id, muted: true});
  const muted = await command('day');
  assert.equal(muted.ready, null);
  assert.equal(muted.due, null);
  await assert.rejects(command('turn'), /No eligible/);
  await phone('/mute', {id, muted: false});
  assert.equal((await command('status')).ready, 'turn');
  const delivered = await command('turn');
  assert.equal(delivered.ready, null);
  assert.ok(delivered.due);
  await assert.rejects(command('turn'), /not due/);
  await assert.rejects(command('reminder'), /not due/);
  await command('advance');
  assert.equal((await command('day')).ready, 'reminder');
  assert.equal((await command('reminder')).due, null);
  await assert.rejects(command('reminder'), /not due/);
  const resumed = await phone('/view', {id});
  assert.equal(resumed.waitingFor.type, 'card');
  assert.ok(resumed.waitingFor.cards.some(c => c.name === 'Biofuels'));
});

test('a turn arriving during reconnection survives a repeated registration without resetting the reminder', async t => {
  const {command, phone, device} = await opening(t);
  // The original session expired. Play through the handoff while the
  // returning phone still cannot register with the notification service.
  await command('day');
  const queued = await command('handoff');
  assert.equal(queued.pending, true);
  assert.equal(queued.enabled, false);
  const pending = await command('checkExpiredAlarm');
  assert.equal(pending.pending, true);
  assert.equal(pending.enabled, false);
  assert.equal(pending.ready, null);
  assert.equal(pending.due, null);
  await assert.rejects(command('turn'), /No eligible/);

  await phone('/device', {device});
  assert.equal((await command('status')).ready, 'turn');
  const accepted = await command('turn');
  assert.ok(accepted.due);
  // Repeat a registration whose reply the client never acted on, then
  // refresh it on foreground. Check the schedule before the send gate.
  await phone('/device', {device});
  await phone('/device', {device, refresh: true});
  const refreshed = await command('status');
  assert.equal(refreshed.ready, null);
  assert.equal(refreshed.due, accepted.due);
  assert.equal(refreshed.revision, pending.revision);
  await command('advance');
  assert.equal((await command('day')).ready, 'reminder');
  assert.equal((await command('reminder')).due, null);
});

test('an opt-out, device refresh or account switch cannot redirect the pending turn', async t => {
  const {command, phone, device, signIn} = await opening(t);
  await phone('/device', {device});
  await phone('/device', {device: null});
  await phone('/device', {device, refresh: true});
  assert.equal((await command('status')).enabled, false);
  await phone('/logout');
  await signIn({name: 'terra', password: randomUUID()});
  const other = await phone('/home');
  assert.equal(other.enabled, false);
  assert.equal(other.games.length, 0);
  await phone('/device', {device});
  const state = await command('handoff');
  assert.equal(state.otherEnabled, true);
  assert.equal(state.enabled, false);
  assert.equal(state.ready, null);
  await assert.rejects(command('turn'), /No eligible/);
});
