import assert from 'node:assert/strict';
import {test} from 'node:test';
import {act, createElement as h, type ComponentProps} from 'react';
import {draw, native, screen} from './draw.ts';
import type {PlayerView} from '../src/game.ts';

const {default: PlayMap} = await import('../src/PlayMap.tsx');
const spaces = Array.from({length: 61}, (_, i) => ({id: String(i), spaceType: 'land', bonus: []}));
const view = {players: [], game: {spaces, gameOptions: {boardName: 'Tharsis'}}} as unknown as PlayerView;
type Viewport = NonNullable<ComponentProps<typeof PlayMap>['viewport']>;

for (const [width, size] of [[375, 38], [440, 45]]) {
  test('Mars draws every cell before the first layout at ' + width, async t => {
    Object.assign(screen, {width, fontScale: 1.6});
    const viewport = {ref: {current: null}, height: 0};
    const {id} = await draw(t, h(PlayMap, {view, viewport, highlight: '36'}));
    const board = id('map.board');
    assert.equal(board.querySelectorAll('[data-id^="map."]').length, spaces.length);
    assert.equal(native(id('map.36')).style.width, size);
    const layout = {width: 297, height: 400, y: 225};
    await act(() => native(board).onLayout({nativeEvent: {layout}}));
    assert.equal(native(id('map.36')).style.width, 33);
  });
}

test('a History city leaves the wrapped Mars toolbar visible while the target fits', async t => {
  Object.assign(screen, {width: 375, height: 667, fontScale: 1.6});
  const offsets: number[] = [];
  const ref = {current: {
    getInnerViewRef: () => document.body,
    scrollTo: ({y}: {y: number}) => offsets.push(y),
  }} as unknown as Viewport['ref'];
  const map = (height: number) => h(PlayMap, {view, viewport: {ref, height}, highlight: '36'});
  const {id, render} = await draw(t, map(0));
  const layout = {width: 343, height: 400, y: 225};
  await act(() => native(id('map.board')).onLayout({nativeEvent: {layout}}));
  Object.assign(id('map.36'), {measureLayout: (_: Element, done: (...values: number[]) => void) => done(0, 471, 38, 33)});
  await render(map(456));
  assert.equal(offsets.at(-1), 225);
  await render(map(240));
  assert.ok(offsets.at(-1)! <= 471 && offsets.at(-1)! + 240 >= 504);
});
