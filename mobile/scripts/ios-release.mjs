// Install this file separately on the trusted publisher. It only reads the export as data.
import {execFileSync} from 'node:child_process';
import {createHash, randomUUID, sign, verify} from 'node:crypto';
import {lstatSync, readFileSync} from 'node:fs';
import {join, resolve} from 'node:path';
import {pathToFileURL} from 'node:url';

export const origin = 'https://mars-table-beta.dennislingyt.workers.dev';
export const github = 'https://api.github.com/repos/dennis-ling-yt/terraforming-mars';
const sha256 = bytes => createHash('sha256').update(bytes).digest();
export const isCommit = value => typeof value === 'string' && /^[a-f0-9]{40}$/.test(value);
const types = {png: 'image/png', ttf: 'font/ttf', hbc: 'application/javascript'};
const day = 86400;

export function check(ok, message) {
  if (!ok) throw Error(message);
}

// Only the pinned Friends workflow checks the live Worker, the trusted merge
// and both cumulative diffs. Keep the standalone publisher on its original scope.
function friendsSource(path) {
  return !/^mobile\/src\/iosUpdates[./]/.test(path) &&
    /^mobile\/src\/(?:[\w-]+\/)*[\w-]+(?:\.[\w-]+)*\.(?:[jt]sx?|json|png|ttf)$/.test(path);
}

