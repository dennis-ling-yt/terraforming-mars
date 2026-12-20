import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {test} from 'node:test';
import {actionEffects} from '../src/effects-actions.ts';
import {automatedEffects} from '../src/effects-automated.ts';
import {openingEffects} from '../src/effects-opening.ts';
import {cardEffect, standardDescriptions} from '../src/effects.ts';

const load = createRequire(import.meta.url);
const cards: Record<string, {type: string; description: string}> = load('../src/card-data.json');
const names = Object.keys(load('../scripts/subjects.cjs'));

test('every card and standard project has one short effect in its own category', () => {
  for (const [effects, types] of [
    [openingEffects, ['prelude', 'corporation']],
    [actionEffects, ['event', 'active']],
    [automatedEffects, ['automated']],
  ] as const) {
    const expected = Object.keys(cards).filter((name) => types.some((t) => t === cards[name].type));
    assert.deepEqual(Object.keys(effects).sort(), expected.sort());
  }
  assert.deepEqual(Object.keys(standardDescriptions).sort(), names.filter((n) => !cards[n]).sort());
  assert.equal(names.length, 293);
  for (const name of names) {
    const effect = cardEffect(name);
    assert.ok(effect && effect.trim() === effect, name);
    assert.doesNotMatch(effect, /[\r\n…]|\.\.\./, name);
    assert.ok(effect.length <= 34, name + ' needs a shorter summary or a layout review');
  }
});

test('similar names preserve card identity and distinguish production from stock', () => {
  assert.equal(cardEffect('Asteroid:SP'), 'Raise temperature 1 step');
  assert.equal(cardEffect('Asteroid'), '+2°C and 2 titanium');
  assert.equal(cardEffect('Mine'), '+1 steel production');
  assert.equal(cardEffect('Mineral Deposit'), 'Gain 5 steel');
  assert.equal(cardEffect('Donation'), 'Gain 21 M€');
  assert.equal(cardEffect('Helion'), 'Spend heat as M€');
  assert.equal(cardEffect('Unknown'), undefined);
  assert.equal(cardEffect('constructor'), undefined);
});

test('the Protected Habitats effect and detail both include its three resource icons', () => {
  for (const resource of ['plants', 'animals', 'microbes']) {
    assert.ok(cardEffect('Protected Habitats')?.includes(resource));
    assert.ok(cards['Protected Habitats'].description.includes(resource));
  }
});
