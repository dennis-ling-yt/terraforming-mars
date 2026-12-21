import type {Home} from './client';

export type Startup = 'checking' | 'offline' | 'storage' | 'done';
export const EXPIRED = Symbol('expired');

type Result =
  | {state: 'ready'; session: string; home: Home}
  | {state: 'new' | 'expired' | 'offline' | 'storage'};

type SessionAccess = {
  read: () => Promise<string | null>;
  load: (session: string) => Promise<Home | typeof EXPIRED>;
  forget: () => Promise<void>;
};

// Each attempt reads the current session and fetches the lobby. Only an explicit
// expiration can remove the saved session. No gameplay request is replayed.
export async function restoreSession(access: SessionAccess): Promise<Result> {
  let session;
  try {
    session = await access.read();
  } catch {
    return {state: 'storage'};
  }
  if (!session) return {state: 'new'};

  let home;
  try {
    home = await access.load(session);
  } catch {
    return {state: 'offline'};
  }
  if (home === EXPIRED) {
    try {
      await access.forget();
    } catch {
      return {state: 'storage'};
    }
    return {state: 'expired'};
  }
  if (!home || typeof home.name !== 'string' || !Array.isArray(home.games)) {
    return {state: 'offline'};
  }
  return {state: 'ready', session, home};
}
