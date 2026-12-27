import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash, generateKeyPairSync, verify, X509Certificate} from 'node:crypto';
import {mkdirSync, mkdtempSync, readdirSync, renameSync, rmSync, symlinkSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import test from 'node:test';
import configure from '../app.config.js';
import {source} from '../scripts/prepare-ios-update.mjs';
import {approvedRoute, readExport, route, publish, kvStorage} from '../scripts/ios-release.mjs';

const origin = 'https://mars-table-beta.dennislingyt.workers.dev';
const env = {EXPO_PUBLIC_TABLE_URL: origin, EXPO_PUBLIC_APNS_ENVIRONMENT: 'production', EXPO_PUBLIC_MARS_BETA: '1', MARS_IOS_UPDATES: '1'};
const config = {ios: {bundleIdentifier: 'com.dennisling.marstable', buildNumber: '7'}};
const runtimeVersion = 'terraformars-ios-7';
const commit = 'a'.repeat(40);
const fingerprint = 'b'.repeat(64);
const record = {build: '7', runtimeVersion, fingerprint, revision: 'c'.repeat(40)};
const {privateKey} = generateKeyPairSync('rsa', {modulusLength: 2048});
const certificate = selfSigned('-subj', '/CN=OTA-Test', '-days', '3', '-addext', 'keyUsage=digitalSignature', '-addext', 'extendedKeyUsage=codeSigning');
const bundle = '_expo/static/js/ios/index-' + 'a'.repeat(32) + '.hbc';
const header = Buffer.from('c61fbc03c103191f63000000', 'hex');
const image = 'assets/' + createHash('md5').update('image').digest('hex');
const digest = bytes => createHash('sha256').update(bytes).digest('base64url');

// Creates a certificate for `privateKey`, piped through `cat` because Linux cannot reopen Node's stdin socket as /dev/stdin.
function selfSigned(...args) {
  return new X509Certificate(execFileSync('sh', ['-c', 'cat | openssl req -new -x509 -sha256 -key /dev/stdin "$@"', 'sh', ...args],
    {input: privateKey.export({type: 'pkcs8', format: 'pem'})}));
}

function fixture(t, ext = 'png') {
  const dir = mkdtempSync(join(tmpdir(), 'ios-release-'));
  t.after(() => rmSync(dir, {force: true, recursive: true}));
  mkdirSync(join(dir, '_expo/static/js/ios'), {recursive: true});
  mkdirSync(join(dir, 'assets'));
  writeFileSync(join(dir, bundle), Buffer.concat([header, Buffer.from('New label')]));
  writeFileSync(join(dir, image), 'image');
  writeFileSync(join(dir, 'metadata.json'), JSON.stringify({version: 0, bundler: 'metro',
    fileMetadata: {ios: {bundle, assets: [{path: image, ext}]}}}));
  writeFileSync(join(dir, 'candidate.json'), JSON.stringify({commit, ...record}));
  return dir;
}

test('build 6 and ordinary local builds have no delivery, release binds sign-in host and runtime', () => {
  assert.equal(configure({config}).updates.enabled, false);
  Object.assign(process.env, env);
  try {
    const {updates, runtimeVersion: runtime} = configure({config});
    assert.equal(runtime, runtimeVersion);
    assert.equal(updates.url, origin + '/ios/manifest');
    assert.equal(updates.fallbackToCacheTimeout, 0);
    assert.equal(updates.useEmbeddedUpdate, true);
    assert.equal(updates.checkAutomatically, 'NEVER');
    assert.ok(updates.codeSigningCertificate);
    assert.equal(updates.requestHeaders, undefined);
    for (const buildNumber of ['6', '10000000000']) {
      assert.throws(() => configure({config: {ios: {...config.ios, buildNumber}}}));
    }
    process.env.EXPO_PUBLIC_TABLE_URL = 'https://foreign.invalid';
    assert.throws(() => configure({config}));
  } finally {
    for (const name of Object.keys(env)) delete process.env[name];
  }
});

test('routing checks the complete native baseline diff independently of eligibility approval', () => {
  const candidate = {commit, ...record};
  const changed = ['mobile/src/UI.tsx'];
  assert.equal(route(record, candidate, changed), 'eligible');
  assert.equal(route(record, candidate, ['mobile/src/design.ts']), 'eligible');
  assert.equal(route(record, candidate, ['mobile/src/boardArt.ts', 'mobile/src/art/board/steel.png']), 'eligible');
  assert.equal(route(record, candidate, ['mobile/README.md']), 'skip');
  assert.equal(route(record, candidate, ['mobile/cloudflare/table.mjs']), 'skip');
  assert.equal(route(record, candidate, [...changed, 'mobile/package-lock.json']), 'native');
  assert.equal(route(record, candidate, [...changed, 'mobile/ios/Info.plist']), 'native');
  assert.equal(route(record, candidate, ['mobile/src/game.ts']), 'native');
  assert.equal(route(record, {...candidate, fingerprint: 'd'.repeat(64)}, changed), 'native');
  assert.equal(route(record, {...candidate, build: '8'}, changed), 'native');
  assert.equal(route(undefined, candidate, changed), 'native');
});

test('every kind of image and font the app ships can be released', t => {
  const kinds = new Set(readdirSync(new URL('../src/art', import.meta.url), {recursive: true}).flatMap(name => /\.(\w+)$/.exec(name)?.[1] ?? []));
  assert.ok(kinds.has('png'));
  for (const ext of kinds) assert.ok(readExport(fixture(t, ext)).payload.assets[0].contentType, ext);
});

test('only regular files inside the approved export can be signed', t => {
  const dir = fixture(t);
  renameSync(join(dir, 'assets'), join(dir, 'outside'));
  symlinkSync('outside', join(dir, 'assets'), 'dir');
  assert.throws(() => readExport(dir), /symbolic link/);
});

function setup(t) {
  const files = new Map();
  const writes = [];
  const candidate = readExport(fixture(t));
  const storage = {
    async put(key, body, ttl) {
      writes.push({key, ttl});
      files.set(key, Buffer.from(body));
    },
    async get(key) { return files.get(key); },
  };
  const release = {candidate, certificate, privateKey, storage, runtimeVersion, writesLeft: 1000, bytesLeft: 1e9};
  return {files, writes, release};
}

test('publishes the signed manifest last and authenticates a visible change, including every asset', async t => {
  const {release, files, writes} = setup(t);
  await publish(release);
  const last = writes.at(-1);
  assert.equal(last.key, runtimeVersion + '/manifest');
  assert.equal(writes.length, 3);
  assert.ok(writes.slice(0, -1).every(file => file.ttl > last.ttl));
  const {manifest, signature} = JSON.parse(files.get(last.key));
  const valid = text => verify('sha256', Buffer.from(text), certificate.publicKey, Buffer.from(signature, 'base64'));
  assert.ok(valid(manifest));
  assert.equal(valid(manifest.replace(runtimeVersion, 'terraformars-ios-8')), false);
  const update = JSON.parse(manifest);
  assert.equal(update.runtimeVersion, runtimeVersion);
  const get = asset => files.get(runtimeVersion + '/' + asset.url.slice((origin + '/ios/').length));
  for (const asset of [update.launchAsset, ...update.assets]) {
    assert.equal(digest(get(asset)), asset.hash);
    assert.notEqual(digest(Buffer.from('truncated')), asset.hash);
  }
  assert.equal(get(update.launchAsset).subarray(header.length).toString(), 'New label');
  assert.equal(get(update.assets[0]).toString(), 'image');
});

test('interrupted, missing and corrupt writes leave the old manifest available', async t => {
  for (const mode of ['missing', 'truncated', 'interrupted']) {
    const {release, files} = setup(t);
    const key = runtimeVersion + '/manifest';
    files.set(key, Buffer.from('old'));
    release.storage.get = async () => {
      if (mode === 'interrupted') throw Error('network');
      if (mode === 'truncated') return Buffer.from('bad');
    };
    await assert.rejects(publish(release));
    assert.equal(files.get(key).toString(), 'old');
  }
});

test('wrong key, expired trust, low quota or insufficient recovery headroom fail before writes', async t => {
  const {release, writes} = setup(t);
  for (const override of [
    {privateKey: generateKeyPairSync('rsa', {modulusLength: 2048}).privateKey},
    {now: Date.parse(certificate.validTo) + 1},
    {bytesLeft: 1},
    {writesLeft: 4},
    {writesLeft: NaN},
  ]) {
    await assert.rejects(publish({...release, ...override}));
    assert.deepEqual(writes, []);
  }
});

test('publishing requires the approved export, canonical main and the entire history since the installed build', async t => {
  const candidate = readExport(fixture(t));
  const approval = commit + ':' + candidate.digest;
  const comparison = {status: 'ahead', merge_base_commit: {sha: record.revision}, files: [{filename: 'mobile/src/UI.tsx'}]};
  const requests = [];
  let head = commit;
  t.mock.method(globalThis, 'fetch', async url => {
    requests.push(url);
    return Response.json(url.endsWith('/commits/main') ? {sha: head} : comparison);
  });
  await assert.rejects(approvedRoute(record, candidate, '', record.revision));
  await assert.rejects(approvedRoute(record, candidate, commit + ':' + '0'.repeat(64), record.revision));
  await assert.rejects(approvedRoute(record, candidate, approval, undefined));
  assert.equal(requests.length, 0);
  assert.equal(await approvedRoute(record, candidate, approval, record.revision), 'eligible');
  assert.ok(requests.every(url => url.startsWith('https://api.github.com/repos/dennis-ling-yt/terraforming-mars/')));
  head = 'd'.repeat(40);
  await assert.rejects(approvedRoute(record, candidate, approval, record.revision));
  head = commit;
  comparison.files[0].previous_filename = 'mobile/package.json';
  assert.equal(await approvedRoute(record, candidate, approval, record.revision), 'native');
  comparison.files = Array(300).fill({filename: 'mobile/src/UI.tsx'});
  await assert.rejects(approvedRoute(record, candidate, approval, record.revision));
  comparison.status = 'diverged';
  comparison.files.length = 1;
  await assert.rejects(approvedRoute(record, candidate, approval, record.revision));
});

test('KV writer refuses another app, fails on rejected writes and never follows redirects', async t => {
  const config = {MARS_KV_NAMESPACE: 'b'.repeat(32), MARS_CF_ACCOUNT: 'a'.repeat(32), MARS_KV_TOKEN: 'test'};
  let title = 'other';
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(options.redirect, 'error');
    assert.ok(url.startsWith('https://api.cloudflare.com/client/v4/accounts/' + config.MARS_CF_ACCOUNT + '/storage/kv/namespaces/' + config.MARS_KV_NAMESPACE));
    return options.method === 'PUT' ? Response.json({success: false}) : Response.json({success: true, result: {title}});
  });
  await assert.rejects(kvStorage(config));
  title = 'terraformars-ios-updates';
  const kv = await kvStorage(config);
  await assert.rejects(kv.put('key', Buffer.from('synthetic'), 3600));
});

