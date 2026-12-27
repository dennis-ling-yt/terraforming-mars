import assert from 'node:assert/strict';
import {test} from 'node:test';
import {act, createElement as h} from 'react';
import {draw, measure, native, screen} from './draw.ts';
import type {PlayerView} from '../src/game.ts';

const {default: PlaySession} = await import('../src/PlaySession.tsx');

test('History can position the linked Mars layer before revealing it', async t => {
  Object.assign(screen, {width: 375, height: 667, fontScale: 1.6});
  const player = {color: 'blue', name: 'Sol', tableau: [], tags: {}};
  const link = {id: '36', event: 'city'};
  const space = {id: link.id, spaceType: 'land', a9: 'E8', tileType: 2, bonus: [], placement: {event: link.event}};
  const view = {
    color: 'blue', thisPlayer: player, players: [player], requestId: 'one',
    cardsInHand: [], draftedCards: [], preludeCardsInHand: [], dealtProjectCards: [],
    game: {generation: 2, phase: 'action', gameOptions: {boardName: 'Tharsis'}, passedPlayers: [],
      spaces: [space], temperature: -14, oxygenLevel: 4, oceans: 6, milestones: [], awards: []},
  } as unknown as PlayerView;
  const {tap, id, get} = await draw(t, h(PlaySession, {
    view, service: 'local', account: 'sol', table: 'one', title: 'Test', busy: false,
    onBack() {}, onRematch() {}, save() {}, async onRefresh() {},
    onPreview: () => assert.fail(), onPreviewFailure: () => assert.fail(), onSubmit: () => assert.fail(),
    history: ({locate}) => h('button', {id: 'show-city', onClick: () => locate(link)}, 'Show city'),
  }));
  assert.ok(!id('mars.scroll'));
  await tap('tab.3');
  const list = id('mars.scroll');
  assert.ok(list?.closest('[aria-hidden="true"]'));
  const offsets: number[] = [];
  Object.assign(list, {getInnerViewRef: () => list, scrollTo: ({y}: {y: number}) => offsets.push(y)});
  const layout = {width: 343, height: 406, y: 225};
  await act(() => {
    measure(list, 375, 538);
    native(id('map.board')).onLayout({nativeEvent: {layout}});
  });
  Object.assign(id('map.36'), {measureLayout: (_: Element, done: (...values: number[]) => void) => done(0, 471, 38, 33)});
  await tap(get('#show-city'));
  assert.deepEqual(offsets, [225]);
  assert.equal(id('mars.scroll'), list);
  assert.ok(!list.closest('[aria-hidden="true"]'));
});
