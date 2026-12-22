import {strict as assert} from 'node:assert';
import {test} from 'node:test';
import type {PublicPlayer} from '../src/game.ts';
import {balances} from '../src/inventory.ts';

test('header and inventory share stock and signed production in board order, without adding TR', () => {
  const player = {
    terraformRating: 35, megacredits: 104, steel: 10, titanium: 3, plants: 9, energy: 0, heat: 9,
    megacreditProduction: -2, steelProduction: 0, titaniumProduction: 1,
    plantProduction: 3, energyProduction: 4, heatProduction: 2,
  } as PublicPlayer;
  assert.deepEqual(balances(player), [
    {key: 'megacredits', amount: 104, production: '-2'},
    {key: 'steel', amount: 10, production: '+0'},
    {key: 'titanium', amount: 3, production: '+1'},
    {key: 'plants', amount: 9, production: '+3'},
    {key: 'energy', amount: 0, production: '+4'},
    {key: 'heat', amount: 9, production: '+2'},
  ]);
});
