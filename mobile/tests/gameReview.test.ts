import assert from 'node:assert/strict';
import {scoreName} from '../src/goalRules.ts';
import {test} from 'node:test';
import {playerLabel, type PlayerView, type PublicPlayer} from '../src/game.ts';
import {review} from '../src/gameReview.ts';

function game() {
  const players = ['red', 'yellow', 'green'].map((color, i) => ({
    name: ['Sol', 'Luna', 'Fern'][i], color, megacredits: 10 - i,
    victoryPointsBreakdown: {total: [44, 50, 36][i], terraformRating: 32, milestones: 5, awards: 0,
      greenery: 2, city: 1, victoryPoints: [4, 10, -4][i], negativeVP: 4},
    victoryPointsByGeneration: [[21, 33, 37, 44], [19, 35, 37, 50], [17, 22, 23, 36]][i],
  } as unknown as PublicPlayer));
  return {color: 'red', players, thisPlayer: players[0],
    game: {phase: 'end', generation: 4, temperature: 8, oxygenLevel: 14, oceans: 9,
      globalsPerGeneration: [
        {temperature: -30, oxygen: 0, oceans: 0}, {temperature: -16, oxygen: 8, oceans: 4},
        {temperature: 2, oxygen: 14, oceans: 9}, {temperature: 8, oxygen: 14, oceans: 9},
      ]}} as PlayerView;
}

test('only a joined, finished seat can derive the review, even after Mars is complete', () => {
  const view = game();
  for (const phase of ['research', 'action', 'production', 'finalGreenery']) {
    assert.equal(review({...view, game: {...view.game, phase}}), undefined);
  }
  assert.equal(review({...view, color: 'green'}), undefined);
  assert.equal(review({...view, thisPlayer: {...view.thisPlayer, name: 'Other'}}), undefined);
  assert.equal(review({...view, players: []}), undefined);
});

test('keep engine totals, negative cards, zero awards and ranks in the order of the scores', () => {
  const v = game();
  const {rows, moments} = review(v)!;
  assert.deepEqual(rows.map(r => [r.name, r.color, r.rank, r.total]), [
    ['Luna', 'yellow', 1, 50], ['Sol', 'red', 2, 44], ['Fern', 'green', 3, 36],
  ]);
  assert.deepEqual(rows[2].scores, [32, 5, 0, 2, 1, -4]);
  assert.deepEqual(moments.map(m => m.generation), [2, 4]);
  assert.match(moments[0].text, /Luna.*35.*Sol.*33.*projected awards/i);
  assert.match(moments[1].text, /2°C.*8°C/);
  const score = v.players[2].victoryPointsBreakdown;
  for (const city of [2, NaN, undefined, 1.2]) {
    Object.assign(score, {city});
    const row = review(v)!.rows[2];
    assert.equal(row.scores, undefined);
    assert.equal(row.total, 36);
  }
});

test('ties and gaps do not imply changes of leader, and the last sample includes final greenery', () => {
  const v = game();
  v.players[1].victoryPointsByGeneration = [22, 35, 36, 50];
  assert.match(review(v)!.moments[0].text, /Luna.*50.*Sol.*44.*final greenery/i);
  v.players[2].victoryPointsByGeneration = [17, 22, NaN, 36];
  assert.equal(review(v)!.moments.length, 1);
  v.game.globalsPerGeneration![2].oxygen = 13;
  assert.equal(review(v)!.moments.length, 0);
  v.players[0].victoryPointsBreakdown.total = 50;
  let result = review(v)!;
  assert.deepEqual(result.rows.map(r => r.rank), [1, 2, 3]);
  assert.match(result.notes.join(' '), /10 M€ to 9 M€/);
  v.players[0].megacredits = 9;
  result = review(v)!;
  assert.deepEqual(result.rows.map(r => r.rank), [1, 1, 3]);
  assert.match(result.notes.join(' '), /Equal M€/);
  assert.equal(result.moments.length, 0);
});

