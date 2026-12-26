import assert from 'node:assert/strict';
import {test} from 'node:test';
import {act, createElement as h} from 'react';
import {draw, native, screen} from './draw.ts';
import type {PlayerView} from '../src/game.ts';

const {default: PlaySession} = await import('../src/PlaySession.tsx');
const cards = ['Mine', 'Birds'].map(name => ({name}));
const player = {name: 'Sol', color: 'blue', tags: {}, tableau: cards, megacredits: 38};
const view = {
  thisPlayer: player, players: [player], color: player.color, requestId: 'one',
  game: {generation: 2, phase: 'action', passedPlayers: [], spaces: [], gameOptions: {}, temperature: -14, oxygenLevel: 4, oceans: 6},
  cardsInHand: cards, preludeCardsInHand: [], draftedCards: [], dealtProjectCards: [],
  waitingFor: {type: 'projectCard', title: 'Play project card', buttonLabel: 'Play', cards},
} as unknown as PlayerView;

for (const [name, full, typing, top] of [
  ['turn.scroll', 401, 215, 131.5], ['cards.scroll', 538, 278, 110], ['board.blue', 428, 168, 120.5],
] as const) {
  test(name + ' keeps the filtered row in place while dismissing the keyboard', async t => {
    screen.fontScale = 1.6;
    const {Keyboard} = await import('react-native');
    const prior = Keyboard.addListener;
    const listeners = new Map<string, () => void>();
    Object.assign(Keyboard, {addListener(key: string, listener: () => void) {
      listeners.set(key, listener);
      return {remove: () => listeners.delete(key)};
    }});
    t.after(() => {Keyboard.addListener = prior;});
    const {id, tap} = await draw(t, h(PlaySession, {
      view, service: 'local', table: 'one', account: 'sol', title: 'Game', busy: false,
      save() {}, onBack() {}, onRematch() {}, async onRefresh() {},
      onPreview: () => assert.fail(), onPreviewFailure: () => assert.fail(), onSubmit: () => assert.fail(),
    }));
    if (name !== 'turn.scroll') await tap('tab.2');
    if (name === 'board.blue') await tap('cards.side.board');
    const list = id(name);
    const find = (key: string) => list.querySelector<HTMLElement>('[data-id="' + key + '"]')!;
    let viewport: number = full;
    let offset = 0;
    Object.assign(list, {
      getInnerViewRef: () => list, getBoundingClientRect: () => ({height: viewport}),
      measure: (done: (...values: number[]) => void) => done(0, 0, 375, viewport),
      scrollTo: ({y}: {y: number}) => {offset = y;},
    });
    await tap(find('filters.search'));
    await act(() => listeners.get('keyboardWillShow')!());
    viewport = typing;
    const input = find('filters.query');
    Object.assign(input, {
      isFocused: () => true, getBoundingClientRect: () => ({top: 53}),
      measureLayout: (_: unknown, done: (...values: number[]) => void) => done(0, top + 53, 240, 44),
    });
    await act(() => listeners.get('keyboardDidShow')!());
    await act(() => Reflect.get(native(input), 'onChangeText')('Mine'));
    assert.equal(offset, top);
    viewport = full;
    await act(() => listeners.get('keyboardWillHide')!());
    const minimum = () => Object.assign({}, ...[Reflect.get(native(list), 'contentContainerStyle')].flat()).minHeight ?? 0;
    assert.ok(minimum() >= viewport + offset, 'native scroll would clamp the offset as the keyboard hides');
    await tap(find('filters.done'));
    assert.equal(minimum(), 0);
  });
}
