import assert from 'node:assert/strict';
import {test, type TestContext} from 'node:test';
import {act, createElement as h} from 'react';
import {draw, measure, native} from './draw.ts';
import {before} from './nextGameApp.ts';
import type {PlayerView} from '../src/game.ts';

const {default: PlaySession} = await import('../src/PlaySession.tsx');
const {default: Activity} = await import('../src/Activity.tsx');
const {TabLists, TabScroll} = await import('../src/TabViewport.tsx');
const view = before as unknown as PlayerView;

function play(view: PlayerView, props: Partial<React.ComponentProps<typeof PlaySession>> = {}) {
  return h(PlaySession, {service: 'local', view, account: 'sol', table: 'one', title: 'First', busy: false,
    save() {}, onBack() {}, onRematch() {}, async onRefresh() {}, onSubmit() {},
    onPreview: () => assert.fail(), onPreviewFailure: () => assert.fail(),
    history: route => h(Activity, {...route, id: 'one', token: '', foreground: true, view, spaces: [], names: {}, revision: 'one', expired() {}}), ...props});
}

/* Records where each list goes, and tells the list as a phone does. */
function lists(t: TestContext) {
  const moves: Array<string> = [];
  const original = window.HTMLElement.prototype.scrollTo;
  window.HTMLElement.prototype.scrollTo = function(this: HTMLElement, options: {y: number; animated: boolean}) {
    assert.equal(options.animated, false);
    if (!Reflect.has(native(this), 'onScroll')) return;
    moves.push((this.dataset.id ?? 'overview') + ' ' + options.y);
    scrolled(this, options.y);
  } as typeof original;
  t.after(() => {window.HTMLElement.prototype.scrollTo = original;});
  return moves;
}

const scrolled = (list: HTMLElement, y: number) => Reflect.get(native(list), 'onScroll')({nativeEvent: {
  contentOffset: {x: 0, y}, contentSize: {height: 2000}, layoutMeasurement: {height: 400}}});

test('a tap on the open tab takes only the page in front to its top', async t => {
  t.mock.method(globalThis, 'fetch', async () => Response.json([]));
  const moves = lists(t);
  const cards = [{name: 'Mine'}, {name: 'Comet'}];
  const player = {...view.thisPlayer, tableau: [{name: 'Fish'}]};
  const rich = {...view, cardsInHand: cards, thisPlayer: player, players: [player, {...view.players[1], tableau: [{name: 'Birds'}]}]} as PlayerView;
  const {id, tap, get} = await draw(t, play(rich));
  const top = async (tab: number, list: string) => {
    const shown = id('tab.' + tab);
    if (!Reflect.get(native(shown), 'accessibilityState').selected) await tap('tab.' + tab);
    await act(() => scrolled(list === 'overview' ? id('comparison').parentElement! : id(list), 300));
    moves.length = 0;
    await tap('tab.' + tab);
    assert.deepEqual(moves, [list + ' 0']);
    assert.ok(Reflect.get(native(id('tab.' + tab)), 'accessibilityState').selected);
  };
  await top(0, 'turn.scroll');
  await top(1, 'mars.scroll');
  await top(2, 'cards.scroll');
  await tap('filters.tag.building');
  await top(2, 'cards.scroll');
  assert.ok(Reflect.get(native(id('filters.tag.building')), 'accessibilityState').selected);
  await tap('cards.side.board');
  await top(2, 'board.red');
  await tap('tab.4');
  await tap('comparison.resources');
  await top(4, 'overview');
  assert.ok(Reflect.get(native(id('comparison.resources')), 'accessibilityState').selected);
  await tap('comparison.row.blue');
  await top(4, 'board.blue');
  await top(3, 'history.entries');
  await tap(get('[aria-label="Previous generation"]'));
  await top(3, 'history.entries');
  await tap(get('[aria-label="Generation 1"]'));
  moves.length = 0;
  await tap('tab.3');
  assert.deepEqual(moves, []);
  await tap(get('[aria-label="Generation 1"]'));
  assert.ok(get('[aria-label="Generation 1"]'));
});

test('a double tap on another tab opens it at its top', async t => {
  const moves = lists(t);
  const {id, tap} = await draw(t, play(view));
  await tap('tab.1');
  await act(() => scrolled(id('mars.scroll'), 500));
  await tap('tab.0');
  moves.length = 0;
  await tap('tab.1');
  assert.deepEqual(moves, []);
  await tap('tab.1');
  assert.deepEqual(moves, ['mars.scroll 0']);
});

test('a milestone claimed right after the tap does not pull Mars down again', async t => {
  const moves = lists(t);
  const names = ['Mayor', 'Gardener', 'Builder'];
  const goals = (claimed: number) => ({...view, game: {...view.game, milestones: names.map((name, i) => ({name, color: i < claimed ? 'blue' : undefined, scores: []})),
    awards: [{name: 'Miner', scores: []}]}}) as unknown as PlayerView;
  for (const [tapped, expected] of [[false, ['mars.scroll 1550']], [true, []]] as const) {
    const {tap, id, main, render, close} = await draw(t, play(goals(2)));
    const place = (boxes: Record<string, number>) => act(() => {
      for (const node of main.querySelectorAll<HTMLElement>('div')) {
        const title = [...node.children].map(child => child.textContent ?? '').find(text => /^(Milestones|Awards)/.test(text));
        const name = title?.match(/^(Milestones|Awards)/)?.[0];
        if (!name || !native(node).onLayout) continue;
        const layout = {y: boxes[name], width: 343, height: 500};
        native(node).onLayout({nativeEvent: {layout}});
      }
    });
    await tap('tab.1');
    await place({Milestones: 1000, Awards: 1500});
    await act(() => scrolled(id('mars.scroll'), 1050));

    // The phone reports the jump only after the claim has arrived.
    const original = window.HTMLElement.prototype.scrollTo;
    if (tapped) window.HTMLElement.prototype.scrollTo = () => {};
    if (tapped) await tap('tab.1');
    window.HTMLElement.prototype.scrollTo = original;
    moves.length = 0;
    await render(play(goals(3)));
    await place({Milestones: 1500, Awards: 1000});
    assert.deepEqual(moves, expected);
    await close();
  }
});

