import {test} from 'node:test';
import assert from 'node:assert/strict';
import {authorize, baseline, route} from './release.mjs';

const sha = 'a'.repeat(40);
const push = {GITHUB_REPOSITORY: 'dennis-ling-yt/terraforming-mars', GITHUB_REF: 'refs/heads/main',
  GITHUB_SHA: sha, GITHUB_ACTOR: 'teammate', GITHUB_EVENT_NAME: 'push'};

test('setup, client, tests and documentation do not publish', () => {
  const files = ['.github/workflows/terraformars.yml', '.github/terraformars/release.mjs', 'mobile/src/Play.tsx',
    'mobile/cloudflare/test/engine.test.mjs', 'mobile/cloudflare/BETA.md', 'mobile/scripts/ios-release.mjs'];
  assert.equal(route(files), 'skip');
  assert.equal(authorize('skip', push), false);
});

test('compatible server merges publish only from this main', () => {
  for (const file of ['mobile/cloudflare/alerts.mjs', 'mobile/server/log.mjs', 'mobile/cloudflare/worker.mjs']) {
    assert.equal(route(['mobile/src/Play.tsx', file]), 'publish');
  }
  assert.equal(authorize('publish', push), true);
  for (const difference of [{GITHUB_EVENT_NAME: 'pull_request'}, {GITHUB_REF: 'refs/heads/other'},
    {GITHUB_REPOSITORY: 'someone/terraforming-mars'}, {GITHUB_SHA: 'main'}]) {
    assert.equal(authorize('publish', {...push, ...difference}), false);
  }
});

test('sensitive changes stay held until the owner confirms the exact revision', () => {
  for (const file of ['mobile/cloudflare/checkpoint.mjs', 'mobile/cloudflare/wrangler.beta.jsonc',
    'mobile/cloudflare/directory.mjs', 'mobile/src/game.ts', 'src/server/Draft.ts', 'src/common/Phase.ts']) {
    assert.equal(route(['mobile/cloudflare/worker.mjs', file]), 'review');
  }
  assert.equal(authorize('review', push), false);
  const dispatch = {...push, GITHUB_EVENT_NAME: 'workflow_dispatch', APPROVED_SHA: sha,
    GITHUB_ACTOR: 'dennis-ling-yt', GITHUB_TRIGGERING_ACTOR: 'dennis-ling-yt'};
  assert.equal(authorize('review', dispatch), true);
  for (const change of [{APPROVED_SHA: ''}, {APPROVED_SHA: 'b'.repeat(40)},
    {GITHUB_ACTOR: 'teammate'}, {GITHUB_TRIGGERING_ACTOR: 'teammate'}]) {
    assert.equal(authorize('review', {...dispatch, ...change}), false);
  }
});

test('only known releases map to a comparison commit', () => {
  assert.match(baseline('beta-10'), /^[a-f0-9]{40}$/);
  assert.equal(baseline('gh-' + sha), sha);
  for (const value of ['beta-11', 'gh-main', 'gh-' + sha + '1', null]) assert.throws(() => baseline(value));
});
