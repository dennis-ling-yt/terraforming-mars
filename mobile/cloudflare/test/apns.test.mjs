import {test} from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync, verify} from 'node:crypto';
import {configuredAPNs, configuredProviders} from '../apns.mjs';
import {payload} from '../../server/turns.mjs';

// The key pair exists only in this process. Every request uses a fake transport.
const {publicKey, privateKey} = generateKeyPairSync('ec', {namedCurve: 'prime256v1'});
const config = {
  MARS_ENABLE_APNS: 'yes',
  MARS_APNS_ENVIRONMENT: 'development',
  MARS_APNS_BUNDLE_ID: 'test.app',
  MARS_APNS_TEAM_ID: 'A'.repeat(10),
  MARS_APNS_KEY_ID: 'B'.repeat(10),
  MARS_APNS_PRIVATE_KEY: privateKey.export({type: 'pkcs8', format: 'pem'}),
};
const alert = payload('ab', 'test-table', 'turn');

test('every binding including the explicit opt-in is required', () => {
  const transport = {fetch: () => assert.fail('Unexpected request')};
  for (const key of Object.keys(config))
    assert.ok(!configuredAPNs({...config, [key]: undefined}, transport));
  assert.ok(!configuredAPNs({...config, MARS_ENABLE_APNS: 'true'}, transport));
  assert.ok(!configuredAPNs({...config, MARS_APNS_ENVIRONMENT: 'unknown'}, transport));
  assert.ok(!configuredAPNs({...config, MARS_APNS_PRIVATE_KEY: 'invalid'}, transport));
});

test('a valid ES256 bearer is reused and rotated, with an expiring generic alert', async () => {
  let time = Date.UTC(2026, 0, 1);
  const requests = [];
  const provider = configuredAPNs(config, {now: () => time, fetch: async (url, options) => {
    requests.push({url, ...options});
    return new Response(null, {status: 200});
  }});
  const send = async () => (await provider.prepare())(alert, new AbortController().signal);
  assert.deepEqual(await send(), {result: 'accepted'});
  const [{url, method, redirect, headers, body, signal}] = requests;
  assert.equal(url, 'https://api.sandbox.push.apple.com/3/device/ab');
  assert.equal(method, 'POST');
  assert.equal(redirect, 'manual');
  assert.ok(signal instanceof AbortSignal);
  assert.equal(headers['apns-topic'], 'test.app');
  assert.equal(headers['apns-push-type'], 'alert');
  assert.equal(headers['apns-collapse-id'], 'test-table');
  assert.equal(headers['apns-expiration'], String(time / 1000 + 7 * 86400));
  assert.deepEqual(JSON.parse(body), alert.body);
  assert.ok(headers.authorization.startsWith('bearer '));
  const [header, claims, signature] = headers.authorization.slice(7).split('.');
  const decode = value => JSON.parse(Buffer.from(value, 'base64url'));
  assert.deepEqual(decode(header), {alg: 'ES256', kid: config.MARS_APNS_KEY_ID});
  assert.deepEqual(decode(claims), {iss: config.MARS_APNS_TEAM_ID, iat: time / 1000});
  assert.ok(verify('sha256', Buffer.from(header + '.' + claims),
    {key: publicKey, dsaEncoding: 'ieee-p1363'}, Buffer.from(signature, 'base64url')));
  time += 44 * 60000;
  await send();
  assert.ok(requests[1].headers.authorization === headers.authorization);
  time += 60000;
  await send();
  assert.ok(requests[2].headers.authorization !== headers.authorization);
});

test('Apple dispositions distinguish invalid installations, throttling and permanent errors', async () => {
  let reply;
  const requests = [];
  const provider = configuredAPNs({...config, MARS_APNS_ENVIRONMENT: 'production'}, {
    fetch: async (url, options) => {
      requests.push({url, ...options});
      if (!reply) throw new Error('Simulated transport failure');
      return Response.json({...reply}, {status: reply.status});
    },
  });
  async function send(status, reason) {
    reply = status && {status, reason, timestamp: 100};
    return (await provider.prepare())(alert);
  }
  assert.deepEqual(await send(307, 'IdleTimeout'), {result: 'rejected'});
  assert.deepEqual(await send(400, 'BadDeviceToken'), {result: 'remove'});
  assert.equal(requests[0].url, 'https://api.push.apple.com/3/device/ab');
  assert.deepEqual(await send(400, 'DeviceTokenNotForTopic'), {result: 'remove'});
  assert.deepEqual(await send(410, 'Unregistered'), {result: 'remove', timestamp: 100});
  assert.deepEqual(await send(429, 'TooManyRequests'), {result: 'retry', delay: 60000});
  assert.deepEqual(await send(429, 'TooManyProviderTokenUpdates'), {result: 'retry', delay: 1200000});
  assert.deepEqual(await send(503, 'ServiceUnavailable'), {result: 'retry', delay: 900000});
  assert.deepEqual(await send(403, 'InvalidProviderToken'), {result: 'rejected'});
  assert.deepEqual(await send(403, 'ExpiredProviderToken'), {result: 'retry'});
  assert.deepEqual(await send(), {result: 'retry'});
  assert.ok(requests.at(-2).headers.authorization !== requests.at(-1).headers.authorization);
  const count = requests.length;
  assert.deepEqual(await (await provider.prepare())({...alert, token: '../invalid'}), {result: 'remove'});
  assert.equal(requests.length, count);
});

test('dual APNs selects separate signers and never substitutes a sandbox key for missing production secrets', async () => {
  const production = generateKeyPairSync('ec', {namedCurve: 'prime256v1'});
  const settings = {...config, MARS_ENABLE_PRODUCTION_APNS: 'yes', MARS_APNS_PRODUCTION_KEY_ID: 'C'.repeat(10),
    MARS_APNS_PRODUCTION_PRIVATE_KEY: production.privateKey.export({type: 'pkcs8', format: 'pem'})};
  for (const key of ['MARS_ENABLE_PRODUCTION_APNS', 'MARS_APNS_PRODUCTION_PRIVATE_KEY', 'MARS_APNS_PRODUCTION_KEY_ID']) {
    assert.deepEqual(configuredProviders({...settings, [key]: undefined}).map(p => p.environment), ['development']);
  }
  assert.deepEqual(configuredProviders({...settings, MARS_ENABLE_APNS: 'no'}), []);
  const calls = [];
  const both = configuredProviders(settings, {fetch: async (url, {headers}) => {
    calls.push([new URL(url).hostname, headers.authorization]);
    return new Response();
  }});
  for (const provider of both) await (await provider.prepare())(alert, new AbortController().signal);
  assert.deepEqual(calls.map(([host]) => host), ['api.sandbox.push.apple.com', 'api.push.apple.com']);
  for (const [i, [, authorization]] of calls.entries()) {
    const [header, claims, signature] = authorization.slice(7).split('.');
    assert.equal(JSON.parse(Buffer.from(header, 'base64url')).kid,
      i ? settings.MARS_APNS_PRODUCTION_KEY_ID : settings.MARS_APNS_KEY_ID);
    assert.ok(verify('sha256', Buffer.from(header + '.' + claims),
      {key: i ? production.publicKey : publicKey, dsaEncoding: 'ieee-p1363'}, Buffer.from(signature, 'base64url')));
  }
});