test('a tap moves no list behind the resource table or a question', async t => {
  const moves = lists(t);
  const offer = {type: 'projectCard', title: 'Play project card', buttonLabel: 'Play', cards: [{name: 'Mine'}, {name: 'Comet'}]};
  const game = {...view, cardsInHand: offer.cards, waitingFor: {type: 'or', title: 'Take your next action', buttonLabel: 'Choose', options: [offer]}} as unknown as PlayerView;
  const {id, tap, get} = await draw(t, play(game));
  await tap('tab.2');
  await tap('game.stock');
  assert.ok(id('stock.table'));
  moves.length = 0;
  await tap('tab.2');
  assert.deepEqual(moves, []);
  assert.ok(!id('stock.table'));
  await tap('tab.0');
  await tap('option.0');
  await tap('select.Mine');
  await tap('tab.2');
  await tap(get('[data-id="cards.hand"] [data-id="details.Comet"]'));
  await tap('card.start');
  assert.ok(id('draft.replace'));
  moves.length = 0;
  await tap('tab.2');
  assert.deepEqual(moves, []);
});

test('a card that changes its height right after the tap does not take the hand down again', async t => {
  lists(t);
  const moves: Array<number> = [];
  const {id, tap} = await draw(t, play({...view, cardsInHand: ['Mine', 'Comet', 'Birds', 'Fish', 'Asteroid'].map(name => ({name}))} as PlayerView));
  await tap('tab.2');
  const cells = Array.from(id('cards.hand').querySelectorAll<HTMLElement>('[data-id^="details."]')).map(e => e.parentElement!.parentElement!.parentElement!);
  const size = (i: number, height: number) => measure(cells[i], native(cells[i]).style.width, height);
  Object.assign(cells[0].parentElement!, {measureLayout: (_: Element, done: (x: number, y: number) => void) => done(0, 250)});

  // Here the list does not say at once that it has moved.
  Object.assign(id('cards.scroll'), {getInnerViewRef: () => id('cards.scroll'), scrollTo: ({y}: {y: number}) => moves.push(y)});
  await act(() => cells.forEach((_, i) => size(i, [240, 330, 350, 350, 280][i])));
  await act(() => scrolled(id('cards.scroll'), 510));
  moves.length = 0;
  await tap('tab.2');
  await act(() => size(0, 265));
  assert.deepEqual(moves, [0]);

  // What the list reported before the tap can still be on its way.
  await act(() => size(0, 240));
  await act(() => scrolled(id('cards.scroll'), 520));
  await act(() => size(0, 265));
  assert.deepEqual(moves, [0]);

  // The player's own drag counts at once.
  await act(() => size(0, 240));
  await act(() => {
    Reflect.get(native(id('cards.scroll')), 'onScrollBeginDrag')({});
    scrolled(id('cards.scroll'), 510);
    Reflect.get(native(id('cards.scroll')), 'onScrollEndDrag')({nativeEvent: {contentOffset: {x: 0, y: 510}}});
  });
  await act(() => size(0, 265));
  assert.deepEqual(moves, [0, 535]);
});

test('a scroll without a drag right after the tap counts when the list was at its top', async t => {
  const tabs = new Set<() => void>();
  const seen: Array<number> = [];
  const {id} = await draw(t, h(TabLists, {value: tabs}, h(TabScroll, {testID: 'list',
    onScroll: e => {seen.push(e.nativeEvent.contentOffset.y);}})));
  const tap = () => tabs.forEach(toTop => toTop());
  tap();
  scrolled(id('list'), 40);
  assert.deepEqual(seen, [40]);
  tap();
  scrolled(id('list'), 60);
  scrolled(id('list'), 0);
  assert.deepEqual(seen, [40, 0]);
});

test('a tap during the bounce of a list keeps the room for a notice at the end of Turn', async t => {
  lists(t);
  const offer = {type: 'or', title: 'Take your next action', buttonLabel: 'Choose', options: [{type: 'option', title: 'Pass', buttonLabel: 'Pass'}]};
  const turn = {...view, waitingFor: offer} as unknown as PlayerView;
  const {id, tap} = await draw(t, play(turn, {delayed: true, notice: h('span', {}, 'Updates are delayed')}));
  await act(() => measure(id('turn.scroll').parentElement!.parentElement!.lastElementChild!, 375, 100));
  const space = () => Object.assign({}, ...Reflect.get(native(id('turn.scroll')), 'contentContainerStyle')).paddingBottom;
  const before = space();
  await act(() => scrolled(id('turn.scroll'), -30));
  assert.equal(space(), before - 100);
  await tap('tab.0');
  await act(() => scrolled(id('turn.scroll'), 120));
  assert.equal(space(), before);
});
