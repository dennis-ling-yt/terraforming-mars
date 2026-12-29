import assert from 'node:assert/strict';
import {test} from 'node:test';
import {act, createElement as h} from 'react';
import {draw, native, screen} from './draw.ts';
import type {PlayerView} from '../src/game.ts';
import type {Preview} from '../src/moveFlow.ts';

const {AccessibilityInfo} = await import('react-native');
const {default: PlaySession} = await import('../src/PlaySession.tsx');
Object.assign(AccessibilityInfo, {isScreenReaderEnabled: async () => false, addEventListener: () => ({remove() {}})});

for (const [width, height] of [[375, 667], [440, 956]]) {
  test('a preview arriving during a Cards swipe keeps the swipe and staged payment at ' + width, async t => {
    Object.assign(screen, {width, height});
    const player = {name: 'Sol', color: 'blue', megacredits: 30, steel: 2, steelValue: 2, tableau: [], tags: {}};
    const mine = {name: 'Mine', calculatedCost: 4, stage: true};
    const view = {
      thisPlayer: player, players: [player], color: player.color, requestId: 'one',
      cardsInHand: [mine], preludeCardsInHand: [], draftedCards: [], dealtProjectCards: [],
      waitingFor: {type: 'projectCard', title: 'Play project card', buttonLabel: 'Play', cards: [mine]},
      game: {generation: 2, phase: 'action', passedPlayers: [], spaces: [], gameOptions: {}, milestones: [], awards: []},
    } as unknown as PlayerView;
    const read = Promise.withResolvers<Preview>();
    const preview = t.mock.fn(() => read.promise);
    const {main, id, get, text, tap} = await draw(t, h(PlaySession, {
      view, service: 'local', account: 'sol', table: 'one', title: 'Game', busy: false,
      onBack: () => assert.fail(), save() {}, onSubmit: () => assert.fail(), onRematch() {}, async onRefresh() {},
      onPreview: preview, onPreviewFailure: () => assert.fail(), history: ({visible}) => visible && 'Past turns',
    }));
    const arrow = () => id('game.stats').parentElement!.previousElementSibling!.getAttribute('aria-label');
    await tap('select.Mine');
    await tap('payment.split.1');
    await tap('payment.custom');
    await tap(get('[aria-label^="Increase Steel"]'));
    let time = Date.now() + 500;
    await act(() => Reflect.get(native(id('turn.submit')), 'onPress')({nativeEvent: {timestamp: time}}));
    assert.ok(get('[aria-label="Checking choices"]'));
    const root = native(main.firstElementChild!);
    function startSwipe() {
      function fire(name: string, pageX: number) {
        const point = {pageX, pageY: 240, identifier: 0, timestamp: ++time};
        return Reflect.get(root, name)({nativeEvent: {...point, touches: name === 'onResponderRelease' ? [] : [point]}});
      }
      fire('onTouchStartCapture', 200);
      fire('onTouchStart', 200);
      assert.ok(fire('onMoveShouldSetResponderCapture', 110));
      fire('onResponderGrant', 110);
      return () => act(() => fire('onResponderRelease', 100));
    }
    const leaveTurn = startSwipe();
    await leaveTurn();
    assert.ok(Reflect.get(native(id('tab.1')), 'accessibilityState').selected);
    await tap('tab.2');
    const release = startSwipe();
    await act(async () => read.resolve({}));
    assert.equal(arrow(), 'Back to games');
    await release();
    assert.ok(Reflect.get(native(id('tab.4')), 'accessibilityState').selected);
    await tap('tab.3');
    assert.match(text(), /Past turns/);
    assert.equal(arrow(), 'Back to games');
    await tap('tab.0');
    assert.equal(arrow(), 'Back to payment');
    assert.ok(id('stage.confirm'));
    await tap(get('[aria-label="Back to payment"]'));
    assert.match(text(), /Pay 2 M€/);
    assert.equal(preview.mock.callCount(), 1);
  });
}
