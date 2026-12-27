import assert from 'node:assert/strict';
import {test} from 'node:test';
import {act, createElement as h} from 'react';
import {draw, native, screen} from './draw.ts';
import type {PlayerView} from '../src/game.ts';

const {default: PlaySession} = await import('../src/PlaySession.tsx');
let time = 1000;

for (const [width, height] of [[375, 667], [440, 956]]) {
  test('blocked Event stays bright in Hand and filters from its dimmed Turn face at ' + width, async t => {
    Object.assign(screen, {width, height});
    const player = {name: 'Sol', color: 'blue', isActive: true, megacredits: 36, tags: {}, tableau: []};
    const cards = [{name: 'Mine'}, {name: 'Asteroid', isDisabled: true}];
    const view = {
      color: player.color, thisPlayer: player, players: [player], requestId: 'one',
      cardsInHand: cards, draftedCards: [], preludeCardsInHand: [], dealtProjectCards: [],
      game: {phase: 'action', generation: 2, gameOptions: {}, passedPlayers: [], spaces: [],
        temperature: -14, oxygenLevel: 4, oceans: 6},
      waitingFor: {type: 'or', title: 'Take your next action', buttonLabel: 'Choose',
        options: [{type: 'projectCard', title: 'Play project card', buttonLabel: 'Play', cards}]},
    } as unknown as PlayerView;
    const {id, tap, main, get} = await draw(t, h(PlaySession, {
      view, service: 'local', table: 'one', account: 'sol', title: 'Test', busy: false,
      onBack() {}, onRematch() {}, save() {}, async onRefresh() {}, onPreview: () => assert.fail(),
      onPreviewFailure: () => assert.fail(), onSubmit: () => assert.fail(),
    }));
    const root = native(main.firstElementChild!);
    await tap('tab.2');
    for (const mode of ['hand', 'picker']) {
      if (mode === 'picker') {
        await tap('tab.0');
        await tap('option.0');
      }
      const list = id('cards.' + mode);
      const row = list.querySelector('[data-id="details.Asteroid"]')!.parentElement!;
      const icon = row.querySelector('[data-art="tag-event"]')!;
      let dimmed = false;
      for (let node = icon; node !== row; node = node.parentElement!) {
        if (native(node).style.opacity < 1) dimmed = true;
      }
      assert.equal(dimmed, mode === 'picker');
      const tags = native(icon.parentElement!);
      const size = native(icon).style.height;
      const layout = {x: 56, y: 9, width: 2 * size + tags.style.gap, height: size};
      await act(() => tags.onLayout({nativeEvent: {layout}}));
      const event = row.querySelector('[data-id="card.tagStrip"] > :last-child')!;
      const mine = () => list.querySelector('[data-id="details.Mine"]');
      time += 1000;
      for (const distance of [13.5, 0]) {
        const start = {identifier: 1, timestamp: time, pageX: 140, pageY: 200};
        const down = {nativeEvent: {...start, touches: [start]}};
        const up = {nativeEvent: {...start, timestamp: start.timestamp + 60, pageX: start.pageX + distance, touches: []}};
        await act(() => {
          assert.equal(Reflect.get(root, 'onStartShouldSetResponderCapture')(down), false);
          Reflect.get(root, 'onTouchStartCapture')(down);
          Reflect.get(root, 'onTouchStart')(down);
          Reflect.get(root, 'onTouchEndCapture')(up);
          Reflect.get(native(event), 'onPress')(up);
        });
        time += 180;
        assert.equal(!!mine(), distance > 0);
        assert.ok(list.querySelector('[data-id="details.Asteroid"]'));
        assert.ok(!get('aside') && !id('payment.details'));
      }
    }
  });
}
