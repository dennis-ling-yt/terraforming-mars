import {Platform} from 'react-native';
import * as Store from 'expo-secure-store';
import {serviceClock} from './serviceClock.ts';
import {alertRecovery} from './alertRecovery.ts';
import type {PlayerView} from './game.ts';
export const endpoint: string = (process.env.EXPO_PUBLIC_TABLE_URL || 'http://127.0.0.1:38787').replace(/\/+$/, '');
export const beta = endpoint.startsWith('https://') && process.env.EXPO_PUBLIC_MARS_BETA === '1';
// Only the isolated development app can contact a Mac test fixture over Wi-Fi.
// The TestFlight and development app IDs retain the HTTPS requirement.
const wifiQA = process.env.EXPO_PUBLIC_MARS_QA === '1' && Platform.OS === 'ios' &&
  /^http:\/\/[a-zA-Z0-9-]+\.local:38836$/.test(endpoint) &&
  require('expo-application').applicationId === 'com.dennisling.marstable.qa';
// Encode each code point separately to make a distinct SecureStore-safe key for
// each beta service. Keep existing local accounts signed in across build changes.
const key = beta
  ? 'mars.table.beta.session.v1.' + Array.from(endpoint, (c) => c.codePointAt(0)!.toString(16)).join('-')
  : /^http:\/\/(localhost|127\.0\.0\.1):38789$/.test(endpoint)
    ? 'mars.table.pilot.session.v1'
    : 'mars.table.session.v1';

export {normalizeInvite} from './invite.ts';
export type Table = {
  automatic?: boolean;
  createdAt?: number;
  solo?: boolean;
  id: string;
  title: string;
  host: string;
  names: {name: string; joined: number; computer?: import('./computers').Difficulty}[];
  turn?: boolean;
  waiting?: string;

  // Missing from servers that only say whose turn it is. Each name is ready to show.
  waits?: Array<{name: string; label: string}>;
  computerStatus?: 'playing' | 'paused';

  // The final ranking, best first.
  result?: Array<{name: string; label: string; rank: number; points: number}>;
  joined: boolean;
  muted: boolean;
  offline?: boolean;
  closed?: boolean;
  phase?: string;
  generation?: number;
  fastMode?: true;
};
export type SimulatedAlert = {
  id: string;
  title: string;
  table: string;
  kind: 'turn' | 'reminder';
  at: number;
};
export type PendingGame = {
  unavailable?:boolean;
  id: string;
  createdAt: number;
  host: boolean;
  frozen: boolean;
  open: number;
  count: number;
  names?: string[];
  draft?: boolean | 'stack';
  expires?: number;
  fastMode?: true;
};
export type Home = {
  supportsLinks?: boolean;
  supportsClose?: boolean;
  supportsStackRanking?: boolean;
  supportsFastMode?: boolean;
  automaticTitles?: boolean;
  pending?: PendingGame[];
  marker?: string;
  name: string;
  games: Table[];
  supportsComputers?: boolean;
  pilot?: boolean;
  beta?: boolean;
  simulatedAlerts?: SimulatedAlert[];
  pushAvailable: boolean;
  enabled: boolean;
  reminder: number;
  sleep: boolean;
};
const alertKey = key + '.alerts.' + (process.env.EXPO_PUBLIC_APNS_ENVIRONMENT || 'default');
export const previousAlerts = alertRecovery({
  read: async () => Platform.OS === 'ios' && beta ? Store.getItemAsync(alertKey) : null,
  write: async (name) => {
    if (Platform.OS !== 'ios' || !beta) return;
    if (name) await Store.setItemAsync(alertKey, name, {keychainAccessible: Store.WHEN_UNLOCKED_THIS_DEVICE_ONLY});
    else {
      // An opt-out that could not be saved would be undone by the next launch.
      await Store.deleteItemAsync(alertKey).catch(() => Store.setItemAsync(alertKey, ''));
    }
  },
});

// Only the opaque turn boundary is remembered. The table and seat select the preference.
export function recapPreference(identity: string, value?: string) {
  const id = key + '.recap.' + Array.from(identity, c => c.codePointAt(0)?.toString(16)).join('-');
  try {
    if (Platform.OS === 'web') {
      if (value === undefined) return localStorage.getItem(id);
      localStorage.setItem(id, value);
    } else {
      if (value === undefined) return Store.getItem(id);
      Store.setItem(id, value, {keychainAccessible: Store.WHEN_UNLOCKED_THIS_DEVICE_ONLY});
    }
  } catch {
    // If device storage is unavailable, the current session still owns the choice.
  }
}

export async function recall() {
  return Platform.OS === 'web' ? null : Store.getItemAsync(key);
}
export async function remember(token: string | null) {
  if (Platform.OS === 'web') return;
  if (token)
    await Store.setItemAsync(key, token, {keychainAccessible: Store.WHEN_UNLOCKED_THIS_DEVICE_ONLY});
  else await Store.deleteItemAsync(key);
}
export class RequestFailure extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}
// A lost reply may follow a committed move. Only a fresh view can resolve
// that uncertainty. A definite validation rejection can still be edited.
export function moveNeedsRefresh(error: unknown): boolean {
  return !(error instanceof RequestFailure) || error.status >= 500 ||
    error.status === 408 || error.status === 409;
}

// Whether the service says this player no longer has the game, rather than failing to answer.
export const refused = (error: unknown): error is RequestFailure =>
  error instanceof RequestFailure && [403, 404, 409].includes(error.status);

// Reads a game. When the service still has the version of `known`, it sends no copy and `known` is the answer.
// `known` must be this account's own view of the same game.
export async function requestView(token: string, id: string, known?: PlayerView, signal?: AbortSignal) {
  return currentView(await request<ViewAnswer>(token, '/view', {id, base: known?.version}, signal), known);
}

export type ViewAnswer = PlayerView | {version: string; game?: undefined};
export function currentView(answer: ViewAnswer, known?: PlayerView): PlayerView {
  if (answer.game) return answer;
  if (known?.version && known.version === answer.version) return known;
  throw new Error('Could not load this game.');
}

export async function request<T>(token: string, path: string, body: object = {}, signal?: AbortSignal): Promise<T> {
  if (!wifiQA && !/^https:\/\//.test(endpoint) && !/^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(endpoint))
    throw new Error('Use an HTTPS service or a local test server.');
  const controller = new AbortController();
  const abort = () => controller.abort();
  if (signal?.aborted) abort();
  signal?.addEventListener('abort', abort);
  let timeout: ReturnType<typeof setTimeout>;
  const deadline = new Promise<never>((_, reject) => {
    timeout = setTimeout(() => {abort(); reject(Error('Timed out'));}, 25000);
  });
  try {
    const response = await Promise.race([deadline, fetch(endpoint + path, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(token ? {Authorization: 'Bearer ' + token} : {}),
      },
      body: JSON.stringify(path === '/join' || path === '/claim' || path === '/view'
        ? {...body, supportsStackRanking: true} : body),
      signal: controller.signal,
    })]);
    if (!controller.signal.aborted) serviceClock.read(response.headers?.get('Date'));
    const value = await Promise.race([deadline, response.json()]);

    // An answer that was already here when the caller gave up is not one to act on.
    if (controller.signal.aborted) throw new Error('Canceled');
    if (!response.ok) throw new RequestFailure(response.status, value.message || 'Request failed.');
    return value;
  } catch (e) {
    if (e instanceof RequestFailure) throw e;
    throw new Error('Could not reach the table service. Refresh before repeating a move.');
  } finally {
    clearTimeout(timeout!);
    signal?.removeEventListener('abort', abort);
  }
}
