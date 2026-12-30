import test from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync, verify} from 'node:crypto';
import {EventEmitter} from 'node:events';
import {configuredAPNs, createAPNs, disposition, validDevice} from '../server/apns.mjs';
import {payload} from '../server/turns.mjs';

const app = {bundleId: 'example.table', environment: 'development'};
const {privateKey, publicKey} = generateKeyPairSync('ec', {namedCurve: 'prime256v1'});

test('APNs stays off unless explicitly enabled and checks the signed app and token', () => {
  assert.equal(configuredAPNs({}), null);
  assert.equal(configuredAPNs({MARS_ENABLE_APNS: 'no'}), null);
  assert.throws(() => configuredAPNs({MARS_ENABLE_APNS: 'yes'}), /key path/);
  assert.ok(validDevice({...app, token: 'AB'.repeat(32)}, app));
  assert.ok(validDevice({...app, token: 'ab'.repeat(48)}, app));
  assert.ok(!validDevice({...app, token: 'ab', environment: 'production'}, app));
  assert.ok(!validDevice({...app, token: 'ab', bundleId: 'other.app'}, app));
  for (const token of ['abc', 'not a token', '', '/3/device/aa', 'ExpoPushToken[old]'])
    assert.ok(!validDevice({...app, token}, app));
  assert.ok(!validDevice(null, app));
  assert.ok(!validDevice({...app, token: 'aa'}, null));
});

test('APNs distinguishes inactive devices, retryable errors and permanent request failures', () => {
  assert.deepEqual(disposition(410, {reason: 'Unregistered', timestamp: 100}), {
    result: 'remove',
    timestamp: 100,
  });
  for (const reason of ['BadDeviceToken', 'DeviceTokenNotForTopic'])
    assert.equal(disposition(400, {reason}).result, 'remove');
  for (const status of [500, 503])
    assert.deepEqual(disposition(status), {result: 'retry', delay: 900000});
  assert.equal(disposition(429, {reason: 'TooManyRequests'}).delay, 60000);
  assert.equal(disposition(429, {reason: 'TooManyProviderTokenUpdates'}).delay, 1200000);
  assert.equal(disposition(403, {reason: 'Forbidden'}).result, 'rejected');
  assert.equal(disposition(413, {reason: 'PayloadTooLarge'}).result, 'rejected');
});

// Only an in-memory stand-in sees the ephemeral test signatures. No socket is opened.
for (const environment of ['development', 'production']) {
  test('direct APNs headers, payload, connection reuse and signing in ' + environment, async () => {
    const urls: string[] = [];
    const requests: {headers: Record<string, string>; body: string}[] = [];
    let clock = 1800000000000;
    let status = 200;
    const dial = (url: string) => {
      urls.push(url);
      const connection = Object.assign(new EventEmitter(), {
        closed: false,
        close() {
          this.closed = true;
        },
        destroy() {
          this.closed = true;
        },
        request(headers: Record<string, string>) {
          const stream = new EventEmitter();
          return Object.assign(stream, {
            setEncoding() {},
            end(body: string) {
              requests.push({headers, body});
              if (status === 0) stream.emit('error', Error('connection interrupted'));
              else {
                stream.emit('response', {':status': status});
                if (status === 403) stream.emit('data', '{"reason":"ExpiredProviderToken"}');
                stream.emit('end');
              }
              stream.emit('close');
            },
          });
        },
      });
      return connection;
    };
    const provider = createAPNs({
      ...app,
      environment,
      privateKey,
      keyId: 'A'.repeat(10),
      teamId: 'B'.repeat(10),
      dial,
      now: () => clock,
    });
    const message = payload('ab'.repeat(32), 'opaque-table', 'turn');
    assert.deepEqual(await provider.send(message), {result: 'accepted'});
    const host = environment === 'development' ? 'api.sandbox.push.apple.com' : 'api.push.apple.com';
    assert.deepEqual(urls, ['https://' + host]);
    const {headers, body} = requests[0];
    assert.equal(headers[':method'], 'POST');
    assert.equal(headers[':path'], '/3/device/' + message.token);
    assert.equal(headers['apns-topic'], app.bundleId);
    assert.equal(headers['apns-push-type'], 'alert');
    assert.equal(headers['apns-priority'], '10');
    assert.equal(headers['apns-collapse-id'], 'opaque-table');
    assert.equal(headers['apns-expiration'], String(clock / 1000 + 7 * 86400));
    assert.deepEqual(JSON.parse(body), {
      aps: {
        alert: {title: 'Your turn', body: 'Open Terraformars to review your next decision.'},
        sound: 'default',
      },
      body: {table: 'opaque-table'},
    });
    assert.ok(headers.authorization.startsWith('bearer '));
    const [head, claims, sig] = headers.authorization.slice(7).split('.');
    const decode = (s: string) => JSON.parse(Buffer.from(s, 'base64url').toString());
    assert.deepEqual(decode(head), {alg: 'ES256', kid: 'A'.repeat(10)});
    assert.deepEqual(decode(claims), {iss: 'B'.repeat(10), iat: clock / 1000});
    assert.ok(
      verify(
        'sha256',
        Buffer.from(head + '.' + claims),
        {key: publicKey, dsaEncoding: 'ieee-p1363'},
        Buffer.from(sig, 'base64url'),
      ),
    );
    clock += 20 * 60000;
    await provider.send(message);
    assert.ok(requests[1].headers.authorization === headers.authorization);
    clock += 25 * 60000;
    status = 403;
    assert.equal((await provider.send(message)).result, 'retry');
    assert.ok(requests[2].headers.authorization !== headers.authorization);
    assert.equal(urls.length, 1);
    status = 0;
    assert.equal((await provider.send(message)).result, 'retry');
    assert.equal(urls.length, 2);
    assert.ok(requests[3].headers.authorization !== requests[2].headers.authorization);
    provider.close();
  });
}
