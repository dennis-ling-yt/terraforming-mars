import {configuredAPNs} from '../apns.mjs';
import {payload} from '../../server/turns.mjs';

// Exercise the actual Worker fetch implementation, including Request validation.
// The runtime routes every outbound request to an in-process fake service.
export default {
  async test() {
    const pair = await crypto.subtle.generateKey({name:'ECDSA', namedCurve:'P-256'}, true, ['sign','verify']);
    const bytes = new Uint8Array(await crypto.subtle.exportKey('pkcs8', pair.privateKey));
    const sender = configuredAPNs({
      MARS_ENABLE_APNS:'yes', MARS_APNS_ENVIRONMENT:'development', MARS_APNS_BUNDLE_ID:'test.app',
      MARS_APNS_KEY_ID:'A'.repeat(10), MARS_APNS_TEAM_ID:'B'.repeat(10),
      MARS_APNS_PRIVATE_KEY:'-----BEGIN PRIVATE KEY-----\n' + btoa(String.fromCharCode(...bytes)) + '\n-----END PRIVATE KEY-----',
    });
    const send = await sender.prepare();
    for (const [name, expected] of [['normal', 'accepted'], ['redirect', 'rejected']]) {
      const reply = await send(payload('ab', name, 'turn'), new AbortController().signal);
      if (reply.result !== expected) throw Error(name + ' expected ' + expected + ', got ' + reply.result);
    }
  },
};
