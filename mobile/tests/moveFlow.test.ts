import {test} from 'node:test';
import assert from 'node:assert/strict';
import {marsComplete} from '../src/turnGuide.ts';
import {previewRecovery, cardRoute, previousStep, projectedView, queueStep, revisePlan, type Plan} from '../src/moveFlow.ts';
import type {PlayerView, Space} from '../src/game.ts';

function table() {
  const cards = [{name: 'Mine'}, {name: 'Space Elevator'}, {name: 'AI Central', isDisabled: true}];
  const tableau = [{name: 'Robinson Industries'}];
  const me = {color: 'red', megacredits: 25, tableau};
  return {
    color: 'red', cardsInHand: cards, thisPlayer: me, players: [me, {color: 'blue', megacredits: 19}],
    game: {spaces: []},
    waitingFor: {type: 'or', title: 'Take your first action', options: [
      {type: 'card', title: 'Perform an action from a played card', selectBlueCardAction: true, cards: tableau},
      {type: 'projectCard', title: 'Play project card', cards},
    ]},
  } as unknown as PlayerView;
}

test('all three tracks must finish, regardless of which fills last', () => {
  const all = {temperature: 8, oxygenLevel: 14, oceans: 9};
  assert.equal(marsComplete(all), true);
  for (const missing of [{temperature: 6}, {oxygenLevel: 13}, {oceans: 8}]) {
    assert.equal(marsComplete({...all, ...missing}), false);
  }
});

test('replacing from Hand is explicit and never transfers payment or an unrelated selection', () => {
  const view = table();
  const draft = {index: 1, children: {1: {cards: ['Mine'], counts: {steel: 2}}}};
  const next = cardRoute(view, 'hand', 'Space Elevator', draft)!.route;
  assert.equal(next.conflict, 'Mine');
  assert.deepEqual(next.draft, {index: 1, children: {1: {cards: ['Space Elevator']}}});
  assert.equal(cardRoute(view, 'hand', 'Mine', draft)?.route.draft, draft);
  assert.deepEqual(draft.children[1].counts, {steel: 2});
  assert.equal(cardRoute(view, 'played', 'Robinson Industries', draft)?.route.conflict, 'Mine');
  assert.equal(cardRoute(view, 'hand', 'AI Central', draft), undefined);
  assert.equal(cardRoute(view, 'hand', 'Space Elevator', {children: draft.children})?.route.conflict, undefined);
  assert.deepEqual(cardRoute(view, 'hand', 'Space Elevator', {children: draft.children})?.route.draft, next.draft);
});

test('a projected choice never mutates the table, and going back drops later replies', () => {
  const current = table();
  const plan: Plan = {
    name: 'Great Aquifer', actions: [{type: 'card', cards: ['Great Aquifer']}],
    steps: [{draft: {value: '04'}, player: {megacredits: 21}}],
  };
  const next = queueStep(plan, {type: 'space', spaceId: '04'}, 'A2');
  const spaces = [{id: '04', tileType: 1} as Space];
  next.steps.push({draft: {}, spaces, player: {megacredits: 23}});
  const preview = projectedView(current, next);
  assert.equal(preview.thisPlayer.megacredits, 23);
  assert.equal(preview.players[0].megacredits, 23);
  assert.equal(preview.players[1], current.players[1]);
  assert.equal(preview.game.spaces[0].tileType, 1);
  assert.equal(current.thisPlayer.megacredits, 25);
  assert.deepEqual(current.game.spaces, []);
  const back = previousStep(next)!;
  assert.equal(back.steps[0].draft.value, '04');
  assert.deepEqual(back.actions, plan.actions);
  assert.equal(previousStep(back), undefined);
  const revised = revisePlan(back, {value: '07'});
  assert.equal(revised.steps[0].draft.value, '07');
  assert.deepEqual(projectedView(current, revised).game.spaces, []);
  assert.equal(next.steps[0].draft.value, '04');
});

test('a stale turn and an expired session cannot retry the same preview', () => {
  assert.equal(previewRecovery(409), 'refresh');
  for (const status of [403, 404]) assert.equal(previewRecovery(status), 'refresh', 'the seat may be gone');
  assert.equal(previewRecovery(401), 'signin');
  assert.equal(previewRecovery(400), 'revise');
  for (const status of [undefined, 408, 429, 502]) assert.equal(previewRecovery(status), 'retry');
});
