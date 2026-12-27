import assert from 'node:assert/strict';
import {test} from 'node:test';
import {act, createElement as h} from 'react';
import {draw} from './draw.ts';
import type {PlayerView} from '../src/game.ts';

const {Keyboard, AccessibilityInfo, Platform, StyleSheet} = await import('react-native');
const keys = new Map<string, () => void>();
const settings = new Map<string, (value: boolean) => void>();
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
  isReduceTransparencyEnabled: async () => false, isDarkerSystemColorsEnabled: async () => false,
  addEventListener(key: string, fn: (value: boolean) => void) {
    settings.set(key, fn);
    return {remove: () => settings.delete(key)};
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
  test('glass returns after changing transparency behind ' + (history ? 'History' : 'the keyboard'), async t => {
    const {id, tap} = await draw(t, h(PlaySession, {
      view, service: 'local', table: 'one', account: 'sol', title: 'Game', busy: false,
      save() {}, onBack() {}, onRematch() {}, async onRefresh() {}, history: () => h(Glass, {testID: 'history.sample'}),
      onPreview: () => assert.fail(), onPreviewFailure: () => assert.fail(), onSubmit: () => assert.fail(),
    }));
    const layer = () => id(history ? 'history.sample' : 'game.tabs').querySelector('[data-native]');
    if (history) await tap('tab.3');
    assert.ok(layer());
    await act(() => settings.get('reduceTransparencyChanged')!(true));
    if (history) await tap('tab.0');
    else await act(() => keys.get('keyboardWillShow')!());
    await act(() => settings.get('reduceTransparencyChanged')!(false));
    assert.ok(!layer());
    if (history) await tap('tab.3');
    else await act(() => keys.get('keyboardWillHide')!());
    assert.ok(layer());
  });
}
