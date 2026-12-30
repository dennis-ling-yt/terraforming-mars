import assert from 'node:assert/strict';
import {once} from 'node:events';
import {mkdtemp, readFile, rm, writeFile} from 'node:fs/promises';
import {createServer} from 'node:net';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {bundle, configure} from '../build.mjs';
import {serve} from '../local.mjs';

// Stay below the ephemeral range. Otherwise a parallel test's outgoing connection
// can take the port before workerd binds it, or while a restart has it closed.
// Test files run side by side in processes of their own, so start each one at ports of its own.
let last = process.pid * 16;
async function availablePort() {
  for (;;) {
    const port = 20000 + last++ % 12768;
    const probe = createServer().listen(port, '127.0.0.1');
    try {
      await once(probe, 'listening');
    } catch (e) {
      if (e.code === 'EADDRINUSE') continue;
      throw e;
    }
    await new Promise(resolve => probe.close(resolve));
    return port;
  }
}

// Bundling takes most of the startup time, and every pilot in a test file has the same sources.
const workers = new Map();
async function writeWorker(dir, entry) {
  const path = join(dir, 'worker.mjs');
  if (!workers.has(entry)) workers.set(entry, bundle(dir, entry).then(() => readFile(path)));
  await writeFile(path, await workers.get(entry));
}

export async function startPilot({port, entry, inviteHash, qaDelivery, resetHostHash, nativeDeal} = {}) {
  port ??= await availablePort();
  const url = 'http://127.0.0.1:' + port;
  const dir = await mkdtemp(join(tmpdir(), 'mars-pilot-'));
  let proc;
  async function start() {
    proc = serve(dir, ['ignore', 'ignore', 'pipe']);
    // Wait for this process to own the port before issuing the first HTTP
    // request. This also prevents accidentally testing another listener.
    await new Promise((resolve, reject) => {
      let output = '';
      const timeout = setTimeout(() => reject(Error('Pilot startup timed out.')), 7500);
      proc.once('error', reject);
      // Unlike exit, close waits for the last of stderr.
      proc.once('close', () => {
        clearTimeout(timeout);
        reject(Error('Pilot stopped during startup. ' + output.trim()));
      });
      proc.stderr.on('data', chunk => {
        output = (output + chunk).slice(-1024);
        if (output.includes('Listening on ' + url)) {
          clearTimeout(timeout);
          resolve();
        }
      });
    });
    const r = await fetch(url, {method: 'OPTIONS', signal: AbortSignal.timeout(500)});
    assert.equal(r.status, 204);
  }
  async function stop() {
    if (!proc || proc.exitCode !== null || proc.signalCode) return;
    const exit = once(proc, 'exit');
    proc.kill();
    await exit;
  }
  async function close() {
    await stop();
    if (qaDelivery?.listening) {
      const closed = once(qaDelivery, 'close');
      qaDelivery.close();
      qaDelivery.closeAllConnections();
      await closed;
    }
    await rm(dir, {recursive: true, force: true});
  }
  try {
    await writeWorker(dir, entry);
    if (qaDelivery) {
      qaDelivery.listen(join(dir, 'delivery.sock'));
      await once(qaDelivery, 'listening');
    }
    await configure(dir, port, undefined, inviteHash, !!qaDelivery, resetHostHash, nativeDeal);
    await start();
  } catch (e) {
    await close();
    throw e;
  }
  async function restart() {
    await stop();
    await assert.rejects(fetch(url, {method:'OPTIONS', signal:AbortSignal.timeout(1000)}),
      e => ['ECONNREFUSED','ECONNRESET','UND_ERR_SOCKET'].includes(e.cause?.code));
    await start();
  }
  return {url, close, restart};
}
