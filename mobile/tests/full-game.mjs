// Run under the engine's tsx loader for JSON imports in the shared client code.
// The fixture limits the deal to predictable cards. All moves go through the
// production client decision builder and the server's real player-input route.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {selection} from './selection.mjs';
import {localStack} from './local-game.mjs';
import {getPlayer, gameConfig, submit} from '../src/game.ts';
import {decide} from '../src/decisions.ts';
import {buttonTitle} from '../src/buttonTitle.ts';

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
  const resumed = [];
  let moves = 0;
  while (moves < 500) {
    const views = await Promise.all(players.map((p) => getPlayer(stack.engine, p.id)));
    const current = views.find((v) => v.waitingFor && !v.waitingFor.optional);
    const game = views[0].game;
    if (game.phase === 'end') {
      assert.deepEqual([game.oceans, game.temperature, game.oxygenLevel], [9, 8, 14]);
      for (const v of views) assert.ok(v.thisPlayer.victoryPointsBreakdown.total > 0);
      assert.ok(seen.has('preludes') && seen.has('action') && seen.has('research'));
      assert.deepEqual(resumed, ['initialCards', 'card']);
      console.log('Final scoring reached in', game.generation, 'generations and', moves, 'decisions.');
      return;
    }
    assert.ok(current, 'No player can act in ' + game.phase);
    seen.add(game.phase);
    const p = current.waitingFor;
    const draft = selection(current, p);
    // Setup and later purchases both use the research phase. Interrupt each
    // after the first seat buys a card, while the other seat is choosing.
    const purchase = game.phase === 'research' && !resumed.includes(p.type) &&
      (p.type === 'initialCards' || p.type === 'card');
    if (purchase && p.type === 'initialCards') {
      draft.children[2].cards = [p.options[2].cards[0].name];
    } else if (purchase) {
      draft.cards = [p.cards[0].name];
    }
    const result = decide(current, p, draft);
    assert.ok(result.response, result.issue);
    await submit(stack.engine, current, result.response);
    if (purchase) {
      let buyer = await getPlayer(stack.engine, current.id);
      if (buyer.waitingFor?.type === 'payment') {
        const payment = decide(buyer, buyer.waitingFor, {});
        assert.ok(payment.response, payment.issue);
        await submit(stack.engine, buyer, payment.response);
        moves++;
        buyer = await getPlayer(stack.engine, current.id);
      }
      const pending = views.find((v) => v.id !== buyer.id);
      assert.ok(!buyer.waitingFor, 'The purchase should be complete before restarting');
      assert.equal(buyer.cardsInHand.length, current.cardsInHand.length + 1);
      assert.equal(pending.waitingFor.type, p.type);
      await stack.restart();
      const restored = await getPlayer(stack.engine, buyer.id);
      const other = await getPlayer(stack.engine, pending.id);
      assert.ok(!restored.waitingFor, 'Buyer should not have to choose twice');
      // The engine recomputes card warnings each turn and does not save them.
      const hand = (view) => view.cardsInHand.map((card) => ({...card, warnings: undefined}));
      assert.deepEqual(hand(restored), hand(buyer));
      assert.equal(restored.thisPlayer.megacredits, buyer.thisPlayer.megacredits);
      assert.deepEqual(other.waitingFor, pending.waitingFor);
      resumed.push(p.type);
    }
    moves++;
  }
  assert.fail('No final score after 500 decisions.');
});

test('labels match the cost and consequences of optional card decisions', () => {
  const buy = {type: 'card', min: 0, max: 2, buttonLabel: 'Buy', purchaseCost: 3};
  assert.equal(buttonTitle(buy, {}), 'Buy no cards');
  assert.equal(buttonTitle(buy, {cards: ['Mine', 'Comet']}), 'Buy 2 cards for 6 M€');
  assert.equal(buttonTitle({...buy, purchaseCost: 0}, {cards: ['Mine']}), 'Buy 1 card for 0 M€');
  const director = {type: 'card', min: 0, max: 1, buttonLabel: 'Buy', cards: [{name: 'Donation'}]};
  assert.equal(buttonTitle(director, {}), 'Discard Prelude');
  assert.equal(buttonTitle(director, {cards: ['Donation']}), 'Play for 12 M€ + 1 Director');
  const sell = {type: 'card', title: 'Sell patents', buttonLabel: 'Sell'};
  assert.equal(buttonTitle({type: 'or', options: [sell]}, {
    index: 0, children: {0: {cards: ['Mine', 'Comet']}},
  }), 'Sell 2 patents for 2 M€');
});
