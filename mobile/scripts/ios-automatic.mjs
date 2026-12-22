// Install reviewed files outside the clone. Only the disposable container sees the candidate source.
import {execFileSync} from 'node:child_process';
import {createHash, createPrivateKey, X509Certificate} from 'node:crypto';
import {existsSync, mkdirSync, readFileSync, renameSync, rmSync, unlinkSync, writeFileSync} from 'node:fs';
import {userInfo} from 'node:os';
import {dirname, join} from 'node:path';
import {createInterface} from 'node:readline/promises';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {route as workerRoute} from '../../.github/terraformars/release.mjs';
import {check, checkCapacity, combine, github, inspect, isCommit, kvStorage, origin, publish, readExport, request, route} from './ios-release.mjs';

const repo = 'dennis-ling-yt/terraforming-mars';
const root = fileURLToPath(new URL('.', import.meta.url));
const workflow = '.github/workflows/terraformars.yml';
const image = 'node@sha256:a5ad957cf0f92452b28bf3bdc9ef1094070a18408402d3cdd6f5afd38ceb6413';
const json = path => JSON.parse(readFileSync(path));
const save = (path, data) => writeFileSync(path, JSON.stringify(data), {flag: 'wx', flush: true});

export function agent(node, docker) {
  return {Label: 'terraformars.prepare', RunAtLoad: true, StartInterval: 900,
    ProgramArguments: [node, fileURLToPath(import.meta.url), 'prepare'],
    EnvironmentVariables: {PATH: '/opt/homebrew/opt/openssl@3/bin:' + dirname(docker) + ':/usr/bin:/bin'}};
}

export function signingKey(encoded) {
  const pem = Buffer.from(encoded, 'base64');
  check(pem.toString('base64') === encoded, 'Expected a single-line base64 key');
  return createPrivateKey(pem);
}

export function validation(commit, runs, jobs) {
  const [run] = runs;
  check(runs.length === 1 && run.workflow_id === 464355607 && run.path === workflow &&
    run.repository.full_name === repo && run.head_repository.full_name === repo &&
    run.head_sha === commit && run.head_branch === 'main' && run.event === 'push' &&
    run.status === 'completed' && run.conclusion === 'success' &&
    Number.isSafeInteger(run.id) && Number.isSafeInteger(run.run_attempt), 'Expected successful Terraformars main run');
  const matches = jobs.filter(job => job.name === 'Terraformars validation');
  const job = matches[0];
  check(matches.length === 1 && job.run_id === run.id && job.run_attempt === run.run_attempt &&
    job.head_sha === commit && job.conclusion === 'success', 'Check validation for this attempt');
  return {run: run.id, attempt: run.run_attempt};
}

export function decision(record, info, baseline, changes) {
  if ([...baseline, ...changes].some(path => path === workflow || (path.startsWith('.github/terraformars/') && !path.endsWith('.md')) ||
    /^(src\/(common|server)\/|package(-lock)?\.json$)/.test(path))) return 'native';
  return combine(route(record, info, baseline), route(record, info, changes));
}

export async function locked(dir, run) {
  const lock = join(dir, 'publishing');
  save(lock, {pid: process.pid, action: process.argv[2] === 'approve' ? 'approve' : 'prepare'});
  try {
    check(!existsSync(join(dir, 'pending.json')) && !existsSync(join(dir, 'pending.json.next')), 'Reconcile pending release first');
    return await run();
  } finally {
    unlinkSync(lock);
  }
}

export async function deliver(dir, candidate, createdAt, recheck, send) {
  const pending = join(dir, 'pending.json');
  const {commit, runtimeVersion} = candidate.info;
  const state = {commit, runtimeVersion, createdAt, digest: candidate.digest};
  await send({beforeUpload: () => save(pending, {...state, phase: 'assets'}), beforeCommit: async () => {
    await recheck();
    save(pending + '.next', {...state, phase: 'manifest'});
    renameSync(pending + '.next', pending);
  }});
  renameSync(pending, join(dir, 'published.json'));
}

