// Runs a real game and local account service using synthetic users in an isolated directory.
// Use Node 26 and supply the built upstream project as the first argument.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {spawn} from 'node:child_process';
import {mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {resolve, join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {createServer} from 'node:net';
import {service} from '../server/index.mjs';
import {initialChoice} from '../src/game.ts';

const HOST = '127.0.0.1';
async function freePort() {
  const probe = createServer().listen(0, HOST);
  await once(probe, 'listening');
  const port = probe.address().port;
  await new Promise((done) => probe.close(done));
  return port;
}
export async function localStack(engineRoot, options = {}) {
  const cwd = mkdtempSync(join(tmpdir(), 'mars-integration-'));
  const port = await freePort();
  const engine = 'http://' + HOST + ':' + port;
  let proc;
  async function start() {
    proc = spawn(process.execPath, [resolve(engineRoot, 'build/src/server/server.js')], {
      cwd,
      env: {PATH: process.env.PATH, HOST, PORT: String(port)},
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    await new Promise((resolve, reject) => {
      const timeout = setTimeout(() => reject(Error('Engine startup timed out')), 20000);
      proc.once('exit', () => {
        clearTimeout(timeout);
        reject(Error('Build the engine first.'));
      });
      proc.stdout.on('data', (b) => {
        if (String(b).includes('Server is ready.')) {
          clearTimeout(timeout);
          resolve();
        }
      });
    });
  }
  async function stop() {
    if (proc.exitCode !== null || proc.signalCode !== null) return;
    const p = once(proc, 'exit');
    proc.kill();
    await p;
  }
  await start();
  const {server, tick} = service({filename: join(cwd, 'accounts.sqlite'), engine, ...options});
  try {
    server.listen(options.port || 0, HOST);
    await once(server, 'listening');
  } catch (e) {
    server.close();
    await stop();
    throw e;
  }
  const url = 'http://' + HOST + ':' + server.address().port;
  return {
    url,
    engine,
    tick,
    restart: async () => {
      await stop();
      await start();
    },
    close: async () => {
      server.closeAllConnections();
      await new Promise((done) => server.close(done));
      await stop();
    },
  };
}
if (process.argv[1]?.endsWith('local-game.mjs')) {
  test('two accounts, private invitations, reminder cancellation, restart, resume, and both hands submitted', async (t) => {
    let clock = Date.UTC(2026, 6, 4, 12);
    const sent = [];
    const stack = await localStack(process.argv[2], {
      now: () => clock,
      deliver: {
        environment: 'development',
        bundleId: 'test.mars',
        async send(msg) {
          sent.push(msg);
          if (msg.token === 'aa' && sent.filter((m) => m.token === 'aa').length === 1)
            return {result: 'retry', delay: 60000};
          if (msg.token === 'cc') return {result: 'remove'};
          return {result: 'accepted'};
        },
      },
    });
    t.after(stack.close);
    const request = async (token, route, body = {}, status = 200) => {
      const r = await fetch(stack.url + '/' + route, {
        method: 'POST',
        body: JSON.stringify(body),
        headers: {'Content-Type': 'application/json', Authorization: 'Bearer ' + token},
      });
      const data = await r.json();
      assert.equal(r.status, status, route + ' ' + (data.message ?? 'unexpected response'));
      return data;
    };
    const password = randomUUID();
    const account = async (name) => (await request('', 'signup', {name, password})).token;
    const first = await account('alex'),
      second = await account('joel'),
      other = await account('sam');
    const {id} = await request(first, 'create', {friends: ['joel'], title: 'Sunday'});
    assert.equal((await request(second, 'home')).games[0].joined, false);
    await request(second, 'view', {id}, 403);
    await request(other, 'join', {id}, 404);
    await request(second, 'join', {id});
    const device = (token) => ({token, bundleId: 'test.mars', environment: 'development'});
    const phone = async () => (await request('', 'login', {name: 'alex', password})).token;
    const another = await phone();
    const retired = await phone();
    await request(first, 'device', {device: {...device('aa'), environment: 'production'}}, 400);
    await request(first, 'device', {device: device('bb')});
    await stack.tick();
    await stack.tick();
    assert.equal(sent.length, 1);
    assert.deepEqual(sent[0].body.body, {table: id});
    await request(another, 'device', {device: device('aa')});
    await request(retired, 'device', {device: device('cc')});
    await stack.tick();
    assert.equal((await request(retired, 'home')).enabled, false);
    await stack.tick();
    assert.equal(sent.length, 3);
    assert.deepEqual(sent.map((s) => s.token).sort(), ['aa', 'bb', 'cc']);
    clock += 60000;
    await stack.tick();
    assert.equal(sent.length, 4);
    assert.equal(sent[3].token, 'aa');
    await request(another, 'device', {device: device('dd'), refresh: true});
    await stack.tick();
    assert.equal(sent.length, 4);
    await request(another, 'device', {device: null});
    await request(another, 'device', {device: device('ee'), refresh: true});
    assert.equal((await request(another, 'home')).enabled, false);
    const open = async (token) => {
      const v = await request(token, 'view', {id});
      assert.ok(!v.id && !v.game.spectatorId && v.players.every((p) => !p.id));
      assert.equal(v.dealtPreludeCards.length, 4);
      assert.equal(v.dealtProjectCards.length, 10);
      const action = initialChoice(
        v.dealtCorporationCards[0].name,
        v.dealtPreludeCards.slice(0, 2).map((c) => c.name),
        [],
      );
      const body = {id, requestId: v.requestId, action};
      const after = await request(token, 'move', body);
      await request(token, 'move', body, 409);
      return after;
    };
    const submitted = await open(first);
    assert.equal(submitted.preludeCardsInHand.length, 2);
    clock += 86400000;
    await stack.tick();
    assert.equal(sent.length, 4);
    assert.equal(sent.filter((msg) => msg.token === 'bb').length, 1);
    await stack.restart();
    await request(first, 'logout');
    await request(first, 'home', {}, 401);
    const again = (await request('', 'login', {name: 'alex', password})).token;
    const restored = await request(again, 'view', {id});
    assert.deepEqual(restored.preludeCardsInHand, submitted.preludeCardsInHand);
    await open(second);
    const next = await request(again, 'view', {id});
    assert.ok(next.waitingFor);
    assert.ok(next.game.spaces.length > 0);
    const events = await request(again, 'activity', {id, generation: 1});
    assert.ok(
      events.length > 0 && events.every((item) => typeof item.text === 'string' && !item.playerId),
    );
    console.log('Confirmed both hands. Next phase:', next.game.phase);
  });
}
