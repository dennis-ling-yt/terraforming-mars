import assert from 'node:assert/strict';
import {mkdtemp, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join, posix} from 'node:path';
import test from 'node:test';
import {route} from '../../../.github/terraformars/release.mjs';
import {bundle} from '../build.mjs';

test('every application source bundled into the Worker triggers a release decision', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'terraformars-inputs-'));
  t.after(() => rm(dir, {recursive: true, force: true}));
  const inputs = (await bundle(dir)).map(file => posix.join('mobile/cloudflare', file));
  assert.ok(inputs.includes('mobile/cloudflare/worker.mjs'));
  assert.ok(inputs.includes('mobile/src/game.ts'));
  for (const file of inputs) {
    if (file.split('/').includes('node_modules')) continue;
    assert.notEqual(route([file]), 'skip', 'Missing Worker input in release.mjs: ' + file);
  }
});
