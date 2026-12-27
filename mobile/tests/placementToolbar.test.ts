import assert from 'node:assert/strict';
import {test} from 'node:test';
import {act, createElement as h} from 'react';
import type {PlayerView} from '../src/game.ts';
import {draw, measure, native, screen} from './draw.ts';

const {default: PlayMap} = await import('../src/PlayMap.tsx');
const spaces = Array.from({length: 61}, (_, i) => ({id: String(i + 3), spaceType: 'land', bonus: []}));
const view = {players: [], game: {spaces, gameOptions: {boardName: 'Tharsis'}}} as unknown as PlayerView;

test('large text leaves the whole placement hint and Zoom above the last ocean at the short stop', async t => {
  Object.assign(screen, {width: 375, height: 667, fontScale: 1.35});
  const {id, tap, get, render} = await draw(t, h(PlayMap, {
    view, pinned: true, allowed: spaces.slice(-12).map(space => space.id), selected: '63', onPick: () => assert.fail(),
  }));
  const board = id('map.board');
  await act(() => measure(board, 343, 434.5));
  const map = () => board.lastElementChild!;
  const hint = () => map().previousElementSibling!.firstElementChild!;
  const padding = () => Object.assign({}, ...[Reflect.get(native(map()), 'contentContainerStyle')].flat()).paddingVertical;
  const tile = () => native(id('map.63')).style;
  const label = native(hint()).style;
  assert.equal(label.fontSize, 13);
  assert.equal(tile().width, 38);
  assert.match(hint().textContent!, /12 available · Tap to select a space/);

  // At the measured 368.5 pt stop the two-line instruction shares a row with a 44 pt button.
  const toolbar = Math.max(44, Math.ceil(2 * label.lineHeight * screen.fontScale));
  const content = toolbar + native(board).style.gap + 2 * padding() + 9 * tile().height + 8;
  assert.ok(content <= 368.5, 'placement needs ' + content + ' pt');
  await tap(get('[aria-label="Zoom"]'));
  assert.equal(tile().width, 56);
  await tap(get('[aria-label="Fit"]'));
  assert.equal(tile().width, 38);
  await render(h(PlayMap, {view}));
  assert.equal(native(hint()).style.lineHeight, 20);
  assert.equal(native(board).style.gap, 8);
  assert.equal(padding(), 10);
});
