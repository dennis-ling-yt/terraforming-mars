import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import test from 'node:test';
import {deploymentMode, authorize} from './release.mjs';
import {checkBindings, render, verifyBindings} from './bindings.mjs';

const sha = 'f'.repeat(40);
const id = 'a'.repeat(32);
const owner = {GITHUB_REPOSITORY: 'dennis-ling-yt/terraforming-mars', GITHUB_REF: 'refs/heads/main',
  GITHUB_SHA: sha, APPROVED_SHA: sha, GITHUB_ACTOR: 'dennis-ling-yt', GITHUB_TRIGGERING_ACTOR: 'dennis-ling-yt',
  GITHUB_EVENT_NAME: 'workflow_dispatch', BIND_UPDATES: 'true'};
const users = {name: 'MARS_UPDATE_USERS', type: 'secret_text'};
const kv = {name: 'MARS_UPDATES', type: 'kv_namespace', namespace_id: id};
const base = [{name: 'DIRECTORY', class_name: 'Directory', type: 'durable_object_namespace'}, {name: 'TABLE', class_name: 'Table', type: 'durable_object_namespace'}];

test('binding-only deployment requires an explicit reviewed owner dispatch', () => {
  assert.equal(deploymentMode([], 'false'), 'skip');
  assert.equal(deploymentMode([], 'true'), 'review');
  for (const file of ['.github/terraformars/bindings.mjs', '.github/workflows/terraformars.yml']) {
    assert.equal(deploymentMode([file, 'mobile/cloudflare/alerts.mjs']), 'review');
  }
  assert.equal(authorize('review', owner), true);
  for (const changes of [{GITHUB_EVENT_NAME: 'push'}, {APPROVED_SHA: ''}, {GITHUB_TRIGGERING_ACTOR: 'other'}]) {
    assert.throws(() => checkBindings([...base, users], id, {...owner, ...changes}));
  }
  assert.throws(() => checkBindings([...base, users], id, {...owner, BIND_UPDATES: 'false'}));
  assert.throws(() => checkBindings([...base, users], '', owner));
  assert.throws(() => checkBindings([...base, users, kv], id, owner));
  assert.doesNotThrow(() => checkBindings([...base, users], id, owner));
  assert.throws(() => checkBindings([...base, users], id, owner, true));
  assert.doesNotThrow(() => checkBindings([...base, users, kv], id, owner, true));
});

test('ordinary Worker deployments preserve existing bindings or stop', () => {
  const active = [...base, users, kv];
  for (const change of [{class_name: 'Table'}, {script_name: 'another'}]) {
    assert.throws(() => checkBindings([{...base[0], ...change}, base[1]], '', {}));
  }
  assert.doesNotThrow(() => checkBindings(base, '', {}));
  assert.doesNotThrow(() => checkBindings(active, id, {}));
  for (const missing of active) assert.throws(() => checkBindings(active.filter(x => x !== missing), id, {}));
  for (const wrong of ['', 'b'.repeat(32), 'wrong']) assert.throws(() => checkBindings(active, wrong, {}));
  assert.throws(() => checkBindings([...base, kv, {...users, type: 'plain_text'}], id, {}));
});

test('rendered configuration keeps the original game and only the protected update namespace', () => {
  const config = JSON.parse(readFileSync(new URL('../../mobile/cloudflare/wrangler.beta.jsonc', import.meta.url)));
  assert.deepEqual(render(config, ''), config);
  const result = render(config, id);
  assert.deepEqual(result.kv_namespaces, [{binding: 'MARS_UPDATES', id}]);
  assert.deepEqual(result.durable_objects, config.durable_objects);
  assert.deepEqual(result.migrations, config.migrations);
  assert.throws(() => render(result, ''));
  assert.throws(() => render({...config, durable_objects: {bindings: []}}, id));
});

test('waits for the active version to expose the new binding', async () => {
  let reads = 0;
  await verifyBindings(async () => ++reads === 1 ? [...base, users] : [...base, users, kv], id, owner, 0);
  assert.equal(reads, 2);
  await assert.rejects(verifyBindings(async () => base, id, owner, 0));
});
