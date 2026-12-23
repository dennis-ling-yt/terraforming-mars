import {test} from 'node:test';
import assert from 'node:assert/strict';
import {decide,trustedMerge} from './ota-friends.mjs';

const plan={runtime:'terraformars-ios-7',active:'a'.repeat(40),fingerprint:'b'.repeat(64),
  server:'gh-'+'c'.repeat(40),revision:0};
const info={runtimeVersion:plan.runtime,build:'7',fingerprint:plan.fingerprint};
const ui=['mobile/src/LobbyView.tsx'];
test('offer cumulative UI corrections, never a native change, partial server release or duplicate',()=>{
  assert.equal(decide('auto',plan,info,ui,ui,ui),'build');
  assert.equal(decide('auto',plan,info,ui,[],[]),'skip');
  assert.equal(decide('auto',plan,info,[],ui,ui),'build');
  assert.equal(decide('auto',plan,info,ui,ui,['mobile/cloudflare/directory.mjs']),'server');
  assert.equal(decide('auto',plan,{...info,build:'8'},ui,ui,[]),'native');
  for(const f of ['mobile/src/App.tsx','mobile/app.json','mobile/src/iosUpdates.ts','mobile/package.json']) {
    assert.equal(decide('publish',plan,info,[f],ui,[]),'native');
    assert.equal(decide('auto',plan,info,ui,[f],[]),'native');
  }
  assert.equal(decide('check',plan,info,[],[],[]),'build');
});
test('rollback requires a predecessor and prevents automatic re-offer until a manual publish',()=>{
  assert.throws(()=>decide('rollback',plan,info,[],[],[]),/No previous/);
  assert.equal(decide('rollback',{...plan,previous:'e'.repeat(64)},info,[],[],[]),'rollback');
  assert.equal(decide('auto',{...plan,paused:true},info,ui,ui,[]),'paused');
  assert.equal(decide('publish',{...plan,paused:true},info,ui,ui,[]),'build');
});

const head='f'.repeat(40);
const dennis={id:111656202,login:'dennis-ling-yt'};
const aki={id:4529199,login:'heyitaki'};
function fixture(user) {
  const repo={id:1504671740};
  const run={id:42,run_attempt:1,workflow_id:464355607,event:'push',head_branch:'main',head_sha:head,
    conclusion:'success',repository:repo,head_repository:repo,actor:{...user}};
  const merged={number:9,merge_commit_sha:head,merged_at:'2026-12-20',base:{ref:'main',repo}};
  const list=[merged];
  const pr={...merged,merged:true,merged_by:{...user}};
  return {list,pr,run,verify:()=>trustedMerge(head,'42-1',{workflow_run:run},async path=>{
    if (path==='/commits/'+head+'/pulls') return list;
    assert.equal(path,'/pulls/9');
    return pr;
  })};
}
test('accept the exact successful main push for either trusted merger',async()=>{
  for (const user of [dennis,aki]) {
    assert.deepEqual(await fixture(user).verify(),{number:9,merger:user.login});
  }
});
test('stop automatic publishing for an unknown merger, direct push or mismatched validation',async()=>{
  for (const mutate of [
    f=>f.run.id++,f=>f.run.run_attempt++,f=>f.run.workflow_id++,f=>f.run.event='workflow_dispatch',
    f=>f.run.head_branch='preview',f=>f.run.head_repository={id:11},f=>f.run.conclusion='failure',
    f=>f.run.head_sha='1'.repeat(40),f=>f.run.actor=dennis,f=>f.list.pop(),f=>f.list.push(f.list[0]),
    f=>f.pr.base={ref:'other'},f=>f.pr.merged=false,f=>f.pr.merge_commit_sha='2'.repeat(40),
    f=>f.pr.merged_by=null,f=>f.pr.merged_by.login=dennis.login,
  ]) {
    const f=fixture(aki);
    mutate(f);
    await assert.rejects(f.verify());
  }
  await assert.rejects(fixture({...aki,id:33}).verify(),/Dennis or Aki/);
});
