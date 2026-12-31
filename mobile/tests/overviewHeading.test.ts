import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createElement as h} from 'react';
import type {PlayerView} from '../src/game.ts';
import {draw, native, screen} from './draw.ts';

const {Platform} = await import('react-native');
const {AllPlayers} = await import('../src/PlayerComparison.tsx');

for (const width of [375, 440]) {
  test('web Overview leaves room for the seat dot beside an unbroken name at ' + width, async t => {
    const os = Platform.OS;
    Object.assign(Platform, {OS: 'web'});
    t.after(() => {Object.assign(Platform, {OS: os});});
    screen.width = width;
    const players = [{name: 'atlas', color: 'red'}, {name: 'alexandramontgomery', color: 'green'},
      {name: 'sol', color: 'black', victoryPointsBreakdown: {total: 26}}];
    const view = {players, color: 'black', thisPlayer: players[2], game: {phase: 'action', gameOptions: {showVP: 'yours'}}} as PlayerView;
    const {id, text} = await draw(t, h(AllPlayers, {view, select() {}}));
    const heading = id('comparison.green.name');
    assert.match(id('comparison.row.green').getAttribute('aria-label')!, /^alexandramontgomery, Position 2 of 3/);
    assert.match(text(heading), /^alex.*…$/);
    assert.equal(text(id('comparison.green.vp')), 'Hidden');
    assert.equal(text(id('comparison.black.vp')), '26');
    assert.equal(native(heading.parentElement!).style.minWidth, 0);
    assert.equal(Reflect.get(native(heading), 'numberOfLines'), 1);
  });
}
