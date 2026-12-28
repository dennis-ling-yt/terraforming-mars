// Signed channels have independent manifests. Preserve the original Build 7 route.
const signedRuntimes = new Set(['terraformars-ios-8', 'terraformars-ios-9', 'terraformars-ios-10', 'terraformars-ios-11']);

export async function download(request, env) {
  const headers = new Headers({'Cache-Control': 'private, no-store', 'expo-protocol-version': '1', 'expo-sfv-version': '0'});
  const empty = status => new Response(null, {status, headers});
  const runtime = request.headers.get('expo-runtime-version');
  const url = new URL(request.url);
  const file = url.pathname.slice('/ios/'.length);
  const grant = file === 'manifest' ? request.headers.get('expo-extra-params')?.match(/^grant="([a-f0-9]{64})"$/)?.[1] :
    request.headers.get('x-mars-grant');
  if (!env.MARS_UPDATES || env.MARS_LOCAL || request.headers.get('expo-platform') !== 'ios' ||
      request.headers.get('expo-protocol-version') !== '1' || !/^terraformars-ios-[1-9]\d{0,9}$/.test(runtime) ||
      (env.MARS_UPDATE_USERS === '*' && runtime !== 'terraformars-ios-7' &&
        !(signedRuntimes.has(runtime) && env.OTA_SIGNER)) ||
      !/^(manifest|[a-f0-9]{64})$/.test(file)) return empty(404);
  try {
    if (!/^[a-f0-9]{64}$/.test(grant) || !await env.DIRECTORY.getByName('friends').canDownload(grant, env.MARS_UPDATE_USERS)) {
      return empty(403);
    }
    const key = runtime + '/' + file;
    if (file !== 'manifest') {
      const asset = await env.MARS_UPDATES.get(key, 'stream');
      return asset ? new Response(asset, {headers}) : empty(404);
    }
    let result;
    if (env.OTA_SIGNER) {
      // The private ledger selects the current manifest atomically. KV only stores immutable files.
      const response = await env.OTA_SIGNER.fetch('https://signer.internal/current/' + runtime);
      if (response.status === 204) return empty(204);
      if (response.status !== 200) return empty(503);
      result = await response.json();
    } else {
      result = await env.MARS_UPDATES.get(key, 'json');
    }
    if (!result) return empty(204);
    const manifest = JSON.parse(result.manifest);
    if (manifest.runtimeVersion !== runtime) return empty(503);
    if (manifest.id && manifest.id === request.headers.get('expo-current-update-id')) return empty(204);

    // The manifest bytes are signed. Only the separate, short-lived download headers vary by caller.
    const assetRequestHeaders = {};
    const prefix = url.origin + '/ios/';
    for (const asset of [manifest.launchAsset, ...manifest.assets]) {
      if (!/^[a-f0-9]{32}([a-f0-9]{32})?$/.test(asset.key) || !/^[a-zA-Z0-9_-]{43}$/.test(asset.hash) ||
          !asset.url.startsWith(prefix) || !/^[a-f0-9]{64}$/.test(asset.url.slice(prefix.length))) return empty(503);
      assetRequestHeaders[asset.key] = {'x-mars-grant': grant};
    }
    const boundary = crypto.randomUUID();
    headers.set('Content-Type', 'multipart/mixed; boundary=' + boundary);
    return new Response([
      '--' + boundary,
      'Content-Disposition: form-data; name="manifest"',
      'Content-Type: application/json',
      'expo-signature: sig="' + result.signature + '", keyid="main", alg="rsa-v1_5-sha256"',
      '', result.manifest,
      '--' + boundary,
      'Content-Disposition: form-data; name="extensions"',
      'Content-Type: application/json',
      '', JSON.stringify({assetRequestHeaders}),
      '--' + boundary + '--', '',
    ].join('\r\n'), {headers});
  } catch {
    return empty(503);
  }
}

// Only the private signer can validate GitHub approvals or select a package.
// No caller-controlled URL, body, cookies, or game credentials go to that service.
export async function pilot(request, env) {
  const headers = {'Cache-Control': 'no-store'};
  const empty = status => new Response(null, {status, headers});
  const {pathname, search} = new URL(request.url);
  const plan = pathname === '/ios/plan' && request.method === 'GET';
  const publish = pathname === '/ios/publish' && request.method === 'POST';
  if (!env.OTA_SIGNER || !env.MARS_UPDATES || env.MARS_LOCAL || !env.MARS_UPDATE_USERS ||
      request.headers.has('origin') || search || !(plan || publish)) return empty(404);
  const proof = request.headers.get('authorization') ?? '';
  if (publish && (proof.length > 16384 || !/^Bearer [\w-]+\.[\w-]+\.[\w-]+$/.test(proof))) return empty(401);
  try {
    // workerd may expose an empty POST as a stream. Reject data without buffering it.
    if (request.body && !(await request.body.getReader().read()).done) return empty(404);
    const result = plan ? await env.OTA_SIGNER.fetch('https://signer.internal/plan') :
      await env.OTA_SIGNER.fetch('https://signer.internal/pilot', {method: 'POST', headers: {Authorization: proof}});
    if (result.status !== 200) return empty(result.status);
    const {revision, packageDigest, main} = await result.json();
    return Response.json({revision, packageDigest, main}, {headers});
  } catch {
    return empty(503);
  }
}

// The private signer checks OIDC and the review before reading any candidate bytes.
export async function releases(request, env) {
  const headers = {'Cache-Control':'no-store'};
  const empty = status => new Response(null,{status,headers});
  const url = new URL(request.url);
  if (url.pathname !== '/ios/releases' || url.search || request.headers.has('origin') ||
      env.MARS_LOCAL || !env.MARS_UPDATES || !env.MARS_UPDATE_USERS || !env.OTA_SIGNER) return empty(404);
  // Older workflows address Build 7 without a header. Never forward a caller
  // supplied URL or let a newer request fall back to the Build 7 ledger.
  const runtime = request.headers.get('x-terraformars-runtime') ?? 'terraformars-ios-7';
  if (runtime !== 'terraformars-ios-7' && !signedRuntimes.has(runtime)) return empty(404);
  const target = runtime === 'terraformars-ios-7' ? 'https://signer.internal/releases' :
    'https://signer.internal/releases/' + runtime;
  let init;
  if (request.method === 'POST') {
    const auth = request.headers.get('authorization') ?? '';
    if (auth.length > 16384 || !/^Bearer [\w-]+\.[\w-]+\.[\w-]+$/.test(auth)) return empty(401);
    const release = request.headers.get('x-release') ?? '';
    if (!/^[a-f0-9]{40}:[a-f0-9]{40}:(promote|rollback):\d{1,10}:[a-f0-9]{64}$/.test(release)) return empty(400);
    const size = Number(request.headers.get('content-length') ?? 0);
    if (size > 16*1024*1024) return empty(413);
    init = {method:'POST',headers:{Authorization:auth,'X-Release':release},body:request.body};
  } else if (request.method !== 'GET') return empty(405);
  try {
    const response = await env.OTA_SIGNER.fetch(target,init);
    if (response.status !== 200) return empty(response.status);
    const result = await response.json();
    if (result.runtime !== runtime && !(request.method === 'POST' && runtime === 'terraformars-ios-7' &&
        result.runtime === undefined)) return empty(503);
    const {revision,packageDigest,active,previous,server,fingerprint,certificate,paused,nativeBase} = result;
    return Response.json({revision,packageDigest,runtime:result.runtime,active,previous,server,
      fingerprint,certificate,paused,nativeBase},{headers});
  } catch {
    return empty(503);
  }
}
