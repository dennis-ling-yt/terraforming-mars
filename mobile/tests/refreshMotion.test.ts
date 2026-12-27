import assert from 'node:assert/strict';
import {test} from 'node:test';
import {act, createElement as h} from 'react';
import {draw, measure, native, screen} from './draw.ts';
import {bundledArt} from './bundledArt.ts';
import type {PlayerView} from '../src/game.ts';

const {default: PlaySession} = await import('../src/PlaySession.tsx');
const cards = ['Birds', 'Mine', 'Windmills', 'Fish'].map(name => ({name}));
const player = {name: 'Sol', color: 'red', tags: {}, tableau: cards, megacredits: 38};
const view = {
  thisPlayer: player, players: [player], color: player.color, requestId: 'pick',
  game: {generation: 2, phase: 'drafting', passedPlayers: [], spaces: [], gameOptions: {}, temperature: -14, oxygenLevel: 4, oceans: 6},
  cardsInHand: cards, preludeCardsInHand: [], draftedCards: [], dealtProjectCards: [],
  waitingFor: {type: 'card', title: 'Keep a card', buttonLabel: 'Select', cards, min: 1, max: 1},
} as unknown as PlayerView;

for (const [width, height, fontScale] of [[375, 667, 1], [440, 956, 1], [375, 667, 1.6], [440, 956, 1.6]]) {
  test('failed pulls preserve the bouncing list and guard Draft at ' + width + ' scale ' + fontScale, async t => {
    await bundledArt(t);
    Object.assign(screen, {width, height, fontScale});
    let reads = 0;
    const page = (delayed = false, warning = false) => h(PlaySession, {
      view, service: 'local', table: 'one', account: 'sol', title: 'Test', busy: false, delayed,
      notice: warning ? h('span', {role: 'alert'}, 'Refresh failed') : undefined,
      save() {}, onBack() {}, onRematch() {}, async onRefresh() {reads++;},
      onPreviewFailure: () => assert.fail(), onPreview: () => assert.fail(), onSubmit: () => assert.fail(),
    });
    const {get, id, tap, render} = await draw(t, page());
    await tap('select.Birds');
    const turn = id('turn.scroll');
    const marker = id('select.Birds').parentElement!.previousElementSibling!;
    const offsets: number[] = [];
    Object.assign(turn, {getInnerViewRef: () => turn, scrollTo: ({y}: {y: number}) => offsets.push(y)});
    Object.assign(marker, {measureLayout: (_: Element, done: (x: number, y: number, w: number, h: number) => void) =>
      done(0, 85, 160, 213)});
    await act(() => measure(turn, width, 405));
    for (const name of ['turn.scroll', 'cards.scroll', 'board.red']) {
      if (name === 'cards.scroll') await tap('tab.2');
      if (name === 'board.red') await tap('cards.side.board');
      const list = id(name);
      const event = (key: string, y: number) => Reflect.get(native(list), key)({nativeEvent: {contentOffset: {y}}});
      const ready = () => Reflect.get(native(list), 'refreshControl').props.ready;
      const start = reads;
      for (const [peak, release] of [[-35, -35], [-105, -28], [-105, -80]]) {
        await act(() => {
          event('onScrollBeginDrag', 0);
          event('onScroll', peak);
          event('onScroll', release);
        });
        assert.equal(ready(), release <= -80, name);
        assert.equal(reads, start);
        await act(async () => { event('onScrollEndDrag', release); });
        assert.equal(ready(), false);
        assert.equal(reads, start + Number(release <= -80));
      }
      await render(page(true, true));
      assert.equal(Reflect.get(native(list), 'scrollsToTop'), false, name + ' must hold its position under Retry');
      const alert = Array.from(document.querySelectorAll('[role="alert"]')).find(node => !node.closest('[aria-hidden="true"]'));
      assert.ok(alert);
      assert.ok(!id('turn.actions').contains(alert), 'the warning must not enlarge the action area');
      assert.ok(!list.contains(alert), 'the warning stays reachable while the list returns');
      const dock = alert.parentElement!;
      assert.equal(native(dock).style.position, 'absolute');
      const padding = () => Object.assign({}, ...[Reflect.get(native(list), 'contentContainerStyle')].flat()).paddingBottom;
      const before = padding();
      await act(() => measure(dock, width, 76));
      if (name === 'turn.scroll') {
        assert.equal(padding(), before);
        assert.deepEqual(offsets, []);
        await act(() => measure(dock, width, 140));
        assert.deepEqual(offsets, [], 'a reveal must not interrupt the bounce');
        await act(() => { event('onScroll', 0); });
        assert.equal(padding(), before + 140);
        assert.deepEqual(offsets, [41], 'a taller message must leave the selected face in view');
      }
      assert.ok(padding() >= 76);
      await render(page(true));
      assert.ok(!get('[role="alert"]'));
      assert.equal(Reflect.get(native(id('turn.submit')), 'disabled'), true);
      await render(page());
      assert.equal(Reflect.get(native(list), 'scrollsToTop'), true, name + ' can scroll to the top again');
      assert.ok(id('turn.scroll') === turn);
      assert.ok(Reflect.get(native(id('select.Birds')), 'accessibilityState').checked);
      assert.equal(Reflect.get(native(id('turn.submit')), 'disabled'), false);
    }
    assert.equal(reads, 3);
  });
}