export function route(record, candidate, paths, {friends = false} = {}) {
  if (!record || !isCommit(record.revision) || !/^[a-f0-9]{64}$/.test(record.fingerprint) ||
      !/^[1-9]\d{0,9}$/.test(record.build) || Number(record.build) <= 6 ||
      record.runtimeVersion !== 'terraformars-ios-' + record.build ||
      record.build !== candidate.build || record.fingerprint !== candidate.fingerprint ||
      record.runtimeVersion !== candidate.runtimeVersion) return 'native';
  let result = 'skip';
  for (const path of paths) {
    if (!path.startsWith('mobile/') || path.endsWith('.md') || /^mobile\/(cloudflare|server|tests)\//.test(path)) continue;
    if (friends && /^mobile\/scripts\/ios-(automatic|release)\.mjs$/.test(path)) continue;
    const compatible = friends ? friendsSource(path) :
      path !== 'mobile/src/App.tsx' && /^mobile\/src\/(\w+\.tsx|design\.ts|boardArt\.ts|art\/(board\/)?[\w-]+\.png)$/.test(path);
    if (!compatible) return 'native';
    result = 'eligible';
  }
  return result;
}

export function readExport(dir) {
  check(lstatSync(dir).isDirectory(), 'Expected a local directory');
  const files = new Map();
  let bytes = 0;
  function read(name) {
    let path = dir;
    for (const part of name.split('/')) {
      path = join(path, part);
      check(!lstatSync(path).isSymbolicLink(), 'Unexpected symbolic link');
    }
    const stat = lstatSync(path);
    bytes += stat.size;
    check(stat.isFile() && stat.size > 0 && stat.size <= 25 * 1024 * 1024 && bytes <= 50_000_000, 'Invalid export size');
    return readFileSync(path);
  }
  const info = JSON.parse(read('candidate.json'));
  const metadata = JSON.parse(read('metadata.json'));
  check(isCommit(info.commit) && metadata.bundler === 'metro' && metadata.version === 0, 'Invalid export');
  const {bundle, assets} = metadata.fileMetadata.ios;
  check(typeof bundle === 'string' && /^_expo\/static\/js\/ios\/[\w-]+\.hbc$/.test(bundle) && Array.isArray(assets) && assets.length <= 498,
    'Expected a single iOS Hermes export within the free write budget');
  function asset(path, ext) {
    const content = read(path);
    if (ext === 'hbc') {
      check(content.subarray(0, 12).toString('hex') === 'c61fbc03c103191f63000000', 'Expected Hermes bytecode version 99');
    } else {
      // Metro uses the MD5 filename as the native cache key. The signature binds the SHA-256 below.
      check(createHash('md5').update(content).digest('hex') === path.slice(7), 'Wrong Metro asset key');
    }
    const hash = sha256(content);
    const key = hash.toString('hex');
    files.set(key, content);
    return {hash: hash.toString('base64url'), key: ext === 'hbc' ? key : path.slice(7),
      contentType: types[ext], fileExtension: '.' + ext, url: origin + '/ios/' + key};
  }
  const launchAsset = asset(bundle, 'hbc');
  const resources = assets.map(({path, ext}) => {
    check(typeof path === 'string' && /^assets\/[a-f0-9]{32}$/.test(path) && ['png', 'ttf'].includes(ext), 'Unexpected asset');
    return asset(path, ext);
  });
  const payload = {runtimeVersion: info.runtimeVersion, launchAsset, assets: resources, metadata: {}, extra: {}};
  const digest = sha256(JSON.stringify({info, payload})).toString('hex');
  return {info, files, bytes, payload, digest};
}

export function checkCapacity(writes, size, decision, reserve, bytesLeft, writesLeft) {
  // A verified full revert can spend the reserve, even when normal releases are blocked.
  const extraWrites = decision === 'recovery' ? 0 : Math.max(writes, reserve?.writes ?? 0);
  const extraBytes = decision === 'recovery' ? 0 : Math.max(size, reserve?.bytes ?? 0);
  check(Number.isSafeInteger(writesLeft) && writesLeft <= 1000 && writesLeft >= writes + extraWrites &&
    Number.isSafeInteger(bytesLeft) && bytesLeft <= 1e9 && bytesLeft >= size + extraBytes, 'Insufficient free quota');
}

export async function publish({candidate, storage, certificate, privateKey, runtimeVersion, bytesLeft, writesLeft,
  reserve, decision = 'eligible', beforeUpload, beforeCommit, now = Date.now()}) {
  check(decision === 'eligible' || decision === 'recovery', 'A new native build or no release is required');
  const {files, payload, bytes} = candidate;
  check(runtimeVersion === payload.runtimeVersion, 'Wrong native runtime');
  check(now >= Date.parse(certificate.validFrom) && now < Date.parse(certificate.validTo), 'Certificate is not current');
  const usage = execFileSync('openssl', ['x509', '-noout', '-ext', 'keyUsage'], {
    input: certificate.toString(), encoding: 'utf8', env: {PATH: process.env.PATH},
  });
  check(certificate.subject === certificate.issuer && certificate.verify(certificate.publicKey) && /\bDigital Signature\b/.test(usage),
    'Expected a self-signed Expo certificate with digital signature usage');
  const manifest = JSON.stringify({...payload, id: randomUUID(), createdAt: new Date(now).toISOString()});
  const signature = sign('sha256', Buffer.from(manifest), privateKey);
  check(certificate.keyUsage?.includes('1.3.6.1.5.5.7.3.3') && certificate.publicKey.asymmetricKeyType === 'rsa' &&
    certificate.publicKey.asymmetricKeyDetails.modulusLength >= 2048 &&
    verify('sha256', Buffer.from(manifest), certificate.publicKey, signature), 'Wrong signing key');
  const envelope = Buffer.from(JSON.stringify({manifest, signature: signature.toString('base64')}));

  checkCapacity(files.size + 1, bytes + envelope.length, decision, reserve, bytesLeft, writesLeft);
  beforeUpload?.();
  for (const [hash, body] of files) {
    const key = runtimeVersion + '/' + hash;
    await storage.put(key, body, 92 * day);
    const saved = await storage.get(key);
    check(saved && body.equals(saved), 'File verification failed, retaining previous manifest');
  }
  await beforeCommit?.();
  await storage.put(runtimeVersion + '/manifest', envelope, 90 * day);
}

export async function request(url, options) {
  const response = await fetch(url, {...options, redirect: 'error', signal: AbortSignal.timeout(30000)});
  check(response.ok, 'Release API unavailable');
  return response;
}

async function verifyMain(commit) {
  const head = await (await request(github + '/commits/main')).json();
  check(head.sha === commit, 'Review the latest friend fork main');
}

async function changedPaths(from, to) {
  const comparison = await (await request(github + '/compare/' + from + '...' + to)).json();
  check(comparison.status === 'ahead' && comparison.merge_base_commit.sha === from &&
    comparison.files.length < 300, 'Incomplete comparison');
  return comparison.files.flatMap(file => file.previous_filename ? [file.filename, file.previous_filename] : [file.filename]);
}

export async function approvedRoute(record, candidate, approval, previous) {
  const {info, digest} = candidate;
  check([info.commit, record.revision, previous].every(isCommit) && approval === info.commit + ':' + digest, 'Approval mismatch');
  await verifyMain(info.commit);
  const baseline = route(record, info, await changedPaths(record.revision, info.commit));
  if (previous === record.revision || baseline === 'native') return baseline;
  const change = route(record, info, await changedPaths(previous, info.commit));
  return combine(baseline, change);
}

export function combine(baseline, change) {
  if (baseline === 'native') return baseline;
  return change === 'eligible' && baseline === 'skip' ? 'recovery' : change;
}

export async function kvStorage({MARS_CF_ACCOUNT, MARS_KV_NAMESPACE, MARS_KV_TOKEN}) {
  check([MARS_CF_ACCOUNT, MARS_KV_NAMESPACE].every(value => /^[a-f0-9]{32}$/.test(value)) && MARS_KV_TOKEN, 'Missing KV settings');
  const url = 'https://api.cloudflare.com/client/v4/accounts/' + MARS_CF_ACCOUNT + '/storage/kv/namespaces/' + MARS_KV_NAMESPACE;
  const headers = {Authorization: 'Bearer ' + MARS_KV_TOKEN};
  const namespace = await (await request(url, {headers})).json();
  check(namespace.success && namespace.result.title === 'terraformars-ios-updates', 'Wrong KV namespace');
  const value = key => url + '/values/' + encodeURIComponent(key);
  return {
    async put(key, body, ttl) {
      const result = await request(value(key) + '?expiration_ttl=' + ttl, {
        method: 'PUT', headers: {...headers, 'Content-Type': 'application/octet-stream'}, body,
      });
      check((await result.json()).success, 'KV write failed');
    },
    async get(key) {
      return Buffer.from(await (await request(value(key), {headers})).arrayBuffer());
    },
  };
}

export function inspect({info, files, bytes, digest, payload}) {
  const writes = files.size + 1;
  const {build, certificate, commit, fingerprint, runtimeVersion} = info;
  const record = {build, certificate, revision: commit, fingerprint, runtimeVersion,
    reserve: {writes, bytes: bytes + Buffer.byteLength(JSON.stringify(payload)) * 2 + 4096}};
  return {approval: commit + ':' + digest, bytes, writes, phoneRequests: writes + 1, publisherRequests: writes * 2, record};
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    check(process.argv[2] === 'inspect', 'Use ios-automatic.mjs for release');
    console.log(JSON.stringify(inspect(readExport(resolve(process.argv[3])))));
  } catch {
    console.error('Release stopped. Check the export, approval, native record, access and free quota before retrying.');
    process.exitCode = 1;
  }
}
