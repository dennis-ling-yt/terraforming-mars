// Run under the engine's tsx loader for JSON imports in the shared client code.
// The fixture limits the deal to predictable cards. All moves go through the
// production client decision builder and the server's real player-input route.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {localStack} from './local-game.mjs';
import {getPlayer, gameConfig, submit, messageText} from '../src/game.ts';
import {decide} from '../src/decisions.ts';

function selection(v, p) {
  const title = messageText(p.title);
  switch (p.type) {
    case 'initialCards':
      return {
        children: {
          0: {cards: [p.options[0].cards[0].name]},
          1: {cards: p.options[1].cards.slice(0, 2).map((c) => c.name)},
          2: {cards: []},
        },
      };
    case 'space':
      return {value: p.spaces[0]};
    case 'card':
      return {
        cards: p.cards
          .filter((c) => !c.isDisabled)
          .slice(0, p.min)
          .map((c) => c.name),
      };
    case 'option':
    case 'payment':
      return {};
    case 'and':
      return {children: p.options.map((q) => selection(v, q))};
    case 'or': {
      const pick = (index) => ({index, children: {[index]: selection(v, p.options[index])}});
      const projects = p.options.findIndex((q) => messageText(q.title) === 'Standard projects');
      if (projects >= 0 && standard(v, p.options[projects])) return pick(projects);
      const pass = p.options.findIndex((q) =>
        /Pass for this generation|Done|Finish placing|Skip/.test(messageText(q.title)),
      );
      if (pass >= 0) return pick(pass);
      const space = p.options.findIndex((q) => q.type === 'space');
      if (space >= 0) return pick(space);
      throw Error('Unplanned choice: ' + p.options.map((q) => messageText(q.title)).join(' / '));
    }
    case 'projectCard':
      return {cards: [standard(v, p)]};
    default:
      throw Error('Unplanned prompt: ' + p.type + ' ' + title);
  }
}
function standard(v, p) {
  const g = v.game;
  const order = [
    g.oceans < 9 ? 'Aquifer' : null,
    g.temperature < 8 ? 'Asteroid:SP' : null,
    g.oxygenLevel < 14 ? 'Greenery' : null,
  ];
  return order.find((name) =>
    p.cards.some(
      (c) => c.name === name && !c.isDisabled && c.calculatedCost <= v.thisPlayer.megacredits,
    ),
  );
}
test('play two seats through final scoring with the mobile decision code', async (t) => {
  const stack = await localStack(process.argv[2]);
  t.after(stack.close);
  const config = gameConfig(['Player A', 'Player B']);
  config.customCorporationsList = ['CrediCor', 'Helion', 'Saturn Systems', 'Teractor'];
  config.customPreludes = [
    'Allied Bank',
    'Donation',
    'Supply Drop',
    'Power Generation',
    'Mining Operations',
    'Business Empire',
    'Metals Company',
    'Industrial Complex',
  ];
  const r = await fetch(stack.engine + '/api/creategame', {
    method: 'POST',
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify(config),
  });
  assert.equal(r.status, 200);
  const {players} = await r.json();
  const seen = new Set();
  let moves = 0;
  while (moves < 500) {
    const views = await Promise.all(players.map((p) => getPlayer(stack.engine, p.id)));
    const current = views.find((v) => v.waitingFor && !v.waitingFor.optional);
    const game = views[0].game;
    if (game.phase === 'end') {
      assert.deepEqual([game.oceans, game.temperature, game.oxygenLevel], [9, 8, 14]);
      for (const v of views) assert.ok(v.thisPlayer.victoryPointsBreakdown.total > 0);
      assert.ok(seen.has('preludes') && seen.has('action') && seen.has('research'));
      console.log('Final scoring reached in', game.generation, 'generations and', moves, 'decisions.');
      return;
    }
    assert.ok(current, 'No player can act in ' + game.phase);
    seen.add(game.phase);
    const p = current.waitingFor;
    const result = decide(current, p, selection(current, p));
    assert.ok(result.response, result.issue);
    await submit(stack.engine, current, result.response);
    moves++;
  }
  assert.fail('No final score after 500 decisions.');
});
