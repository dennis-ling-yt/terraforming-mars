import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
import {test, type TestContext} from 'node:test';
import {act, createElement as h} from 'react';
import {draw, native, screen} from './draw.ts';
import type {PlayerView} from '../src/game.ts';

const hooks = registerHooks({
  resolve(name, context, next) {
    if (name === 'expo-secure-store') return {url: 'data:text/javascript,', shortCircuit: true};
    return next(name, context);
  },
});
const {default: PlaySession} = await import('../src/PlaySession.tsx');
const {default: Activity} = await import('../src/Activity.tsx');
const {AccessibilityInfo} = await import('react-native');
hooks.deregister();
Object.assign(AccessibilityInfo, {isScreenReaderEnabled: async () => false, addEventListener: () => ({remove() {}})});

async function history(t: TestContext) {
  const player = {name: 'Sol', color: 'blue', tableau: [], tags: {}};
  const view = {
    color: 'blue', thisPlayer: player, players: [player], requestId: 'one',
    cardsInHand: [], preludeCardsInHand: [], dealtProjectCards: [], draftedCards: [],
    game: {generation: 2, phase: 'action', gameOptions: {boardName: 'Tharsis'}, passedPlayers: [],
      temperature: 0, oxygenLevel: 9, oceans: 4, spaces: [], awards: [], milestones: []},
  } as unknown as PlayerView;
  const reads = t.mock.method(globalThis, 'fetch', async () => Response.json(['Mine', 'Fish'].map(card => ({
    text: card, timestamp: 1000, private: false, parts: [{text: card, card}], history: {actor: 'blue', turn: 'one', action: card},
  }))));
  const expired = () => assert.fail('Unexpected sign-out');
  const names = {blue: 'Sol'};
  const ui = await draw(t, h(PlaySession, {
    service: 'local', account: 'sol', table: 'one', title: 'Test', view, busy: false,
    onBack: () => assert.fail(), onSubmit: () => assert.fail(), save: () => assert.fail(), onRematch() {},
    async onRefresh() {}, onPreview: () => assert.fail(), onPreviewFailure: () => assert.fail(),
    history: route => h(Activity, {...route, id: 'one', token: 'local', foreground: true, view, revision: '1:2',
      expired, names, spaces: view.game.spaces}),
  }));
  await ui.tap('tab.3');
  const root = ui.main.firstElementChild!;
  const fire = (name: string, event: object) => Reflect.get(native(root), name)(event);
  const drag = (target: HTMLElement, claim: boolean) => act(async () => {
    const touch = {pageX: 140, pageY: 100, identifier: 1, timestamp: Date.now()};
    const down = {nativeEvent: {...touch, touches: [touch]}, stopPropagation: t.mock.fn()};
    fire('onTouchStartCapture', down);
    for (let node: HTMLElement | null = target; node && !down.stopPropagation.mock.callCount(); node = node.parentElement) {
      Reflect.get(native(node), 'onTouchStart')?.(down);
      if (node === root) break;
    }
    const moved = {...touch, pageX: 230, timestamp: touch.timestamp + 40};
    const move = {nativeEvent: {...moved, touches: [moved]}};
    const up = {nativeEvent: {...move.nativeEvent, touches: [], timestamp: touch.timestamp + 60}};
    assert.equal(fire('onMoveShouldSetResponderCapture', move), claim);
    if (claim) fire('onResponderGrant', move);
    fire('onTouchMoveCapture', move);
    if (claim) fire('onResponderRelease', up);
    fire('onTouchEndCapture', up);
    Reflect.get(native(target), 'onPress')(up);
  });
  return {...ui, drag, reads};
}

for (const [width, height] of [[375, 667], [440, 956]]) {
  for (const [label, opened] of [['Generation 2', 'history.menu'], ['Mine', 'reader.face']]) {
    test('swiping over ' + label + ' preserves History and the next tap opens it at ' + width, async t => {
      Object.assign(screen, {width, height});
      const {id, get, tap, drag, reads} = await history(t);
      const list = id('history.entries');
      const entry = native(id('history.entry'));
      const target = get(`[aria-label="${label}"]`);
      await drag(target, true);
      assert.equal(Reflect.get(native(id('tab.2')), 'accessibilityState').selected, true);
      assert.ok(!id(opened));
      await tap('tab.3');
      assert.equal(id('history.entries'), list);
      assert.equal(native(id('history.entry')), entry);
      assert.ok(!id(opened));
      await tap(target);
      assert.ok(id(opened));
      assert.equal(reads.mock.callCount(), 1);
    });
  }

  test('a horizontal drag on the card reader backdrop leaves the sheet open at ' + width, async t => {
    Object.assign(screen, {width, height});
    const {get, tap, drag, reads} = await history(t);
    await tap(get('[aria-label="Mine"]'));
    const sheet = get('aside');
    const backdrop = get('aside > div > button');
    await drag(backdrop, false);
    assert.ok(get('aside') === sheet);
    await tap(backdrop);
    assert.ok(!get('aside'));
    assert.equal(reads.mock.callCount(), 1);
  });
}
