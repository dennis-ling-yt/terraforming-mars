import assert from 'node:assert/strict';
import {test} from 'node:test';
import {act, createElement as h} from 'react';
import {draw, measure, native, screen} from './draw.ts';
import type {PlayerView, Prompt} from '../src/game.ts';

const {default: PlaySession} = await import('../src/PlaySession.tsx');
const pick: Prompt = {type: 'card', title: 'Choose', buttonLabel: 'Select', min: 1, max: 1};
const player = {color: 'blue', name: 'Sol', isActive: true, tags: {}, tableau: [{name: 'Predators'}]};
const view = {
  thisPlayer: player, players: [player, {color: 'red', name: 'Luna', tableau: [{name: 'Birds'}]}],
  color: 'blue', requestId: 'one', cardsInHand: [], preludeCardsInHand: [], draftedCards: [], dealtProjectCards: [],
  game: {generation: 2, phase: 'action', spaces: [], passedPlayers: [], gameOptions: {}, temperature: -14, oxygenLevel: 4, oceans: 6},
  waitingFor: {...pick, selectBlueCardAction: true, cards: [{name: 'Predators', stage: true}]},
} as unknown as PlayerView;

for (const [width, height, fontScale, room, bottom] of [[375, 667, 1, 405, 408.5], [375, 667, 1.6, 401, 430.5], [440, 956, 1.6, 614, 455]]) {
  test('the chosen target clears Continue before review at ' + width + ' scale ' + fontScale, async t => {
    Object.assign(screen, {width, height, fontScale});
    const prompt = {...pick, title: 'Remove an animal', showOwner: true, cards: [{name: 'Birds', resources: 2}]};
    const {id, tap, get} = await draw(t, h(PlaySession, {
      view, service: 'local', table: 'one', account: 'sol', title: 'Game', busy: false,
      save() {}, onBack() {}, onRematch() {}, async onRefresh() {},
      onPreview: async () => ({prompt}), onPreviewFailure: () => assert.fail(), onSubmit: () => assert.fail(),
    }));
    await tap('select.Predators');
    await act(async () => Reflect.get(native(id('turn.submit')), 'onPress')({nativeEvent: {timestamp: Date.now() + 500}}));
    const list = id('stage.scroll');
    const offsets: number[] = [];
    Object.assign(list, {getInnerViewRef: () => list, scrollTo: ({y}: {y: number}) => offsets.push(y)});
    await act(() => measure(list, width, room));
    const measureCard = (_: Element, done: (...values: number[]) => void) => done(0, bottom - 253, 167, 253);
    t.mock.method(window.HTMLElement.prototype as HTMLElement & {measureLayout: typeof measureCard}, 'measureLayout', measureCard);
    await tap('select.Birds');
    assert.deepEqual(offsets, bottom > room ? [bottom + 8 - room] : []);
    await tap('details.Birds');
    await tap(get('[aria-label="Close details"]'));
    assert.ok(Reflect.get(native(id('select.Birds')), 'accessibilityState').checked);
    assert.ok(id('stage.next'));
  });
}
