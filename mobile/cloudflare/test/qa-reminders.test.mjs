import {test} from 'node:test';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {mkdtemp, rm} from 'node:fs/promises';
import workerd from 'workerd';
import {bundle, configure} from '../build.mjs';

async function run(t, entry) {
  const dir = await mkdtemp(join(tmpdir(), 'mars-reminders-'));
  t.after(() => rm(dir, {recursive: true, force: true}));
  await bundle(dir, entry);
  for (const step of ['prepare', 'verify']) {
    await configure(dir, 38789, step, '0'.repeat(64));
    await promisify(execFile)(workerd.default, ['test', 'local.capnp'], {cwd: dir, timeout: 15000});
  }
}

test('multiday reminders survive restart, quiet hours, a lost receipt and concurrent tables',
  t => run(t, 'test/qa-reminders-worker.mjs'));

test('card effects alert only the next player and remind only an unfinished choice after restart',
  t => run(t, 'test/qa-project-alerts-worker.mjs'));
