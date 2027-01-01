import assert from 'node:assert/strict';
import {mkdirSync, mkdtempSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {test} from 'node:test';
import {approver, confirm, dispatch, inspectExport, maintainers, policy} from './ota.mjs';

const repo = 'dennis-ling-yt/terraforming-mars';
const sha = 'a'.repeat(40);
const digest = 'b'.repeat(64);
const env = {GITHUB_REPOSITORY:repo, GITHUB_REPOSITORY_ID:'1504671740', GITHUB_SHA:sha,
  GITHUB_WORKFLOW_REF:repo + '/.github/workflows/terraformars-ota.yml@refs/heads/main',
  GITHUB_EVENT_NAME:'workflow_dispatch', GITHUB_REF:'refs/heads/main', GITHUB_RUN_ID:'99',
  GITHUB_RUN_ATTEMPT:'1', PACKAGE_DIGEST:digest, VALIDATION:'22-2'};
const group = {id:31805747626, name:'terraformars-ota'};
const dennis = {login:'dennis-ling-yt', id:111656202};
const aki = {login:'heyitaki', id:4529199};
const review = {state:'approved', user:aki, environments:[group]};
const rule = {type:'required_reviewers', prevent_self_review:false,
  reviewers:[dennis, aki].map(reviewer => ({type:'User', reviewer}))};
const settings = {...group, can_admins_bypass:false, protection_rules:[rule],
  deployment_branch_policy:{custom_branch_policies:true, protected_branches:false}};
const branches = {total_count:1, branch_policies:[{name:'main', type:'branch'}]};
const run = {id:22, run_attempt:2, workflow_id:464355607, path:'.github/workflows/terraformars.yml',
  head_branch:'main', head_sha:sha, event:'push', repository:{full_name:repo}, head_repository:{full_name:repo},
  status:'completed', conclusion:'success'};
const gate = {run_id:99, run_attempt:1, head_sha:sha, status:'in_progress', name:'Review unsigned iOS package ' + digest};
const job = {name:'Terraformars validation', run_id:22, run_attempt:2, head_sha:sha, conclusion:'success'};
function fixtures(reviewer = aki) {
  return {
    '/actions/runs/99/approvals':[{...review, user:reviewer}],
    '/actions/runs/99/attempts/1/jobs':{jobs:[{...gate}], total_count:1},
    '/environments/terraformars-ota':settings,
    '/environments/terraformars-ota/deployment-branch-policies':branches,
    ['/actions/workflows/terraformars.yml/runs?event=push&branch=main&head_sha=' + sha]:
      {workflow_runs:[{...run}], total_count:1},
    '/actions/runs/22/attempts/2/jobs':{jobs:[{...job}], total_count:1},
    '/git/ref/heads/main':{object:{sha}},
  };
}

test('either reviewer can confirm a fresh matching rehearsal', async () => {
  for (const person of [aki, dennis]) {
    const api = fixtures(person);
    assert.equal(await confirm(env, path => api[path]), person.login);
  }
});

test('only the approved workflow on the original main dispatch may run', () => {
  for (const delta of [{GITHUB_SHA:'short'}, {GITHUB_REPOSITORY_ID:'42'}, {GITHUB_EVENT_NAME:'pull_request'},
    {GITHUB_RUN_ATTEMPT:'2'}, {GITHUB_REF:'refs/tags/main'}, {GITHUB_WORKFLOW_REF:'other'}]) {
    assert.throws(() => dispatch({...env, ...delta}), /fresh rehearsal/);
  }
});

test('maintainers follow the environment reviewers', async () => {
  const kim = {login:'kim', id:7};
  const people = reviewers => ({...settings, protection_rules:[{...rule,
    reviewers:reviewers.map(reviewer => ({type:'User', reviewer}))}]});
  assert.deepEqual([...maintainers(people([dennis,kim]))], [[dennis.id,dennis.login],[kim.id,kim.login]]);
  const api = fixtures(kim);
  await assert.rejects(confirm(env, path => api[path]), /evidence of approval/);
  api['/environments/terraformars-ota'] = people([dennis,kim]);
  assert.equal(await confirm(env, path => api[path]), kim.login);
});

test('no bypass, environment recreation, added branches, duplicate, missing or team reviewers', () => {
  for (const delta of [{id:1}, {can_admins_bypass:true}, {protection_rules:[]},
    {protection_rules:[{...rule, reviewers:[rule.reviewers[0],rule.reviewers[0]]}]},
    {protection_rules:[{...rule, reviewers:[]}]}, {protection_rules:[rule,rule]},
    {protection_rules:[{...rule, reviewers:[rule.reviewers[0], {type:'Team', reviewer:{id:2,slug:'all'}}]}]}]) {
    assert.throws(() => policy({...settings,...delta}, branches), /approval settings/);
  }
  assert.throws(() => policy(settings, {...branches,total_count:2}), /main branch/);
  assert.throws(() => policy(settings, {...branches,branch_policies:[{name:'main',type:'tag'}]}), /main branch/);
});

test('approval history must show one authorized reviewer for this environment', () => {
  for (const reviews of [[], [review,review], [{...review,state:'rejected'}], [{...review,user:{...aki,id:1}}],
    [{...review,environments:[{...group,id:1}]}]]) {
    assert.throws(() => approver(reviews, maintainers(settings)), /review|approval/);
  };
});

test('fail closed if main, validation, attempt, package or review job changes', async () => {
  const api = fixtures();
  await assert.rejects(confirm({...env,VALIDATION:'22-1'}, path => api[path]), /Validation changed/);
  await assert.rejects(confirm({...env,PACKAGE_DIGEST:'c'.repeat(64)}, path => api[path]), /review job/);
  api['/git/ref/heads/main'].object.sha = 'c'.repeat(40);
  await assert.rejects(confirm(env, path => api[path]), /Main changed/);
  api['/actions/runs/22/attempts/2/jobs'].jobs[0].conclusion = 'failure';
  await assert.rejects(confirm(env, path => api[path]), /Check validation/);
  api['/actions/runs/99/attempts/1/jobs'].jobs[0].run_attempt = 2;
  await assert.rejects(confirm(env, path => api[path]), /review job/);
});

test('unsigned identity changes with bytes and commit and never accepts build 6', t => {
  const root = mkdtempSync(join(tmpdir(), 'ota-test-'));
  t.after(() => rmSync(root, {recursive:true, force:true}));
  function inspect(marker, commit = sha, build = '7') {
    const dir = mkdtempSync(join(root, 'bundle-'));
    const bundle = '_expo/static/js/ios/test.hbc';
    mkdirSync(join(dir,'_expo/static/js/ios'), {recursive:true});
    writeFileSync(join(dir,bundle), Buffer.concat([Buffer.from('c61fbc03c103191f63000000','hex'),Buffer.from(marker)]));
    writeFileSync(join(dir,'metadata.json'), JSON.stringify({
      version:0, bundler:'metro', fileMetadata:{ios:{bundle, assets:[]}},
    }));
    return inspectExport(dir,commit,build);
  }
  const a = inspect('A');
  assert.equal(a.runtimeVersion,'terraformars-ios-7');
  assert.equal(a.digest,inspect('A').digest);
  assert.notEqual(a.digest,inspect('B').digest);
  assert.notEqual(a.digest,inspect('A','d'.repeat(40)).digest);
  assert.throws(() => inspect('A',sha,'6'), /build number/);
});
