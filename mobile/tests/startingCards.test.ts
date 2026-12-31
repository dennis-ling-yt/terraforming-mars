import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createElement as h} from 'react';
import {draw} from './draw.ts';
import type {PlayerView} from '../src/game.ts';

const {default: PlaySession} = await import('../src/PlaySession.tsx');
const player = {name: 'Sol', color: 'red', tableau: [], tags: {}, megacredits: 0};
const waiting = {
  thisPlayer: player, players: [player, {...player, name: 'Luna', color: 'blue'}], color: player.color,
  cardsInHand: [{name: 'Mine'}], preludeCardsInHand: [{name: 'Allied Bank'}], draftedCards: [],
  pickedCorporationCard: [{name: 'Ecoline'}],
  game: {generation: 1, phase: 'research', passedPlayers: [], spaces: [], gameOptions: {}, temperature: -30, oxygenLevel: 0, oceans: 0},
} as unknown as PlayerView;

function play(view: PlayerView) {
  return h(PlaySession, {
    view, service: 'local', table: 'one', account: 'Sol', title: 'Test', busy: false,
    save() {}, onBack() {}, onRematch() {}, async onRefresh() {}, onPreviewFailure: () => assert.fail(),
    onPreview: () => assert.fail(), onSubmit: () => assert.fail(),
  });
}

test('the chosen corporation leads the starting cards until it is played', async t => {
  const {main, id, tap, text, render} = await draw(t, play(waiting));
  await tap('tab.2');
  assert.match(text(id('cards.body')), /^Starting cards · 2/);
  assert.ok(id('details.Ecoline'));
  assert.equal(text(id('cards.side.hand')), 'Hand · 3');

  const played = {...player, tableau: [{name: 'Ecoline'}]} as unknown as PlayerView['thisPlayer'];
  await render(play({...waiting, thisPlayer: played, players: [played, waiting.players[1]]}));
  assert.equal(main.querySelector('[data-id="cards.body"] [data-id="details.Ecoline"]'), null);
  assert.match(text(id('cards.body')), /^Starting cards · 1/);
  assert.equal(text(id('cards.side.hand')), 'Hand · 2');
});

test('a corporation chosen without other cards replaces the opening message', async t => {
  const {id, tap, text} = await draw(t, play({...waiting, cardsInHand: [], preludeCardsInHand: []}));
  await tap('tab.2');
  assert.ok(id('details.Ecoline'));
  assert.doesNotMatch(text(id('cards.body')), /No cards yet/);
});
