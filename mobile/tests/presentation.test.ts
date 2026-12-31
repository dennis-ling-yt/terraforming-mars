import {test} from 'node:test';
import assert from 'node:assert/strict';
import {openingLocked, gridSize, readiness, referenceProjects, placementTarget} from '../src/presentation.ts';
import type {PlayerView} from '../src/game.ts';

test('empty deals alone lock Cards, including the waiting shortcut', () => {
  const view = {
    game: {generation: 1, phase: 'research'},
    waitingFor: {type: 'initialCards'},
    thisPlayer: {tableau: []},
  } as unknown as PlayerView;
  assert.equal(openingLocked(view), true);
  for (const key of ['cardsInHand', 'preludeCardsInHand', 'draftedCards', 'pickedCorporationCard']) {
    assert.equal(openingLocked({...view, [key]: [{name: 'Fish'}]}), false);
  }
  assert.equal(openingLocked({...view, thisPlayer: {...view.thisPlayer, tableau: [{name: 'Fish'}]}}), false);
  assert.equal(openingLocked({...view, waitingFor: undefined, game: {...view.game, generation: 2}}), false);
});
test('small phones and large text have fewer columns, stable payment groups stay paired', () => {
  assert.deepEqual(
    [440, 375, 320].map(width => gridSize(width, 1).count),
    [3, 2, 1]
  );
  assert.equal(gridSize(375, 1.6).count, 1);
  assert.equal(gridSize(440, 1, true).count, 2);
});
test('readiness never comes from draft eligibility, real losses count separately', () => {
  assert.equal(readiness({name: 'AI Central'}), undefined);
  const card = {name: 'AI Central', facts: {losses: [{unit: 'energy' as const, count: 1, current: 0, met: false}]}};
  assert.equal(readiness(card, {playable: true, requirements: []})?.label, 'Ready');
  assert.deepEqual(
    readiness(card, {
      playable: false,
      requirements: [{kind: 'science tag', target: 3, current: 1, max: false, satisfied: false}],
    }),
    {label: 'Need 1 energy prod.', more: 1}
  );
  assert.equal(readiness(card, {playable: false, requirements: []})?.more, 0);
  assert.equal(referenceProjects()[0].calculatedCost, 11);
  assert.equal(referenceProjects('ThorGate')[0].calculatedCost, 8);
  assert.equal(referenceProjects('ThorGate')[1].calculatedCost, 14);
});
test('only the current recorded placement can be highlighted', () => {
  const space = {id: 'c01', tileType: 2, bonus: [], spaceType: 'colony', placement: {event: 'g1:42'}};
  assert.equal(placementTarget([space], {id: 'c01', event: 'g1:42'}), 'c01');
  assert.equal(placementTarget([space], {id: 'c01', event: 'old'}), undefined);
  assert.equal(placementTarget([{...space, placement: undefined}], {id: 'c01', event: 'g1:42'}), undefined);
});
test('variable faces keep source order while filling the shortest column', async () => {
  const {placements} = await import('../src/presentation.ts');
  assert.deepEqual(placements([80, 60, 70, 52], 2, 100, 4), {
    height: 136,
    positions: [
      {left: 0, top: 0},
      {left: 104, top: 0},
      {left: 104, top: 64},
      {left: 0, top: 84},
    ],
  });
});
