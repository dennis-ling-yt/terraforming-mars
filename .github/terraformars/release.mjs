import {appendFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {pathToFileURL} from 'node:url';

const repo = 'dennis-ling-yt/terraforming-mars';
const service = 'https://mars-table-beta.dennislingyt.workers.dev/health';
// Start automation at the reviewed source snapshot. The setup commit must never ship the
// accumulated difference between the last manual release and this revision.
const start = '278f2a99f4fda1636f2184281958acf5cab52361';
const valid = /^[0-9a-f]{40}$/;

export function baseline(release) {
  if (release === 'beta-10') return start;
  if (/^gh-[0-9a-f]{40}$/.test(release)) return release.slice(3);
  throw Error('Unknown live release. Reconcile the deployment baseline before publishing.');
}

// The beta bundle also imports mobile logic. The Worker input test checks
// this list against esbuild, including transitive imports and card data.
const shared = new Set([
  'card-data.json', 'cardFacts.ts', 'cardGuide.ts', 'cards.ts', 'computers.ts',
  'decisions.ts', 'design.ts', 'director.ts', 'effects-actions.ts', 'effects-automated.ts',
  'effects-opening.ts', 'effects.ts', 'game.ts', 'invite.ts', 'promptWords.ts', 'standings.ts', 'turnGuide.ts',
].map(file => 'mobile/src/' + file));

export function route(files) {
  let worker = false;
  for (const path of files) {
    if (/\.md$/i.test(path) || path.startsWith('mobile/cloudflare/test/')) continue;
    // Keep credentials, update delivery and deployment inputs behind owner review.
    if (/^package(-lock)?\.json$/.test(path) ||
        /^mobile\/cloudflare\/(passwords|owner-invite|updates|build(-beta)?)\.mjs$/.test(path) ||
        /^mobile\/cloudflare\/(wrangler.*|package(-lock)?\.json)$/.test(path)) return 'review';
    if (shared.has(path) || /^src\/(server|common)\//.test(path) ||
        /^mobile\/cloudflare\//.test(path) || /^mobile\/server\/(log|turns)\.mjs$/.test(path)) worker = true;
  }
  return worker ? 'publish' : 'skip';
}

export function deploymentMode(files, bind) {
  const mode = route(files);
  if (bind === 'true' || (mode === 'publish' && files.some(path =>
    /^\.github\/workflows\/terraformars(-ota(-publish)?)?\.yml$/.test(path) ||
    /^\.github\/terraformars\/(bindings|release|ota(-friends|-pilot)?)\.mjs$/.test(path) ||
    /^mobile\/scripts\/ios-(release|automatic)\.mjs$/.test(path)))) return 'review';
  return mode;
}

export function authorize(mode, env) {
  if (env.GITHUB_REPOSITORY !== repo || env.GITHUB_REF !== 'refs/heads/main' ||
      !valid.test(env.GITHUB_SHA)) return false;
  if (env.GITHUB_EVENT_NAME === 'push') return mode === 'publish';
  return env.GITHUB_EVENT_NAME === 'workflow_dispatch' && mode !== 'skip' &&
    env.GITHUB_ACTOR === 'dennis-ling-yt' && env.GITHUB_TRIGGERING_ACTOR === env.GITHUB_ACTOR &&
    env.APPROVED_SHA === env.GITHUB_SHA;
}

async function live() {
  const response = await fetch(service, {redirect: 'error', signal: AbortSignal.timeout(10000)});
  if (response.status !== 200 || response.headers.get('cache-control') !== 'no-store') throw Error('Worker health check failed');
  const info = await response.json();
  if (info.service !== 'mars-table' || typeof info.release !== 'string') throw Error('Unexpected service');
  return info.release;
}

async function current() {
  const res = await fetch('https://api.github.com/repos/' + repo + '/git/ref/heads/main', {
    headers: {Authorization: 'Bearer ' + process.env.GH_TOKEN},
    redirect: 'error', signal: AbortSignal.timeout(10000),
  });
  if (!res.ok) throw Error('Cannot verify main');
  return (await res.json()).object.sha === process.env.GITHUB_SHA;
}

const output = (key, value) => appendFileSync(process.env.GITHUB_OUTPUT, key + '=' + value + '\n');
async function plan() {
  if (!await current()) return console.log('Superseded by a newer commit.');
  const from = baseline(await live());
  const sha = process.env.GITHUB_SHA;
  if (!valid.test(sha)) throw Error('Invalid candidate');
  execFileSync('git', ['merge-base', '--is-ancestor', from, sha]);
  // Check both sides of renames. Include pending server changes from previous failed runs.
  const files = execFileSync('git', ['diff', '--no-renames', '--name-only', '-z', from, sha], {encoding: 'utf8'}).split('\0');
  const mode = deploymentMode(files, process.env.BIND_UPDATES);
  if (from === start) {
    appendFileSync(process.env.GITHUB_STEP_SUMMARY, 'The comparison starts at automation setup. Review the entire Worker before replacing beta-10.\n\n');
  }
  const allowed = authorize(mode, process.env);
  const summary = allowed ? 'Publish the tested Worker.' : mode === 'skip' ? 'No pending Worker changes.' :
    'Worker held. Review the pending diff, then dispatch on main as owner with its full commit SHA.';
  appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary + '\n\nhttps://github.com/' + repo + '/compare/' + from + '...' + sha + '\n');
  console.log(summary);
  output('base', from);
  output('deploy', allowed);
}

async function main(command) {
  if (command === 'plan') return plan();
  if (command === 'check') {
    if (baseline(await live()) !== process.env.EXPECTED_BASE) throw Error('Live Worker changed. Re-run the workflow.');
    output('ready', await current());
    return;
  }
  if (command === 'verify') {
    for (let i = 0; i < 12; i++) {
      if (i) await new Promise(resolve => setTimeout(resolve, 5000));
      const release = await live().catch(() => null);
      if (release === 'gh-' + process.env.GITHUB_SHA) return console.log('Verified live Worker ' + release);
    }
    throw Error('Published revision not confirmed. Inspect Cloudflare before retrying.');
  }
  throw Error('Unknown command');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main(process.argv[2]);
