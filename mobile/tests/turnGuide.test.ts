import {strict as assert} from 'node:assert';
import {test} from 'node:test';
import * as engine from '../../src/common/constants.ts';
import type {Game, Prompt} from '../src/game.ts';
import {globalScales, limits, orderedChoices, turnAction, type GlobalScale} from '../src/turnGuide.ts';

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

// Node cannot resolve the engine's own track file, so rebuild what it sends from the same constants.
// ServerModel.spec.ts and engine.test.mjs check the real thing.
type Tracks = NonNullable<Game['globalTracks']>;
const list = (min: number, max: number, size = 1) => Array.from({length: (max - min) / size + 1}, (_, i) => min + i * size);
const tharsis: Tracks = {
  temperature: {steps: list(engine.MIN_TEMPERATURE, engine.MAX_TEMPERATURE, 2), bonuses: [
    {value: engine.TEMPERATURE_BONUS_FOR_HEAT_1, bonus: 'heatproduction'},
    {value: engine.TEMPERATURE_BONUS_FOR_HEAT_2, bonus: 'heatproduction'},
    {value: engine.TEMPERATURE_FOR_OCEAN_BONUS, bonus: 'ocean'},
  ]},
  oxygen: {steps: list(engine.MIN_OXYGEN_LEVEL, engine.MAX_OXYGEN_LEVEL),
    bonuses: [{value: engine.OXYGEN_LEVEL_FOR_TEMPERATURE_BONUS, bonus: 'temperature'}]},
  oceans: {steps: list(0, engine.MAX_OCEAN_TILES), bonuses: []},
};
function scales(temperature: number, oxygenLevel: number, oceans: number, globalTracks = tharsis, phase = 'action') {
  const result = globalScales({phase, temperature, oxygenLevel, oceans, globalTracks});
  assert.ok(result);
  const [t, o, w] = result;
  assert.ok(t && o && w && result.length === 3);
  return [t, o, w] as const;
}
const heading = ({title, value, status, next}: GlobalScale) => [title, value, status, next];
const states = (scale: GlobalScale) => scale.cells.flatMap(cell => cell.reward?.state ?? []);
const numbers = (scale: GlobalScale) => scale.cells.flatMap(cell => cell.number ?? []);
const taken = (scale: GlobalScale) => scale.cells.filter(cell => cell.taken).length;

test('the numbers shown without scale data use the engine maximums', () => {
  assert.deepEqual(limits, {temperature: engine.MAX_TEMPERATURE, oxygenLevel: engine.MAX_OXYGEN_LEVEL,
    oceans: engine.MAX_OCEAN_TILES});
});

test('scales show the value, steps left, numbered cells, rewards and one spoken label', () => {
  const [t, o, w] = scales(-8, 5, 4);
  assert.deepEqual(heading(t), ['Temperature', '−8°C', '8 steps left', 'Ocean in 4 steps']);
  assert.deepEqual(heading(o), ['Oxygen', '5%', '9 steps left', '+2°C in 3 steps']);
  assert.deepEqual(heading(w), ['Oceans', '4 / 9', '5 left', undefined]);
  assert.deepEqual([t, o, w].map(scale => [scale.cells.length, taken(scale)]), [[20, 12], [15, 6], [9, 4]]);
  assert.deepEqual(numbers(t), ['−30', '−24', '−20', '−8', '0', '+8']);
  assert.deepEqual(numbers(o), ['0', '5', '8', '14']);
  assert.deepEqual(numbers(w), []);
  assert.deepEqual(t.cells.filter(cell => cell.reward).map(cell => [cell.step, cell.reward?.bonus, cell.reward?.state]),
    [[-24, 'heatproduction', 'reached'], [-20, 'heatproduction', 'reached'], [0, 'ocean', 'ahead']]);
  assert.equal(t.label, 'Temperature -8 of 8 degrees Celsius, 8 steps left. Heat production at -24, reached. ' +
    'Heat production at -20, reached. Ocean at 0, in 4 steps.');
  assert.equal(o.label, 'Oxygen 5 of 14 percent, 9 steps left. +2°C at 8, in 3 steps.');
  assert.equal(w.label, 'Oceans 4 of 9, 5 left.');
});

test('scales depend only on the game passed in', () => {
  const before = structuredClone(tharsis);
  scales(-8, 5, 4);
  assert.deepEqual(heading(scales(-6, 5, 4)[0]), ['Temperature', '−6°C', '7 steps left', 'Ocean in 3 steps']);
  assert.deepEqual(heading(scales(-8, 5, 4)[0]), ['Temperature', '−8°C', '8 steps left', 'Ocean in 4 steps']);
  assert.deepEqual(tharsis, before);
});

