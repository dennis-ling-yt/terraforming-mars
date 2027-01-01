import assert from 'node:assert/strict';
import {test} from 'node:test';
import {act, createElement as h} from 'react';
import {draw, measure, native, screen} from './draw.ts';
import type {PlayerView} from '../src/game.ts';

const {default: PlaySession} = await import('../src/PlaySession.tsx');
const player = {color: 'blue', name: 'Sol', tags: {}, tableau: [], cardCost: 3};
const view = {
  thisPlayer: player, players: [player], color: 'blue', requestId: 'opening', cardsInHand: [], preludeCardsInHand: [], draftedCards: [], dealtProjectCards: [],
  game: {generation: 1, phase: 'research', spaces: [], passedPlayers: [], gameOptions: {}, temperature: -30, oxygenLevel: 0, oceans: 0},
  waitingFor: {type: 'initialCards', title: 'Opening', buttonLabel: 'Start', options: [
    {type: 'card', title: 'Corporation', buttonLabel: 'Choose', cards: [{name: 'ThorGate'}, {name: 'CrediCor'}], min: 1, max: 1},
    {type: 'card', title: 'Projects', buttonLabel: 'Choose', cards: [{name: 'Mine'}], min: 0, max: 1},
  ]},
} as unknown as PlayerView;

for (const [width, height, room] of [[375, 667, 349], [440, 956, 566]]) {
  test('replacing the corporation keeps the inspection button above the opening dock at ' + width, async t => {
    Object.assign(screen, {width, height, fontScale: 1.6});
    const {id, tap, get} = await draw(t, h(PlaySession, {
      view, service: 'local', table: 'one', account: 'sol', title: 'Game', busy: false,
      save() {}, onBack() {}, onRematch() {}, async onRefresh() {},
      onPreview: () => assert.fail(), onPreviewFailure: () => assert.fail(), onSubmit: () => assert.fail(),
    }));
    const list = id('turn.scroll');
    const offsets: number[] = [];
    Object.assign(list, {getInnerViewRef: () => list, scrollTo: ({y}: {y: number}) => offsets.push(y)});
    await act(() => measure(list, width, room));
    let cardHeight = 227;
    const measureCard = (_: Element, done: (...values: number[]) => void) => done(0, 112, 167, cardHeight);
    t.mock.method(window.HTMLElement.prototype as HTMLElement & {measureLayout: typeof measureCard}, 'measureLayout', measureCard);
    await tap('select.ThorGate');
    assert.deepEqual(offsets, []);
    cardHeight = 259;
    await tap('select.CrediCor');
    await tap('details.CrediCor');
    await tap(get('[aria-label="Close details"]'));
    assert.ok(Reflect.get(native(id('select.CrediCor')), 'accessibilityState').checked);
    cardHeight = 227;
    await tap('select.ThorGate');
    assert.deepEqual(offsets, width === 375 ? [30] : []);
  });
}

test('the opening heading and the taller corporation fit above the dock at 375 with large type', async t => {
  Object.assign(screen, {width: 375, height: 667, fontScale: 1.35});
  const {id, main} = await draw(t, h(PlaySession, {
    view, service: 'local', table: 'one', account: 'sol', title: 'Game', busy: false,
    save() {}, onBack() {}, onRematch() {}, async onRefresh() {},
    onPreview: () => assert.fail(), onPreviewFailure: () => assert.fail(), onSubmit: () => assert.fail(),
  }));
  const heading = Array.from(main.querySelectorAll('span')).find(e => e.textContent === 'Opening deal')!;
  const first = id('select.CrediCor');
  const group = Array.from(main.querySelectorAll('span')).find(e => e.textContent === 'Choose a corporation')!;
  const stack = group.parentElement!.parentElement!;
  assert.ok(stack.contains(first));
  const gaps = native(heading.parentElement!).style.gap + native(stack).style.gap;
  assert.ok(35.5 * 2 + gaps + 2 + 259 + 8 <= 349);
});

test('on a short phone the large Standard projects heading shares the close row above the scrolling cards', async t => {
  Object.assign(screen, {width: 375, height: 667, fontScale: 1.35});
  const {id, tap, text} = await draw(t, h(PlaySession, {
    view, service: 'local', table: 'one', account: 'sol', title: 'Game', busy: false,
    save() {}, onBack() {}, onRematch() {}, async onRefresh() {},
    onPreview: () => assert.fail(), onPreviewFailure: () => assert.fail(), onSubmit: () => assert.fail(),
  }));
  for (const selected of [false, true]) {
    if (selected) await tap('select.ThorGate');
    await tap('opening.browse.2');
    const header = id('filters.close').parentElement!;
    assert.match(text(header), /Standard projects/);
    assert.ok(!header.contains(id('details.City:SP')));
    await tap('filters.close');
  }
});

for (const [height, fontScale] of [[956, 1], [667, 1.353]]) {
  test('the opening deal states the Fast mode rule under its title at height ' + height, async t => {
    Object.assign(screen, {width: 375, height, fontScale});
    const page = (gameOptions: object) => h(PlaySession, {
      view: {...view, game: {...view.game, gameOptions}} as PlayerView, service: 'local', table: 'one', account: 'sol', title: 'Game', busy: false,
      save() {}, onBack() {}, onRematch() {}, async onRefresh() {},
      onPreview: () => assert.fail(), onPreviewFailure: () => assert.fail(), onSubmit: () => assert.fail(),
    });
    const {main, text, render} = await draw(t, page({fastModeOption: true}));
    const title = Array.from(main.querySelectorAll('span')).find(e => e.textContent === 'Opening deal')!;
    assert.equal(title.nextElementSibling!.textContent, 'Fast mode: take two actions every turn, or pass for the generation.');
    assert.equal(text().split('Fast mode').length, 2);
    await render(page({fastModeOption: false}));
    assert.doesNotMatch(text(), /Fast mode/);
  });
}
