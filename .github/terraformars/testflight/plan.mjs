import {appendFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {pathToFileURL} from 'node:url';
import {route} from '../release.mjs';

const repo = 'dennis-ling-yt/terraforming-mars';
const service = 'https://mars-table-beta.dennislingyt.workers.dev/health';
const environment = 'terraformars-testflight';
const commit = /^[0-9a-f]{40}$/;
function check(valid, message) {
  if (!valid) throw new Error(message);
}

export function wantsUpload(env) {
  check(env.GITHUB_REPOSITORY === repo, 'Wrong repository');
  if (env.GITHUB_EVENT_NAME === 'pull_request') return false;
  check(env.GITHUB_REF === 'refs/heads/main', 'Only main is eligible');
  if (env.GITHUB_EVENT_NAME === 'workflow_dispatch') {
    if (env.REQUEST === 'rehearse') return false;
    check(env.REQUEST === 'friends' && ['manual', 'daily'].includes(env.ENABLE),
      'Friends uploads are disabled. Configure the protected environment first.');
  } else {
    check(env.GITHUB_EVENT_NAME === 'schedule' && env.ENABLE === 'daily', 'Unexpected trigger');
  }
  check(env.GITHUB_RUN_ATTEMPT === '1', 'Start a fresh run. Never retry a potentially uploaded build.');
  return true;
}

export function mobileChange(paths) {
  return paths.some(p => p.startsWith('mobile/') && !p.endsWith('.md') &&
    !/^mobile\/(cloudflare|server|tests)\//.test(p));
}

async function get(path) {
  const response = await fetch('https://api.github.com/repos/' + repo + path, {
    headers: {Authorization: 'Bearer ' + process.env.GH_TOKEN, Accept: 'application/vnd.github+json'},
    redirect: 'error', signal: AbortSignal.timeout(20000),
  });
  check(response.ok, 'GitHub verification failed: ' + response.status);
  return response.json();
}

async function lastShipment() {
  const deployments = await get('/deployments?environment=' + environment + '&per_page=30');
  for (const d of deployments) {
    check(d.environment === environment && commit.test(d.sha), 'Unexpected deployment record');
    const states = await get('/deployments/' + d.id + '/statuses');
    if (states.some(s => s.state === 'success')) return d.sha;
  }
  throw Error('First launch requires a successful manual Friends run.');
}

function diff(before, head) {
  check(commit.test(before) && commit.test(head), 'Invalid release revision');
  execFileSync('git', ['merge-base', '--is-ancestor', before, head]);
  return execFileSync('git', ['diff', '--name-only', '--no-renames', '-z', before, head],
    {encoding:'utf8'}).split('\0').filter(Boolean);
}

export function passed(runs, head) {
  return runs.some(run => run.head_sha === head && run.event === 'push' && run.head_branch === 'main' &&
    run.head_repository?.full_name === repo && run.conclusion === 'success' && run.status === 'completed');
}

async function ready(head) {
  const current = await get('/commits/main');
  check(current.sha === head, 'Newer main detected. Start a fresh build.');
  const result = await get('/actions/workflows/terraformars.yml/runs?branch=main&event=push&head_sha=' + head);
  check(passed(result.workflow_runs, head), 'Wait for successful Terraformars validation on this exact main.');
  const response = await fetch(service, {redirect:'error', signal:AbortSignal.timeout(15000)});
  check(response.ok, 'Game service unavailable');
  const live = (await response.json()).release;
  check(/^gh-[a-f0-9]{40}$/.test(live) && route(diff(live.slice(3), head)) === 'skip',
    'A server release is pending. Verify the game server before distributing the client.');
}

async function main(env) {
  const upload = wantsUpload(env);
  const head = env.GITHUB_SHA;
  if (process.argv[2] === 'recheck') {
    check(upload, 'TestFlight disabled');
    return ready(head);
  }
  let target = upload ? 'friends' : 'rehearse';
  if (env.GITHUB_EVENT_NAME === 'schedule' && !mobileChange(diff(await lastShipment(), head))) {
    target = 'skip';
  }
  if (target === 'friends') await ready(head);
  const build = 11 + Number(env.GITHUB_RUN_NUMBER);
  check(Number.isInteger(build) && build > 11 && build < 10000, 'Invalid iOS build');
  appendFileSync(env.GITHUB_OUTPUT, 'target=' + target + '\nbuild=' + build + '\n');
  appendFileSync(env.GITHUB_STEP_SUMMARY, 'TestFlight · ' + target + ' · ' +
    (target === 'skip' ? 'No iPhone changes since the last shipment.' : 'Build ' + build + ' · ' + head) + '\n');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main(process.env);
