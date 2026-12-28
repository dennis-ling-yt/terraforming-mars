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

test('expanded goals distinguish public scores at claim or funding from current standings', async t => {
  const node = session();
  const {game} = node.props.view;
  const snapshot = [{color: 'blue', score: 0}, {color: 'red', score: 3}];
  const scores = [{color: 'red', score: 5}, {color: 'blue', score: 7}];
  game.milestones[0].snapshot = snapshot;
  game.awards = [{name: 'Banker', scores, snapshot, color: 'red'}, {name: 'Miner', scores, color: 'red'}];
  const {id, tap, text} = await draw(t, node);
  await tap('tab.1');
  assert.doesNotMatch(text(), /When claimed|When funded|weren’t saved/);
  const detail = (name: string) => text(id('goal.' + name).parentElement!);
  const closed = native(id('goal.Builder')).style;
  assert.ok(closed.borderBottomWidth);
  for (const name of ['Mayor', 'Gardener', 'Banker', 'Miner']) {
    await tap('goal.' + name);
    assert.ok(!id('goal.review.' + name));
    const expanded = native(id('goal.' + name).nextElementSibling!).style;
    assert.equal(expanded.borderBottomWidth, closed.borderBottomWidth);
    assert.equal(expanded.borderBottomColor, closed.borderBottomColor);
  }
  assert.match(detail('Mayor'), /When claimedYou0Luna3/);
  assert.match(detail('Gardener'), /Scores weren’t saved when claimed/);
  assert.match(detail('Banker'), /When fundedNowYou07Luna35/);
  assert.match(detail('Miner'), /Scores weren’t saved when funded.*NowYou7Luna5/);
  await tap('goal.Banker');
  assert.doesNotMatch(detail('Banker'), /When funded/);
});

test('final Miner standings still identify the projection used when funded', async t => {
  const node = session();
  const {game} = node.props.view;
  game.phase = 'end';
  game.awards = [{name: 'Miner', color: 'blue', scores: [{color: 'red', score: 3}, {color: 'blue', score: 2}],
    snapshot: [{color: 'blue', score: 0}, {color: 'red', score: 1}]}];
  const {Goals} = await import('../src/Goals.tsx');
  const {tap, text, get} = await draw(t, h(Goals, {view: node.props.view}));
  await tap('goal.Miner');
  assert.match(text(), /Funding scores include production/);
  assert.ok(get('[aria-label="You, When funded 0, Now 2"]'));
  assert.ok(get('[aria-label="Luna, When funded 1, Now 3"]'));
});
