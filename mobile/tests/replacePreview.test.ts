import assert from 'node:assert/strict';
import {test} from 'node:test';
import {act, createElement as h} from 'react';
import {draw, native, screen} from './draw.ts';
import type {PlayerView} from '../src/game.ts';
import type {Preview} from '../src/moveFlow.ts';
import type {TurnDraft} from '../src/turnDraft.ts';

const {default: PlaySession} = await import('../src/PlaySession.tsx');
const player = {name: 'Sol', color: 'blue', megacredits: 30, tableau: [{name: 'Fish'}], tags: {}};
const mine = {name: 'Mine', calculatedCost: 4, stage: true};
const view = {
  thisPlayer: player, players: [player], color: player.color, requestId: 'one',
  cardsInHand: [mine], preludeCardsInHand: [], draftedCards: [], dealtProjectCards: [],
  waitingFor: {type: 'or', title: 'Take your first action', buttonLabel: 'Choose', options: [
    {type: 'projectCard', title: 'Play project card', buttonLabel: 'Play', cards: [mine]},
    {type: 'card', title: 'Use action', buttonLabel: 'Select', min: 1, max: 1, selectBlueCardAction: true, cards: player.tableau},
  ]},
  game: {generation: 2, phase: 'action', passedPlayers: [], spaces: [], gameOptions: {}, milestones: [], awards: []},
} as unknown as PlayerView;

for (const [width, height] of [[375, 667], [440, 956]]) {
  for (const reply of ['success', 'failure']) {
    test('replacing Mine with Fish ignores preview ' + reply + ' before unmount at ' + width, async t => {
      Object.assign(screen, {width, height});
      const read = Promise.withResolvers<Preview>();
      const recover = t.mock.fn(() => 'retry' as const);
      let saved: TurnDraft | undefined;
      const {id, get, tap} = await draw(t, h(PlaySession, {
        view, service: 'local', account: 'sol', table: 'one', title: 'Game', busy: false,
        onBack: () => assert.fail(), save(turn) {saved = turn;}, onSubmit: () => assert.fail(), onRematch() {}, async onRefresh() {},
        onPreview: () => read.promise, onPreviewFailure: recover,
      }));
      await tap('option.0');
      await tap('select.Mine');
      await act(() => Reflect.get(native(id('turn.submit')), 'onPress')({nativeEvent: {timestamp: Date.now() + 500}}));
      assert.ok(get('[aria-label="Checking choices"]'));
      await tap('tab.2');
      await tap('cards.side.board');
      await tap('details.Fish');
      await tap('card.start');
      await act(async () => {
        Reflect.get(native(id('draft.replace')), 'onPress')({nativeEvent: {timestamp: Date.now() + 1000}});
        assert.deepEqual(saved?.draft.children?.[1]?.cards, ['Fish']);
        if (reply === 'success') read.resolve({});
        else read.reject(new Error('expired'));
      });
      assert.equal(recover.mock.callCount(), 0);
      assert.deepEqual(saved?.draft.children?.[1]?.cards, ['Fish']);
      assert.equal(saved?.plan, undefined);
      assert.ok(!id('stage.screen'));
    });
  }
}