function git(...args) {
  return execFileSync('/usr/bin/git', args, {cwd: join(root, 'mirror.git'), timeout: 600000, maxBuffer: 32_000_000,
    env: {PATH: '/usr/bin:/bin', GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null', GIT_TERMINAL_PROMPT: '0'}});
}

function changed(from, to) {
  check(isCommit(from) && isCommit(to), 'Expected full revisions');
  git('merge-base', '--is-ancestor', from, to);
  return git('diff', '--no-renames', '--name-only', '-z', from, to).toString().split('\0').slice(0, -1);
}

export async function checkDelivery(runtime) {
  const response = await fetch(origin + '/ios/manifest', {redirect: 'error', signal: AbortSignal.timeout(10000),
    headers: {'expo-platform': 'ios', 'expo-protocol-version': '1', 'expo-runtime-version': runtime}});
  check(response.status === 403 && response.headers.get('cache-control') === 'private, no-store', 'Check private delivery');
}

async function evidence(commit, runtime) {
  const api = async path => (await request(github + path)).json();
  const {workflow_runs: runs, total_count: count} = await api('/actions/workflows/terraformars.yml/runs?event=push&branch=main&head_sha=' + commit);
  check(count === 1 && runs.length === 1, 'Missing or ambiguous run');
  const {id, run_attempt: attempt} = runs[0];
  check(Number.isSafeInteger(id) && Number.isSafeInteger(attempt), 'Invalid attempt');
  const {jobs, total_count: total} = await api('/actions/runs/' + id + '/attempts/' + attempt + '/jobs');
  check(total === jobs.length, 'Incomplete jobs');
  const verified = validation(commit, runs, jobs);
  const response = await request(origin + '/health');
  const {service, release} = await response.json();
  check(response.headers.get('cache-control') === 'no-store' && service === 'mars-table' &&
    /^gh-[0-9a-f]{40}$/.test(release) && workerRoute(changed(release.slice(3), commit)) === 'skip',
  'Worker compatibility not verified');
  await checkDelivery(runtime);
  check((await api('/git/ref/heads/main')).object.sha === commit, 'Main moved');
  return {...verified, release};
}

export function build(dir, archive, certificate, info) {
  mkdirSync(dir);
  execFileSync('docker', ['run', '--rm', '-i', '--platform', 'linux/amd64', '--user', 'node',
    '--cap-drop=ALL', '--security-opt=no-new-privileges', '--workdir', '/home/node',
    '--mount', 'type=bind,src=' + dir + ',dst=/output', '-e', 'CI=1', '-e', 'EXPO_NO_DOTENV=1',
    '-e', 'EXPO_NO_TELEMETRY=1', '-e', 'MARS_IOS_UPDATES=1', '-e', 'EXPO_PUBLIC_MARS_BETA=1',
    '-e', 'EXPO_PUBLIC_APNS_ENVIRONMENT=production', '-e', 'EXPO_PUBLIC_TABLE_URL=' + origin,
    '-e', 'PUBLIC_CERT=' + certificate.toString(), image, 'timeout', '-k', '5s', '9m', 'sh', '-ec', [
      'tar -xf -',
      'printf "%s" "$PUBLIC_CERT" > ios-updates.pem',
      'npm ci --ignore-scripts --no-audit --no-fund',
      'node_modules/.bin/expo export --platform ios --max-workers 2 --output-dir dist',
      'cp -R dist/. /output/',
    ].join('\n')], {input: archive, timeout: 600000, stdio: ['pipe', 'ignore', 'ignore']});
  save(join(dir, 'candidate.json'), info);
  return readExport(dir);
}

async function automatic(action, approval, bytesLeft, writesLeft) {
  check(['prepare', 'approve'].includes(action) && process.versions.node.startsWith('26.'), 'Use Node 26');
  const record = json(join(root, 'record.json'));
  const last = json(join(root, 'published.json'));
  const certificate = new X509Certificate(readFileSync(join(root, 'ios-updates.pem')));
  check(certificate.fingerprint256 === record.certificate && last.runtimeVersion === record.runtimeVersion &&
    Number.isSafeInteger(last.createdAt) && last.createdAt < Date.now() &&
    Number.isSafeInteger(record.reserve.writes) && record.reserve.writes > 0 &&
    Number.isSafeInteger(record.reserve.bytes) && record.reserve.bytes > 0, 'Check native record');
  git('fetch', '--quiet', '--no-tags', 'https://github.com/' + repo + '.git', 'refs/heads/main:refs/remotes/origin/main');
  const commit = git('rev-parse', 'refs/remotes/origin/main').toString().trim();
  if (commit === last.commit) return console.log('Already current');
  const baseline = changed(record.revision, commit);
  const changes = changed(last.commit, commit);
  const tree = commit + ':mobile';
  const inputs = ['app.json', 'app.config.js', 'package.json', 'package-lock.json', 'icon.png', 'index.ts', 'tsconfig.json'];
  const buildNumber = JSON.parse(git('show', tree + '/app.json')).expo.ios.buildNumber;
  const fingerprint = createHash('sha256').update(git('ls-tree', tree, '--', ...inputs).toString().trim()).digest('hex');
  const info = {commit, build: buildNumber, runtimeVersion: 'terraformars-ios-' + buildNumber, fingerprint,
    certificate: certificate.fingerprint256};
  const mode = decision(record, info, baseline, changes);
  if (mode === 'native' || mode === 'skip') return console.log(mode);
  const proof = {...await evidence(commit, info.runtimeVersion), commit, last, mode};
  const ready = join(root, 'ready.json');
  const dir = join(root, 'export');
  const previous = existsSync(ready) && json(ready);
  const same = previous && JSON.stringify(previous.proof) === JSON.stringify(proof);
  if (!same && action === 'prepare') {
    rmSync(ready, {force: true});
    rmSync(dir, {recursive: true, force: true});
    const candidate = build(dir, git('archive', tree, '--', ...inputs, 'src'), certificate, info);
    save(ready, {proof, digest: candidate.digest});
  }
  const candidate = readExport(dir);
  const report = inspect(candidate);
  check(JSON.stringify(candidate.info) === JSON.stringify(info) && candidate.digest === json(ready).digest, 'Export changed');
  if (action === 'prepare') {
    const compare = from => 'https://github.com/' + repo + '/compare/' + from + '...' + commit;
    console.log(JSON.stringify({...report, proof, installed: compare(record.revision), previous: compare(last.commit)}));
    return;
  }
  check(same && approval === report.approval && process.stdin.isTTY && process.stdout.isTTY, 'Review the current export first');
  checkCapacity(report.writes, report.record.reserve.bytes, mode, record.reserve, Number(bytesLeft), Number(writesLeft));
  console.log(JSON.stringify({proof, report, bytesLeft, writesLeft}));
  const prompt = createInterface({input: process.stdin, output: process.stdout});
  const timeout = AbortSignal.timeout(600000);
  try {
    check(await prompt.question('Reviewed correction, pilot, distribution rights, isolated KV and free limits verified? Type publish: ', {signal: timeout}) === 'publish', 'Cancelled');
  } finally {
    prompt.close();
  }
  async function recheck() {
    const current = {...await evidence(commit, info.runtimeVersion), commit, last: json(join(root, 'published.json')), mode};
    check(!timeout.aborted && Date.now() > last.createdAt && Date.now() < Date.parse(certificate.validTo) &&
      JSON.stringify(current) === JSON.stringify(proof), 'Review expired or superseded');
  }
  await recheck();
  check(execFileSync('openssl', ['version'], {encoding: 'utf8'}).startsWith('OpenSSL 3.'), 'Use OpenSSL 3');
  const secret = name => execFileSync('/usr/bin/security', ['find-generic-password', '-a', userInfo().username, '-s', 'claude-local-terraformars-' + name, '-w'],
    {encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore']}).trim();
  const storage = await kvStorage({MARS_CF_ACCOUNT: secret('account'), MARS_KV_NAMESPACE: secret('namespace'), MARS_KV_TOKEN: secret('kv')});
  const privateKey = signingKey(secret('signing'));
  await recheck();
  const now = Date.now();
  check(now > last.createdAt, 'Check publisher clock');
  await deliver(root, candidate, now, recheck, hooks => publish({...hooks, candidate, certificate, privateKey,
    runtimeVersion: record.runtimeVersion, reserve: record.reserve, decision: mode, storage, now,
    bytesLeft: Number(bytesLeft), writesLeft: Number(writesLeft)}));
  console.log('Published ' + commit);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.umask(0o077);
  try {
    if (process.argv[2] === 'agent') {
      console.log(JSON.stringify(agent(process.execPath, execFileSync('/usr/bin/which', ['docker'], {encoding: 'utf8'}).trim())));
    } else {
      await locked(root, () => automatic(...process.argv.slice(2)));
    }
  } catch {
    console.error('Held. Check preparation, validation, live Worker, approval, quota, publisher lock and pending state.');
    process.exitCode = 1;
  }
}
