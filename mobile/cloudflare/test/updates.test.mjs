import assert from 'node:assert/strict';
import {createHash, randomUUID} from 'node:crypto';
import test from 'node:test';
import {download, releases} from '../updates.mjs';
import {startPilot} from './stack.mjs';

test('only live group sessions can read iOS releases with a separate expiring grant', async t => {
  const service = await startPilot({entry: 'test/updates-worker.mjs', inviteHash: createHash('sha256').update('north').digest('hex')});
  t.after(service.close);
  const send = (path, token = '', body = {}, extra = {}) => fetch(service.url + path, {
    method: 'POST', headers: {'Content-Type': 'application/json', Authorization: 'Bearer ' + token, ...extra},
    body: JSON.stringify(body),
  });
  const account = async name => (await (await send('/signup', '', {name, invite: 'north', password: randomUUID()})).json()).token;
  const token = await account('River');
  const other = await account('Brook');
  const ticket = async () => (await (await send('/ios/grant', token)).json()).grant;
  assert.equal((await send('/ios/grant')).status, 401);
  assert.equal((await send('/ios/grant', other)).status, 403);
  assert.equal((await send('/ios/grant', token, {}, {'x-test-revoke': '1'})).status, 403);
  assert.equal((await send('/ios/grant', token, {}, {'x-test-disabled': '1'})).status, 403);
  const grant = await ticket();
  assert.match(grant, /^[a-f0-9]{64}$/);
  assert.notEqual(grant, token);
  assert.equal((await send('/home', grant)).status, 401);
  const read = (file, key = grant, extra = {}) => fetch(service.url + '/ios/' + file, {headers: {
    ...(file === 'manifest' ? {'expo-extra-params': 'grant="' + key + '"'} : {'x-mars-grant': key}),
    'expo-platform': 'ios', 'expo-protocol-version': '1',
    'expo-runtime-version': 'terraformars-ios-7', ...extra,
  }});
  const asset = 'a'.repeat(64);
  for (const file of ['manifest', asset]) {
    for (const key of ['', token, 'c'.repeat(64)]) assert.equal((await read(file, key)).status, 403);
    assert.equal((await read(file, grant, {'expo-platform': 'android'})).status, 404);
    assert.equal((await read(file, grant, {'expo-runtime-version': '../secret'})).status, 404);
  }
  assert.equal((await read(asset, grant, {'x-test-revoke': '1'})).status, 403);
  assert.equal((await read(asset, grant, {'x-test-disabled': '1'})).status, 404);
  assert.equal((await read('manifest', grant, {'expo-runtime-version': 'terraformars-ios-9'})).status, 503);
  const response = await read('manifest');
  assert.equal(response.headers.get('cache-control'), 'private, no-store');
  assert.equal(response.headers.get('expo-protocol-version'), '1');
  assert.match(response.headers.get('content-type'), /^multipart\/mixed/);
  const body = await response.text();
  assert.match(body, /expo-signature: sig="signed"/i);
  const [manifest, extensions] = body.split('\r\n--').slice(0, 2).map(part => JSON.parse(part.split('\r\n\r\n')[1]));
  assert.equal(manifest.runtimeVersion, 'terraformars-ios-7');
  assert.equal(extensions.assetRequestHeaders[manifest.launchAsset.key]['x-mars-grant'], grant);
  assert.ok(!JSON.stringify(manifest).includes(grant));
  assert.equal((await read('manifest', grant, {'expo-current-update-id': manifest.id})).status, 204);
  assert.equal((await read('manifest', grant, {'expo-current-update-id': randomUUID()})).status, 200);
  assert.equal(await (await read(asset)).text(), 'asset');
  assert.equal((await read('manifest', grant, {'expo-runtime-version': 'terraformars-ios-8'})).status, 204);
  assert.equal((await read('d'.repeat(64))).status, 404);
  assert.equal((await read('b'.repeat(64))).status, 503);
  assert.equal((await send('/home', token)).status, 200);
  await send('/expire');
  assert.equal((await read(asset)).status, 403);
  const renewal = await ticket();
  assert.equal((await read(asset, renewal)).status, 200);
  await send('/logout', token);
  assert.equal((await read(asset, renewal)).status, 403);
});

test('no grants go to unexpected destinations and delayed files are retryable', async () => {
  let ready = false;
  const file = 'a'.repeat(64);
  const asset = {hash: 'c'.repeat(43), key: file, url: 'https://unexpected.invalid/ios/' + file};
  const headers = {'expo-extra-params': 'grant="' + 'b'.repeat(64) + '"', 'x-mars-grant': 'b'.repeat(64),
    'expo-platform': 'ios', 'expo-protocol-version': '1', 'expo-runtime-version': 'terraformars-ios-7'};
  const env = {
    DIRECTORY: {getByName: () => ({canDownload: () => true})},
    MARS_UPDATES: {get(key, type) {
      if (type === 'json') return {signature: 'signed', manifest: JSON.stringify({runtimeVersion: 'terraformars-ios-7', launchAsset: asset, assets: []})};
      return ready ? 'content' : null;
    }},
  };
  const get = name => download(new Request('https://local.invalid/ios/' + name, {headers}), env);
  assert.equal((await get('manifest')).status, 503);
  assert.equal((await get(file)).status, 404);
  ready = true;
  assert.equal(await (await get(file)).text(), 'content');
});

