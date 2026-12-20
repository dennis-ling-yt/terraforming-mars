// Run with Node 26 after building the engine in the repository root.
// Uses a new temporary SQLite database and a loopback-only server.
'use strict';
const assert = require('node:assert/strict');
const {spawn} = require('node:child_process');
const {once} = require('node:events');
const fs = require('node:fs');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');
const {test} = require('node:test');
const {setTimeout: pause} = require('node:timers/promises');

const host = '127.0.0.1';
const engine = path.resolve(__dirname, '../../build/src/server');
const entry = path.join(engine, 'server.js');
const {DEFAULT_GAME_OPTIONS: defaults} = require(path.join(engine, 'game/GameOptions.js'));

async function start(cwd) {
  const probe = net.createServer().listen(0, host);
  await once(probe, 'listening');
  const port = probe.address().port;
  await new Promise(resolve => probe.close(resolve));
  const proc = spawn(process.execPath, [entry], {
    cwd,
    env: {HOST: host, PORT: String(port), PATH: process.env.PATH},
    // The upstream process prints private links. Only check for readiness.
    stdio: ['ignore', 'pipe', 'ignore'],
  });
  async function stop() {
    if (!proc.pid || proc.exitCode !== null || proc.signalCode !== null) return;
    const done = once(proc, 'exit');
    proc.kill('SIGTERM');
    await done;
  }
  try {
    await new Promise((resolve, reject) => {
      const timeout = setTimeout(() => reject(Error('Server startup timed out')), 20000);
      proc.once('error', reject);
      proc.once('exit', () => {
        clearTimeout(timeout);
        reject(Error('Server exited during startup. Check the build and SQLite dependency.'));
      });
      let buffer = '';
      proc.stdout.on('data', chunk => {
        buffer = (buffer + chunk).slice(-1024);
        if (buffer.includes('Server is ready.')) {
          clearTimeout(timeout);
          resolve();
        }
      });
    });
    await pause(250);
  } catch (error) {
    await stop();
    throw error;
  }
  async function api(route, body) {
    const response = await fetch('http://' + host + ':' + port + '/' + route, {
      ...(body && {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body)}),
      signal: AbortSignal.timeout(5000),
    });
    assert.equal(response.status, 200, route.split('?')[0] + ' returned HTTP ' + response.status);
    return response.json();
  }
  return {api, stop};
}

test('a restart while a friend is choosing preserves the first player’s submitted cards', async t => {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'mars-setup-'));
  let server = await start(cwd);
  t.after(async () => { await server.stop(); });
  const game = await server.api('api/creategame', {
    ...defaults,
    players: ['blue', 'red'].map((color, i) => ({
      color, name: 'Tester ' + (i + 1), beginner: false, first: i === 0, handicap: 0,
    })),
    expansions: {...defaults.expansions, corpera: true, prelude: true, prelude2: true},
    boards: ['Tharsis'], seed: 0, randomFirstPlayer: false,
    initialDraft: false, draftVariant: false, preludeDraftVariant: false,
    startingCorporations: 2, startingPreludes: 4,
  });
  assert.equal(game.players.length, 2);
  const view = i => server.api('api/player?id=' + game.players[i].id);
  const opening = await view(0);
  assert.equal(opening.dealtPreludeCards.length, 4);
  assert.equal(opening.dealtCorporationCards.length, 2);
  const corporation = opening.dealtCorporationCards[0].name;
  const selected = opening.dealtPreludeCards.slice(0, 2).map(c => c.name);
  const submitted = await server.api('player/input?id=' + game.players[0].id, {
    type: 'initialCards', requestId: opening.requestId,
    responses: [[corporation], selected, []].map(cards => ({type: 'card', cards})),
  });
  const hand = v => v.preludeCardsInHand.map(c => c.name);
  const summary = v => ({selectedPreludes: hand(v).length, input: v.waitingFor?.type ?? 'none'});
  assert.deepEqual(hand(submitted), selected);
  await pause(1200);
  const before = await view(0);
  console.log('Before restart', summary(before));
  assert.deepEqual(hand(before), selected);
  assert.equal(before.waitingFor, undefined);
  assert.equal((await view(1)).waitingFor?.type, 'initialCards');

  await server.stop();
  server = await start(cwd);
  const after = await view(0);
  console.log('After restart', summary(after));
  assert.deepEqual(hand(after), selected, 'Server lost submitted Preludes');
  assert.deepEqual(after.pickedCorporationCard.map(c => c.name), [corporation]);
  assert.equal(after.waitingFor, undefined);
  assert.equal((await view(1)).waitingFor?.type, 'initialCards');
});
