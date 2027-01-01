// Rehearsal only. No private key, release credential, upload, phone or deployment.
import {appendFileSync, readFileSync, writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {validation} from '../../mobile/scripts/ios-automatic.mjs';
import {check, github, isCommit, readExport, request} from '../../mobile/scripts/ios-release.mjs';

const repo = 'dennis-ling-yt/terraforming-mars';
const group = 'terraformars-ota';
const environmentId = 31805747626;
const workflow = '.github/workflows/terraformars-ota.yml';
const digestPattern = /^[0-9a-f]{64}$/;

export function dispatch(env) {
  check(env.GITHUB_REPOSITORY === repo && env.GITHUB_REPOSITORY_ID === '1504671740' &&
    env.GITHUB_REF === 'refs/heads/main' && env.GITHUB_EVENT_NAME === 'workflow_dispatch' &&
    env.GITHUB_WORKFLOW_REF === repo + '/' + workflow + '@refs/heads/main' &&
    env.GITHUB_RUN_ATTEMPT === '1' && /^[1-9]\d*$/.test(env.GITHUB_RUN_ID) && isCommit(env.GITHUB_SHA),
  'Start a fresh rehearsal on the friend fork main');
}

// The owner manages release maintainers as this environment's required reviewers.
// Return their account IDs and names only while its other protections are intact.
export function maintainers(environment) {
  const rules = environment.protection_rules.filter(r => r.type === 'required_reviewers');
  const rule = rules[0];
  check(environment.id === environmentId && environment.name === group && environment.can_admins_bypass === false &&
    rules.length === 1 && rule.prevent_self_review === false && rule.reviewers.length > 0 &&
    rule.reviewers.every(({type, reviewer}) => type === 'User' && Number.isSafeInteger(reviewer.id) &&
      typeof reviewer.login === 'string' && reviewer.login), 'Check OTA approval settings');
  const people = new Map(rule.reviewers.map(({reviewer}) => [reviewer.id, reviewer.login]));
  check(people.size === rule.reviewers.length, 'Check OTA approval settings');
  return people;
}

export function policy(environment, branches) {
  maintainers(environment);
  const restriction = environment.deployment_branch_policy;
  check(restriction?.custom_branch_policies === true && restriction.protected_branches === false &&
    branches.total_count === 1 && branches.branch_policies.length === 1 &&
    branches.branch_policies[0].type === 'branch' && branches.branch_policies[0].name === 'main',
  'Expected only the main branch');
}

export function approver(reviews, people) {
  check(reviews.length === 1, 'Expected a single fresh review');
  const [{state, user, environments}] = reviews;
  check(state === 'approved' && people.has(user.id) && people.get(user.id) === user.login &&
    environments.length === 1 && environments[0].name === group && environments[0].id === environmentId,
  'Missing independent GitHub evidence of approval');
  return user.login;
}

export function inspectExport(dir, commit, build) {
  check(isCommit(commit) && /^[1-9]\d{0,9}$/.test(build) && Number(build) > 6, 'Check iOS build number');
  const runtimeVersion = 'terraformars-ios-' + build;
  // Deliberately incompatible with native release records. Never use this digest for signing.
  writeFileSync(join(dir, 'candidate.json'), JSON.stringify({commit, build, runtimeVersion,
    fingerprint:'rehearsal', certificate:'unsigned'}), {flag:'wx'});
  const {digest, files, bytes} = readExport(dir);
  return {digest, runtimeVersion, files:files.size, bytes};
}

export async function evidence(env, get) {
  dispatch(env);
  return validatedMain(env.GITHUB_SHA, get);
}

export async function validatedMain(sha, get) {
  check(isCommit(sha), 'Expected a commit');
  const path = '/environments/' + group;
  policy(await get(path), await get(path + '/deployment-branch-policies'));
  const runs = await get('/actions/workflows/terraformars.yml/runs?event=push&branch=main&head_sha=' + sha);
  check(runs.total_count === 1 && runs.workflow_runs.length === 1, 'Wait for exactly one validation run');
  const [{id, run_attempt: attempt}] = runs.workflow_runs;
  check(Number.isSafeInteger(id) && Number.isSafeInteger(attempt), 'Invalid validation run');
  const jobs = await get('/actions/runs/' + id + '/attempts/' + attempt + '/jobs');
  check(jobs.total_count === jobs.jobs.length, 'Incomplete validation evidence');
  const proof = validation(sha, runs.workflow_runs, jobs.jobs);
  check((await get('/git/ref/heads/main')).object.sha === sha, 'Main changed. Start a fresh rehearsal.');
  return proof.run + '-' + proof.attempt;
}

export async function confirm(env, get) {
  dispatch(env);
  check(digestPattern.test(env.PACKAGE_DIGEST), 'Missing rehearsal digest');
  const reviewer = approver(await get('/actions/runs/' + env.GITHUB_RUN_ID + '/approvals'),
    maintainers(await get('/environments/' + group)));
  const expected = 'Review unsigned iOS package ' + env.PACKAGE_DIGEST;
  const {jobs, total_count: count} = await get('/actions/runs/' + env.GITHUB_RUN_ID + '/attempts/1/jobs');
  check(jobs.length === count && jobs.filter(job => job.name === expected && job.head_sha === env.GITHUB_SHA &&
    job.run_attempt === 1 && job.run_id === Number(env.GITHUB_RUN_ID) && job.status === 'in_progress').length === 1,
  'The review job does not match this package');
  check(await evidence(env, get) === env.VALIDATION, 'Validation changed. Start a fresh rehearsal.');
  return reviewer;
}

async function main(env) {
  dispatch(env);
  const get = async path => (await request(github + path, {
    headers: {Authorization:'Bearer ' + env.GH_TOKEN, Accept:'application/vnd.github+json'},
  })).json();
  const summary = text => appendFileSync(env.GITHUB_STEP_SUMMARY, text + '\n');
  if (process.argv[2] === 'prepare') {
    const run = await evidence(env, get);
    const build = JSON.parse(readFileSync('mobile/app.json')).expo.ios.buildNumber;
    const candidate = inspectExport(join(env.RUNNER_TEMP, 'unsigned-ios'), env.GITHUB_SHA, build);
    appendFileSync(env.GITHUB_OUTPUT, 'digest=' + candidate.digest + '\nvalidation=' + run + '\n');
    summary('## Unsigned iOS rehearsal\n\nReview only. No signing, upload, app installation or game change.\n');
    summary('* Source [' + env.GITHUB_SHA + '](https://github.com/' + repo + '/commit/' + env.GITHUB_SHA + ')');
    summary('* Successful main validation run and attempt ' + run);
    summary('* Target runtime ' + candidate.runtimeVersion + ' (source configuration only)');
    summary('* ' + candidate.files + ' files, ' + candidate.bytes + ' bytes including metadata');
    summary('* Package SHA-256 ' + candidate.digest);
    summary('\nAny reviewer can approve this rehearsal. A different commit or rerun needs a fresh dispatch.');
  } else if (process.argv[2] === 'confirm') {
    const reviewer = await confirm(env, get);
    summary('## Approval verified for ' + reviewer + '\n\nUnsigned package ' + env.PACKAGE_DIGEST +
      '\n\nRehearsal complete. No release was made.');
  } else throw Error('Use prepare or confirm');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main(process.env);
