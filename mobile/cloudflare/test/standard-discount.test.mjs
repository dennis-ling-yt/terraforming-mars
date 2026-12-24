import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {test} from 'node:test';
import {fileURLToPath} from 'node:url';

const require = createRequire(import.meta.url);
process.env.TSX_TSCONFIG_PATH = fileURLToPath(new URL('../../../tsconfig.json', import.meta.url));
require('tsx/cjs');
const {setup, names, playPrelude, view, newCard} = require('../../tests/qa-cards-engine.cjs');
const {explainCards} = require('../card-values.mjs');

test('the Power Plant quote separates ThorGate from the Standard Technology refund', () => {
  const [, p, q] = setup('ThorGate', 'Donation');
  for (const seat of [p, q]) for (const name of names(seat.preludeCardsInHand)) playPrelude(seat, name);
  p.playedCards.push(newCard('Standard Technology'));
  const model = view(p);
  const projects = model.waitingFor.options.find(o => o.title === 'Standard projects').cards;
  const plant = projects.find(c => c.name === 'Power Plant:SP');
  assert.equal(plant.calculatedCost, 8);
  explainCards(p, model, {});
  assert.deepEqual(plant.rebates, [{name: 'Standard Technology', amount: 3}]);
  assert.deepEqual(plant.savings, [{name: 'ThorGate', amount: 3}]);
  assert.ok(projects.every(card => card === plant || !card.savings));
});
