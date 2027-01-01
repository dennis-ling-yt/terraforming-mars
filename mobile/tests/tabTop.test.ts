import assert from 'node:assert/strict';
import {test, type TestContext} from 'node:test';
import {act, createElement as h} from 'react';
import {draw, native} from './draw.ts';
import {before} from './nextGameApp.ts';
import type {PlayerView} from '../src/game.ts';

const {default: PlaySession} = await import('../src/PlaySession.tsx');
const {default: Activity} = await import('../src/Activity.tsx');
const view = before as unknown as PlayerView;

function play(view: PlayerView) {
  return h(PlaySession, {service: 'local', view, account: 'sol', table: 'one', title: 'First', busy: false,
    save() {}, onBack() {}, onRematch() {}, async onRefresh() {}, onSubmit() {},
    onPreview: () => assert.fail(), onPreviewFailure: () => assert.fail(),
    history: route => h(Activity, {...route, id: 'one', token: '', foreground: true, view, spaces: [], names: {}, revision: 'one', expired() {}})});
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
