import assert from 'node:assert/strict';
import {test} from 'node:test';
import {act, createElement as h} from 'react';
import {draw, measure, native, screen} from './draw.ts';
import type {PlayerView} from '../src/game.ts';

const {GameHeader} = await import('../src/GameHeader.tsx');
const player = {name: 'Sol', color: 'blue', terraformRating: 20};
const view = {color: 'blue', thisPlayer: player, players: [player], game: {
  generation: 3, phase: 'action', gameOptions: {showVP: 'none'}, passedPlayers: [], temperature: -30, oxygenLevel: 0, oceans: 2,
}} as unknown as PlayerView;

for (const [width, root, nested] of [[375, 291, 225], [440, 356, 290]]) {
  test('Back and Games reserve space before layout in both directions at ' + width, async t => {
    screen.width = width;
    const header = (payment: boolean, delayed = false) => h(GameHeader, {
      title: 'Test', player: view.thisPlayer, view, busy: false, onBack() {},
      stepBack: payment ? {label: 'Back to standard projects', back() {}} : undefined,
      retry: delayed ? () => {} : undefined,
    });
    const {id, text, get, render} = await draw(t, header(false));
    const container = () => id('game.stats').parentElement!;
    const setWidth = (value: number) => act(() => measure(container(), value, 44));
    const report = () => native(container()).onLayout;
    const late = (callback: ReturnType<typeof report>, value: number) =>
      act(() => callback({nativeEvent: {layout: {width: value, height: 44}}}));
    const viewport = () => native(id('game.globals').parentElement!).style.minWidth + 22;

    await setWidth(root);
    const prior = report();
    await render(header(true));
    assert.equal(native(get('[aria-label="Back to standard projects"]')).style.width, 44);
    assert.equal(native(get('[aria-label="Back to games"]')).style.width, 58);
    assert.equal(text(id('game.phase')), width === 375 ? 'G3' : 'Gen 3');
    await render(header(true, true));
    assert.equal(viewport(), nested);
    await setWidth(nested - 15);
    await late(prior, root);
    assert.equal(viewport(), nested - 15);
    const payment = report();
    await render(header(false, true));
    assert.equal(viewport(), root);
    await setWidth(root - 20);
    await late(payment, nested);
    await late(prior, root);
    assert.equal(viewport(), root - 20);
    await render(header(false));
    assert.equal(text(id('game.phase')), 'Gen 3');
  });
}
