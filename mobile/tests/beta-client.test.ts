import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
import test from 'node:test';

// Load the Expo client as separate builds in this test process. The fake store
// returns the key it was asked for, without reading a device or storing a session.
const hooks = registerHooks({
  resolve(specifier, context, next) {
    if (specifier === 'react-native')
      return {shortCircuit: true, url: 'data:text/javascript,export const Platform={OS:"ios"}'};
    if (specifier === 'expo-secure-store')
      return {shortCircuit: true, url: 'data:text/javascript,export const getItemAsync=async key=>key'};
    return next(specifier, context);
  },
});
test.after(() => hooks.deregister());

let build = 0;
async function client(endpoint: string, flag: string): Promise<typeof import('../src/client.ts')> {
  process.env.EXPO_PUBLIC_TABLE_URL = endpoint;
  process.env.EXPO_PUBLIC_MARS_BETA = flag;
  return import('../src/client.ts?build=' + ++build);
}

test('the beta flag requires HTTPS and keeps existing account stores intact', async () => {
  const local = await client('http://127.0.0.1:38787', '1');
  const pilot = await client('http://localhost:38789/', '1');
  const other = await client('https://table.example.invalid', '0');
  assert.equal(local.beta, false);
  assert.equal(pilot.beta, false);
  assert.equal(other.beta, false);
  assert.equal(await local.recall(), 'mars.table.session.v1');
  assert.equal(await pilot.recall(), 'mars.table.pilot.session.v1');
  assert.equal(await other.recall(), 'mars.table.session.v1');
});

test('beta sessions are isolated by service and use valid SecureStore keys', async () => {
  const service = await client('https://table.example.invalid:8080/v1', '1');
  const same = await client('https://table.example.invalid:8080/v1/', '1');
  const different = await client('https://table.example.invalid:8080/v2', '1');
  assert.equal(service.beta, true);
  const key = await service.recall();
  assert.match(key!, /^mars\.table\.beta\.session\.v1\.[a-zA-Z0-9._-]+$/);
  assert.equal(key, await same.recall());
  assert.notEqual(key, await different.recall());
});

test('invite codes accept 32 hex characters with optional spaces and dashes', async () => {
  const {normalizeInvite} = await client('https://table.example.invalid', '1');
  const code = 'aB90'.repeat(8);
  assert.equal(normalizeInvite(code), code.toLowerCase());
  assert.equal(normalizeInvite('  ' + code.match(/.{4}/g)!.join(' - ') + '  '), code.toLowerCase());
  for (const invalid of ['', code.slice(1), code + '0', 'G' + code.slice(1), code + '!']) {
    assert.equal(normalizeInvite(invalid), '');
  }
});

test('friends can say a four- or five-letter invite word without spelling out capitalization', async () => {
  const {normalizeInvite} = await client('https://table.example.invalid', '1');
  assert.equal(normalizeInvite('  TrEe '), 'tree');
  assert.equal(normalizeInvite('NORTH'), 'north');
  for (const invalid of ['sky', 'clouds', 'tr ee', 'nor-th', 'tree!', 'e4rth', 'Kite']) {
    assert.equal(normalizeInvite(invalid), '');
  }
});