test('rejects a different Hermes bytecode version, symlink roots and mislabeled assets', t => {
  const dir = fixture(t);
  symlinkSync('.', join(dir, 'link'));
  assert.throws(() => readExport(join(dir, 'link')));
  writeFileSync(join(dir, image), 'changed');
  assert.throws(() => readExport(dir));
  writeFileSync(join(dir, image), 'image');
  writeFileSync(join(dir, bundle), Buffer.alloc(20));
  assert.throws(() => readExport(dir));
});

test('a revoked approval or a newer main before the last write leaves only inert assets', async t => {
  const {release, writes} = setup(t);
  await assert.rejects(publish({...release, beforeCommit() { throw Error('stale'); }}));
  assert.equal(writes.length, 2);
  assert.ok(writes.every(write => !write.key.endsWith('manifest')));
});

test('export only from a clean, current friend main and with a new native build', () => {
  const current = {origin: 'https://github.com/dennis-ling-yt/terraforming-mars', branch: 'main', sha: commit,
    main: commit, status: '', build: '7'};
  assert.doesNotThrow(() => source(current));
  for (const mismatch of [{origin: 'https://github.com/terraforming-mars/terraforming-mars'}, {branch: 'pr'},
    {main: record.revision}, {status: 'M mobile/src/UI.tsx'}, {build: '6'}]) {
    assert.throws(() => source({...current, ...mismatch}));
  }
});

