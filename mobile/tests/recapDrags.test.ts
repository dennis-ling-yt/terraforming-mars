import assert from 'node:assert/strict';
import {test, type TestContext} from 'node:test';
import {act, createElement as h} from 'react';
import {draw, native, recapLayout, screen} from './draw.ts';
import type {PlayerView} from '../src/game.ts';

const {default: PlaySession} = await import('../src/PlaySession.tsx');
const {AccessibilityInfo} = await import('react-native');
Object.assign(AccessibilityInfo, {isScreenReaderEnabled: async () => false, addEventListener: () => ({remove() {}})});

let time = 1000;
async function game(t: TestContext, blocked = false) {
  const player = {name: 'Sol', color: 'blue', isActive: true, megacredits: 36, tags: {}, tableau: [{name: 'Helion'}]};
  const cards = [{name: 'Mine'}, {name: 'Asteroid', isDisabled: blocked}];
  const entries = Array.from({length: 5}, (_, ordinal) => ({
    ordinal, generation: 2, text: 'Luna played Fish', actor: 'green', kind: 'card',
    parts: [{text: 'Luna played '}, {text: 'Fish', card: 'Fish'}], private: false, timestamp: 1,
  }));
  const view = {
    color: player.color, thisPlayer: player, players: [player, {...player, name: 'Luna', color: 'green'}], requestId: 'one',
    cardsInHand: cards, draftedCards: [], preludeCardsInHand: [], dealtProjectCards: [],
    game: {phase: 'action', generation: 2, gameOptions: {}, passedPlayers: [], spaces: [],
      temperature: -14, oxygenLevel: 4, oceans: 6},
    waitingFor: {type: 'or', title: 'Take your next action', buttonLabel: 'Choose',
      options: [{type: 'projectCard', title: 'Play project card', buttonLabel: 'Play', cards}]},
    turnWindow: {scope: 'turn', boundary: 'cut', actions: {}, entries},
  } as unknown as PlayerView;
  const ui = await draw(t, h(PlaySession, {view, service: 'local', table: 'one', account: 'sol', title: 'Test', busy: false,
    onBack() {}, onRematch() {}, save() {}, async onRefresh() {}, onPreview: () => assert.fail(),
    onPreviewFailure: () => assert.fail(), onSubmit: () => assert.fail(),
    history: route => route.visible && route.direct && h('span', {id: 'history'}),
  }));
  const root = native(ui.main.firstElementChild!);
  time += 1000;
  const release = (target: HTMLElement, distance: number) => act(() => {
    const start = {identifier: 1, timestamp: time, pageX: 140, pageY: 200};
    const down = {nativeEvent: {...start, touches: [start]}};
    assert.equal(Reflect.get(root, 'onStartShouldSetResponderCapture')(down), false);
    Reflect.get(root, 'onTouchStartCapture')(down);
    Reflect.get(root, 'onTouchStart')(down);
    const up = {nativeEvent: {...start, timestamp: time + 60, pageX: start.pageX + distance, touches: []}};
    Reflect.get(root, 'onTouchEndCapture')(up);
    Reflect.get(native(target), 'onPress')(up);
    time += 180;
  });
  return {...ui, release};
}

const state = (node: Element) => Reflect.get(native(node), 'accessibilityState');

for (const [width, height] of [[375, 667], [440, 956]]) {
  for (const mode of ['Hand', 'Play project', 'Blocked project']) {
    test(mode + ' ignores a 13.5 pt Event drag and accepts the next tap at ' + width, async t => {
      Object.assign(screen, {width, height});
      const {tap, id, get, release} = await game(t, mode === 'Blocked project');
      await tap(mode === 'Hand' ? 'tab.2' : 'option.0');
      if (mode !== 'Hand') assert.equal(id('select.Asteroid').dataset.role, mode === 'Blocked project' ? 'button' : 'checkbox');
      const list = id(mode === 'Hand' ? 'cards.hand' : 'cards.picker');
      const item = (name: string) => list.querySelector<HTMLElement>('[data-id="' + name + '"]')!;
      const row = item('details.Asteroid').parentElement!;
      const icon = row.querySelector('[data-art="tag-event"]')!;
      const tags = icon.parentElement!;
      const size = native(icon).style.height;
      const layout = {x: 56, y: 9, width: 2 * size + native(tags).style.gap, height: size};
      await act(() => native(tags).onLayout({nativeEvent: {layout}}));
      const event = row.querySelector<HTMLElement>('[data-id="card.tagStrip"] > :last-child')!;
      await release(event, 13.5);
      assert.equal(state(item('filters.tag.event')).selected, false);
      assert.ok(item('details.Mine'));
      await release(event, 0);
      assert.equal(state(item('filters.tag.event')).selected, true);
      assert.ok(item('details.Asteroid') && !item('details.Mine'));
      assert.ok(!get('aside') && !id('payment.details'));
    });
  }

  for (const control of ['Fish', 'Hide', 'Show']) {
    test(control + ' ignores a drag and accepts the next tap at ' + width, async t => {
      Object.assign(screen, {width, height});
      if (control !== 'Fish') recapLayout.room = 0;
      const {id, get, release, tap} = await game(t);
      if (control === 'Hide') await tap('recap.toggle');
      const target = control === 'Fish' ? get('[aria-label="Fish"]') : id('recap.toggle');
      const activated = () => control === 'Fish' ? !!id('reader.face') : state(target).expanded === (control === 'Show');
      await release(target, 13.5);
      assert.equal(activated(), false);
      await release(target, 0);
      assert.equal(activated(), true);
    });
  }
}
