import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import type {Card, PlayerView, Prompt} from '../src/game.ts';
import {actionRules} from '../src/actionRules.ts';
import {actionStatus, cardShortcut, nextCards, playLabels, projectCheck, storedAmount, storedChange} from '../src/cardGuide.ts';

const blocked: Card = {name: 'Lichen', playCheck: {playable: false, shortfall: 1,
  requirements: [{kind: 'temperature', current: -28, target: -24, max: false, satisfied: false}]}};
const used = 'Board of Directors';
const menu = (options: Partial<Prompt>[]): PlayerView => ({
  cardsInHand: [blocked],
  thisPlayer: {tableau: [{name: used, resources: 4}], actionsThisGeneration: [used]},
  waitingFor: {type: 'or', title: 'Take your first action', options},
} as PlayerView);

test('unknown spent-action history does not claim an action was used or create a Board shortcut', () => {
  const view = menu([{type: 'card', selectBlueCardAction: true, cards: [{name: used}]}]);
  for (const history of ['Board of Directors elsewhere', {}, [42]]) {
    view.thisPlayer.actionsThisGeneration = history as string[];
    assert.equal(actionStatus(view, used), undefined);
    assert.equal(cardShortcut(view, 'played', used, {}), undefined);
  }
});

test('only a current project decision or a confirmed zero-play hand supplies a status', () => {
  const view = menu([]);
  assert.deepEqual(playLabels(projectCheck(view, blocked.name)), {
    label: 'Needs -24°C · 1 M€ short',
    details: ['Needs -24°C · Now -28°C · 2 steps short', '1 M€ short'],
  });
  const legacy = menu([]);
  legacy.cardsInHand = [{name: blocked.name}];
  assert.equal(projectCheck(legacy, blocked.name), undefined);
  const project = {type: 'projectCard', title: 'Play project card', cards: [{name: blocked.name}]};
  const offered = menu([project]);
  assert.equal(playLabels(projectCheck(offered, blocked.name))?.label, 'Playable');
  assert.equal(projectCheck(offered, 'Other'), undefined);
  offered.waitingFor!.title = 'Another choice';
  assert.equal(projectCheck(offered, blocked.name), undefined);
  assert.equal(playLabels({playable: false, requirements: []})?.label, 'Cannot play now');
  assert.equal(playLabels({playable: false, requirements: [
    {kind: 'science tag', target: 3, current: 1, max: false, satisfied: false},
  ]})?.label, 'Needs 3 science tags');
});

test('recurring action guides cover every action in the selected game and exclude passive effects', () => {
  const deck = JSON.parse(readFileSync(new URL('../src/card-data.json', import.meta.url), 'utf8'));
  for (const name of Object.keys(deck)) assert.equal(!!actionRules(name), !!deck[name].hasAction, name);
  assert.deepEqual(actionRules('Space Elevator'), {
    action: 'Sell 1 steel for 5 M€', onPlay: '+1 titanium production', points: '2 VP',
  });
  const view = menu([{type: 'card', selectBlueCardAction: true, cards: [{name: 'Space Elevator'}]}]);
  assert.equal(actionStatus(view, 'Space Elevator'), 'Action ready');
  assert.equal(actionStatus(view, 'Arctic Algae'), undefined);
  assert.equal(actionStatus(view, used), 'Used this generation');
  view.waitingFor = undefined;
  view.thisPlayer.actionsThisGeneration = [];
  assert.equal(actionStatus(view, used), undefined);
  assert.equal(actionStatus(view, 'Space Elevator'), undefined);
});

test('stored resource labels are specific, with a preview only on the paid Director decision', () => {
  assert.equal(storedAmount(2, 'Microbe'), '2 microbes');
  assert.equal(storedAmount(1, 'Animal'), '1 animal');
  assert.equal(storedAmount(2, 'Science'), '2 science resources');
  assert.equal(storedAmount(4, 'Director'), '4 Directors');
  assert.equal(storedAmount(3), '3 resources');
  const buy: Prompt = {type: 'card', min: 0, max: 1, buttonLabel: 'Buy', title: {
    message: 'Would you like to pay 12 M€ and one Director to play ${0}', data: [],
  }};
  assert.equal(storedChange(buy, menu([])), 'Directors · 4 → 3');
  assert.equal(storedChange({...buy, title: 'Buy cards'}, menu([])), undefined);
});

test('selection controls respect zero offers, single-card replacement, full limits and locks', () => {
  assert.deepEqual(nextCards([], blocked, 0), []);
  assert.deepEqual(nextCards(['A'], blocked, 1), ['Lichen']);
  assert.deepEqual(nextCards(['Lichen'], blocked, 1), []);
  assert.deepEqual(nextCards(['A', 'B'], blocked, 2), ['A', 'B']);
  assert.deepEqual(nextCards(['A', 'B'], blocked, 4), ['A', 'B', 'Lichen']);
  assert.deepEqual(nextCards([], {...blocked, isDisabled: true}, 4), []);
});

test('fixed card spends never infer a source from a generic choice or another card', () => {
  const view = menu([]);
  const spend = (title: string) => storedChange({type: 'option', title, buttonLabel: 'Select'}, view);
  view.thisPlayer.tableau.push({name: 'GHG Producing Bacteria', resources: 3}, {name: 'Applied Science', resources: 1});
  assert.equal(spend('Remove 2 microbes to raise temperature 1 step'), 'Microbes · 3 → 1');
  assert.equal(spend('Remove 2 microbes to raise oxygen level 1 step'), undefined);
  assert.equal(spend('Spend 1 science resource here to gain 1 standard resource'), 'Science · 1 → 0');
  assert.equal(spend('Add 1 microbe to this card'), undefined);
});

test('printed tag counts agree with the count and combined requirements use a distinct message', () => {
  const deck = JSON.parse(readFileSync(new URL('../src/card-data.json', import.meta.url), 'utf8'));
  assert.equal(deck['AI Central'].requirements, '3 science tags');
  assert.equal(deck['Advanced Ecosystems'].requirements, '1 plant tag · 1 animal tag · 1 microbe tag');
  for (const name of Object.keys(deck)) {
    const text = deck[name].requirements;
    for (const [, n, noun] of text.matchAll(/\b(\d+) \w+ (tags?)\b/g)) {
      assert.equal(noun, Number(n) === 1 ? 'tag' : 'tags', name);
    }
  }
  assert.equal(playLabels({playable: false, combinedTagsMissing: true, requirements: []})?.label, 'Needs all tags');
  assert.deepEqual(playLabels({playable: false, requirements: [
    {kind: 'oxygen', current: 12, target: 6, max: true, satisfied: false},
  ]})?.details, ['Max 6% · Now 12% · 6 steps over']);
});
