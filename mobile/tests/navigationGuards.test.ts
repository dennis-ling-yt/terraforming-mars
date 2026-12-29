import assert from 'node:assert/strict';
import {test} from 'node:test';
import {act, createElement as h} from 'react';
import {draw, measure, native} from './draw.ts';
import type {PlayerView} from '../src/game.ts';

const {View} = await import('react-native');
const {GameSwipes, Swipes} = await import('../src/gameSwipes.ts');
const {CardRow} = await import('../src/CardRow.tsx');
const {default: PlaySession} = await import('../src/PlaySession.tsx');
const {default: PlayMap} = await import('../src/PlayMap.tsx');

const view = {players: [], game: {gameOptions: {boardName: 'Tharsis'},
  spaces: [{id: '36', spaceType: 'land', bonus: []}]}} as unknown as PlayerView;
let time = Date.now();

function contact(main: Element, button: Element) {
  const root = native(main.firstElementChild!);
  const touch = (pageX: number, down: boolean) => {
    const point = {pageX, pageY: 200, identifier: 1, timestamp: time += 50};
    return {nativeEvent: {...point, touches: down ? [point] : []}};
  };
  const press = async (start: number) => {
    const down = touch(start, true);
    assert.equal(Reflect.get(root, 'onStartShouldSetResponderCapture')(down), false);
    Reflect.get(root, 'onTouchStartCapture')(down);
    const up = touch(140, false);
    Reflect.get(root, 'onTouchEndCapture')(up);
    await act(() => Reflect.get(native(button), 'onPress')(up));
  };
  time += 500;
  const checkRepeat = (surface: Element) => {
    const capture = Reflect.get(native(surface), 'onStartShouldSetResponderCapture');
    assert.equal(capture(touch(140, true)), true);
    assert.equal(capture(touch(240, true)), false);
  };
  return {press, checkRepeat};
}

for (const target of ['details.Mine', 'details.Fish', 'warning', 'map.36', 'zoomed map.36']) {
  test(target + ' ignores a drag and protects the sheet opened by the next tap', async t => {
    const swipes = new Swipes();
    const {main, get, id, tap} = await draw(t, h(GameSwipes, {value: swipes}, h(View, swipes.handlers,
      h(CardRow, {card: {name: 'Mine'}}),
      h(CardRow, {card: {name: 'Fish'}, onPress: () => assert.fail('Selected Fish'), warnings: h('em', {}, 'Warning')}),
      h(PlayMap, {view}),
    )));
    await act(() => measure(id('map.board'), 343, 400));
    if (target === 'zoomed map.36') await tap(get('[aria-label="Zoom"]'));
    const button = target === 'warning' ? get('em').closest('button')! : id(target === 'zoomed map.36' ? 'map.36' : target);
    const {press, checkRepeat} = contact(main, button);
    await press(120);
    assert.ok(!get('aside'));
    await press(140);
    checkRepeat(get('aside > div'));
  });
}

test('the inline Keep browsing button rejects a drag and protects the restored Hand', async t => {
  const player = {name: 'Sol', color: 'blue', megacredits: 34, cardCost: 3, tableau: [], tags: {}, isActive: true};
  const mine = {name: 'Mine', calculatedCost: 4};
  const game = {
    thisPlayer: player, color: player.color, players: [player], requestId: 'one',
    cardsInHand: [mine], draftedCards: [], preludeCardsInHand: [], dealtProjectCards: [],
    waitingFor: {type: 'or', title: 'Take your first action', buttonLabel: 'Choose', options: [
      {type: 'projectCard', title: 'Play project card', buttonLabel: 'Play', cards: [mine]},
      {type: 'option', title: 'Pass for this generation', buttonLabel: 'Pass'},
    ]},
    game: {...view.game, phase: 'action', generation: 2, passedPlayers: [], milestones: [], awards: []},
  } as unknown as PlayerView;
  const {main, id, tap} = await draw(t, h(PlaySession, {
    view: game, service: 'local', account: 'sol', table: 'one', title: 'Test', busy: false, save() {},
    onBack: () => assert.fail(), onSubmit: () => assert.fail(), onRematch() {}, async onRefresh() {},
    onPreview: () => assert.fail(), onPreviewFailure: () => assert.fail(),
  }));
  await tap('option.1');
  await tap('tab.2');
  await tap('details.Mine');
  await tap('card.start');
  const inline = id('draft.replace').parentElement!.querySelector('[aria-label="Keep browsing"]')!;
  const {press, checkRepeat} = contact(main, inline);
  await press(120);
  assert.ok(id('draft.replace'));
  await press(140);
  assert.ok(!id('draft.replace'));
  checkRepeat(main.firstElementChild!);
});
