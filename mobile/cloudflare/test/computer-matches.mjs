// Local evaluation only. Each pair uses an identical deal twice, swapping
// controllers, with the same starting seat and the same saved RNG.
import {bundle} from '../build.mjs';
import {mkdtemp, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import assert from 'node:assert/strict';

const dir = await mkdtemp(join(tmpdir(), 'terraformars-matches-'));
try {
  await bundle(dir, 'test/computer-game.mjs');
  const {Game, Server, create, choices, newStrategyVersion} = await import(join(dir, 'worker.mjs'));
  const order = ['easy', 'normal', 'hard'];
  const versions = Object.fromEntries(order.map(level => [level, newStrategyVersion(level)]));
  console.log({versions});
  function match(saved, levels) {
    const game = Game.deserialize(structuredClone(saved));
    for (let moves = 0; moves < 1500; moves++) {
      if (game.phase === 'end') return game.players.map(p => Server.getPlayerModel(p).thisPlayer.victoryPointsBreakdown.total);
      const i = game.players.findIndex(p => p.getWaitingFor() && !p.getWaitingFor().optional);
      assert.ok(i >= 0, 'No player to act');
      const p = game.players[i];
      const [action] = choices(Server.getPlayerModel(p), levels[i], versions[levels[i]]);
      assert.ok(action, 'No choice for ' + p.getWaitingFor().type);
      p.process(action);
    }
    assert.fail('Game did not end');
  }

  const pairs = Number(process.argv[2] ?? 40);
  assert.ok(Number.isSafeInteger(pairs) && pairs > 0);
  for (const [strong, weak] of [['normal', 'easy'], ['hard', 'normal']]) {
    let wins = 0, ties = 0, margin = 0, pairWins = 0;
    for (let i = 0; i < pairs; i++) {
      const {saved} = create(['West', 'East'], i % 2 === 0);
      const [a, b] = match(saved, [strong, weak]);
      const [c, d] = match(saved, [weak, strong]);
      wins += Number(a > b) + Number(d > c);
      ties += Number(a === b) + Number(d === c);
      margin += a - b + d - c;
      pairWins += Number(a + d > b + c);
    }
    console.log({strong, weak, pairs, games: pairs * 2, wins, ties, pairWins, meanVPLead: margin / (pairs * 2)});
  }
  // Rotate all three levels through every seat on each multiplayer deal.
  const stats = Object.fromEntries(order.map(level => [level, {vp: 0, rank: 0, games: 0}]));
  for (let i = 0; i < pairs; i++) {
    const {saved} = create(['West', 'East', 'South'], i % 2 === 0);
    for (let seat = 0; seat < 3; seat++) {
      const scores = match(saved, order);
      scores.forEach((score, j) => {
        const record = stats[order[j]];
        record.vp += score;
        record.games++;
        record.rank += 1 + scores.filter(s => s > score).length;
      });
      order.push(order.shift());
    }
  }
  for (const [level, {games, vp, rank}] of Object.entries(stats)) {
    console.log({level, games, meanScore: vp / games, meanPlace: rank / games});
  }
} finally {
  await rm(dir, {recursive: true, force: true});
}
