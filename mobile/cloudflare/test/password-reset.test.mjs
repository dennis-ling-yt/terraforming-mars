import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash, randomBytes, randomUUID} from 'node:crypto';
import {startPilot} from './stack.mjs';
import {manage} from '../owner-reset.mjs';

const secret = () => randomBytes(32).toString('hex');
const hash = s => createHash('sha256').update(s).digest('hex');
const day = 24 * 60 * 60 * 1000;

async function fixture(t, options = {}) {
  const host = secret();
  const service = await startPilot({inviteHash:hash('north'), resetHostHash:hash(host), ...options});
  t.after(service.close);
  const send = (path, body = {}, token = '', headers = {}) => fetch(service.url + '/' + path, {
    method:'POST', headers:{'Content-Type':'application/json',Authorization:'Bearer '+token,...headers},
    body:JSON.stringify(body),
  });
  const api = async (path, body, token) => {
    const r = await send(path, body, token);
    assert.equal(r.status,200,path+' returned '+r.status);
    return r.json();
  };
  const player = {name:'river', password:randomUUID()};
  const {token} = await api('signup', {...player,invite:'north'});
  const issue = async () => {
    const code = secret();
    const {expires} = await api('reset/issue',{name:player.name,hash:hash(code)},host);
    return {code,expires};
  };
  return {service, api, send, host, player, token, issue};
}

test('host only, replacement, revocation, previews, input errors and origin checks', async t => {
  const {service, api, send, host, player, token, issue} = await fixture(t);
  const body = {name:player.name, hash:hash(secret())};
  for (const value of ['', 'north', token, secret()]) {
    for (const action of ['issue','revoke']) assert.equal((await send('reset/'+action,body,value)).status,403);
  }
  assert.equal((await send('reset/issue',body,host,{origin:service.url})).status,403);
  assert.equal((await send('reset/issue',{...body,name:'unknown'},host)).status,404);
  const old = await issue();
  const current = await issue();
  assert.equal((await send('reset/details',old)).status,410);
  for (const method of ['HEAD','GET']) {
    const preview = await fetch(service.url+'/reset',{method});
    assert.equal(preview.status,200);
    assert.match(preview.headers.get('cache-control'),/no-store/);
    assert.equal(preview.headers.get('referrer-policy'),'no-referrer');
    assert.match(preview.headers.get('content-security-policy'),/frame-ancestors 'none'/);
    assert.ok(!(await preview.text()).includes(current.code));
  }
  assert.equal((await send('reset/save',{...current,password:randomUUID()},'',{origin:'https://example.org'})).status,403);
  for (const password of ['', 'short', 'a'.repeat(129), null]) {
    assert.equal((await send('reset/save',{...current,password})).status,400);
  }
  assert.equal((await api('reset/details',current)).name,player.name);
  await api('reset/revoke',{name:player.name},host);
  assert.equal((await send('reset/save',{...current,password:randomUUID()})).status,410);
  assert.equal((await send('home',{},token)).status,200);
  assert.equal((await send('login',player)).status,200);
});

test('24 hours from issuance, including through a Worker restart, without sliding renewal', async t => {
  const {service, issue, send, api, token} = await fixture(t,{entry:'test/reset-clock-worker.mjs'});
  const start = Date.now();
  const {code,expires} = await issue();
  assert.ok(expires >= start + day && expires <= Date.now() + day);
  await service.restart();
  assert.equal((await send('age',{milliseconds:day-60000})).status,204);
  assert.equal((await api('reset/details',{code})).expires,expires-day+60000);
  assert.equal((await send('age',{milliseconds:60000})).status,204);
  assert.equal((await send('reset/details',{code})).status,410);
  assert.equal((await send('reset/save',{code,password:randomUUID()})).status,410);
  await api('home',{},token);
});

test('single-use concurrent save preserves the game and other player, revokes all old sessions', async t => {
  const {service, api, send, player, token, issue} = await fixture(t);
  const {token:other} = await api('signup',{name:'lake',password:randomUUID(),invite:'north'});
  const {token:second} = await api('login',player);
  const {id} = await api('create',{title:'Recovery',friends:['lake']},token);
  await api('join',{id},other);
  const before = await api('view',{id},token);
  const {code} = await issue();
  await service.restart();
  const passwords = [randomUUID(),randomUUID()];
  const saves = await Promise.all(passwords.map(password => send('reset/save',{name:'lake',code,password})));
  assert.deepEqual(saves.map(r=>r.status).sort(),[200,410]);
  const password = passwords[saves.findIndex(r=>r.ok)];
  await service.restart();
  assert.equal((await send('reset/save',{code,password:randomUUID()})).status,410);
  for (const prior of [token,second]) assert.equal((await send('home',{},prior)).status,401);
  assert.equal((await send('login',player)).status,401);
  const {token:updated} = await api('login',{name:player.name,password});
  const after = await api('view',{id},updated);
  assert.ok(before.waitingFor && before.requestId);
  assert.equal(after.requestId,before.requestId);
  assert.deepEqual(after.waitingFor,before.waitingFor);
  await api('view',{id},other);
});

test('missing host setup disables issuance, and recovery attempts are rate limited', async t => {
  const off = await fixture(t,{resetHostHash:undefined});
  assert.equal((await off.send('reset/issue',{},off.host)).status,503);
  const {send} = await fixture(t);
  for(let i=0;i<20;i++) assert.equal((await send('reset/details',{code:secret()})).status,410);
  assert.equal((await send('reset/details',{code:secret()})).status,429);
});

test('Mac tool puts the link only on the clipboard and sends only its digest', async t => {
  const {service,api,host} = await fixture(t);
  let copied, sent;
  const transport = {key:()=>host,clipboard:link=>{copied=link;},request:(url,opts)=>{
    const target = new URL(url);
    assert.equal(target.origin,'https://mars-table-beta.dennislingyt.workers.dev');
    assert.equal(opts.redirect,'error');
    sent = JSON.parse(opts.body);
    return fetch(service.url+target.pathname,opts);
  }};
  const summary = await manage('issue','River',transport);
  const url = new URL(copied);
  const code = url.hash.slice(1);
  assert.equal(url.pathname,'/reset');
  assert.equal(url.search,'');
  assert.ok(/^[a-f0-9]{64}$/.test(code) && !summary.includes(code) && !summary.includes(host));
  assert.ok(sent.hash===hash(code) && !JSON.stringify(sent).includes(code));
  assert.equal((await api('reset/details',{code})).name,'river');
  const original = copied;
  await manage('revoke','river',transport);
  assert.ok(copied===original);
});

test('a reset ends pending lobby checks and removes only the reset player’s devices', async t => {
  const {api,token,player,send,issue} = await fixture(t,{entry:'test/reset-clock-worker.mjs'});
  const {token:other} = await api('signup',{name:'lake',password:randomUUID(),invite:'north'});
  for(const current of [token,other]) {
    await api('device',{device:{environment:'development',bundleId:'test.app',token:secret()}},current);
  }
  const {marker} = await api('home',{},token);
  const {code} = await issue();
  assert.equal(await api('count'),2);
  const waiting = send('changes',{marker},token);
  const password = randomUUID();
  await api('reset/save',{code,password});
  assert.equal((await waiting).status,401);
  assert.equal(await api('count'),1);
  assert.equal((await api('home',{},other)).enabled,true);
  const login = await api('login',{name:player.name,password});
  assert.equal((await api('home',{},login.token)).enabled,false);
});
