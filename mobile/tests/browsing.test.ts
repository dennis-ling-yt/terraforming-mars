import assert from 'node:assert/strict';
import {test} from 'node:test';
import {act, createElement as h} from 'react';
import {draw, measure, native} from './draw.ts';
import type {PlayerView} from '../src/game.ts';

const {default: PlaySession} = await import('../src/PlaySession.tsx');
const {AccessibilityInfo} = await import('react-native');

function session(acting = false, claimed = false) {
  const player = {name: 'Sol', color: 'blue', tags: {}, tableau: [], isActive: acting};
  const view = {
    color: 'blue', thisPlayer: player, players: [player, {name: 'Luna', color: 'red', tableau: [], isActive: !acting}],
    cardsInHand: [{name: 'Mine'}], draftedCards: [], preludeCardsInHand: [], dealtProjectCards: [],
    game: {generation: 2, phase: 'action', gameOptions: {boardName: 'Tharsis'}, passedPlayers: [],
      temperature: -8, oxygenLevel: 9, oceans: 6,
      spaces: [{id: '1', a9: 'A4', spaceType: 'land', bonus: [], color: 'red', tileType: 2,
        placement: {event: 'first', source: 'City'}}],
      milestones: ['Mayor', 'Gardener', 'Builder'].map((name, i) => ({name, color: i < 2 || claimed ? 'red' : undefined, scores: []})),
      awards: [{name: 'Miner', scores: []}]},
    requestId: acting ? 'next' : 'first',
    waitingFor: acting ? {type: 'option', title: 'Pass', buttonLabel: 'Pass'} : undefined,
  } as unknown as PlayerView;
  return h(PlaySession, {view, service: 'local', table: 'one', account: 'sol', title: 'Test', busy: false,
    onBack() {}, onRematch() {}, async onRefresh() {}, onPreview: () => assert.fail(), onPreviewFailure: () => assert.fail(),
    onSubmit: () => assert.fail(), save: () => assert.fail()});
}

test('the next turn leaves the inspected tile and expanded milestone in place', async t => {
  const {get, id, tap, render, text} = await draw(t, session());
  await tap('tab.1');
  const map = id('map.board');
  await act(() => measure(map, 343, 400));
  await tap('goal.Mayor');
  await tap('map.1');
  await render(session(true));
  assert.ok(map === id('map.board'));
  assert.match(text(get('aside')), /Placed byCity/);
  assert.equal(Reflect.get(native(id('goal.Mayor')), 'aria-expanded'), true);
  assert.equal(id('tab.0').getAttribute('aria-label'), 'Your turn');
});

test('a held card stays open when the player becomes active', async t => {
  const {get, tap, render} = await draw(t, session());
  await tap('tab.2');
  await tap('details.Mine');
  const reader = get('aside');
  assert.ok(reader);
  await render(session(true));
  assert.ok(reader === get('aside'));
});

test('defer the third claim during a drag and anchor the section after momentum stops', async t => {
  const {id, tap, render, text} = await draw(t, session());
  await tap('tab.1');
  const scroll = id('mars.scroll');
  const moves: number[] = [];
  Object.assign(scroll, {scrollTo: ({y}: {y: number}) => moves.push(y)});
  const milestones = id('goal.Mayor').parentElement!.parentElement!.parentElement!;
  const layout = (y: number) => act(() => native(milestones).onLayout({nativeEvent: {layout: {width: 340, height: 320, y}}} as Parameters<ReturnType<typeof native>['onLayout']>[0]));
  await layout(650);
  await act(() => Reflect.get(native(scroll), 'onScrollBeginDrag')());
  await act(() => Reflect.get(native(scroll), 'onScroll')({nativeEvent: {contentOffset: {y: 740}}}));
  await render(session(false, true));
  assert.match(text(scroll), /Milestones.*Awards/);
  await act(() => Reflect.get(native(scroll), 'onMomentumScrollEnd')());
  assert.match(text(scroll), /Awards.*Milestones/);
  await layout(930);
  assert.deepEqual(moves, [1020]);
});

test('tile and nested source details return focus to their own trigger', async t => {
  const focused: Element[] = [];
  t.mock.method(AccessibilityInfo, 'sendAccessibilityEvent', (node: Element) => focused.push(node));
  t.mock.timers.enable({apis: ['setTimeout']});
  const {get, id, text, tap} = await draw(t, session());
  await tap('tab.1');
  await act(() => measure(id('map.board'), 343, 400));
  const tile = id('map.1');
  await tap(tile);
  await act(() => Reflect.get(native(get('aside')), 'onShow')());
  assert.match(text(focused.at(-1) as HTMLElement), /A4/);
  const source = Array.from(get('aside').querySelectorAll('button')).find(button => text(button).includes('Placed by'))!;
  await tap(source);
  await tap(get('[aria-label="Done"]'));
  t.mock.timers.tick(700);
  assert.ok(focused.at(-1) === source);
  await act(() => Reflect.get(native(get('aside').firstElementChild!), 'onAccessibilityEscape')());
  t.mock.timers.tick(700);
  assert.ok(focused.at(-1) === tile);
});
