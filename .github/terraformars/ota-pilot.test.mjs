import test from 'node:test';
import assert from 'node:assert/strict';
import {review} from './ota-pilot.mjs';
import {pilot, download} from '../../mobile/cloudflare/updates.mjs';

const main = 'a'.repeat(40);
const health = {service:'mars-table', release:'gh-' + main};
const plan = {revision:0, main, packageDigest:'b'.repeat(64)};
test('each approval targets exactly the next operation, source, live release and package', () => {
  const restore = {...plan, revision:1};
  assert.equal(review('check', main, plan, health).next, 'pilot');
  assert.equal(review('pilot', main, plan, health).audience,
    'terraformars:terraformars-ota:pilot:terraformars-ios-7:0:' + plan.packageDigest);
  assert.equal(review('restore', main, restore, health).next, 'restore');
  for (const [step, payload] of [['restore', plan], ['pilot', restore], ['check', {...plan, revision:2}],
    ['pilot', {...plan, main:'f'.repeat(40)}], ['pilot', {...plan, packageDigest:'bad'}], ['promote', plan]]) {
    assert.throws(() => review(step, main, payload, health));
  }
  assert.throws(() => review('pilot', main, plan, {...health, release:'beta-10'}));
});

test('only a body-free proof reaches the signing route and the gateway filters the receipt', async () => {
  const calls = [];
  const env = {MARS_UPDATES:{}, MARS_UPDATE_USERS:'fixture', OTA_SIGNER:{fetch: async (...args) => {
    calls.push(args);
    return Response.json({...plan, internal:true});
  }}};
  const send = (file, init, target = env) => pilot(new Request('https://example.org/ios/' + file, init), target);
  const post = {method:'POST', headers:{authorization:'Bearer test.example.proof', cookie:'discard'}};
  for (const res of [await send('publish'), await send('publish', {method:'POST'}),
    await send('publish', {...post, body:'anything'}), await send('publish?extra', post),
    await send('publish', {...post, headers:{...post.headers, origin:'https://example.org'}}),
    await send('publish', post, {...env, MARS_LOCAL:'pilot'}), await send('current/terraformars-ios-7')]) {
    assert.ok([401, 404].includes(res.status));
  }
  assert.equal(calls.length, 0);
  assert.deepEqual(await (await send('plan')).json(), plan);
  assert.deepEqual(await (await send('publish', post)).json(), plan);
  assert.deepEqual(calls, [['https://signer.internal/plan'], ['https://signer.internal/pilot',
    {method:'POST', headers:{Authorization:post.headers.authorization}}]]);
});

test('only an authorized device can reach the current manifest and signer failures fail closed', async () => {
  const request = new Request('https://example.org/ios/manifest', {headers:{
    'expo-runtime-version':'terraformars-ios-7', 'expo-protocol-version':'1', 'expo-platform':'ios',
    'expo-extra-params':'grant="' + 'a'.repeat(64) + '"',
  }});
  let allowed = false;
  let calls = 0;
  const env = {MARS_UPDATES:{}, DIRECTORY:{getByName:() => ({canDownload:() => allowed})},
    OTA_SIGNER:{fetch:async url => {
      assert.equal(url, 'https://signer.internal/current/terraformars-ios-7');
      return new Response(null, {status:++calls === 1 ? 204 : 404});
    }}};
  assert.equal((await download(request, env)).status, 403);
  assert.equal(calls, 0);
  allowed = true;
  assert.equal((await download(request, env)).status, 204);
  assert.equal((await download(request, env)).status, 503);
});
