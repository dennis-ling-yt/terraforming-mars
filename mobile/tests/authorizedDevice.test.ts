import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
import {test} from 'node:test';
import {setImmediate as settle} from 'node:timers/promises';

// Load the iOS adapter without contacting Apple, requesting permission, or
// touching the system notification center.
const modules: Record<string, string> = {
  'react-native': `
    export const Platform = {OS: 'ios'};
    const listeners = new Set();
    export const AppState = {
      addEventListener(event, listener) {
        if (event !== 'change') throw Error('Unexpected event');
        listeners.add(listener);
        return {remove: () => listeners.delete(listener)};
      },
      foreground() { for (const listener of listeners) listener('active'); },
    };
  `,
  'expo-secure-store': `
    const saved = new Map();
    export const WHEN_UNLOCKED_THIS_DEVICE_ONLY = 'local';
    export async function setItemAsync(key, value, options) {
      if (options.keychainAccessible !== WHEN_UNLOCKED_THIS_DEVICE_ONLY) throw Error('Wrong scope');
      saved.set(key, value);
    }
    export async function getItemAsync(key) { return saved.get(key) ?? null; }
    export async function deleteItemAsync(key) { saved.delete(key); }
  `,
  'expo-application': `
    export const applicationId = 'example.qa';
    export async function getIosPushNotificationServiceEnvironmentAsync() { return 'production'; }
  `,
  'expo-notifications': `
    let granted = false;
    export function setNotificationHandler() {}
    export function allowForTest(value = true) { granted = value; }
    const taps = new Set(), rotations = new Set();
    let last = null;
    export function addNotificationResponseReceivedListener(listener) {
      taps.add(listener);
      return {remove: () => taps.delete(listener)};
    }
    export function getLastNotificationResponse() { return last; }
    export function clearLastNotificationResponse() { last = null; }
    export function tap(data) {
      last = {notification: {request: {content: {data}}}};
      for (const listener of taps) listener(last);
    }
    export function addPushTokenListener(listener) {
      rotations.add(listener);
      return {remove: () => rotations.delete(listener)};
    }
    export function rotate(data) {
      for (const listener of rotations) listener({type:'ios', data});
    }
    export async function getPermissionsAsync() { return {granted, canAskAgain:true}; }
    export async function requestPermissionsAsync() { throw Error('Automatic prompt'); }
    export async function getDevicePushTokenAsync() {
      if (!granted) throw Error('No permission');
      return {type:'ios', data:'simulated'};
    }
  `,
};
const hooks = registerHooks({
  resolve(name, context, next) {
    if (!Object.hasOwn(modules, name)) return next(name, context);
    return {shortCircuit: true, url: 'data:text/javascript,' + encodeURIComponent(modules[name])};
  },
});
test.after(() => hooks.deregister());

test('recovery never prompts and only reads a registration with current iOS permission', async () => {
  process.env.EXPO_PUBLIC_APNS_ENVIRONMENT = 'production';
  const {authorizedDevice} = await import('../src/alerts.native.ts');
  assert.equal(await authorizedDevice(), null);
  const expo = await import('expo-notifications') as unknown as {allowForTest: () => void};
  expo.allowForTest();
  assert.deepEqual(await authorizedDevice(), {bundleId: 'example.qa', environment: 'production', token: 'simulated'});
  process.env.EXPO_PUBLIC_APNS_ENVIRONMENT = 'development';
  await assert.rejects(authorizedDevice(), /push environment/);
});

test('the previous opt-in survives a cold login only for this service and Apple environment', async () => {
  let build = 0;
  async function client(endpoint: string, environment: string) {
    process.env.EXPO_PUBLIC_APNS_ENVIRONMENT = environment;
    process.env.EXPO_PUBLIC_TABLE_URL = endpoint;
    process.env.EXPO_PUBLIC_MARS_BETA = '1';
    return import('../src/client.ts?install=' + ++build) as Promise<typeof import('../src/client.ts')>;
  }
  const home = {name: 'sol', games: [], beta: true, enabled: false, pushAvailable: true, sleep: true, reminder: 12};
  const service = 'https://table.example.invalid';
  const first = await client(service, 'production');
  await first.previousAlerts.remember(home.name);
  await first.remember(null);
  const returning = await client(service, 'production');
  assert.equal(await returning.previousAlerts.matches(home), true);
  for (const other of [await client(service, 'development'), await client(service + '/test', 'production')])
    assert.equal(await other.previousAlerts.matches(home), false);
  await returning.previousAlerts.remember(null);
  const next = await client(service, 'production');
  assert.equal(await next.previousAlerts.matches(home), false);
});

test('a cold tap and a later tap each open once, even across listener replacement', async () => {
  const {listen} = await import('../src/alerts.native.ts');
  const expo = await import('expo-notifications') as unknown as {tap: (data: unknown) => void};
  const opened: string[] = [];
  expo.tap({table: 'opening'});
  const stop = listen(id => opened.push(id));
  assert.deepEqual(opened, ['opening']);
  expo.tap({table: 123});
  expo.tap(null);
  expo.tap({table: 'next'});
  stop();
  assert.deepEqual(opened, ['opening', 'next']);
  const again = listen(id => opened.push(id));
  assert.deepEqual(opened, ['opening', 'next']);
  again();
  expo.tap({table: 'while-signed-out'});
  assert.deepEqual(opened, ['opening', 'next']);
});

test('a failed registration refresh recovers on foreground and stops after sign-out', async () => {
  process.env.EXPO_PUBLIC_APNS_ENVIRONMENT = 'production';
  const {watchDevice} = await import('../src/alerts.native.ts');
  const expo = await import('expo-notifications') as unknown as {allowForTest: (allowed: boolean) => void};
  const {AppState} = await import('react-native') as unknown as {AppState: {foreground: () => void}};
  expo.allowForTest(true);
  const attempts: boolean[] = [];
  const stop = watchDevice(async device => {
    attempts.push(device !== null);
    if (attempts.length === 1) throw Error('Offline');
  });
  try {
    await settle();
    assert.deepEqual(attempts, [true]);
    AppState.foreground();
    await settle();
    assert.deepEqual(attempts, [true, true]);
  } finally {
    stop();
  }
  AppState.foreground();
  await settle();
  assert.equal(attempts.length, 2);
});

test('only the latest iOS token is refreshed and a revoked permission removes the registration', async () => {
  process.env.EXPO_PUBLIC_APNS_ENVIRONMENT = 'production';
  const {watchDevice} = await import('../src/alerts.native.ts');
  const expo = await import('expo-notifications') as unknown as {
    allowForTest: (allowed: boolean) => void;
    rotate: (value: string) => void;
  };
  const {AppState} = await import('react-native') as unknown as {AppState: {foreground: () => void}};
  expo.allowForTest(true);
  const updates: (string | null)[] = [];
  const stop = watchDevice(async device => { updates.push(device?.token ?? null); });
  await settle();
  assert.deepEqual(updates, ['simulated']);
  expo.rotate('old');
  expo.rotate('current');
  await settle();
  assert.deepEqual(updates, ['simulated', 'current']);
  expo.allowForTest(false);
  AppState.foreground();
  await settle();
  assert.deepEqual(updates, ['simulated', 'current', null]);
  stop();
  expo.allowForTest(true);
  AppState.foreground();
  expo.rotate('after-sign-out');
  await settle();
  assert.deepEqual(updates, ['simulated', 'current', null]);
});
