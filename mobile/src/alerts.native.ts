import * as Notifications from 'expo-notifications';
import * as Application from 'expo-application';
import {AppState} from 'react-native';

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldSetBadge: false,
    shouldPlaySound: false,
  }),
});
async function deviceInfo() {
  const profile = await Application.getIosPushNotificationServiceEnvironmentAsync();
  // Distribution builds may no longer include their provisioning profile.
  const configured = process.env.EXPO_PUBLIC_APNS_ENVIRONMENT;
  const environment = profile ?? configured;
  const bundleId = Application.applicationId;
  if (
    !bundleId ||
    (environment !== 'development' && environment !== 'production') ||
    (configured && profile && configured !== profile)
  )
    throw new Error('Check the Apple push environment for this build.');
  return {environment, bundleId};
}
export async function register() {
  let status = await Notifications.getPermissionsAsync();
  if (!status.granted && status.canAskAgain) status = await Notifications.requestPermissionsAsync();
  if (!status.granted) throw new Error('Allow notifications in iPhone Settings to receive alerts.');
  return installation();
}

// Reading the permission never asks iOS. Only a deliberate opt-in may ask.
export async function permissionDenied() {
  const status = await Notifications.getPermissionsAsync();
  return !status.granted && !status.canAskAgain;
}
export async function authorizedDevice() {
  const status = await Notifications.getPermissionsAsync();
  return status.granted ? installation() : null;
}

async function installation() {
  const info = await deviceInfo();
  const device = await Notifications.getDevicePushTokenAsync();
  if (device.type !== 'ios') throw new Error('Use the iPhone app to enable alerts.');
  return {...info, token: device.data};
}

// Refresh only existing registrations. Do not prompt for permission in the background.
export function watchDevice(
  update: (device: Awaited<ReturnType<typeof register>> | null) => Promise<unknown>,
) {
  let active = true;
  let latest = 0;
  let queue = Promise.resolve();
  async function refresh(rotated?: string) {
    const version = ++latest;
    const permissions = await Notifications.getPermissionsAsync();
    let device = null;
    if (permissions.granted) {
      const info = await deviceInfo();
      const token = rotated ?? (await Notifications.getDevicePushTokenAsync()).data;
      device = {...info, token};
    }
    const registration = device;
    queue = queue
      .then(async () => {
        if (active && version === latest) await update(registration);
      })
      .catch(() => {}); // A later foreground event retries without blocking the game.
  }
  const check = () => void refresh().catch(() => {});
  const sub = Notifications.addPushTokenListener((device) => {
    if (device.type === 'ios') void refresh(device.data).catch(() => {});
  });
  const state = AppState.addEventListener('change', (next) => {
    if (next === 'active') check();
  });
  check();
  return () => {
    active = false;
    sub.remove();
    state.remove();
  };
}

export function listen(tap: (table: string) => void) {
  const route = (event: Notifications.NotificationResponse) => {
    const table = event.notification.request.content.data?.table;
    if (typeof table === 'string') tap(table);
    Notifications.clearLastNotificationResponse();
  };
  const sub = Notifications.addNotificationResponseReceivedListener(route);
  const initial = Notifications.getLastNotificationResponse();
  if (initial) route(initial);
  return () => sub.remove();
}