test('workerd accepts a zero-byte publish request and rejects even one byte of data', async t => {
  const service = await startPilot({entry:'test/updates-worker.mjs', inviteHash:createHash('sha256').update('north').digest('hex')});
  t.after(service.close);
  const post = options => fetch(service.url + '/ios/publish', {method:'POST', ...options});
  const headers = {Authorization:'Bearer local.test.fixture'};
  assert.equal((await post({})).status, 401);
  assert.equal((await post({headers, body:'x'})).status, 404);
  const response = await post({headers});
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {revision:1});
});

test('Friends accepts a second signed-in player, limits downloads to Build 7 and respects revocation', async t => {
  const service = await startPilot({entry:'test/updates-worker.mjs', inviteHash:createHash('sha256').update('north').digest('hex')});
  t.after(service.close);
  const headers = {'Content-Type':'application/json','x-test-friends':'yes'};
  const post = (path,body,token='') => fetch(service.url+path,{method:'POST',body:JSON.stringify(body),
    headers:{...headers,Authorization:'Bearer '+token}});
  assert.equal((await post('/ios/grant',{})).status,401);
  const {token}=await (await post('/signup',{name:'Brook',invite:'north',password:randomUUID()})).json();
  const {grant}=await (await post('/ios/grant',{},token)).json();
  const read = (build, friends=true)=>fetch(service.url+'/ios/manifest',{headers:{
    ...(friends?headers:{}),'expo-extra-params':'grant="'+grant+'"','expo-runtime-version':'terraformars-ios-'+build,
    'expo-platform':'ios','expo-protocol-version':'1',
  }});
  assert.equal((await read(7)).status,200);
  assert.equal((await read(8)).status,404);
  assert.equal((await read(9)).status,404);
  assert.equal((await read(10)).status,404);
  assert.equal((await read(11)).status,404);
  assert.equal((await read(7,false)).status,403);
  await post('/logout',{},token);
  assert.equal((await read(7)).status,403);
  const url=service.url+'/ios/releases';
  assert.equal((await fetch(url,{method:'POST'})).status,401);
  const proof={Authorization:'Bearer local.test.fixture',cookie:'discard',
    'X-Release':['a'.repeat(40),'b'.repeat(40),'promote',0,'c'.repeat(64)].join(':')};
  assert.equal((await fetch(url,{method:'POST',headers:{...proof,origin:'https://example.org'}})).status,404);
  const receipt=await fetch(url,{method:'POST',headers:proof,body:'fixture'});
  assert.deepEqual(await receipt.json(),{revision:1,packageDigest:'fixture'});
});

test('release plans use the requested signer ledger and reject a different runtime', async () => {
  let target;
  const read = (runtime, returned) => releases(new Request('https://local.invalid/ios/releases', {
    headers:runtime === undefined ? {} : {'X-Terraformars-Runtime':runtime},
  }), {
    MARS_UPDATES:{}, MARS_UPDATE_USERS:'*',
    OTA_SIGNER:{fetch:url => {
      target = url;
      return Response.json({runtime:returned ?? url.split('/').at(-1)});
    }},
  });
  const response = await read(undefined,'terraformars-ios-7');
  assert.equal(target,'https://signer.internal/releases');
  assert.equal((await response.json()).runtime,'terraformars-ios-7');
  for (const build of [8,9,10,11]) {
    const runtime='terraformars-ios-'+build;
    assert.equal((await (await read(runtime)).json()).runtime,runtime);
  }
  assert.equal((await read('terraformars-ios-10','terraformars-ios-11')).status,503);
  assert.equal((await read('terraformars-ios-12')).status,404);
});

test('signed Friends manifests and identically named assets stay scoped to each build', async () => {
  const builds = [7,8,9,10,11];
  const origin = 'https://local.invalid/ios/';
  const grant = 'a'.repeat(64);
  const hash = 'b'.repeat(64);
  let current;
  const env = {
    MARS_UPDATE_USERS:'*',
    DIRECTORY:{getByName:()=>({canDownload: value => value === grant})},
    MARS_UPDATES:{get:key => key},
    OTA_SIGNER:{fetch:async url=>{
      const runtimeVersion = current ?? url.split('/').at(-1);
      const asset = {hash:'c'.repeat(43),key:hash,url:origin+hash};
      return Response.json({manifest:JSON.stringify({id:runtimeVersion,runtimeVersion,launchAsset:asset,assets:[]}),
        signature:'signed'});
    }},
  };
  const get = (build, name='manifest', key=grant) => download(new Request(origin+name,{headers:{
    'expo-platform':'ios','expo-protocol-version':'1','expo-runtime-version':'terraformars-ios-'+build,
    'expo-extra-params':'grant="'+key+'"','x-mars-grant':key,
  }}),env);
  for (const build of builds) {
    const manifest=await get(build);
    assert.equal(manifest.status,200);
    assert.ok((await manifest.text()).includes('"runtimeVersion":"terraformars-ios-'+build+'"'));
    assert.equal(await (await get(build,hash)).text(),'terraformars-ios-'+build+'/'+hash);
    assert.equal((await get(build,'manifest','c'.repeat(64))).status,403);
  }
  for (const served of builds) {
    current='terraformars-ios-'+served;
    for (const requested of builds) {
      if (requested !== served) assert.equal((await get(requested)).status,503);
    }
  }
  assert.equal((await get(12)).status,404);
  assert.equal((await get(12,hash)).status,404);
});
