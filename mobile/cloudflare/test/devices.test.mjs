import assert from 'node:assert/strict';
import {test} from 'node:test';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {mkdtemp, rm} from 'node:fs/promises';
import workerd from 'workerd';
import {bundle, configure} from '../build.mjs';

test('per-installation receipts and retries survive real workerd restarts with a fake APNs transport', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'mars-devices-'));
  t.after(() => rm(dir, {recursive: true, force: true}));
  await bundle(dir, 'test/devices-worker.mjs');
  for (const step of ['prepare', 'verify']) {
    await configure(dir, 38789, step);
    const {stderr} = await promisify(execFile)(workerd.default, ['test', 'local.capnp'], {cwd: dir, timeout: 15000});
    const events = stderr.match(/push_(retry|exhausted|registration_removed)/g) ?? [];
    if (step === 'prepare') assert.deepEqual(events, ['push_retry']);
    else {
      assert.deepEqual(events.slice(0, 8), [...Array(7).fill('push_retry'), 'push_exhausted']);
      assert.ok(events.includes('push_registration_removed'));
    }
  }
});
