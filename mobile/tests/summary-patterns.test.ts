import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {test} from 'node:test';
import {cardEffect} from '../src/effects.ts';

// Use the outcomes exercised by the engine tests as an independent source of amounts.
// These event paths remove the maximum number of plants the player can choose.
const load = createRequire(import.meta.url);
type Outcomes = Record<string, Record<string, number>>;
const {projects, preludes}: {projects: Outcomes; preludes: Outcomes} = load('./qa-cards-outcomes.cjs');

test('optional plant losses show the maximum rather than promising a loss', () => {
  for (const name of ['Asteroid', 'Big Asteroid', 'Comet', 'Deimos Down', 'Giant Ice Asteroid', 'Mining Expedition']) {
    const {rivalPlants} = projects[name];
    assert.ok(rivalPlants < 0, name);
    assert.ok(cardEffect(name)?.includes('Remove up to ' + -rivalPlants + ' plants'), name);
  }
});

test('transfers name the production and who receives it', () => {
  for (const [name, resource] of [
    ['Energy Tapping', 'energy'],
    ['Power Supply Consortium', 'energy'],
    ['Great Escarpment Consortium', 'steel'],
    ['Asteroid Mining Consortium', 'titanium'],
  ]) {
    const change = projects[name];
    const amount = change[resource + 'Production'];
    assert.equal(amount, -change['rival' + resource[0].toUpperCase() + resource.slice(1) + 'Production'], name);
    assert.ok(cardEffect(name)?.includes('Transfer ' + amount + ' ' + resource + ' prod. to yourself'), name);
  }
});

test('opening production changes do not include the one-time stock gain', () => {
  for (const [name, key, unit] of [
    ['Martian Industries', 'megacredits', 'M€'],
    ['Biofuels', 'plants', 'plants'],
    ['Mohole Excavation', 'heat', 'heat'],
  ]) {
    const [production, gain] = cardEffect(name)!.split(' · ');
    assert.match(production, /^Production /, name);
    assert.equal(gain, 'Gain ' + preludes[name][key] + ' ' + unit, name);
  }
});
