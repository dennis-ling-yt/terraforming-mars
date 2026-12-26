import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createElement as h} from 'react';
import {draw} from './draw.ts';
import type {PlayerView} from '../src/game.ts';

const {default: PlaySession} = await import('../src/PlaySession.tsx');

function media(count: number, delayed = false) {
  const player = {name: 'Sol', color: 'blue', isActive: true, tableau: [], tags: {}, megacredits: 6};
  const card = {name: 'Media Archives', calculatedCost: 5, savings: [{name: 'Teractor', amount: 3}],
    facts: {result: {when: 'play', production: false, count, amount: count, basis: 'events played', unit: 'megacredits'}}};
  const view = {
    requestId: 'play', color: player.color, thisPlayer: player, players: [player, {name: 'Luna', color: 'red', tableau: [], tags: {}}],
    cardsInHand: [{...card, playCheck: {playable: true, requirements: []}}], draftedCards: [], preludeCardsInHand: [], dealtProjectCards: [],
    game: {phase: 'action', generation: 3, gameOptions: {boardName: 'Tharsis', expansions: {}},
      passedPlayers: [], temperature: 6, oxygenLevel: 13, oceans: 9, spaces: []},
    waitingFor: {type: 'or', title: 'Take your next action', buttonLabel: 'Choose', options: [{type: 'projectCard', title: 'Play project card', buttonLabel: 'Play', cards: [card]}]},
  } as unknown as PlayerView;
  return h(PlaySession, {service: 'local', table: 'one', account: 'sol', title: 'Game', view, busy: false, delayed,
    save() {}, onBack() {}, onRematch() {}, async onRefresh() {}, onSubmit: () => assert.fail(),
    onPreview: () => assert.fail(), onPreviewFailure: () => assert.fail()});
}

for (const source of ['Hand', 'payment']) {
  test(source + ' reader restores the current payout as a separate spoken sentence', async t => {
    const {id, get, tap, render, text} = await draw(t, media(3));
    if (source === 'Hand') {
      await tap('tab.2');
      await tap('details.Media Archives');
    } else {
      await tap('option.0');
      await tap('select.Media Archives');
      await tap('payment.details');
    }
    const reader = get('aside');
    const speech = () => get('aside [data-role="header"]').getAttribute('aria-label')!;
    assert.match(text(reader), /3 events played Gain 3 M€ now/);
    await render(media(3, true));
    assert.doesNotMatch(speech() + text(reader), /Playable|You gain|Gain 3|3 events/);
    await render(media(1));
    assert.ok(reader === get('aside'));
    assert.match(text(reader), /1 event played Gain 1 M€ now/);
    assert.match(speech(), /One event has been played\. You gain 1 megacredit\. /);
    assert.doesNotMatch(speech(), /megacredit[,.],|3 events/);
    assert.equal(id('reader.prices').firstElementChild?.getAttribute('aria-label'), 'Printed price 8 megacredits');
  });
}
