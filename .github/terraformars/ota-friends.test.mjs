import {test} from 'node:test';
import assert from 'node:assert/strict';
import {decide} from './ota-friends.mjs';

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
