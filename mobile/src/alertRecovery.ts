import type {Home} from './client';

// Keep only the last opted-in player on this installation. The OS permission
// and a new, authenticated home response are both required before recovery.
export function alertRecovery(store: {
  read: () => Promise<string | null>;
  write: (name: string | null) => Promise<void>;
}) {
  let pending = Promise.resolve();
  let writable = true;
  function remember(name: string | null) {
    // Serialize opt-in and opt-out writes, including rapid account changes.
    pending = pending.then(async () => {
      try {
        await store.write(name);
        writable = true;
      } catch {
        writable = false;
      }
    });
    return pending;
  }
  async function matches(home: Home) {
    if (!home.beta || !home.pushAvailable || home.enabled) return false;
    await pending;
    if (!writable) return false;
    try {
      return (await store.read()) === home.name;
    } catch {
      return false;
    }
  }
  async function restore(
    home: Home,
    authorizedDevice: () => Promise<unknown>,
    register: (device: unknown) => Promise<void>,
    active: () => boolean,
  ) {
    if (!await matches(home) || !active()) return false;
    const device = await authorizedDevice();
    if (!active()) return false;

    // Notifications turned off in iPhone Settings leave the opt-in as it was, so allowing them again restores it.
    if (!device) return false;
    // No settings write here. This account's reminder, zone and quiet hours
    // might have changed on another phone since the old session expired.
    await register(device);
    return active();
  }
  return {remember, matches, restore};
}

export async function changeAlerts(
  home: Home,
  enable: boolean,
  register: () => Promise<unknown>,
  send: (path: string, body: object) => Promise<unknown>,
  remember: (name: string | null) => Promise<void>,
) {
  const device = enable ? await register() : null;
  if (enable) {
    await send('/preferences', {
      reminder: home.reminder,
      sleep: home.sleep,
      zone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
    });
  }
  // An opt-out can commit even if its response is lost.
  if (!enable) await remember(null);
  await send('/device', {device});
  if (enable) await remember(home.name);
}