test('no scales are drawn unless the server sends all three', () => {
  const game = {phase: 'action', temperature: -8, oxygenLevel: 5, oceans: 4};
  const {temperature, oxygen, oceans} = tharsis;
  assert.equal(globalScales(game), undefined);
  for (const globalTracks of [null, [], {}, {oxygen, oceans}, {temperature, oceans}, {temperature, oxygen},
    {temperature, oxygen, oceans: {steps: [], bonuses: []}}, {temperature, oxygen, oceans: {steps: oceans.steps}},
    {temperature, oxygen, oceans: {steps: [0], bonuses: {}}}, {temperature, oxygen, oceans: {steps: '09', bonuses: []}},
    {temperature, oxygen: {bonuses: []}, oceans}, {temperature, oxygen, oceans: {steps: [0, '1', 2], bonuses: []}},
    {temperature, oxygen, oceans: {steps: [0, 1, 1], bonuses: []}}, {temperature, oxygen: {steps: oxygen.steps, bonuses: [null]}, oceans},
    {temperature, oxygen: {steps: oxygen.steps, bonuses: [{value: '8', bonus: 'temperature'}]}, oceans},
    {temperature, oxygen: {steps: oxygen.steps, bonuses: [{value: 8}]}, oceans}]) {
    assert.equal(globalScales({...game, globalTracks: globalTracks as unknown as Tracks}), undefined, JSON.stringify(globalTracks));
  }
});

test('scales at the start have every reward ahead, and at the maximum are complete', () => {
  const start = scales(-30, 0, 0);
  assert.deepEqual(start.map(heading), [
    ['Temperature', '−30°C', '19 steps left', 'Heat production in 3 steps'],
    ['Oxygen', '0%', '14 steps left', '+2°C in 8 steps'],
    ['Oceans', '0 / 9', '9 left', undefined],
  ]);
  assert.deepEqual(start.map(taken), [1, 1, 0]);
  assert.deepEqual(start.map(states), [['ahead', 'ahead', 'ahead'], ['ahead'], []]);
  assert.deepEqual(scales(6, 13, 8).map(scale => scale.status), ['1 step left', '1 step left', '1 left']);
  const done = scales(8, 14, 9);
  assert.deepEqual(done.map(heading), [
    ['Temperature', '+8°C', 'Complete', undefined],
    ['Oxygen', '14%', 'Complete', undefined],
    ['Oceans', '9 / 9', 'Complete', undefined],
  ]);
  assert.deepEqual(done.map(taken), [20, 15, 9]);
  assert.deepEqual(done.map(states), [['reached', 'reached', 'reached'], ['reached'], []]);
  assert.equal(done[1].label, 'Oxygen 14 of 14 percent, complete. +2°C at 8, reached.');
  assert.equal(done[2].label, 'Oceans 9 of 9, complete.');
});

for (const [temperature, next, reached] of [
  [-26, 'Heat production in 1 step', 0],
  [-24, 'Heat production in 2 steps', 1],
  [-22, 'Heat production in 1 step', 1],
  [-20, 'Ocean in 10 steps', 2],
  [-2, 'Ocean in 1 step', 2],
  [0, undefined, 3],
  [2, undefined, 3],
] as const) {
  test('at ' + temperature + '°C the next reward is ' + next, () => {
    const [t] = scales(temperature, 0, 0);
    assert.equal(t.next, next);
    assert.equal(states(t).filter(state => state === 'reached').length, reached);
  });
}

test('rewards that cannot pay out are unavailable and never named as next', () => {
  const [t] = scales(-6, 9, 9);
  assert.deepEqual([states(t), t.next], [['reached', 'reached', 'unavailable'], undefined]);
  assert.ok(t.label.endsWith('Ocean at 0, unavailable.'));
  const [warm, o] = scales(8, 5, 4);
  assert.deepEqual([states(o), o.next], [['unavailable'], undefined]);
  assert.equal(o.label, 'Oxygen 5 of 14 percent, 9 steps left. +2°C at 8, unavailable.');
  assert.equal(warm.label, 'Temperature 8 of 8 degrees Celsius, complete. Heat production at -24, reached. ' +
    'Heat production at -20, reached. Ocean at 0, reached.');
  assert.equal(scales(6, 5, 4)[1].next, '+2°C in 3 steps');
  assert.equal(scales(-6, 5, 8)[0].next, 'Ocean in 3 steps');
  // Full oceans or a maximum temperature block only the reward that needs them.
  assert.equal(scales(-30, 0, 9)[0].next, 'Heat production in 3 steps');
  assert.equal(scales(8, 5, 4, {...tharsis, oxygen: {...tharsis.oxygen, bonuses: [{value: 7, bonus: 'drawcard'}]}})[1].next,
    'Reward in 2 steps');
});

test('a World Government raise earns no heat production, and still earns an ocean or temperature', () => {
  const solar = (temperature: number, oxygen: number) => scales(temperature, oxygen, 0, tharsis, 'solar');
  const [t] = solar(-26, 0);
  assert.deepEqual([states(t), t.next], [['unavailable', 'ahead', 'ahead'], 'Heat production in 3 steps']);
  assert.equal(t.label, 'Temperature -26 of 8 degrees Celsius, 17 steps left. Heat production at -24, unavailable. ' +
    'Heat production at -20, in 3 steps. Ocean at 0, in 13 steps.');
  // It raises one step, so later rewards stay open.
  assert.equal(solar(-28, 0)[0].next, 'Heat production in 2 steps');
  assert.deepEqual(solar(-2, 7).map(scale => scale.next), ['Ocean in 1 step', '+2°C in 1 step', undefined]);
});

