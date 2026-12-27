import assert from 'node:assert/strict';
import {test} from 'node:test';
import {act, createElement as h} from 'react';
import {draw, measure, native} from './draw.ts';
import type {PlayerView} from '../src/game.ts';

const {Keyboard, AccessibilityInfo, Platform, StyleSheet} = await import('react-native');
const keys = new Map<string, () => void>();
const settings = new Map<string, Set<(value: boolean) => void>>();
function transparency(reduced: boolean) {
  const listeners = settings.get('reduceTransparencyChanged');
  assert.ok(listeners?.size);
  return act(() => listeners.forEach(fn => fn(reduced)));
}
Object.assign(Keyboard, {addListener(key: string, fn: () => void) {
  keys.set(key, fn);
  return {remove: () => keys.delete(key)};
}});
Object.assign(globalThis, {require(name: string) {
  if (name === 'expo') return {requireOptionalNativeModule: () => true};
  if (name !== 'expo-glass-effect') return name;
  return {isGlassEffectAPIAvailable: () => true, isLiquidGlassAvailable: () => true, GlassView: () => h('i', {'data-native': true})};
}});
Object.assign(Platform, {Version: '26.1'});
Object.assign(StyleSheet, {flatten: (style: object) => Object.assign({}, ...[style].flat(5))});
Object.assign(AccessibilityInfo, {
  isScreenReaderEnabled: async () => false,
  isReduceTransparencyEnabled: async () => false, isDarkerSystemColorsEnabled: async () => false,
  addEventListener(key: string, fn: (value: boolean) => void) {
    const listeners = settings.get(key) ?? new Set();
    settings.set(key, listeners);
    listeners.add(fn);
    return {remove: () => {listeners.delete(fn);}};
  },
});
const {default: PlaySession} = await import('../src/PlaySession.tsx');
const {Glass} = await import('../src/Glass.tsx');
const player = {color: 'red', name: 'Sol', tags: {}, tableau: []};
const view = {
  thisPlayer: player, players: [player], color: 'red', requestId: 'one', cardsInHand: [], preludeCardsInHand: [], draftedCards: [],
  game: {generation: 2, phase: 'drafting', spaces: [], passedPlayers: [], gameOptions: {}, temperature: -14, oxygenLevel: 4, oceans: 6},
  waitingFor: {type: 'card', title: 'Keep a card', buttonLabel: 'Select', cards: [{name: 'Mine'}], min: 1, max: 1},
} as unknown as PlayerView;

for (const history of [true, false]) {
  test('tab selection survives a transparency change behind ' + (history ? 'History' : 'the keyboard'), async t => {
    const {id, tap} = await draw(t, h(PlaySession, {
      view, service: 'local', table: 'one', account: 'sol', title: 'Game', busy: false,
      save() {}, onBack() {}, onRematch() {}, async onRefresh() {}, history: () => h(Glass, {testID: 'history.sample'}),
      onPreview: () => assert.fail(), onPreviewFailure: () => assert.fail(), onSubmit: () => assert.fail(),
    }));
    const bar = id('game.tabs');
    await act(() => measure(bar, 343, 67));
    const viewport = bar.previousElementSibling!;
    const clipped = (node: Element, inset: number) => {
      assert.equal(native(node).style.overflow, 'hidden');
      assert.equal(native(node).style.marginBottom, inset);
      assert.equal(native(node.firstElementChild!).style.marginBottom, -inset);
    };
    const tab = id(history ? 'tab.3' : 'tab.0');
    const visible = () => {
      assert.ok(!bar.hidden && !bar.querySelector('[data-native]'));
      assert.ok(Reflect.get(native(tab), 'accessibilityState').selected);
      clipped(viewport, 87);
      if (history) {
        assert.ok(id('history.sample').querySelector('[data-native]'));
        clipped(id('history.sample').parentElement!.parentElement!, 87);
      }
    };
    if (history) await tap(tab);
    visible();
    await transparency(true);
    if (history) await tap('tab.0');
    else await act(() => keys.get('keyboardWillShow')!());
    await transparency(false);
    assert.ok(!Reflect.get(native(tab), 'accessibilityState').selected);
    if (history) {
      assert.ok(id('history.sample').closest('[hidden]'));
      assert.ok(!id('history.sample').querySelector('[data-native]'));
      await tap(tab);
    } else {
      assert.ok(bar.hidden);
      clipped(viewport, 0);
      await tap('tab.1');
      await act(() => keys.get('keyboardWillHide')!());
    }
    visible();
  });
}
