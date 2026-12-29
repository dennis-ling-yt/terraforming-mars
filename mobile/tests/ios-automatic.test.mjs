import {generateKeyPairSync} from 'node:crypto';
import test from 'node:test';
import assert from 'node:assert/strict';
import configure from '../app.config.js';
import {readFileSync, mkdtempSync, rmSync, existsSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {validation, locked, deliver, decision, agent, checkDelivery, signingKey} from '../scripts/ios-automatic.mjs';

test('the standard app stays in portrait on both native platforms', t => {
  const config = JSON.parse(readFileSync(new URL('../app.json', import.meta.url))).expo;
  const env = process.env;
  t.after(() => { process.env = env; });
  process.env = {};
  assert.equal(configure({config}).orientation, 'portrait');
});

test('the next native build can opt into the signed receiver and still boots embedded', () => {
  const config = JSON.parse(readFileSync(new URL('../app.json', import.meta.url))).expo;
  Object.assign(process.env, {EXPO_PUBLIC_TABLE_URL: 'https://mars-table-beta.dennislingyt.workers.dev',
    EXPO_PUBLIC_MARS_BETA: '1', EXPO_PUBLIC_APNS_ENVIRONMENT: 'production', MARS_IOS_UPDATES: '1'});
  const app = configure({config});
  assert.equal(app.orientation, 'portrait');
  assert.equal(app.ios.entitlements['aps-environment'], 'production');
  assert.equal(app.runtimeVersion, 'terraformars-ios-' + config.ios.buildNumber);
  assert.equal(app.updates.checkAutomatically, 'NEVER');
  assert.equal(app.updates.useEmbeddedUpdate, true);
  assert.equal(app.updates.codeSigningCertificate, './ios-updates.pem');
});

const repo = 'dennis-ling-yt/terraforming-mars';
const commit = 'a'.repeat(40);
const run = {id: 42, workflow_id: 464355607, path: '.github/workflows/terraformars.yml', head_branch: 'main',
  head_sha: commit, event: 'push', run_attempt: 2, head_repository: {full_name: repo},
  repository: {full_name: repo}, status: 'completed', conclusion: 'success'};
const job = {name: 'Terraformars validation', run_id: 42, run_attempt: 2, head_sha: commit, conclusion: 'success'};

test('only the exact main push and successful attempt count', () => {
  assert.deepEqual(validation(commit, [run], [job]), {run: 42, attempt: 2});
  for (const change of [{event: 'pull_request'}, {head_sha: 'f'.repeat(40)}, {id: 1}, {workflow_id: 1},
    {path: 'other'}, {head_branch: 'other'}, {head_repository: {full_name: 'other'}}, {conclusion: 'failure'}]) {
    assert.throws(() => validation(commit, [{...run, ...change}], [job]));
  }
  for (const jobs of [[], [job, job], [{...job, run_attempt: 1}], [{...job, conclusion: 'skipped'}]]) {
    assert.throws(() => validation(commit, [run], jobs));
  }
});

const info = {commit, build: '7', runtimeVersion: 'terraformars-ios-7', fingerprint: 'd'.repeat(64)};
const record = {...info, revision: 'b'.repeat(40)};
const last = {commit: 'c'.repeat(40), runtimeVersion: info.runtimeVersion, createdAt: 1};
const ui = ['mobile/src/UI.tsx'];

test('cumulative native and previous changes gate recovery, skips and release', () => {
  assert.equal(decision(record, info, ui, ui), 'eligible');
  assert.equal(decision(record, info, ui, []), 'skip');
  assert.equal(decision(record, info, [...ui, '.github/terraformars/README.md'], ui), 'eligible');
  assert.equal(decision(record, info, [], ui), 'recovery');
  for (const file of ['mobile/src/App.tsx', 'mobile/app.json', 'mobile/package-lock.json', 'src/server/Game.ts',
    '.github/workflows/terraformars.yml', '.github/terraformars/release.mjs', 'mobile/src/game.ts']) {
    assert.equal(decision(record, info, [file, ...ui], ui), 'native', file);
    assert.equal(decision(record, info, ui, [file, ...ui]), 'native', file);
  }
});

function directory(t) {
  const dir = mkdtempSync(join(tmpdir(), 'ota-test-'));
  t.after(() => rmSync(dir, {recursive: true, force: true}));
  return dir;
}

test('a concurrent run and an interrupted writer both stop before publishing', async t => {
  const dir = directory(t);
  await locked(dir, async () => {
    await assert.rejects(locked(dir, assert.fail), /EEXIST/);
  });
  writeFileSync(join(dir, 'pending.json.next'), '{}');
  await assert.rejects(locked(dir, assert.fail), /pending/i);
  rmSync(join(dir, 'pending.json.next'));
  writeFileSync(join(dir, 'pending.json'), '{}');
  await assert.rejects(locked(dir, assert.fail), /pending/i);
});

test('an interrupted write records the exact phase and never advances the published record', async t => {
  for (const phase of ['assets', 'manifest', 'complete']) {
    const dir = directory(t);
    const state = name => join(dir, name + '.json');
    const contents = name => JSON.parse(readFileSync(state(name)));
    writeFileSync(state('published'), JSON.stringify(last));
    const candidate = {info, digest: '1'.repeat(64)};
    const send = async ({beforeUpload, beforeCommit}) => {
      beforeUpload();
      assert.equal(contents('pending').phase, 'assets');
      if (phase === 'assets') throw Error('partial');
      await beforeCommit();
      assert.equal(contents('pending').phase, 'manifest');
      if (phase === 'manifest') throw Error('partial');
    };
    const attempt = deliver(dir, candidate, 100, async () => {}, send);
    if (phase === 'complete') {
      await attempt;
      assert.equal(contents('published').commit, commit);
      assert.equal(existsSync(state('pending')), false);
    } else {
      await assert.rejects(attempt, /partial/);
      assert.equal(contents('pending').digest, candidate.digest);
      assert.equal(contents('pending').phase, phase);
      assert.deepEqual(contents('published'), last);
    }
  }
});

test('the user schedule can prepare but never authorize an export', () => {
  const schedule = agent('/opt/node/bin/node', '/opt/homebrew/bin/docker');
  assert.deepEqual(schedule.ProgramArguments.slice(2), ['prepare']);
  assert.equal(schedule.StartInterval, 900);
  assert.ok(schedule.EnvironmentVariables.PATH.startsWith('/opt/homebrew/opt/openssl@3/bin:'));
  assert.equal(JSON.stringify(schedule).includes('approve'), false);
});

test('a failed preflight has no pending writes to reconcile', async t => {
  const dir = directory(t);
  await assert.rejects(deliver(dir, {info}, 100, assert.fail, async () => { throw Error('quota'); }), /quota/);
  assert.equal(existsSync(join(dir, 'pending.json')), false);
});

test('the active Worker must deny anonymous downloads on a configured route', async t => {
  for (const status of [404, 200, 403]) {
    const mock = t.mock.method(globalThis, 'fetch', async (url, options) => {
      assert.equal(url, 'https://mars-table-beta.dennislingyt.workers.dev/ios/manifest');
      assert.equal(options.headers['expo-runtime-version'], info.runtimeVersion);
      assert.equal(options.redirect, 'error');
      return new Response(null, {status, headers: {'Cache-Control': 'private, no-store'}});
    });
    if (status === 403) await checkDelivery(info.runtimeVersion);
    else await assert.rejects(checkDelivery(info.runtimeVersion));
    mock.mock.restore();
  }
});

test('a single-line Keychain value restores the exact signing key', () => {
  const {privateKey} = generateKeyPairSync('rsa', {modulusLength: 2048});
  const pem = privateKey.export({type: 'pkcs8', format: 'pem'});
  const encoded = Buffer.from(pem).toString('base64');
  assert.ok(signingKey(encoded).equals(privateKey));
  assert.throws(() => signingKey(pem));
  assert.throws(() => signingKey(encoded + '!'));
});
