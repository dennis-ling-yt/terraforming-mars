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

test('Stack Ranking persists independent private locks, resumes, and settles with computers', async t => {
  const {api, stack} = await group(t, ['west', 'east'], 'worker.mjs');
  assert.equal((await api(0,'home')).supportsStackRanking,true);
  const body={title:'Rank', friends:['east'], computers:['hard','easy','normal'], draft:'stack', requestId:randomUUID()};
  const {id}=await api(0,'create',body);
  const seatRequest = {id, supportsStackRanking: true};
  assert.match((await api(1,'join',{id},409)).message, /Update Terraformars/);
  assert.equal((await api(1,'home')).games.find(game => game.id === id).joined, false);
  await api(0,'view',{id},409);
  await api(1,'join',seatRequest);
  await api(0,'create',{...body, draft:true},409);
  let locks=0;
  for (let i=0;i<550;i++) {
    const views=await Promise.all([0,1].map(s=>api(s,'view',seatRequest)));
    assert.ok(views.every(v=>v.computerStatus!=='paused'));
    if(views[0].game.phase==='end'){
      assert.ok(locks>=6);
      return;
    }
    const s=views.findIndex(v=>v.waitingFor&&!v.waitingFor.optional);
    if(s<0){assert.equal(views[0].computerStatus,'playing');await delay(50);continue}
    const v=views[s], p=v.waitingFor, action=engine.choices(v,'normal')[0];
    const move={id, requestId:v.requestId, action};
    if (p.type!=='rankPack'){await api(s,'move',move);continue}
    assert.equal(v.game.phase,'drafting');
    assert.equal(action.cards.length,p.cards.length);
    assert.ok(!JSON.stringify(v).includes('"orders"'));
    if(!locks){
      assert.equal(s,0);assert.equal(p.index,0);
      assert.ok(views[1].waitingFor.cards.every(c=>!action.cards.includes(c.name)));
      await api(s,'move',{...move,action:{...action,cards:action.cards.slice(1)}},400);
      await api(s,'move',{...move,action:{type:'card',cards:[action.cards[0]]}},400);
      await api(s,'move',{...move,action:{...action,index:2}},409);
    }
    const next=await api(s,'move',move);
    if(locks===0){
      await stack.restart();
      assert.deepEqual((await api(0,'view',seatRequest)).waitingFor,next.waitingFor);
      assert.equal((await api(1,'view',seatRequest)).requestId,views[1].requestId);
      await api(s,'move',move,409);
    }
    if(p.index+1<p.total){
      assert.equal(next.waitingFor.index,p.index+1);
      assert.notEqual(next.requestId,v.requestId);
    }else if(s===0){
      assert.ok(!next.waitingFor && !next.requestId);
      assert.equal((await api(0,'home')).games[0].turn,false);
      assert.equal((await api(1,'home')).games[0].turn,true);
    }else{
      assert.equal(next.game.phase,'research');
      assert.equal(next.waitingFor.cards.length,p.cards.length);
    }
    locks++;
  }
  assert.fail('did not finish ranked game');
});

test('a duel can finish both rankings before a rival joins the draft and preserves the original pass recipient', () => {
  let state = engine.create(['West','East'],'stack');
  const seats = [0,1];
  for (let i=0;i<200 && !state.ballot;i++) {
    const views = engine.computerViews(state,seats);
    const seat = views.findIndex(v => v.waitingFor && !v.waitingFor.optional);
    assert.ok(seat>=0);
    state = engine.play(state,seat,engine.choices(views[seat],'hard',3)[0]);
  }
  assert.ok(state.ballot);
  const original = engine.inspect(state,true).views;
  const first = original.map(v=>v.waitingFor.cards.map(c=>c.name));
  const cold = () => JSON.parse(JSON.stringify(state));
  for (const i of seats) {
    for (let index=0;index<2;index++) {
      const [privateView] = engine.computerViews(cold(),[i]);
      const p = privateView.waitingFor;
      assert.equal(p.type,'rankPack');
      assert.equal(p.total,2);
      assert.equal(p.index,index);
      assert.equal(p.title.data[0].value, original[1-i].color);
      const cards = p.cards.map(c=>c.name);
      assert.deepEqual(cards, first[(i+index)%2]);
      state = engine.play(cold(),i,{type:'rankPack',index,generation:p.generation,cards});
    }
    if(i===0){
      const bad=cold();
      bad.ballot.orders[0][0].pop();
      assert.throws(()=>engine.inspect(bad,true),{status:503});
      const [waiting,second]=engine.inspect(cold(),true).views;
      assert.equal(waiting.waitingFor,undefined);
      assert.equal(second.requestId,original[1].requestId);
      assert.deepEqual(second.waitingFor,original[1].waitingFor);
    }
  }
  assert.equal(state.ballot,undefined);
  const offers=engine.inspect(cold(),true).views;
  for(const i of seats){
    assert.equal(offers[i].game.phase,'research');
    assert.deepEqual(offers[i].waitingFor.cards.map(c=>c.name).sort(),[first[i][0],first[1-i][1],first[i][2],first[1-i][3]].sort());
  }
});
