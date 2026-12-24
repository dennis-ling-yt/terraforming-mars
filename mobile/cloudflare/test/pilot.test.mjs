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
    assert.equal(response.headers.get('cache-control'), 'no-store');
    return data;
  };
}

function opening(id, view) {
  assert.equal(view.waitingFor.type, 'initialCards');
  assert.deepEqual(view.waitingFor.options.map(o => o.cards.length), [2,4,10]);
  assert.ok(!view.id && !view.game.spectatorId && view.players.every(p => !p.id));
  return {
    id, requestId: view.requestId,
    action: {type: 'initialCards', responses: view.waitingFor.options.map(o => ({
      type: 'card', cards: o.cards.slice(0, o.min).map(c => c.name),
    }))},
  };
}

test('pilot keeps two seats, private invitations, pending inputs and simulated alerts across restarts', async t => {
  const stack = await startPilot();
  t.after(stack.close);
  const send = requests(stack.url);
  const a = {name: 'Alex', password: randomUUID()};
  const alex = (await send('', 'signup', a)).token;
  await send('', 'signup', a, 409);
  await send('', 'login', {...a, password: randomUUID()}, 401);
  const blair = (await send('', 'signup', {name: 'blair', password: randomUUID()})).token;
  const chris = (await send('', 'signup', {name: 'chris', password: randomUUID()})).token;
  await send('', 'home', {}, 401);
  const home = await send(alex, 'home');
  assert.equal(home.pilot, true);
  assert.equal(home.enabled, false);
  assert.equal(home.pushAvailable, false);
  assert.deepEqual(home.games, []);
  for (const token of [alex, blair]) {
    await send(token, 'preferences', {reminder:12, sleep:false, zone:'UTC'});
    await send(token, 'simulation', {enabled:true, zone:'UTC'});
  }
  const {id} = await send(alex, 'create', {title:'Weekend', friends:['Blair'], draft:true});
  await send(chris, 'join', {id}, 404);
  await send(chris, 'view', {id}, 404);
  await send(blair, 'view', {id}, 403);
  const invite = await send(blair, 'home');
  assert.equal(invite.games[0].joined, false);
  assert.equal(invite.simulatedAlerts.length, 0);
  assert.deepEqual((await send(alex, 'view', {id})).invitedNames, ['blair']);
  await send(blair, 'join', {id});
  // Let the starting player finish setup first so the other player's
  // submission must send them a fresh turn alert, whichever account starts.
  const hostView = await send(alex, 'view', {id});
  const [starter, other] = hostView.players[0].name === 'alex' ? [alex, blair] : [blair, alex];
  const first = opening(id, await send(starter, 'view', {id}));
  const second = opening(id, await send(other, 'view', {id}));
  assert.notEqual(first.requestId, second.requestId);
  await send(other, 'move', first, 409);
  const initial = await send(other, 'home');
  assert.deepEqual(initial.simulatedAlerts.map(a => a.kind), ['turn']);
  await send(starter, 'move', {...first, action:{type:'space'}}, 400);
  const accepted = await send(starter, 'move', first);
  assert.equal(accepted.preludeCardsInHand.length, 2);
  assert.deepEqual(accepted.invitedNames, []);
  await stack.restart();
  await send(starter, 'move', first, 409);
  assert.deepEqual((await send(starter,'view',{id})).preludeCardsInHand, accepted.preludeCardsInHand);
  assert.deepEqual((await send(other,'home')).simulatedAlerts, initial.simulatedAlerts);
  assert.equal((await send(other,'view',{id})).requestId, second.requestId);
  await send(other,'move',second);
  await stack.restart();
  const current = await send(starter,'view',{id});
  assert.equal(current.thisPlayer.name, hostView.players[0].name);
  assert.equal(current.game.phase,'preludes');
  assert.ok(current.waitingFor);
  const after = await send(starter,'home');
  assert.deepEqual(after.simulatedAlerts.map(a=>a.kind), ['turn','turn']);
  assert.equal(after.games[0].turn, true);
  assert.equal((await send(other,'home')).games[0].turn, false);
  const hostAlerts = (await send(alex, 'home')).simulatedAlerts;
  await send(alex,'mute',{id, muted:true});
  await send(alex,'simulation',{enabled:false,zone:'UTC'});
  const log = await send(alex,'activity',{id,generation:1});
  assert.ok(log.length > 0 && log.every(e=>typeof e.text==='string'));
  await send(alex,'logout');
  await send(alex,'home',{},401);
  const again = (await send('', 'login', a)).token;
  const resumed = await send(again,'home');
  assert.equal(resumed.enabled,false);
  assert.equal(resumed.games[0].muted,true);
  assert.equal(resumed.reminder,12);
  assert.equal(resumed.games[0].id,id);
  assert.deepEqual(resumed.simulatedAlerts,hostAlerts);
});

