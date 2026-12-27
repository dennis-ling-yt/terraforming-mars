import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createElement as h} from 'react';
import {draw} from './draw.ts';
import type {PlayerView} from '../src/game.ts';

const {default: PlaySession} = await import('../src/PlaySession.tsx');

test('a refreshed view without drafted cards still opens the hand', async t => {
  const player = {name: 'Sol', color: 'red', tableau: [], tags: {}, megacredits: 10};
  const view = {
    thisPlayer: player, players: [player], color: player.color, cardsInHand: [{name: 'Mine'}], preludeCardsInHand: [],
    game: {generation: 2, phase: 'action', passedPlayers: [], spaces: [], gameOptions: {}, temperature: -14, oxygenLevel: 4, oceans: 6},
    waitingFor: {type: 'payment', title: 'Pay for milestone', buttonLabel: 'Pay', amount: 8, paymentOptions: {}},
  } as unknown as PlayerView;
  const {id, tap, text} = await draw(t, h(PlaySession, {
    view, service: 'local', table: 'one', account: 'sol', title: 'Test', busy: false,
    save() {}, onBack() {}, onRematch() {}, async onRefresh() {}, onPreviewFailure: () => assert.fail(),
    onPreview: () => assert.fail(), onSubmit: () => assert.fail(),
  }));
  assert.match(text(), /Pay 8 M€/);
  await tap('tab.2');
  assert.equal(text(id('cards.side.hand')), 'Hand · 1');
  assert.ok(id('details.Mine'));
  assert.doesNotMatch(text(), /Drafted/);
});
