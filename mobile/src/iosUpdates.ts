import {Platform} from 'react-native';
import {beta, request, RequestFailure} from './client.ts';

let started = false;
let cleanup: Promise<void> | undefined;

// Expo matches cached launches by configured headers. Extra parameters keep that identity stable.
export async function downloadUpdate(session: string) {
  if (started || Platform.OS !== 'ios' || !beta ||
      process.env.EXPO_PUBLIC_TABLE_URL !== 'https://mars-table-beta.dennislingyt.workers.dev' ||
      process.env.EXPO_PUBLIC_APNS_ENVIRONMENT !== 'production') return;
  try {
    const Application = await import('expo-application');
    if (Application.applicationId !== 'com.dennisling.marstable') return;
    const Updates = await import('expo-updates');
    if (started || !Updates.isEnabled || Updates.runtimeVersion !== 'terraformars-ios-' + Application.nativeBuildVersion) return;
    cleanup ??= Updates.setExtraParamAsync('grant', null);
    if (!session) return await cleanup;
    started = true;
    await cleanup;
    try {
      const {grant} = await request<{grant: string}>(session, '/ios/grant');
      if (!/^[a-f0-9]{64}$/.test(grant)) return;
      await Updates.setExtraParamAsync('grant', grant);
      await Updates.fetchUpdateAsync();
    } finally {
      await Updates.setExtraParamAsync('grant', null);
    }
  } catch (error) {
    // The session can expire after the lobby check. Allow a fresh sign-in to request its own grant.
    if (error instanceof RequestFailure && error.status === 401) started = false;
  }
}
