import {useEffect, useRef, useState} from 'react';
import {AppState, Platform} from 'react-native';
import * as Store from 'expo-secure-store';
import {uuid} from 'expo';
import {permissionDenied} from './alerts';
import {previousAlerts, type Home} from './client';
import {canOfferAlerts} from './lobby';

// The invitation is local to one account, service, push environment and phone.
// Dismissing it has no effect on registration or recovery.
export function useAlertOffer(home?: Home) {
  const firstGame = useRef('');
  const [dismissed, setDismissed] = useState('');
  const [offer, setOffer] = useState('');
  const [denied, setDenied] = useState(false);
  const supported = Platform.OS === 'ios' && home?.pushAvailable && !home.pilot;
  const key = supported ? 'mars.alertOffer.' + uuid.v5(JSON.stringify([
    process.env.EXPO_PUBLIC_TABLE_URL, process.env.EXPO_PUBLIC_APNS_ENVIRONMENT, home.name,
  ]), uuid.namespace.url) : '';
  const joined = home?.games.some(g => g.joined && !g.solo);
  const eligible = !!(key && home && canOfferAlerts(home));

  function dismiss() {
    if (!key) return;
    setDismissed(key);
    void Store.setItemAsync(key, 'done', {keychainAccessible: Store.WHEN_UNLOCKED_THIS_DEVICE_ONLY})
      .catch(() => {}); // Never block the game on storing a dismissed hint.
  }

  useEffect(() => {
    setOffer('');
    // Existing installations have no dismissal marker from older builds.
    // Only offer after observing this account join its first game.
    if (!key || !home || firstGame.current !== key) firstGame.current = '';
    if (!key || !home || dismissed === key) return;
    if (home.enabled) {
      dismiss();
      return;
    }
    if (!joined) firstGame.current = key;
    if (!eligible || firstGame.current !== key) return;
    let current = true;
    Promise.all([Store.getItemAsync(key), previousAlerts.matches(home)]).then(([done, restoring]) => {
      if (current && !done && !restoring) setOffer(key);
    }).catch(() => {});
    return () => { current = false; };
  }, [key, home?.enabled, joined, eligible, dismissed]);

  useEffect(() => {
    setDenied(false);
    if (!key) return;
    let current = true;
    const check = () => void permissionDenied().then(value => {
      if (current) setDenied(value);
    }).catch(() => {});
    check();
    const sub = AppState.addEventListener('change', state => {
      if (state === 'active') check();
    });
    return () => {
      current = false;
      sub.remove();
    };
  }, [key]);

  return {visible: eligible && dismissed !== key && offer === key, denied, dismiss,
    recheck: async () => {
      try { setDenied(await permissionDenied()); } catch { /* retry on foreground */ }
    },
  };
}
