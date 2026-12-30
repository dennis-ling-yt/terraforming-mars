import {test} from 'node:test';
import assert from 'node:assert/strict';
import {decide,nativeBase,trustedMerge} from './ota-friends.mjs';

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
  for(const f of ['mobile/app.config.js','mobile/app.json','mobile/src/iosUpdates.ts','mobile/package.json',
    'mobile/package-lock.json','mobile/src/iosUpdates.ios.ts','mobile/testflight.txt','mobile/ios/Info.plist',
    'mobile/src/bridge.swift','mobile/index.ts','mobile/src/../other.ts','mobile/src/unsupported.svg']) {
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
const settings=people=>({id:31805747626,name:'terraformars-ota',can_admins_bypass:false,
  protection_rules:[{type:'required_reviewers',prevent_self_review:false,
    reviewers:people.map(reviewer=>({type:'User',reviewer}))}]});
function fixture(user,people=[dennis,aki]) {
  const repo={id:1504671740};
  const run={id:42,run_attempt:1,workflow_id:464355607,event:'push',head_branch:'main',head_sha:head,
    conclusion:'success',repository:repo,head_repository:repo,actor:{...user}};
  const merged={number:9,merge_commit_sha:head,merged_at:'2026-12-20',base:{ref:'main',repo}};
  const list=[merged];
  const pr={...merged,merged:true,merged_by:{...user}};
  return {list,pr,run,verify:()=>trustedMerge(head,'42-1',{workflow_run:run},async path=>{
    if (path==='/commits/'+head+'/pulls') return list;
    if (path==='/environments/terraformars-ota') return settings(people);
    assert.equal(path,'/pulls/9');
    return pr;
  })};
}
test('accept the exact successful main push for either trusted merger',async()=>{
  for (const user of [dennis,aki]) {
    assert.deepEqual(await fixture(user).verify(),{number:9,merger:user.login,trusted:true});
  }
});
test('hold a valid merge by anyone outside the environment reviewers without failing',async()=>{
  const kim={id:7,login:'kim'};
  assert.deepEqual(await fixture(kim).verify(),{number:9,merger:'kim',trusted:false});
  assert.equal((await fixture(kim,[dennis,kim]).verify()).trusted,true);
  assert.equal((await fixture(aki,[dennis]).verify()).trusted,false);
  assert.equal((await fixture({...aki,id:33}).verify()).trusted,false);
  await assert.rejects(fixture(aki,[]).verify(),/approval settings/);
});
test('stop automatic publishing for a mismatched merger, direct push or mismatched validation',async()=>{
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
});

test('Build 8 uses its own pinned baseline, current revision and native fingerprint', () => {
  const eight = {...plan, runtime:'terraformars-ios-8', nativeBase:'d'.repeat(40),
    fingerprint:'8'.repeat(64), active:'9'.repeat(40)};
  const client = {runtimeVersion:eight.runtime, build:'8', fingerprint:eight.fingerprint};
  assert.equal(decide('auto',eight,client,ui,ui,[]),'build');
  assert.equal(decide('auto',eight,client,ui,[],[]),'skip');
  assert.equal(decide('auto',eight,client,ui,ui,['mobile/cloudflare/table.mjs']),'server');
  assert.equal(decide('auto',eight,client,['mobile/src/App.tsx'],ui,[]),'build');
  assert.equal(decide('auto',eight,client,ui,['mobile/app.json'],[]),'native');
  assert.equal(decide('auto',eight,{...client,fingerprint:info.fingerprint},ui,ui,[]),'native');
  assert.equal(decide('auto',eight,info,ui,ui,[]),'native');
  assert.equal(decide('auto',plan,client,ui,ui,[]),'native');
  assert.throws(()=>decide('auto',{...eight,nativeBase:undefined},client,ui,ui,[]));
  assert.throws(()=>decide('auto',{...eight,runtime:'terraformars-ios-12'},client,ui,ui,[]));
  const nine={...eight,runtime:'terraformars-ios-9',nativeBase:'e'.repeat(40),fingerprint:'9'.repeat(64)};
  const next={build:'9',runtimeVersion:nine.runtime,fingerprint:nine.fingerprint};
  assert.equal(decide('auto',nine,client,ui,ui,[]),'native');
  assert.equal(decide('auto',eight,next,ui,ui,[]),'native');
  assert.equal(decide('auto',nine,next,ui,ui,[]),'build');
  assert.equal(decide('auto',nine,next,ui,ui,['mobile/cloudflare/engine.mjs']),'server');
  assert.equal(decide('publish',nine,next,['mobile/src/App.tsx'],ui,[]),'build');
  assert.throws(()=>decide('auto',{...nine,nativeBase:undefined},next,ui,ui,[]));
  assert.equal(decide('auto',{...eight,paused:true},client,ui,ui,[]),'paused');
});

test('Friends accepts application logic and packaged assets on a matching runtime', () => {
  for (const file of ['mobile/src/App.tsx','mobile/src/client.ts','mobile/src/game.ts',
    'mobile/src/cards/filters.ts','mobile/src/Glass.ios.tsx','mobile/src/card-data.json',
    'mobile/src/art/cards/detail.png','mobile/src/type/body.ttf','mobile/src/views/summary.jsx']) {
    for (const step of ['auto','publish','check']) {
      assert.equal(decide(step,plan,info,[file],[file],[]),'build',file);
      assert.equal(decide(step,plan,info,[file],[file],['src/common/Phase.ts']),'server',file);
    }
  }
  assert.equal(decide('auto',plan,info,ui,ui,['mobile/src/decisions.ts']),'server');
  assert.equal(decide('auto',plan,info,ui,ui,['mobile/cloudflare/passwords.mjs']),'server');
  assert.equal(decide('auto',plan,info,ui,['mobile/scripts/ios-release.mjs'],[]),'skip');
  assert.equal(decide('auto',plan,info,['mobile/testflight.txt',...ui],ui,[]),'native');
  assert.equal(decide('auto',plan,info,ui,ui,['mobile/src/App.tsx']),'build');
});

test('Builds 10 and 11 accept only their own native baseline and runtime', () => {
  for (const build of ['10','11']) {
    const release={...plan,runtime:'terraformars-ios-'+build,nativeBase:build.repeat(20)};
    const client={...info,build,runtimeVersion:release.runtime};
    assert.equal(nativeBase(release),release.nativeBase);
    assert.equal(decide('auto',release,client,ui,ui,[]),'build');
    assert.equal(decide('auto',release,client,ui,ui,['mobile/cloudflare/engine.mjs']),'server');
    assert.equal(decide('auto',release,client,['mobile/package.json'],ui,[]),'native');
    assert.throws(()=>decide('auto',{...release,nativeBase:undefined},client,ui,ui,[]));
    for (const other of ['7','8','9','10','11']) {
      if (other === build) continue;
      const runtime='terraformars-ios-'+other;
      assert.equal(decide('auto',release,{...client,build:other,runtimeVersion:runtime},ui,ui,[]),'native');
      assert.equal(decide('auto',{...release,runtime},client,ui,ui,[]),'native');
    }
  }
});