test('the trusted command cannot publish a bare export, missing approval or unconfirmed free capacity', t => {
  const dir = fixture(t);
  const run = (...args) => execFileSync(process.execPath, ['scripts/ios-release.mjs', ...args], {
    cwd: new URL('../', import.meta.url), stdio: 'pipe', env: {}, encoding: 'utf8',
  });
  const candidate = readExport(dir);
  const report = JSON.parse(run('inspect', dir));
  assert.equal(report.approval, commit + ':' + candidate.digest);
  assert.equal(report.writes, 3);
  assert.equal(report.phoneRequests, 4);
  assert.equal(report.publisherRequests, 6);
  assert.throws(() => run(dir));
  assert.throws(() => run('publish', dir));
  assert.throws(() => run('publish', dir, report.approval));
});

test('skip server-only work after a release, allow a complete revert and reject a rewind', async t => {
  const candidate = readExport(fixture(t));
  const previous = 'd'.repeat(40);
  const approval = commit + ':' + candidate.digest;
  const ui = [{filename: 'mobile/src/UI.tsx'}];
  const server = [{filename: 'mobile/server/index.mjs'}];
  let files = ui;
  let changes = server;
  let status = 'ahead';
  t.mock.method(globalThis, 'fetch', async url => {
    if (url.endsWith('/commits/main')) return Response.json({sha: commit});
    const first = url.includes(record.revision);
    return Response.json({status: first ? 'ahead' : status, merge_base_commit: {sha: first ? record.revision : previous},
      files: first ? files : changes});
  });
  const decide = () => approvedRoute(record, candidate, approval, previous);
  assert.equal(await decide(), 'skip');
  files = [];
  changes = ui;
  const decision = await decide();
  assert.equal(decision, 'recovery');
  const {release} = setup(t);
  await publish({...release, decision, writesLeft: 3});
  files = server;
  assert.equal(await decide(), 'recovery');
  changes = [{filename: 'mobile/src/game.ts'}];
  assert.equal(await decide(), 'native');
  status = 'behind';
  await assert.rejects(decide());
});

test('normal release reserves enough to restore the larger native export, then recovery can use it', async t => {
  const {release, writes} = setup(t);
  const reserve = {writes: 4, bytes: 100000};
  await assert.rejects(publish({...release, writesLeft: 6, reserve}));
  await assert.rejects(publish({...release, bytesLeft: 100000, reserve}));
  assert.equal(writes.length, 0);
  await publish({...release, writesLeft: 7, reserve});
  await publish({...release, writesLeft: 4, reserve, decision: 'recovery'});
  assert.equal(writes.length, 6);
});

test('a code signing certificate missing digital signature usage fails before publication', async t => {
  const {release, writes} = setup(t);
  const invalid = selfSigned('-subj', '/CN=Test', '-days', '1', '-addext', 'extendedKeyUsage=codeSigning');
  await assert.rejects(publish({...release, certificate: invalid}));
  assert.equal(writes.length, 0);
});
