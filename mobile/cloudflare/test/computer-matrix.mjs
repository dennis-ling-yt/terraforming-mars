// Run explicitly with node test/computer-matrix.mjs. Humans use the public
// HTTP protocol, even when a policy supplies their test inputs.
import {group} from './qa-group.mjs';
import {bundle} from '../build.mjs';
import {mkdtemp, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import assert from 'node:assert/strict';
import {setTimeout as delay} from 'node:timers/promises';

const dir = await mkdtemp(join(tmpdir(), 'terraformars-matrix-'));
const names = ['west', 'east', 'south', 'north'];
const cleanup = [];
const timings = new Map();
try {
  await bundle(dir, 'test/computer-game.mjs');
  const {choices} = await import(join(dir, 'worker.mjs'));
  const {api} = await group({after: fn => cleanup.push(fn)}, names, 'worker.mjs');
  for (const draft of [false, true]) {
    for (let total = 2; total <= 5; total++) {
      for (let humans = 1; humans < total; humans++) {
        const friends = names.slice(1, humans);
        const computers = Array(total - humans).fill('hard');
        const {id} = await api(0, 'create', {title: 'Local match', friends, computers, draft});
        for (let i = 1; i < humans; i++) await api(i, 'join', {id});
        let v = await api(0, 'view', {id}), i = 0;
        let moves = 0, waits = 0;
        while (v.game.phase !== 'end') {
          assert.notEqual(v.computerStatus, 'paused');
          if (!v.waitingFor || v.waitingFor.optional) {
            assert.ok(++waits < 500, 'No human decision');
            i = (i + 1) % humans;
            if (v.computerStatus) await delay(20);
            v = await api(i, 'view', {id});
            continue;
          }
          waits = 0;
          const body = {id, requestId: v.requestId, action: choices(v, 'normal')[0]};
          assert.ok(body.action);
          const start = performance.now();
          v = await api(i, 'move', body);
          assert.ok(++moves < 1500, 'Too many moves');
          if (humans === 1) {
            for (let check = 0; v.computerStatus === 'playing' && !v.waitingFor && check < 200; check++) {
              await delay(20);
              v = await api(i, 'view', {id});
            }
            assert.ok(v.game.phase === 'end' || v.waitingFor);
            const times = timings.get(computers.length) ?? [];
            times.push(performance.now() - start);
            timings.set(computers.length, times);
          }
        }
        assert.equal(v.players.length, total);
        assert.ok(v.players.every(p => p.victoryPointsBreakdown.total > 0));
        console.log({humans, computers: computers.length, draft, moves, generations: v.game.generation});
      }
    }
  }
  for (const [computers, times] of timings) {
    times.sort((a,b) => a - b);
    console.log({computers, samples: times.length, p95ms: Math.ceil(times[Math.ceil(times.length * .95) - 1]),
      maxMs: Math.ceil(times.at(-1))});
  }
} finally {
  for (const fn of cleanup) await fn();
  await rm(dir, {recursive: true, force: true});
}
