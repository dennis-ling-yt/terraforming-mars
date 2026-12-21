import {test} from 'node:test';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {mkdtemp, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import workerd from 'workerd';
import {bundle} from '../build.mjs';

test('workerd sends the signed request and refuses to follow a provider redirect', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'mars-apple-'));
  t.after(() => rm(dir, {recursive:true, force:true}));
  await bundle(dir, 'test/apple-transport-worker.mjs');
  await writeFile(join(dir, 'fake.mjs'), `
    export default {async fetch(req) {
      if (new URL(req.url).pathname === '/redirected') return new Response(null, {status:200});
      if (req.method !== 'POST' || !req.headers.has('authorization') ||
          req.url !== 'https://api.sandbox.push.apple.com/3/device/ab') return new Response(null, {status:400});
      const {body} = await req.json();
      if (body.table === 'redirect') return Response.redirect('https://test.invalid/redirected',307);
      return new Response(null, {status:200});
    }};
  `);
  await writeFile(join(dir, 'local.capnp'), `
    using Workerd = import "/workerd/workerd.capnp";
    const local :Workerd.Config = (services = [
      (name = "sender", worker = (compatibilityDate = "2026-12-01", globalOutbound = "fake",
        modules = [(name = "worker.mjs", esModule = embed "worker.mjs")])),
      (name = "fake", worker = (compatibilityDate = "2026-12-01",
        modules = [(name = "fake.mjs", esModule = embed "fake.mjs")]))
    ]);`);
  await promisify(execFile)(workerd.default, ['test','local.capnp'], {cwd:dir, timeout:15000});
});
