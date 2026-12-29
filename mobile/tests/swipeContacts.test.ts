import assert from 'node:assert/strict';
import {test} from 'node:test';
import {act, createElement as h} from 'react';
import {draw, measure, native, screen} from './draw.ts';
import type {PlayerView} from '../src/game.ts';

const {AccessibilityInfo} = await import('react-native');
const {default: PlaySession} = await import('../src/PlaySession.tsx');
Object.assign(AccessibilityInfo, {isScreenReaderEnabled: async () => false, addEventListener: () => ({remove() {}})});

const player = {name: 'Sol', color: 'blue', tags: {}, tableau: []};
const view = {
  thisPlayer: player, players: [player], color: player.color, requestId: 'one',
  cardsInHand: [], preludeCardsInHand: [], draftedCards: [], dealtProjectCards: [],
  game: {generation: 2, phase: 'action', passedPlayers: [], spaces: [], gameOptions: {}, milestones: [], awards: []},
} as unknown as PlayerView;

function game(onBack: () => void) {
  return h(PlaySession, {view, service: 'local', account: 'sol', table: 'one', title: 'Game', busy: false, onBack,
    save: () => assert.fail(), onSubmit: () => assert.fail(), onRematch() {}, async onRefresh() {},
    onPreview: () => assert.fail(), onPreviewFailure: () => assert.fail()});
}

function touch(timestamp: number, x: number, y: number, count = 1) {
  const point = {identifier: 0, pageX: x, pageY: y, timestamp};
  return {nativeEvent: {...point, touches: Array.from({length: count}, (_, identifier) => ({...point, identifier}))}};
}

for (const {name, fingers, move, up} of [
  {name: 'two fingers landing together', fingers: 2, up: touch(1060, 34, 30, 0)},
  {name: 'vertical motion out and back', move: touch(1030, 34, 50), up: touch(1060, 34, 30, 0)},
  {name: 'a diagonal drag with only a release event', up: touch(1060, 42, 46, 0)},
]) {
  test(name + ' cannot exit the game or block the next tap', async t => {
    const exit = t.mock.fn();
    const {main, get} = await draw(t, game(exit));
    const root = native(main.firstElementChild!);
    const start = Reflect.get(root, 'onTouchStartCapture');
    const release = Reflect.get(native(get('[aria-label="Back to games"]')), 'onPress');
    start(touch(1000, 34, 30, fingers));
    if (move) Reflect.get(root, 'onTouchMoveCapture')(move);
    release(up);
    Reflect.get(root, 'onTouchEndCapture')(up);
    assert.equal(exit.mock.callCount(), 0);
    start(touch(1500, 34, 30));
    release(touch(1550, 35, 30, 0));
    assert.equal(exit.mock.callCount(), 1);
  });
}

test('landscape checks the native edges against the window around the centered game', async t => {
  Object.assign(screen, {width: 844, height: 390});
  const {main, id} = await draw(t, game(() => assert.fail()));
  const root = main.firstElementChild!;
  await act(() => measure(root, 620, 390));
  const events = native(root);
  const down = touch(1000, 700, 160);
  const move = touch(1030, 600, 160);
  Reflect.get(events, 'onTouchStartCapture')(down);
  Reflect.get(events, 'onTouchStart')(down);
  assert.ok(Reflect.get(events, 'onMoveShouldSetResponderCapture')(move));
  Reflect.get(events, 'onResponderGrant')(move);
  await act(() => Reflect.get(events, 'onResponderRelease')(touch(1060, 600, 160, 0)));
  assert.ok(Reflect.get(native(id('tab.1')), 'accessibilityState').selected);
});

test('a finger in the landscape margin cannot leave a button or page swipe active', async t => {
  Object.assign(screen, {width: 844, height: 390});
  const exit = t.mock.fn();
  const {main, get, id} = await draw(t, game(exit));
  const root = native(main.firstElementChild!);
  const down = touch(1000, 400, 160);
  const move = touch(1030, 300, 160);
  Reflect.get(root, 'onTouchStartCapture')(touch(900, 140, 40));
  Reflect.get(native(get('[aria-label="Back to games"]')), 'onPress')(touch(950, 140, 40, 1));
  assert.equal(exit.mock.callCount(), 0);
  Reflect.get(root, 'onTouchStartCapture')(down);
  Reflect.get(root, 'onTouchStart')(down);
  assert.ok(Reflect.get(root, 'onMoveShouldSetResponderCapture')(move));
  Reflect.get(root, 'onResponderGrant')(move);
  Reflect.get(root, 'onResponderStart')?.(touch(1040, 805, 100, 2));
  await act(() => Reflect.get(root, 'onResponderRelease')(touch(1090, 300, 160, 0)));
  assert.ok(Reflect.get(native(id('tab.0')), 'accessibilityState').selected);
});

test('a protected row leaves touch starts available to native scroll views', async t => {
  const {keepTouch} = await import('../src/gameSwipes.ts');
  const {main} = await draw(t, game(() => assert.fail()));
  const root = native(main.firstElementChild!);
  const down = Object.assign(touch(1000, 250, 160), {stopPropagation: () => assert.fail('blocked vertical scroll')});
  Reflect.get(root, 'onTouchStartCapture')(down);
  Reflect.apply(keepTouch, undefined, [down]);
  Reflect.get(root, 'onTouchStart')(down);
  assert.equal(Reflect.get(root, 'onMoveShouldSetResponderCapture')(touch(1030, 150, 160)), false);
});