test('concurrent independent decisions both commit, and only one duplicate commits', async t => {
  const stack = await startPilot();
  t.after(stack.close);
  const send = requests(stack.url);
  const tokens = await Promise.all(['east','west','north'].map(async name =>
    (await send('', 'signup', {name, password:randomUUID()})).token));
  const {id} = await send(tokens[0], 'create', {title:'Parallel', friends:['west','north']});
  await Promise.all(tokens.slice(1).map(token => send(token,'join',{id})));
  const moves = await Promise.all(tokens.map(async token => opening(id,await send(token,'view',{id}))));
  const results = await Promise.all(tokens.slice(0,2).map((token,i) => send(token,'move',moves[i])));
  assert.ok(results.every(v => v.preludeCardsInHand.length === 2));
  const race = await Promise.all([1,2].map(async () => {
    const r = await fetch(stack.url+'/move', {
      method:'POST', headers:{'Content-Type':'application/json',Authorization:'Bearer '+tokens[2]},
      body:JSON.stringify(moves[2]),
    });
    await r.json();
    return r.status;
  }));
  assert.deepEqual(race.sort(),[200,409]);
  await stack.restart();
  const restored = await Promise.all(tokens.map(token => send(token,'view',{id})));
  assert.ok(restored.every(v => v.game.phase === 'preludes' && v.preludeCardsInHand.length === 2));
});

test('only one-human games stay silent across moves, account preference changes and restarts', async t => {
  const stack = await startPilot();
  t.after(stack.close);
  const send = requests(stack.url);
  const createUser = async name => (await send('', 'signup', {name, password:randomUUID()})).token;
  const host = await createUser('sol');
  const friend = await createUser('luna');
  const alerts = async token => {
    await send(token, 'preferences', {reminder:12, sleep:false, zone:'UTC'});
    await send(token, 'simulation', {enabled:true, zone:'UTC'});
  };
  await alerts(host);
  await alerts(friend);
  const single = [];
  for (let n = 1; n <= 4; n++) {
    const {id} = await send(host, 'create', {title:'Practice ' + n, friends:[], computers:Array(n).fill('normal')});
    single.push(id);
    const view = await send(host, 'view', {id});
    await send(host, 'move', opening(id, view));
    await send(host, 'mute', {id, muted:false});
  }
  await alerts(host);
  await stack.restart();
  const solo = await send(host, 'home');
  assert.equal(solo.enabled, true);
  assert.equal(solo.reminder, 12);
  assert.equal(solo.games.length, 4);
  assert.ok(solo.games.every(g => g.solo && g.muted));
  assert.deepEqual(solo.simulatedAlerts, []);
  for (const computers of [[], ['hard']]) {
    const {id} = await send(host, 'create', {title:'Friends', friends:['luna'], computers});
    const home = await send(host, 'home');
    const table = home.games.find(g => g.id === id);
    assert.ok(!table.solo && !table.muted);
    assert.ok(home.simulatedAlerts.some(a => a.table === id));
    assert.ok(!home.simulatedAlerts.some(a => single.includes(a.table)));
    await send(friend, 'join', {id});
    assert.ok((await send(friend, 'home')).simulatedAlerts.some(a => a.table === id));
  }
});
