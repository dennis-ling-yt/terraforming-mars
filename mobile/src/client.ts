import {Platform} from 'react-native';
import * as Store from 'expo-secure-store';
const endpoint = process.env.EXPO_PUBLIC_TABLE_URL || 'http://127.0.0.1:38787';
const key = 'mars.table.session.v1';
export type Table = {
  id: string;
  title: string;
  host: string;
  names: {name: string; joined: number}[];
  turn?: boolean;
  joined: boolean;
  muted: boolean;
  offline?: boolean;
  phase?: string;
  generation?: number;
};
export type Home = {
  name: string;
  games: Table[];
  pushAvailable: boolean;
  enabled: boolean;
  reminder: number;
  sleep: boolean;
};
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
export async function request<T>(token: string, path: string, body: object = {}): Promise<T> {
  if (!/^https:\/\//.test(endpoint) && !/^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(endpoint))
    throw new Error('Use an HTTPS service or a local test server.');
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 25000);
  try {
    const response = await fetch(endpoint + path, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(token ? {Authorization: 'Bearer ' + token} : {}),
      },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    const value = await response.json();
    if (!response.ok) throw new RequestFailure(response.status, value.message || 'Request failed.');
    return value;
  } catch (e) {
    if (e instanceof RequestFailure) throw e;
    throw new Error('Could not reach the table service. Refresh before repeating a move.');
  } finally {
    clearTimeout(timeout);
  }
}