test('reject a wrong length or contradictory final reading only in the affected series', () => {
  const v = game();
  v.players[0].victoryPointsByGeneration = [0, 33, 44];
  v.players[1].victoryPointsByGeneration = [20, 35, 40, 49];
  v.players[2].victoryPointsByGeneration = [0, NaN, -1, 36];
  Object.assign(v.game.globalsPerGeneration![1], {temperature: -15, oxygen: 15, oceans: -1});
  v.game.globalsPerGeneration![3].oxygen = 13;
  const {rows, globals, moments} = review(v)!;
  assert.deepEqual(rows.map(r => r.values), [[], [], [0, undefined, -1, 36]]);
  assert.deepEqual(globals.map(g => g.values), [[-30, undefined, 2, 8], [], [0, undefined, 9, 9]]);
  assert.deepEqual(moments, []);
  v.game.globalsPerGeneration!.pop();
  assert.ok(review(v)!.globals.every(g => g.values.length === 0));
});

test('a final board reading is separate from missing samples, with no historical substitute', () => {
  const v = game();
  v.players[1].victoryPointsByGeneration![3] = NaN;
  v.game.globalsPerGeneration![3].temperature = NaN;
  const result = review(v)!;
  assert.equal(result.globals[0].values.at(-1), undefined);
  assert.equal(result.globals[0].total, 8);
  assert.equal(result.rows[0].values.at(-1), undefined);
  assert.equal(result.rows[0].total, 50);
  assert.deepEqual(result.moments.map(m => m.generation), [2]);
  delete v.game.globalsPerGeneration;
  for (const p of v.players) delete p.victoryPointsByGeneration;
  for (const generation of [4, 0, 2.5, NaN, Number.MAX_SAFE_INTEGER]) {
    v.game.generation = generation;
    assert.equal(review(v)!.hasHistory, false);
  }
});

test('the color keeps even duplicate display names distinct through a lead change', () => {
  const view = game();
  view.players[1].name = view.players[0].name;
  const result = review(view)!;
  assert.deepEqual(result.moments.map(m => m.generation), [2, 4]);
  assert.match(result.moments[0].text, /^Sol \(yellow\).*Sol \(red\)/);
});

test('invalid generation counts and impossible final global fallback readings are unavailable', () => {
  const v = game();
  for (const n of [-1, 0, 0.5, NaN, Number.MAX_SAFE_INTEGER + 1]) {
    assert.equal(review({...v, game: {...v.game, generation: n}})!.n, 0);
  }
  delete v.game.globalsPerGeneration;
  Object.assign(v.game, {temperature: 7, oxygenLevel: 15, oceans: 10});
  assert.ok(review(v)!.globals.every(g => !Number.isFinite(g.total)));
});

test('target labels distinguish a person from a computer with the same displayed name', () => {
  const view = game();
  view.players[1].name = 'atlas';
  view.players[2].name = 'Atlas · Hard CPU';
  assert.equal(playerLabel(view, 'yellow'), 'atlas (yellow)');
  assert.equal(playerLabel(view, 'green'), 'Atlas (green)');
  assert.equal(playerLabel(view, 'red'), 'Sol (you)');
  assert.equal(scoreName(view, 'yellow'), 'atlas (yellow)');
  assert.equal(scoreName(view, 'red'), 'You');
  view.players[2].color = 'orange';
  assert.equal(playerLabel(view, 'orange'), 'Atlas (orange)');
  assert.deepEqual(review(view)!.rows.map(row => row.name).sort(), ['Atlas (orange)', 'Sol', 'atlas (yellow)']);
  view.players[1].name = 'you';
  assert.equal(playerLabel(view, 'yellow'), 'Player “you”');
});

test('a missing rival name leaves the target color and a readable tied review', () => {
  const view = game();
  const rival = view.players[1];
  Reflect.deleteProperty(rival, 'name');
  rival.victoryPointsBreakdown.total = 44;
  assert.equal(playerLabel(view, rival.color), rival.color);
  const row = review(view)!.rows.find(row => row.color === rival.color);
  assert.equal(row?.name, 'Unknown player');
});
