import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
import test from 'node:test';

const grant = 'd'.repeat(64);
const calls: Array<unknown> = [];
let failure = '';
class RequestFailure extends Error {
  status = 401;
}

const api = {
  RequestFailure,
  isEnabled: true,
  runtimeVersion: 'terraformars-ios-7',
  async setExtraParamAsync(key: string, value: string | null) {
    assert.equal(key, 'grant');
    calls.push(value);
    if (failure === 'cleanup' && !value) throw Error('database unavailable');
    if (failure === 'set' && value) throw Error('could not store grant');
    if (failure === 'delayed' && !value) {
      await new Promise(resolve => setImmediate(resolve));
      calls.push('cleared');
    }
  },
  async fetchUpdateAsync() {
    calls.push('fetch');
    if (failure === 'fetch') throw Error('offline');
  },
  async request(session: string, path: string) {
    calls.push([session, path]);
    if (failure === 'grant') throw Error('denied');
    if (failure === 'revoked') throw new RequestFailure();
    return {grant};
  },
};
Object.assign(globalThis, {testUpdater: api});
const hooks = registerHooks({
  resolve(name, context, next) {
    const code = new Map([
      ['expo-updates', 'export const {isEnabled,runtimeVersion,setExtraParamAsync,fetchUpdateAsync}=globalThis.testUpdater'],
      ['expo-application', 'export const applicationId="com.dennisling.marstable",nativeBuildVersion="7"'],
      ['react-native', 'export const Platform={OS:"ios"}'],
      ['./client.ts', 'export const beta=true,{request,RequestFailure}=globalThis.testUpdater'],
    ]).get(name);
    return code ? {shortCircuit: true, url: 'data:text/javascript,' + encodeURIComponent(code)} : next(name, context);
  },
});
test.after(() => hooks.deregister());

let next = 0;
async function load() {
  process.env.EXPO_PUBLIC_TABLE_URL = 'https://mars-table-beta.dennislingyt.workers.dev';
  process.env.EXPO_PUBLIC_APNS_ENVIRONMENT = 'production';
  calls.length = 0;
  return (await import('../src/iosUpdates.ts?' + ++next)).downloadUpdate;
}

test('clears old grants, stages once after sign-in and never requests a reload', async () => {
  const download = await load();
  await download('');
  assert.deepEqual(calls, [null]);
  await Promise.all([download('session'), download('session')]);
  await download('another');
  assert.deepEqual(calls, [null, ['session', '/ios/grant'], grant, 'fetch', null]);
});

for (const stage of ['grant', 'fetch', 'cleanup', 'set']) {
  test('keeps startup available on failure during ' + stage, async () => {
    failure = stage;
    const download = await load();
    await download('');
    await download('session');
    assert.equal(calls.includes('fetch'), stage === 'fetch');
    assert.equal(calls.at(-1), null);
    failure = '';
  });
}

test('cannot request an update on other servers or development builds', async () => {
  const download = await load();
  process.env.EXPO_PUBLIC_TABLE_URL = 'https://other.invalid';
  await download('session');
  process.env.EXPO_PUBLIC_TABLE_URL = 'https://mars-table-beta.dennislingyt.workers.dev';
  process.env.EXPO_PUBLIC_APNS_ENVIRONMENT = 'development';
  await download('session');
  assert.deepEqual(calls, []);
});

test('startup cleanup finishes before the first download even with immediate sign-in', async () => {
  const download = await load();
  failure = 'delayed';
  const first = download('');
  const second = download('session');
  await Promise.all([first, second]);
  assert.deepEqual(calls, [null, 'cleared', ['session', '/ios/grant'], grant, 'fetch', null, 'cleared']);
  failure = '';
});

test('a session revoked after the lobby check does not consume the next sign-in', async () => {
  const download = await load();
  failure = 'revoked';
  await download('old');
  failure = '';
  await download('new');
  await download('later');
  assert.deepEqual(calls, [null, ['old', '/ios/grant'], null, ['new', '/ios/grant'], grant, 'fetch', null]);
});
