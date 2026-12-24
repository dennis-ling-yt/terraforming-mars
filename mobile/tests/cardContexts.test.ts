import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createElement as h} from 'react';
import {draw, native} from './draw.ts';
import type {Card, PlayerView, Prompt} from '../src/game.ts';
import {projectAdvice} from '../src/cardAdvice.ts';

const {CardDetails, CardRow} = await import('../src/CardRow.tsx');
const {default: PlayForm, Payment} = await import('../src/PlayForm.tsx');
const {Tableau} = await import('../src/Tableau.tsx');

test('a standard project opened by name speaks the printed price without an offer', async t => {
  const {get, text} = await draw(t, h(CardDetails, {card: {name: 'City'}, onClose() {}}));
  assert.match(get('[data-role="header"]').getAttribute('aria-label')!, /Printed price 25 megacredits/);
  assert.doesNotMatch(text(), /Play price|Current comparison/);
});

function offer(card: Card, standalone = false) {
  const prompt: Prompt = {type: 'projectCard', title: 'Play project card', buttonLabel: 'Play', cards: [card]};
  const player = {name: 'Sol', color: 'blue', isActive: true, megacredits: 40, tableau: [], tags: {}};
  const view = {
    thisPlayer: player, players: [player, {name: 'Luna', color: 'red', tableau: []}], color: 'blue',
    game: {phase: 'action', oceans: 9, gameOptions: {boardName: 'Tharsis', expansions: {}}},
    waitingFor: standalone ? prompt : {type: 'or', title: 'Take your next action', options: [prompt]},
    requestId: 'first', cardsInHand: [{...card}],
  } as unknown as PlayerView;
  return {prompt, view, draft: {}, onChange() { assert.fail('Unexpected pick'); }};
}

test('an action or copy of a played project never offers to pay its printed price', async t => {
  const card = {name: 'AI Central', calculatedCost: 21};
  const props = offer(card);
  props.view.thisPlayer.tableau.push({...card, comparison: 19});
  const form = (action: boolean) => h(PlayForm, {...props, prompt: {
    type: 'card', title: 'Choose a card', buttonLabel: action ? 'Take action' : 'Copy',
    selectBlueCardAction: action, cards: [card],
  }});
  const {id, tap, text, render, get} = await draw(t, form(true));
  for (const action of [true, false]) {
    await render(form(action));
    assert.doesNotMatch(id('select.AI Central').getAttribute('aria-label')!, /Play price/);
    await tap('details.AI Central');
    assert.doesNotMatch(text(get('aside')), /Play price/);
    await tap(get('[aria-label="Close details"]'));
  }
});

test('the board includes the unconditional Anti-Gravity Technology discount', async t => {
  const {view} = offer({name: 'Mine'});
  view.thisPlayer.tableau.push({name: 'Mine', comparison: 2, savings: [{name: 'Anti-Gravity Technology', amount: 2}]});
  const {text} = await draw(t, h(Tableau, {player: view.thisPlayer, cards: [], grouped: false}));
  assert.match(text(), /All projects · Anti-Gravity Technology −2 M€/);
});

for (const [card, standalone, warning] of [
  [{name: 'Fish', calculatedCost: 9, warnings: ['decreaseOwnProduction']}, true, 'Only your production can be reduced.'],
  [{name: 'Ice Asteroid', calculatedCost: 23, warnings: ['maxoceans']}, false, 'All ocean tiles are already on Mars.'],
] satisfies Array<[Card, boolean, string]>) {
  test('preserves the engine safeguard for ' + card.name + ' without inventing counts', async t => {
    const props = offer(card, standalone);
    const {tap, get, text, render, id} = await draw(t, h(PlayForm, props));
    assert.ok(text().includes(warning));
    await tap('details.' + card.name);
    assert.ok(text(get('aside')).includes(warning));
    await render(h(Payment, {...props, card}));
    assert.ok(text().includes(warning));
    assert.ok(!id('card.triangle'));
    if (!standalone) {
      props.view.game.oceans = 8;
      await render(h(Payment, {...props, card}));
      assert.ok(!text().includes(warning));
    }
  });
}

for (const width of [110, 132]) {
  test('the selected picker keeps its inspection space when advice expires at ' + width, async t => {
    const card: Card = {name: 'Media Archives', calculatedCost: 8,
      facts: {result: {unit: 'megacredits', production: false, when: 'play', basis: 'events played', count: 1, amount: 1}}};
    const {view} = offer(card);
    view.cardsInHand[0].playCheck = {playable: true, requirements: []};
    const row = (current: boolean) => h(CardRow, {card, width, selected: true, onPress() {},
      advice: projectAdvice(view, card, current)});
    const {id, render} = await draw(t, row(true));
    assert.match(id('select.Media Archives').getAttribute('aria-label')!, /You gain 1/);
    const height = native(id('card.picker')).style.height;
    await render(row(false));
    assert.doesNotMatch(id('select.Media Archives').getAttribute('aria-label')!, /You gain/);
    assert.equal(native(id('card.picker')).style.height, height);
  });
}
