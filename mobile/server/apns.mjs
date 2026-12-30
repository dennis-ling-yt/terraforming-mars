// Direct APNs transport for a single bundle and signing environment.
// See https://developer.apple.com/documentation/usernotifications/sending-notification-requests-to-apns
import {connect, sensitiveHeaders} from 'node:http2';
import {createPrivateKey, sign} from 'node:crypto';
import {readFileSync} from 'node:fs';

const hosts = {
  development: 'https://api.sandbox.push.apple.com',
  production: 'https://api.push.apple.com',
};
// Apple holds an alert this long, in seconds, for a phone that is off or offline.
const lifetime = 7 * 86400;
const encode = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');

/** @param {Record<string, string | undefined>} [env] */
export function configuredAPNs(env = process.env) {
  if (env.MARS_ENABLE_APNS !== 'yes') return null;
  if (!env.MARS_APNS_KEY_PATH) throw Error('Missing APNs signing key path.');
  let privateKey;
  try {
    privateKey = createPrivateKey(readFileSync(env.MARS_APNS_KEY_PATH));
  } catch {
    throw Error('Cannot load the APNs signing key.');
  }
  return createAPNs({
    privateKey,
    keyId: env.MARS_APNS_KEY_ID,
    teamId: env.MARS_APNS_TEAM_ID,
    bundleId: env.MARS_APNS_BUNDLE_ID,
    environment: env.MARS_APNS_ENVIRONMENT,
  });
}

// APNs tokens are hexadecimal bytes. Their size can vary by OS version.
export function validDevice(device, provider) {
  return (
    !!provider &&
    device?.environment === provider.environment &&
    device?.bundleId === provider.bundleId &&
    typeof device?.token === 'string' &&
    /^(?:[a-fA-F0-9]{2}){1,512}$/.test(device.token)
  );
}

export function disposition(status, {reason, timestamp} = {}) {
  if (status === 200) return {result: 'accepted'};
  if (status === 410) return {result: 'remove', timestamp};
  if (status === 400 && ['BadDeviceToken', 'DeviceTokenNotForTopic'].includes(reason))
    return {result: 'remove'};
  // Apple recommends waiting at least 15 minutes before retrying 5xx.
  if (status >= 500) return {result: 'retry', delay: 900000};
  if (status === 429)
    return {result: 'retry', delay: reason === 'TooManyProviderTokenUpdates' ? 1200000 : 60000};
  if (reason === 'ExpiredProviderToken' || reason === 'IdleTimeout')
    return {result: 'retry', delay: 30000};
  // Other client errors need an operator or a payload change. Keep the device.
  return {result: 'rejected'};
}

function post(session, headers, body) {
  return new Promise((resolve, reject) => {
    const req = session.request(headers);
    let status,
      raw = '';
    const timeout = setTimeout(() => {
      req.destroy();
      session.destroy();
      reject(Error('APNs timed out.'));
    }, 10000);
    req.on('response', (h) => {
      status = Number(h[':status']);
    });
    req.setEncoding('utf8');
    req.on('data', (chunk) => {
      raw += chunk;
    });
    req.on('error', reject);
    req.on('close', () => {
      clearTimeout(timeout);
      reject(Error('APNs closed the stream.'));
    });
    req.on('end', () => {
      if (!status || req.rstCode) return reject(Error('APNs interrupted the request.'));
      try {
        resolve({status, details: raw ? JSON.parse(raw) : {}});
      } catch {
        // Even an empty or malformed outage response must honor Apple's retry window.
        if (status >= 500 || status === 429) resolve({status, details: {}});
        else reject(Error('Unexpected APNs response.'));
      }
    });
    req.end(body);
  });
}

export function createAPNs(options) {
  const {privateKey, keyId, teamId, environment, bundleId, dial = connect, now = Date.now} = options;
  if (
    !Object.hasOwn(hosts, environment) ||
    !/^[a-zA-Z0-9-]+(?:\.[a-zA-Z0-9-]+)+$/.test(bundleId) ||
    ![keyId, teamId].every((id) => typeof id === 'string' && /^[A-Z0-9]{10}$/.test(id)) ||
    privateKey.type !== 'private' ||
    privateKey.asymmetricKeyDetails?.namedCurve !== 'prime256v1'
  )
    throw Error('Invalid APNs environment, bundle ID, signing key or Apple IDs.');

  let session, bearer, issued;
  function authorization(seconds) {
    if (!bearer || seconds < issued || seconds - issued >= 45 * 60) {
      const data = encode({alg: 'ES256', kid: keyId}) + '.' + encode({iss: teamId, iat: seconds});
      const sig = sign('sha256', Buffer.from(data), {key: privateKey, dsaEncoding: 'ieee-p1363'});
      bearer = 'bearer ' + data + '.' + sig.toString('base64url');
      issued = seconds;
    }
    return bearer;
  }
  function connection() {
    if (!session || session.closed || session.destroyed) {
      const active = dial(hosts[environment], {minVersion: 'TLSv1.2'});
      active.on('error', () => active.destroy());
      active.on('goaway', () => active.close());
      session = active;
    }
    return session;
  }
  async function send({token, table, body}) {
    const seconds = Math.floor(now() / 1000);
    const headers = {
      ':method': 'POST',
      ':path': '/3/device/' + token,
      authorization: authorization(seconds),
      [sensitiveHeaders]: [':path', 'authorization'],
      'content-type': 'application/json',
      'apns-topic': bundleId,
      'apns-push-type': 'alert',
      'apns-priority': '10',
      'apns-collapse-id': table,
      'apns-expiration': String(seconds + lifetime),
    };
    try {
      const {status, details} = await post(connection(), headers, JSON.stringify(body));
      if (details.reason === 'ExpiredProviderToken') {
        bearer = undefined;
        session.close();
      }
      const outcome = disposition(status, details);
      if (outcome.result === 'rejected') console.warn('APNs rejected an alert. HTTP', status);
      return outcome;
    } catch {
      return {result: 'retry', delay: 30000};
    }
  }
  return {environment, bundleId, send, close: () => session?.destroy()};
}
