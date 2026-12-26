import assert from 'node:assert/strict';
import {test} from 'node:test';
import {act, createElement as h} from 'react';
import {draw, native, screen} from './draw.ts';
import type {PlayerView} from '../src/game.ts';

const {default: PlaySession} = await import('../src/PlaySession.tsx');
const player = {name: 'Sol', color: 'red', tags: {}, tableau: []};
const cards = ['Acquired Company', 'Media Archives', 'Rad-Suits'].map(name => ({name}));
const view = {
  thisPlayer: player, players: [player], color: player.color, requestId: 'pick',
  game: {generation: 2, phase: 'drafting', passedPlayers: [], spaces: [], gameOptions: {}, temperature: -14, oxygenLevel: 4, oceans: 6},
  cardsInHand: [], preludeCardsInHand: [], draftedCards: [], dealtProjectCards: [],
  waitingFor: {type: 'card', title: 'Keep a card', buttonLabel: 'Select', cards, min: 1, max: 1},
} as unknown as PlayerView;

for (const [width, height] of [[375, 667], [440, 956]]) {
  test('a changed pack clears the choice and reader without replacing the returning scroll view at ' + width, async t => {
    Object.assign(screen, {width, height});
    const page = (count: number) => h(PlaySession, {
      view: {...view, waitingFor: {...view.waitingFor!, cards: cards.slice(0, count)}},
      service: 'local', table: 'one', account: 'sol', title: 'Game', busy: false,
      save() {}, onBack() {}, onRematch() {}, async onRefresh() {},
      onPreviewFailure: () => assert.fail(), onPreview: () => assert.fail(), onSubmit: () => assert.fail(),
    });
    const {id, get, tap, render} = await draw(t, page(2));
    const scroll = id('turn.scroll');
    for (const count of [3, 2]) {
      await tap('select.Acquired Company');
      assert.equal(Reflect.get(native(id('turn.submit')), 'disabled'), false);
      const event = (key: string) => Reflect.get(native(scroll), key)({nativeEvent: {contentOffset: {y: -105}}});
      await act(async () => {
        event('onScrollBeginDrag');
        event('onScroll');
        event('onScrollEndDrag');
      });
      await render(page(count));
      assert.equal(Reflect.get(native(id('select.Acquired Company')), 'accessibilityState').checked, false);
      assert.equal(Reflect.get(native(id('turn.submit')), 'disabled'), true);
      assert.ok(scroll === id('turn.scroll'));
    }
    await tap('details.Acquired Company');
    assert.ok(get('[aria-label="Close details"]'));
    await render(page(3));
    assert.ok(!get('[aria-label="Close details"]'));
  });
}
