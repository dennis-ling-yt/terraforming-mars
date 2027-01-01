import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash, randomBytes, randomUUID} from 'node:crypto';
import {startPilot} from './stack.mjs';
import {reconcile} from '../alerts.mjs';

test('beta gates signup atomically, persists accounts and revokes sessions', async t => {
  const invite = randomBytes(16).toString('hex');
  const service = await startPilot({inviteHash: createHash('sha256').update(invite).digest('hex')});
  t.after(service.close);
  async function send(path, body, token = '', extra = {}) {
    return fetch(service.url + '/' + path, {method:'POST', headers:{
      'Content-Type':'application/json', Authorization:'Bearer ' + token, ...extra,
    }, body:JSON.stringify(body)});
  }
  const user = {name:'River', password:randomUUID()};
  assert.equal((await send('signup',user)).status,403);
  assert.equal((await send('signup',{...user, invite: randomUUID()})).status,403);
  const attempts = await Promise.all(['River','Brook'].map(name =>
    send('signup',{...user, name, invite:invite.toUpperCase().match(/.{4}/g).join('-')})));
  assert.deepEqual(attempts.map(r=>r.status).sort(),[200,403]);
  user.name = attempts[0].ok ? 'River' : 'Brook';
  const {token} = await attempts.find(r=>r.ok).json();
  await service.restart();
  assert.equal((await send('signup',{...user, invite})).status,403);
  assert.equal((await send('home',{},token,{origin:'https://example.com'})).status,403);
  const local = await send('home',{},token,{origin:'http://127.0.0.1:8090'});
  assert.equal(local.headers.get('access-control-expose-headers'),'Date');
  const home = await (await send('home',{},token)).json();
  assert.equal(home.beta,true);
  assert.equal(home.pilot,false);
  assert.equal(home.pushAvailable,false);
  assert.equal(home.enabled,false);
  assert.equal((await send('device',{device:{}}, token)).status,400);
  assert.equal((await send('simulation',{enabled:true,zone:'UTC'},token)).status,404);
  assert.equal((await send('logout',{},token)).status,200);
  assert.equal((await send('home',{},token)).status,401);
  assert.equal((await send('login',{...user, password:randomUUID()})).status,401);
  assert.equal((await send('login', user)).status,200);
  let status;
  for (let i=0;i<21;i++) status = (await send('signup',user)).status;
  assert.equal(status,429);
});

test('live alerts wait for acceptance, respect retry windows and drop superseded jobs', () => {
  const seat = {name:'river', enabled:true, joined:true, muted:false, requestId:'a', version:1, reminder:12, sleep:false};
  const next = (prev, now, overrides) => reconcile(prev,[{...seat,...overrides}],now,true);
  const initial = next([],1000);
  assert.equal(initial.jobs[0].notifiedAt,null);
  assert.equal(initial.sent[0].kind,'turn');
  initial.jobs[0].retryAt = 5000;
  assert.equal(next(initial.jobs,2000).due,5000);
  assert.equal(next(initial.jobs,2000,{muted:true}).due,null);
  assert.equal(next(initial.jobs,2000,{requestId:'b'}).due,2000);
  initial.jobs[0].notifiedAt = 5000;
  assert.equal(next(initial.jobs,5100).due,5000 + 12 * 3600000);
  assert.equal(next(initial.jobs,5000 + 12 * 3600000).sent[0].kind,'reminder');
  assert.equal(next(initial.jobs,5000 + 12 * 3600000,{requestId:null}).jobs.length,0);
});

test('a shared word admits several friends, survives restart and never grants access to a taken account', async t => {
  const service = await startPilot({inviteHash: createHash('sha256').update('north').digest('hex')});
  t.after(service.close);
  const submit = (body, path = 'signup') => fetch(service.url + '/' + path, {
    method: 'POST', headers: {'Content-Type':'application/json'}, body: JSON.stringify(body),
  });
  const password = randomUUID();
  for (const invite of ['south', 'no-rth', 'nor th', null, {kind: 'word'}]) {
    const response = await submit({name:'river', password, invite, kind:'word'});
    assert.equal(response.status, 403);
  }
  const pair = await Promise.all(['river', 'forest'].map((name,i) =>
    submit({name, password, invite: i ? 'NoRTH' : ' north '})));
  assert.deepEqual(pair.map(r=>r.status), [200,200]);
  await service.restart();
  assert.equal((await submit({name:'summit', password, invite:'north'})).status, 200);
  const duplicate = {name:'RIVER', password:randomUUID(), invite:'NORTH'};
  assert.equal((await submit(duplicate)).status, 409);
  assert.equal((await submit(duplicate, 'login')).status, 401);
  assert.equal((await submit({name:'river',password}, 'login')).status, 200);
});
