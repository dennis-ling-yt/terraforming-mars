// Runs a real game and local account service using synthetic users in an isolated directory.
// Use Node 26 and supply the built upstream project as the first argument.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {fork, spawn} from 'node:child_process';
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
async function localEngine(engineRoot) {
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
      let output = '';
      proc.stdout.on('data', (b) => {
        output = (output + b).slice(-1024);
        if (output.includes('Server is ready.')) {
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
  return {
    cwd,
    engine,
    stop,
    restart: async () => {
      await stop();
      await start();
    },
  };
}
export async function localStack(engineRoot, options = {}) {
  const {cwd, engine, stop, restart} = await localEngine(engineRoot);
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
    restart,
    close: async () => {
      server.closeAllConnections();
      await new Promise((done) => server.close(done));
      await stop();
    },
  };
}
function requests(getURL) {
  return async (token, route, body = {}, status = 200) => {
    const r = await fetch(getURL() + '/' + route, {
      method: 'POST',
      body: JSON.stringify(body),
      headers: {'Content-Type': 'application/json', Authorization: 'Bearer ' + token},
    });
    const data = await r.json();
    assert.equal(r.status, status, route + ' ' + (data.message ?? 'unexpected response'));
    return data;
  };
}

// Run the gateway in a separate process to lose all its in-memory state on restart.
// Only the injected clock and synthetic provider differ from the real service.
if (process.send && process.argv[2] === '--test-gateway') {
  const [, , , engine, filename, start] = process.argv;
  let clock = Number(start);
  const alerts = [];
  const {server, tick} = service({
    engine,
    filename,
    now: () => clock,
    deliver: {
      environment: 'development',
      bundleId: 'test.mars',
      async send(msg) {
        alerts.push([msg.token, msg.table, msg.body.aps.alert.title]);
        return {result: 'accepted'};
      },
    },
  });
  process.on('disconnect', () => server.close());
  process.on('message', async (time) => {
    clock = time;
    await tick();
    process.send(alerts.splice(0));
  });
  server.listen(0, HOST, () => process.send('http://' + HOST + ':' + server.address().port));
} else if (process.argv[1]?.endsWith('local-game.mjs')) {
  test('Fast mode is dealt, listed for every seat and refused unless it is a boolean', async (t) => {
    const stack = await localStack(process.argv[2]);
    t.after(stack.close);
    const request = requests(() => stack.url);
    const account = async (name) => (await request('', 'signup', {name, password: randomUUID()})).token;
    const host = await account('alex'),
      friend = await account('joel');
    assert.equal((await request(host, 'home')).supportsFastMode, true);
    for (const fastMode of ['yes', 1, 0, null]) {
      await request(host, 'create', {friends: ['joel'], title: 'Refused', fastMode}, 400);
    }
    assert.equal((await request(host, 'home')).games.length, 0);
    for (const fastMode of [true, false, undefined]) {
      const {id} = await request(host, 'create', {friends: ['joel'], title: 'Dealt', fastMode});
      for (const token of [host, friend]) {
        assert.equal((await request(token, 'home')).games.find((game) => game.id === id).fastMode, fastMode || undefined);
      }
      assert.equal((await request(host, 'view', {id})).game.gameOptions.fastModeOption, !!fastMode);
    }
  });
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
    const request = requests(() => stack.url);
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
    const starter = restored.players[0].name === 'alex' ? again : second;
    const next = await request(starter, 'view', {id});
    assert.equal(next.thisPlayer.name, restored.players[0].name);
    assert.ok(next.waitingFor);
    assert.ok(next.game.spaces.length > 0);
    const events = await request(starter, 'activity', {id, generation: 1});
    assert.ok(
      events.length > 0 && events.every((item) => typeof item.text === 'string' && !item.playerId),
    );
    assert.deepEqual(next.recap, {sinceMove: false, entries: events.slice(0, 3).reverse().map(({actor, ...entry}) => entry)});
    console.log('Confirmed both hands. Next phase:', next.game.phase);
  });

  test('turns and reminders survive gateway restarts, quiet hours and an answered turn', async (t) => {
    const game = await localEngine(process.argv[2]);
    const filename = join(game.cwd, 'accounts.sqlite');
    let gateway, url;
    async function stopGateway() {
      if (!gateway || gateway.exitCode !== null || gateway.signalCode !== null) return;
      const stopped = once(gateway, 'exit');
      gateway.kill();
      await stopped;
    }
    t.after(async () => {
      await stopGateway();
      await game.stop();
    });
    async function receive() {
      const [value] = await once(gateway, 'message', {signal: AbortSignal.timeout(10000)});
      return value;
    }
    async function restart(time) {
      await stopGateway();
      gateway = fork(import.meta.filename, ['--test-gateway', game.engine, filename, String(time)], {
        env: {PATH: process.env.PATH},
        execArgv: [],
      });
      url = await receive();
    }
    async function poll(time, expected) {
      const reply = receive();
      gateway.send(time);
      assert.deepEqual(await reply, expected, new Date(time).toISOString());
    }

    const night = Date.UTC(2026, 6, 5, 2); // 10 pm in New York
    await restart(night);
    const request = requests(() => url);
    async function player(name, token) {
      const {token: session} = await request('', 'signup', {name, password: randomUUID()});
      await request(session, 'preferences', {sleep: true, reminder: 12, zone: 'America/New_York'});
      await request(session, 'device', {device: {token, bundleId: 'test.mars', environment: 'development'}});
      return session;
    }
    const first = await player('alex', 'aa');
    const second = await player('joel', 'bb');
    const {id} = await request(first, 'create', {friends: ['joel'], title: 'Weekend'});
    await request(second, 'join', {id});
    await request(second, 'mute', {id, muted: true});
    await poll(night, []);

    // Recover after a day offline. The delayed initial alert starts the reminder clock.
    const recovery = Date.UTC(2026, 6, 6, 14, 30); // 10:30 am
    await restart(recovery);
    const home = await request(first, 'home');
    assert.ok(home.enabled && home.sleep && home.games[0].turn);
    assert.equal(home.reminder, 12);
    await poll(recovery, [['aa', id, 'Your turn']]);
    await restart(recovery + 30000);
    await poll(recovery + 30000, []);
    await request(second, 'mute', {id, muted: false});
    await poll(recovery + 60000, [['bb', id, 'Your turn']]);

    const v = await request(second, 'view', {id});
    const action = initialChoice(
      v.dealtCorporationCards[0].name,
      v.dealtPreludeCards.slice(0, 2).map((card) => card.name),
      [],
    );
    await request(second, 'move', {id, requestId: v.requestId, action});
    await game.restart();

    // The 12-hour reminder falls at 10:30 pm. Only the unanswered seat is due at 8 am.
    const due = recovery + 12 * 3600000;
    await restart(due);
    await poll(due, []);
    const morning = Date.UTC(2026, 6, 7, 12);
    await poll(morning - 1, []);
    await poll(morning, [['aa', id, 'Still your turn']]);
    await restart(morning + 86400000);
    await poll(morning + 86400000, []);
    assert.equal((await request(second, 'view', {id})).waitingFor, undefined);
  });
}
