import assert from 'node:assert/strict';
import {test, type TestContext} from 'node:test';
import {act, createElement as h} from 'react';
import {draw, measure, native, screen} from './draw.ts';
import type {PlayerView} from '../src/game.ts';
import type {Preview} from '../src/moveFlow.ts';
import type {TurnDraft} from '../src/turnDraft.ts';

const {AccessibilityInfo} = await import('react-native');
const {default: PlaySession} = await import('../src/PlaySession.tsx');
Object.assign(AccessibilityInfo, {isScreenReaderEnabled: async () => false, addEventListener: () => ({remove() {}})});
let time = Date.now();

async function pending(t: TestContext) {
  const player = {name: 'Sol', color: 'blue', megacredits: 30, tableau: [], tags: {}};
  const city = {name: 'Cupola City', calculatedCost: 16, stage: true};
  const view = {
    thisPlayer: player, players: [player], color: player.color, requestId: 'one',
    cardsInHand: [city], preludeCardsInHand: [], draftedCards: [], dealtProjectCards: [],
    waitingFor: {type: 'projectCard', title: 'Play project card', buttonLabel: 'Play', cards: [city]},
    game: {generation: 2, phase: 'action', passedPlayers: [], gameOptions: {boardName: 'Tharsis'}, milestones: [], awards: [],
      spaces: [{id: '36', a9: 'E8', spaceType: 'land', bonus: []}]},
  } as unknown as PlayerView;
  const read = Promise.withResolvers<Preview>();
  const recover = t.mock.fn(() => 'retry' as const);
  let saved: TurnDraft | undefined;
  const ui = await draw(t, h(PlaySession, {
    view, service: 'local', account: 'sol', table: 'one', title: 'Game', busy: false,
    onBack: () => assert.fail(), save(turn) {saved = turn;}, onSubmit: () => assert.fail(), onRematch() {}, async onRefresh() {},
    onPreview: () => read.promise, onPreviewFailure: recover, history: ({visible}) => visible && 'Past turns',
  }));
  const press = (node: Element) => {
    time = Math.max(time, Date.now()) + 500;
    Reflect.get(native(node), 'onPress')({nativeEvent: {timestamp: time}});
  };
  await ui.tap('select.Cupola City');
  await act(() => press(ui.id('turn.submit')));
  assert.ok(ui.get('[aria-label="Checking choices"]'));
  return {...ui, press, read, recover, saved: () => saved};
}

for (const [width, height] of [[375, 667], [440, 956]]) {
  for (const target of ['header', 'stage.back', 'stage.cancel']) {
    test(target + ' withdraws a preview before a reply in the same batch at ' + width, async t => {
      Object.assign(screen, {width, height});
      const {id, press, read, saved} = await pending(t);
      const payment = saved()?.draft;
      await act(async () => {
        press(target === 'header' ? id('game.stats').parentElement!.previousElementSibling! : id(target));
        assert.equal(saved()?.plan, undefined);
        read.resolve({});
      });
      assert.equal(saved()?.plan, undefined);
      assert.deepEqual(saved()?.draft, target === 'stage.cancel' ? {} : payment);
      assert.ok(!id('stage.screen'));
    });
  }

  test('a withdrawn preview cannot trigger error recovery before unmount at ' + width, async t => {
    Object.assign(screen, {width, height});
    const {id, press, read, recover} = await pending(t);
    await act(async () => {
      press(id('stage.cancel'));
      read.reject(new Error('expired'));
    });
    assert.equal(recover.mock.callCount(), 0);
  });

  test('a hidden board layout cannot cancel a swipe from Cards to Players at ' + width, async t => {
    Object.assign(screen, {width, height});
    const {main, id, tap, read, text} = await pending(t);
    await tap('tab.2');
    const root = native(main.firstElementChild!);
    function fire(name: string, pageX: number) {
      const point = {pageX, pageY: 240, identifier: 0, timestamp: ++time};
      return Reflect.get(root, name)({nativeEvent: {...point, touches: name === 'onResponderRelease' ? [] : [point]}});
    }
    fire('onTouchStartCapture', 200);
    fire('onTouchStart', 200);
    assert.ok(fire('onMoveShouldSetResponderCapture', 110));
    fire('onResponderGrant', 110);
    await act(async () => read.resolve({prompt: {type: 'space', spaces: ['36'], title: 'Place a city', buttonLabel: 'Place'}}));
    await act(() => measure(id('map.board'), width - 32, 400));
    await act(() => fire('onResponderRelease', 100));
    assert.ok(Reflect.get(native(id('tab.4')), 'accessibilityState').selected);
    await tap('tab.3');
    assert.match(text(), /Past turns/);
    await tap('tab.0');
    assert.match(text(id('stage.screen')), /Place a city/);
  });
}