for (const reduced of [false, true]) {
  test('the bottom pick and its lens stay in view through failure and dismissal, reduced motion ' + reduced, async t => {
    await bundledArt(t);
    Object.assign(screen, {width: 375, height: 667, fontScale: 1.6});
    const {AccessibilityInfo} = await import('react-native');
    Object.assign(AccessibilityInfo, {isReduceMotionEnabled: async () => reduced});
    t.after(() => { Reflect.deleteProperty(AccessibilityInfo, 'isReduceMotionEnabled'); });
    const page = (delayed = false, warning = false) => h(PlaySession, {
      view, service: 'local', table: 'one', account: 'sol', title: 'Test', busy: false, delayed,
      notice: warning ? h('span', {role: 'alert'}, 'Refresh failed') : undefined,
      save() {}, onBack() {}, onRematch() {}, async onRefresh() {},
      onPreviewFailure: () => assert.fail(), onPreview: () => assert.fail(), onSubmit: () => assert.fail(),
    });
    const {id, get, render, tap} = await draw(t, page());
    const list = id('turn.scroll');
    const moves: Array<{y: number; animated: boolean}> = [];
    Object.assign(list, {getInnerViewRef: () => list, scrollTo: (move: typeof moves[number]) => moves.push(move)});
    const padding = () => Object.assign({}, ...[Reflect.get(native(list), 'contentContainerStyle')].flat()).paddingBottom;
    const normal = padding();
    const scroll = (y: number) => act(() => {
      Reflect.get(native(list), 'onScroll')({nativeEvent: {
        contentOffset: {y}, contentSize: {height: 508 + padding()}, layoutMeasurement: {height: 401},
      }});
    });
    await act(() => measure(list, 375, 401));
    t.mock.method(Object.getPrototypeOf(list), 'measureLayout', function(this: HTMLElement, _: Element,
      done: (x: number, y: number, w: number, h: number) => void) {
      if (this.nextElementSibling?.querySelector('[data-id="select.Fish"]')) done(0, 328, 164, 178);
    });
    await tap('select.Fish');
    assert.deepEqual(moves, [{y: 113, animated: !reduced}]);
    await scroll(113);
    await scroll(-130);
    await render(page(true, true));
    await act(() => measure(get('[role="alert"]').parentElement!, 375, 72));
    assert.equal(moves.length, 1);
    await scroll(0);
    assert.deepEqual(moves[1], {y: 185, animated: !reduced});
    await scroll(185);
    await render(page(true));
    assert.equal(Reflect.get(native(list), 'scrollsToTop'), false, 'Retry must not scroll away the restored draft');
    assert.equal(padding(), normal + 72, 'removing space under a scrolled card clamps the list in one frame');
    await render(page());
    assert.equal(Reflect.get(native(id('turn.submit')), 'disabled'), false);
    assert.equal(moves.length, 2);
    await scroll(113);
    assert.equal(padding(), normal);
  });
}
