import assert from 'node:assert/strict';
import {test} from 'node:test';
import {actionRules} from '../src/actionRules.ts';

test('Main Belt Asteroids lets you add anywhere but rewards only asteroids added here', () => {
  assert.deepEqual(actionRules('Main Belt Asteroids'), {
    onPlay: 'Lose 5 M€',
    action: 'Add 1 asteroid to any card',
    ongoing: 'Gain 1 titanium per asteroid added here',
    points: '1 VP per 2 asteroids here',
  });
});

test('microbe actions keep both alternatives separate from setup and payment effects', () => {
  assert.deepEqual(actionRules('Nitrite Reducing Bacteria'), {
    onPlay: 'Add 3 microbes here',
    action: 'Add 1 microbe here or spend 3 here for 1 TR',
  });
  assert.deepEqual(actionRules('Psychrophiles'), {
    action: 'Add 1 microbe here',
    ongoing: 'Each microbe here can pay 2 M€ toward a plant card',
  });
});

test('Palladin Shipping separates the titanium you start with, spend, and earn', () => {
  assert.deepEqual(actionRules('Palladin Shipping'), {
    onPlay: 'Gain 5 titanium',
    action: 'Spend 2 titanium to raise temperature 2°C',
    ongoing: 'Gain 1 titanium per space event you play',
  });
});
