// Cloudflare Workers use fetch and Web Crypto. Do not import the Node HTTP/2 transport.
const hosts = {
  development: 'https://api.sandbox.push.apple.com',
  production: 'https://api.push.apple.com',
};

// Apple holds an alert this long, in seconds, for a phone that is off or offline.
const lifetime = 7 * 86400;
const bytes = new TextEncoder();
const base64url = data => btoa(String.fromCharCode(...data)).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
const json = obj => base64url(bytes.encode(JSON.stringify(obj)));
const validToken = token => typeof token === 'string' && /^(?:[a-fA-F0-9]{2}){1,512}$/.test(token);

export function validDevice(device, provider) {
  return !!provider && device?.environment === provider.environment && device?.bundleId === provider.bundleId &&
    validToken(device?.token);
}

// https://developer.apple.com/documentation/usernotifications/handling-notification-responses-from-apns
function disposition(status, reason, timestamp) {
  if (status === 200) return {result: 'accepted'};
  if (status === 410) return {result: 'remove', timestamp};
  if (status === 400 && ['BadDeviceToken', 'DeviceTokenNotForTopic'].includes(reason))
    return {result: 'remove'};
  if (status >= 500) return {result: 'retry', delay: 900000};
  if (status === 429)
    return {result: 'retry', delay: reason === 'TooManyProviderTokenUpdates' ? 1200000 : 60000};
  if (reason === 'ExpiredProviderToken' || reason === 'IdleTimeout') return {result: 'retry'};
  return {result: 'rejected'};
}

// Called once per Directory instance, so tables share the same provider token.
// Missing or malformed bindings leave the account and game APIs available.
export function configuredAPNs(env = {}, {fetch: sendRequest = globalThis.fetch, now = Date.now} = {}) {
  if (env.MARS_ENABLE_APNS !== 'yes') return null;
  const {MARS_APNS_ENVIRONMENT: environment, MARS_APNS_BUNDLE_ID: bundleId,
    MARS_APNS_KEY_ID: kid, MARS_APNS_TEAM_ID: iss, MARS_APNS_PRIVATE_KEY: pem} = env;
  if (!Object.hasOwn(hosts, environment) || typeof bundleId !== 'string' ||
      !/^[a-zA-Z0-9-]+(?:\.[a-zA-Z0-9-]+)+$/.test(bundleId) ||
      ![kid, iss].every(id => typeof id === 'string' && /^[A-Z0-9]{10}$/.test(id)) ||
      typeof pem !== 'string') return null;
  const key = /^-----BEGIN PRIVATE KEY-----\s+([a-zA-Z0-9+/=\s]+)\s+-----END PRIVATE KEY-----$/.exec(pem.trim());
  if (!key) return null;
  let pkcs8;
  try {
    pkcs8 = Uint8Array.from(atob(key[1].replace(/\s/g, '')), c => c.charCodeAt(0));
    if (!pkcs8.length) return null;
  } catch {
    return null;
  }

  let signingKey, authorization, issued;
  async function sign(iat) {
    signingKey ??= await crypto.subtle.importKey('pkcs8', pkcs8,
      {name: 'ECDSA', namedCurve: 'P-256'}, false, ['sign']);
    const data = json({alg: 'ES256', kid}) + '.' + json({iss, iat});
    const signature = await crypto.subtle.sign({name: 'ECDSA', hash: 'SHA-256'}, signingKey, bytes.encode(data));
    return 'bearer ' + data + '.' + base64url(new Uint8Array(signature));
  }

  // Finish signing before the caller revalidates the table and installation.
  async function prepare() {
    const seconds = Math.floor(now() / 1000);
    if (!authorization || seconds < issued || seconds - issued >= 45 * 60) {
      issued = seconds;
      authorization = sign(seconds);
    }
    const current = authorization;
    const bearer = await current;
    return async ({token, table, body}, signal) => {
      if (!validToken(token)) return {result: 'remove'};
      // Do not follow redirects or log request URLs, which contain device tokens.
      try {
        const timeout = AbortSignal.timeout(10000);
        const response = await sendRequest(hosts[environment] + '/3/device/' + token, {
          method: 'POST',
          // workerd supports manual and follow. Inspect redirects without
          // sending the signed request to the Location destination.
          redirect: 'manual',
          signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
          headers: {
            authorization: bearer,
            'content-type': 'application/json',
            'apns-topic': bundleId,
            'apns-push-type': 'alert',
            'apns-priority': '10',
            'apns-collapse-id': table,
            'apns-expiration': String(Math.floor(now() / 1000) + lifetime),
          },
          body: JSON.stringify(body),
        });
        if (response.status >= 300 && response.status < 400) return {result: 'rejected'};
        const details = response.status === 200 ? null : await response.json().catch(() => null);
        if (details?.reason === 'ExpiredProviderToken' && authorization === current) authorization = null;
        return disposition(response.status, details?.reason, details?.timestamp);
      } catch {
        return {result: 'retry'};
      }
    };
  }
  return {environment, bundleId, prepare};
}

// Distribution and development installations share an account, never a signing key.
export function configuredProviders(env = {}, options) {
  const providers = [configuredAPNs(env, options)];
  if (env.MARS_ENABLE_PRODUCTION_APNS === 'yes' && env.MARS_APNS_ENVIRONMENT === 'development') {
    providers.push(configuredAPNs({
      ...env,
      MARS_APNS_ENVIRONMENT: 'production',
      MARS_APNS_KEY_ID: env.MARS_APNS_PRODUCTION_KEY_ID,
      MARS_APNS_PRIVATE_KEY: env.MARS_APNS_PRODUCTION_PRIVATE_KEY,
    }, options));
  }
  return providers.filter(Boolean);
}
