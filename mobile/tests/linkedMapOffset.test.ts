import assert from 'node:assert/strict';
import {test} from 'node:test';
import {act, createElement as h} from 'react';
import type {PlayerView} from '../src/game.ts';
import {draw, measure, native, screen} from './draw.ts';

const {default: PlaySession} = await import('../src/PlaySession.tsx');

for (const [width, height, top] of [[375, 667, 182], [440, 956, 199]]) {
  test('the first iOS frame of a linked map starts at its toolbar at ' + width, async t => {
    Object.assign(screen, {width, height, fontScale: 1});
    const player = {color: 'blue', name: 'Sol', tableau: [], tags: {}};
    const link = {id: '36', event: 'city'};
    const view = {
      color: player.color, thisPlayer: player, players: [player], requestId: 'one',
      cardsInHand: [], draftedCards: [], preludeCardsInHand: [], dealtProjectCards: [],
      game: {generation: 2, phase: 'action', gameOptions: {boardName: 'Tharsis'}, passedPlayers: [],
        spaces: [{id: link.id, a9: 'E8', spaceType: 'land', tileType: 2, placement: {event: link.event}, bonus: []}],
        temperature: -14, oxygenLevel: 4, oceans: 6, milestones: [], awards: []},
    } as unknown as PlayerView;
    const {id, tap, get} = await draw(t, h(PlaySession, {
      view, service: 'local', account: 'sol', table: 'one', title: 'Game', busy: false,
      onBack() {}, onRematch() {}, save() {}, async onRefresh() {},
      onPreview: () => assert.fail(), onPreviewFailure: () => assert.fail(), onSubmit: () => assert.fail(),
      history: ({locate}) => h('button', {id: 'city', onClick: () => locate(link)}, 'Show city'),
    }));
    await tap('tab.3');
    const map = id('mars.scroll');
    const start = () => Reflect.get(native(map), 'contentOffset')?.y ?? 0;
    const layout = {width: width - 32, height: 400, y: top};
    await act(() => {
      measure(map, width, height - 140);
      native(id('map.board')).onLayout({nativeEvent: {layout}});
    });
    await tap('tab.1');
    assert.equal(start(), 0, 'direct visits still begin with global tracks');
    await tap('tab.3');

    // The native tile measurement can arrive after the first visible frame.
    Object.assign(map, {getInnerViewRef: () => map});
    await tap(get('#city'));
    assert.ok(!map.closest('[aria-hidden="true"]'));
    assert.equal(start(), top);
    await tap(get('[aria-label="Clear highlight"]'));
    assert.equal(start(), top, 'clearing the marker must not reset the scroll position');
    await act(() => Reflect.get(native(map), 'onScroll')({nativeEvent: {contentOffset: {y: 48}}}));
    await tap('tab.3');
    assert.equal(start(), 48);
    await tap(get('#city'));
    assert.equal(start(), top);
  });
}
