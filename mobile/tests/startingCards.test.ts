import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createElement as h} from 'react';
import {draw, renders} from './draw.ts';
import type {PlayerView} from '../src/game.ts';

const {default: PlaySession} = await import('../src/PlaySession.tsx');
const {share} = await import('../src/same.ts');
const player = {name: 'Sol', color: 'red', tableau: [], tags: {}, megacredits: 0};
const waiting = {
  thisPlayer: player, players: [player, {...player, name: 'Luna', color: 'blue'}], color: player.color,
  cardsInHand: [{name: 'Mine'}], preludeCardsInHand: [{name: 'Allied Bank'}], draftedCards: [],
  pickedCorporationCard: [{name: 'Ecoline'}],
  game: {generation: 1, phase: 'research', passedPlayers: [], spaces: [], gameOptions: {}, temperature: -30, oxygenLevel: 0, oceans: 0, milestones: [], awards: []},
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
  assert.ok(!main.querySelector('[data-id="cards.body"] [data-id="details.Ecoline"]'));
  assert.match(text(id('cards.body')), /^Starting cards · 1/);
  assert.equal(text(id('cards.side.hand')), 'Hand · 2');
});

test('a change of side or tab draws no starting card again', async t => {
  const {tap} = await draw(t, play(waiting));
  for (const step of ['tab.2', 'cards.side.board', 'cards.side.hand', 'tab.1', 'tab.2']) await tap(step);
  renders.length = 0;
  for (const step of ['cards.side.board', 'cards.side.hand', 'tab.1', 'tab.2']) await tap(step);
  assert.ok(renders.length);
  assert.ok(!renders.some(({name}) => name === 'Cards' || name === 'CardRow'));
});

test('a corporation chosen without other cards replaces the opening message', async t => {
  const {id, tap, text} = await draw(t, play({...waiting, cardsInHand: [], preludeCardsInHand: []}));
  await tap('tab.2');
  assert.ok(id('details.Ecoline'));
  assert.doesNotMatch(text(id('cards.body')), /No cards yet/);
});

for (const [place, path, back] of [
  ['in view', ['tab.2'], []],
  ['behind another tab', ['tab.2', 'tab.1'], ['tab.2']],
  ['prepared before its first visit', [], ['tab.2']],
  ['behind Board', ['tab.2', 'cards.side.board'], ['cards.side.hand']],
] as const) {
  test('a Hand ' + place + ' gives the corporation to Board once the last player has picked', async t => {
    const {main, id, tap, text, render} = await draw(t, play(waiting));
    for (const step of path) await tap(step);
    const hand = () => main.querySelector<HTMLElement>('[data-id="cards.body"]')!;
    assert.match(text(hand()), /^Starting cards · 2.*Allied Bank/i);
    assert.ok(hand().querySelector('[data-id="details.Ecoline"]'));

    const tableau = [{name: 'Ecoline'}] as PlayerView['thisPlayer']['tableau'];
    const next = structuredClone(waiting);
    next.thisPlayer = {...next.thisPlayer, tableau};
    next.players[0] = {...next.players[0], tableau};
    next.game.phase = 'preludes';
    await render(play(share(waiting, next)));
    for (const step of back) await tap(step);
    assert.match(text(hand()), /^Starting cards · 1/);
    assert.ok(!hand().querySelector('[data-id="details.Ecoline"]'));
    assert.equal(text(id('cards.side.hand')), 'Hand · 2');
    assert.equal(text(id('cards.side.board')), 'Board · 1');
    await tap('cards.side.board');
    assert.ok(id('board.red').querySelector('[data-id="details.Ecoline"]'));
  });
}
