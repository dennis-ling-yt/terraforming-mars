import {test} from 'node:test';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {mkdtemp, rm} from 'node:fs/promises';
import workerd from 'workerd';
import {bundle, configure} from '../build.mjs';

test('a real Durable Object alarm survives process exit and only reminds the pending player', async t => {
  const dir = await mkdtemp(join(tmpdir(),'mars-alarms-'));
  t.after(() => rm(dir,{recursive:true,force:true}));
  await bundle(dir, 'test/alarms-worker.mjs');
  for (const step of ['prepare','verify']) {
    await configure(dir, 38789, step);
    await promisify(execFile)(workerd.default, ['test','local.capnp'], {cwd:dir, timeout:15000});
  }
});

test('beta table rechecks the directory and delivers via a fake Apple provider before and after restart', async t => {
  const dir = await mkdtemp(join(tmpdir(),'mars-dispatch-'));
  t.after(() => rm(dir,{recursive:true,force:true}));
  await bundle(dir, 'test/dispatch-worker.mjs');
  for (const step of ['prepare','verify']) {
    await configure(dir, 38789, step, '0'.repeat(64));
    await promisify(execFile)(workerd.default, ['test','local.capnp'], {cwd:dir, timeout:15000});
  }
});

test('a second player finishing setup after restart sends the host one turn alert linked to the right table', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'mars-handoff-'));
  t.after(() => rm(dir, {recursive: true, force: true}));
  await bundle(dir, 'test/turn-handoff-worker.mjs');
  for (const step of ['prepare', 'verify']) {
    await configure(dir, 38789, step, '0'.repeat(64));
    await promisify(execFile)(workerd.default, ['test', 'local.capnp'], {cwd: dir, timeout: 15000});
  }
});

test('a player who leaves after moving or misses a settings update still gets a turn alert', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'mars-left-'));
  t.after(() => rm(dir, {recursive: true, force: true}));
  await bundle(dir, 'test/left-app-worker.mjs');
  await configure(dir, 38789, 'prepare', '0'.repeat(64));
  await promisify(execFile)(workerd.default, ['test', 'local.capnp'], {cwd: dir, timeout: 30000});
});