test('the nearest reward is named whatever order or cell the server lists it in', () => {
  const {steps, bonuses} = tharsis.temperature;
  assert.equal(scales(-30, 0, 0, {...tharsis, temperature: {steps, bonuses: bonuses.toReversed()}})[0].next, 'Heat production in 3 steps');
  const [shared] = scales(-8, 0, 9, {...tharsis, temperature: {steps, bonuses: [{value: 0, bonus: 'ocean'}, {value: 0, bonus: 'plant'}]}});
  assert.deepEqual([shared.next, shared.cells.find(cell => cell.step === 0)?.reward?.bonus], ['Reward in 4 steps', 'plant']);
  assert.ok(shared.label.endsWith('Ocean at 0, unavailable. Reward at 0, in 4 steps.'));
});

test('each scale names only its own reward when the oxygen reward would earn the next one', () => {
  const [t, o] = scales(-2, 7, 8);
  assert.deepEqual([t.next, o.next], ['Ocean in 1 step', '+2°C in 1 step']);
  assert.equal(o.label, 'Oxygen 7 of 14 percent, 7 steps left. +2°C at 8, in 1 step.');
});

test('the current cell and both ends print their number, and a reward cell next to the current one keeps only its token', () => {
  assert.deepEqual(numbers(scales(-24, 0, 0)[0]), ['−30', '−24', '−20', '0', '+8']);
  assert.deepEqual(numbers(scales(-22, 0, 0)[0]), ['−30', '−22', '0', '+8']);
  assert.deepEqual(numbers(scales(-28, 0, 0)[0]), ['−30', '−28', '−24', '−20', '0', '+8']);
  assert.deepEqual(numbers(scales(-30, 13, 0)[1]), ['0', '8', '13', '14']);
  assert.deepEqual(states(scales(-22, 0, 0)[0]), ['reached', 'ahead', 'ahead']);
  for (const temperature of tharsis.temperature.steps) {
    for (const oxygen of tharsis.oxygen.steps) {
      for (const {title, cells} of scales(temperature, oxygen, 0).slice(0, 2)) {
        const at = [title, temperature, oxygen].join(' ');
        const current = cells.filter(cell => cell.current);
        assert.deepEqual(current.map(cell => cell.step), [title === 'Oxygen' ? oxygen : temperature], at);
        assert.ok(current[0]?.number, at);
        assert.ok(cells[0]?.number && cells.at(-1)?.number, at);
        const inner = cells.slice(1, -1);
        assert.ok(!inner.some((cell, i) => cell.number && inner[i + 1]?.number), at);
      }
    }
  }
});

test('unknown rewards and unlisted values never break a scale', () => {
  const {steps} = tharsis.temperature;
  // An inherited property name catches a lookup in a plain object.
  const odd = {...tharsis, temperature: {steps, bonuses: [{value: -24, bonus: 'constructor'}, {value: -23, bonus: 'ocean'}]}};
  const [t] = scales(-30, 0, 0, odd);
  assert.deepEqual([t.next, states(t)], ['Reward in 3 steps', ['ahead']]);
  assert.ok(t.label.endsWith('19 steps left. Reward at -24, in 3 steps.'));
  const [between] = scales(-7, 0, 0);
  assert.deepEqual([between.status, between.next, taken(between), between.cells.some(cell => cell.current)],
    ['8 steps left', 'Ocean in 4 steps', 12, false]);
  assert.deepEqual([scales(10, 0, 0)[0].status, scales(-40, 0, 0)[0].status], ['Complete', '20 steps left']);
  for (const outside of [10, -40]) assert.ok(!scales(outside, 0, 0)[0].cells.some(cell => cell.current), String(outside));
});

test('a longer map uses its own values and maximums', () => {
  const [t, o, w] = scales(-20, 0, 0, {
    temperature: {steps: list(engine.MIN_TEMPERATURE, engine.MAX_TEMPERATURE_AMAZONIS, 2), bonuses: [
      ...tharsis.temperature.bonuses.slice(0, 2), {value: engine.TEMPERATURE_BONUS_FOR_PLANT, bonus: 'plant'}]},
    oxygen: {steps: list(engine.MIN_OXYGEN_LEVEL, engine.MAX_OXYGEN_LEVEL_AMAZONIS), bonuses: []},
    oceans: {steps: list(0, engine.MAX_OCEAN_TILES_AMAZONIS), bonuses: []},
  });
  assert.deepEqual([t.cells.length, o.cells.length, w.cells.length], [23, 19, 11]);
  assert.deepEqual([t.next, o.next, w.value], ['Reward in 4 steps', undefined, '0 / 11']);
  assert.deepEqual([t.status, t.cells.at(-1)?.number], ['17 steps left', '+14']);
  assert.ok(t.label.startsWith('Temperature -20 of 14 degrees'));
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
