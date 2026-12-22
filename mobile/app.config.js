export default function configure({config}) {
  if (process.env.MARS_IOS_UPDATES !== '1') return {...config, updates: {enabled: false}};
  const origin = 'https://mars-table-beta.dennislingyt.workers.dev';
  const build = config.ios.buildNumber;
  if (config.ios.bundleIdentifier !== 'com.dennisling.marstable' || !/^[1-9]\d{0,9}$/.test(build) || Number(build) <= 6 ||
      process.env.EXPO_PUBLIC_TABLE_URL !== origin || process.env.EXPO_PUBLIC_MARS_BETA !== '1' ||
      process.env.EXPO_PUBLIC_APNS_ENVIRONMENT !== 'production' || process.env.EXPO_PUBLIC_MARS_QA) {
    throw Error('Updates require a new Terraformars iOS build for the hosted beta.');
  }
  return {
    ...config,
    ios: {...config.ios, entitlements: {...config.ios.entitlements, 'aps-environment': 'production'}},
    platforms: ['ios'],
    runtimeVersion: 'terraformars-ios-' + build,
    updates: {
      enabled: true,
      url: origin + '/ios/manifest',
      checkAutomatically: 'NEVER',
      fallbackToCacheTimeout: 0,
      useEmbeddedUpdate: true,
      codeSigningCertificate: './ios-updates.pem',
      codeSigningMetadata: {keyid: 'main', alg: 'rsa-v1_5-sha256'},
    },
  };
}
