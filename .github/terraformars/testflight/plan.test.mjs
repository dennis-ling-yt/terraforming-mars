import test from 'node:test';
import assert from 'node:assert/strict';
import {passed, wantsUpload, mobileChange} from './plan.mjs';
const env = {GITHUB_REPOSITORY:'dennis-ling-yt/terraforming-mars', GITHUB_REF:'refs/heads/main',
  GITHUB_EVENT_NAME:'workflow_dispatch', REQUEST:'friends', ENABLE:'manual', GITHUB_RUN_ATTEMPT:'1'};

test('PRs and rehearsals never upload, including after activation', () => {
  assert.equal(wantsUpload({...env,GITHUB_EVENT_NAME:'pull_request',GITHUB_REF:'refs/pull/1/merge'}),false);
  assert.equal(wantsUpload({...env,REQUEST:'rehearse',ENABLE:''}),false);
  assert.equal(wantsUpload({...env,REQUEST:'rehearse',ENABLE:'daily'}),false);
});
test('only a fresh authorized main launch or enabled schedule can upload', () => {
  assert(wantsUpload(env));
  assert(wantsUpload({...env,ENABLE:'daily',GITHUB_EVENT_NAME:'schedule'}));
  for(const change of [{ENABLE:''},{ENABLE:'true'},{GITHUB_REF:'refs/heads/other'},
    {GITHUB_RUN_ATTEMPT:'2'},{GITHUB_REPOSITORY:'other/fork'},{GITHUB_EVENT_NAME:'push'},
    {GITHUB_EVENT_NAME:'schedule'},{REQUEST:'app-store'}]) {
    assert.throws(()=>wantsUpload({...env,...change}));
  }
});
test('batch the entire client diff, skip server and test-only changes', () => {
  assert(!mobileChange(['.github/workflows/terraformars.yml','mobile/tests/t.test.ts','mobile/README.md',
    'mobile/server/index.mjs','mobile/cloudflare/directory.mjs']));
  for(const path of ['mobile/src/foo.tsx','mobile/package-lock.json','mobile/app.config.js','mobile/icon.png']) {
    assert(mobileChange(['README.md',path]));
  }
});
test('only the successful main push on this fork proves the exact source', () => {
  const run={head_sha:'a'.repeat(40),event:'push',head_branch:'main',head_repository:{full_name:env.GITHUB_REPOSITORY},
    conclusion:'success',status:'completed'};
  assert(passed([run],run.head_sha));
  for(const change of [{head_sha:'b'.repeat(40)},{event:'pull_request'},{head_repository:null},
    {head_branch:'test'},{status:'in_progress'},{conclusion:'failure'}]) {
    assert(!passed([{...run,...change}],run.head_sha));
  }
});
