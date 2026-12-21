// This module is the simulator stand-in for expo-notifications. All requests
// from this bundle must go to the local service, even in beta client mode.
import {uuid} from 'expo';
import {applicationId} from 'expo-application';
import * as Store from 'expo-secure-store';

const origin = 'https://mars-alerts.invalid';
const loopback = 'http://127.0.0.1:38835';
if (applicationId !== 'com.dennisling.marstable.qa' || process.env.EXPO_PUBLIC_TABLE_URL !== origin) {
  throw Error('Simulator alerts require the isolated QA target');
}
const localFetch = globalThis.fetch;
globalThis.fetch = (url, options) => {
  if (typeof url !== 'string' || !url.startsWith(origin + '/')) throw Error('Unexpected simulator destination');
  return localFetch(loopback + url.slice(origin.length), options);
};

const installation = (async () => {
  const key = 'qa.simulated.installation';
  const saved = await Store.getItemAsync(key);
  if (saved) return saved;
  const value = uuid.v4().replaceAll('-', '');
  await Store.setItemAsync(key, value);
  return value;
})();

export function setNotificationHandler() {}
export const getPermissionsAsync = async () => ({granted: true, canAskAgain: false});
export const requestPermissionsAsync = async () => { throw Error('Unexpected permission request'); };
export const getDevicePushTokenAsync = async () => ({type: 'ios', data: await installation});
export const addPushTokenListener = () => ({remove() {}});
export const getLastNotificationResponse = () => null;
export function clearLastNotificationResponse() {}

export function addNotificationResponseReceivedListener(listener) {
  let active = true;
  // At the last handoff the runner reopens the host as if a banner was
  // tapped. Route only the data the local provider sent to this installation.
  void installation.then(async token => {
    const response = await localFetch(loopback + '/qa/tap', {method: 'POST', body: token});
    if (active && response.status === 200) {
      listener({notification: {request: {content: {data: await response.json()}}}});
    }
  });
  return {remove() { active = false; }};
}
