import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
import {test} from 'node:test';

// Load the iOS adapter without contacting Apple, requesting permission, or
// touching the system notification center.
const modules: Record<string, string> = {
  'react-native': 'export const AppState={}, Platform={OS:"ios"}',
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
    export function allowForTest() { granted = true; }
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
