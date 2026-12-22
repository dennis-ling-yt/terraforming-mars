import {strict as assert} from 'node:assert';
import {test} from 'node:test';
import * as engine from '../../src/common/constants.ts';
import type {Prompt} from '../src/game.ts';
import {conversionBonus, limits, orderedChoices, trackBonuses, turnAction} from '../src/turnGuide.ts';

function option(type: string, title: Prompt['title'], other: Partial<Prompt> = {}): Prompt {
  return {type, title, buttonLabel: '', ...other};
}
test('turn actions are distinct across first and subsequent actions, without classifying nested choices', () => {
  const project = option('projectCard', 'Play project card');
  const goal = (action: 'Claim' | 'Fund') => option('or', 'Goal', {
    options: [option('option', 'Name', {goal: {action, description: '', cost: 8}})],
  });
  const options = [
    project, option('projectCard', 'Standard projects'),
    option('card', 'Perform an action from a played card', {selectBlueCardAction: true}),
    option('card', 'Sell patents'),
    option('option', 'End Turn'), option('option', 'Pass for this generation'),
    option('space', {message: 'Convert ${0} plants into greenery', data: [{type: 1, value: '7'}]}),
    option('option', 'Convert 8 heat into temperature'), goal('Claim'), goal('Fund'),
  ];
  for (const title of ['Take your first action', 'Take your next action']) {
    const menu = option('or', title, {options});
    assert.deepEqual(options.map(o => turnAction(menu, o)),
      ['project', 'standard', 'activate', 'sell', 'end', 'pass', 'plants', 'heat', 'claim', 'fund']);
    const choices = orderedChoices(menu, 'red');
    assert.deepEqual(choices.map(c => c.action),
      ['claim', 'plants', 'heat', 'activate', 'project', 'fund', 'standard', 'sell', 'end', 'pass']);
    assert.deepEqual(choices.map(c => c.index), [8, 6, 7, 2, 0, 9, 1, 3, 4, 5]);
    for (const choice of choices) assert.equal(choice.option, options[choice.index]);
    assert.equal(turnAction(menu, option('card', 'Pick a card')), undefined);
  }
  assert.equal(turnAction(option('or', 'Choose a reward'), project), undefined);
});

const start = {temperature: -30, oxygenLevel: 0, oceans: 0};
test('Tharsis thresholds and targets match the engine and count the right unit per step', () => {
  assert.deepEqual(limits, {temperature: engine.MAX_TEMPERATURE, oxygenLevel: engine.MAX_OXYGEN_LEVEL,
    oceans: engine.MAX_OCEAN_TILES});
  const bonuses = trackBonuses(start);
  assert.deepEqual(bonuses.map(b => b.value), [engine.TEMPERATURE_BONUS_FOR_HEAT_1,
    engine.TEMPERATURE_BONUS_FOR_HEAT_2, engine.TEMPERATURE_FOR_OCEAN_BONUS,
    engine.OXYGEN_LEVEL_FOR_TEMPERATURE_BONUS]);
  assert.deepEqual(bonuses.map(b => b.steps), [3, 5, 15, 8]);
  assert.deepEqual(trackBonuses({...start, temperature: -24}).map(b => b.steps), [0, 2, 12, 8]);
  assert.deepEqual(trackBonuses({...start, temperature: -20}).map(b => b.steps), [0, 0, 10, 8]);
  assert.deepEqual(trackBonuses(limits).map(b => b.steps), [0, 0, 0, 0]);
});

test('one-step conversions show immediate and chained bonuses, never repeat or exceed caps', () => {
  for (const temperature of [-26, -22]) {
    assert.equal(conversionBonus('heat', {...start, temperature}), (temperature + 2) + '°C → +1 heat production');
    assert.equal(conversionBonus('plants', {...start, temperature, oxygenLevel: 7}), '8% O₂ → +2°C → +1 heat production');
  }
  const before = {temperature: -2, oxygenLevel: 7, oceans: 8};
  assert.equal(conversionBonus('plants', before), '8% O₂ → +2°C → Place an ocean');
  assert.equal(conversionBonus('heat', before), '0°C → Place an ocean');
  assert.equal(conversionBonus('plants', {...before, oceans: 9}), '8% O₂ → +2°C');
  assert.equal(conversionBonus('heat', {...before, oceans: 9}), undefined);
  assert.equal(conversionBonus('plants', {...before, temperature: 8}), undefined);
  assert.equal(conversionBonus('plants', {...before, oxygenLevel: 8}), undefined);
  assert.equal(conversionBonus('heat', {...before, temperature: 0}), undefined);
  assert.equal(conversionBonus('project', before), undefined);
});

test('priority groups never change the wire index, prior draft or nested prompt order', () => {
  const options = [
    option('option', 'End Turn'), option('option', 'Pass for this generation'),
    option('card', 'Sell patents'), option('option', 'Unrecognized'),
    option('projectCard', 'Play project card'),
    option('or', 'Claim a milestone', {options: [option('option', 'Mayor', {goal: {action:'Claim', cost:8, description:'Cities'}})]}),
  ];
  const before = structuredClone(options);
  const sorted = orderedChoices(option('or','Take your next action',{options}), 'red');
  assert.deepEqual(sorted.map(x => x.index), [5,4,2,3,0,1]);
  assert.deepEqual(sorted.filter(x => x.finish).map(x => x.action), ['end','pass']);
  assert.deepEqual(options, before);
  assert.deepEqual(orderedChoices(option('or','Nested',{options}), 'red').map(x => x.index), [0,1,2,3,4,5]);
  const loss = {target: 'red', resource: 'plants' as const, amount: 3};
  const targets = [option('option','Own',{loss}),option('option','Skip'),option('option','Other')];
  assert.deepEqual(orderedChoices(option('or','Targets',{options: targets}), 'red').map(x => x.index), [1,2,0]);
});
