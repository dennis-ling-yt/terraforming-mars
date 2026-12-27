import assert from 'node:assert/strict';
import {test} from 'node:test';
import {act, createElement as h} from 'react';
import {draw, measure, native, screen} from './draw.ts';
import {c} from '../src/design.ts';
import type {PlayerView} from '../src/game.ts';

const {default: PlaySession} = await import('../src/PlaySession.tsx');
const {CardRows} = await import('../src/CardList.tsx');
const {default: PlayMap} = await import('../src/PlayMap.tsx');
const owner = {name: 'Sol', color: 'blue', tableau: [], tags: {}, megacredits: 20, terraformRating: 20};
const city = {id: '14', event: '1:8:14'};
const green = {id: '15', event: '1:8:15'};
const view = {
  thisPlayer: owner, players: [owner, {...owner, name: 'Luna', color: 'red'}], color: owner.color, requestId: 'next',
  cardsInHand: [{name: 'Power Grid'}, {name: 'Mine'}], preludeCardsInHand: [{name: 'Allied Bank'}],
  draftedCards: [{name: 'Asteroid'}],
  waitingFor: {type: 'card', title: 'Choose a card', buttonLabel: 'Select', min: 1, max: 1, cards: [{name: 'Power Grid'}]},
  game: {generation: 1, phase: 'action', passedPlayers: [], gameOptions: {boardName: 'Tharsis', showVP: 'none'},
    temperature: -30, oxygenLevel: 0, oceans: 1, milestones: [], awards: [],
    spaces: [city, green].map((link, i) => ({id: link.id, a9: i ? 'C2' : 'C1', placement: link,
      spaceType: 'land', color: 'blue', tileType: i ? 0 : 2, bonus: []}))},
} as unknown as PlayerView;
const feedback = {resources: {}, hand: ['Power Grid', 'Allied Bank', 'Asteroid'], placements: [city, green], expiresAt: 4000};
function play(mark = true) {
  return h(PlaySession, {
    view, service: 'local', table: 'one', account: 'Sol', title: 'Game', busy: false, feedback: mark ? feedback : undefined,
    save() {}, onBack() {}, onRematch() {}, async onRefresh() {}, onPreviewFailure: () => assert.fail(),
    onPreview: () => assert.fail(), onSubmit: () => assert.fail(),
    history: ({locate}) => h('button', {id: 'city', onClick: () => locate(city)}, 'Show city'),
  });
}
const label = (node: Element) => node.getAttribute('aria-label')!;
const box = (button: Element) => button.parentElement!.parentElement!;
const state = (button: Element) => Reflect.get(native(button), 'accessibilityState');

test('only visible Hand and Prelude rows announce additions, leaving the selected picker and filters intact', async t => {
  t.mock.timers.enable({apis: ['Date'], now: 1000});
  const {main, get, id, tap, render} = await draw(t, play());
  const marks = () => main.querySelectorAll('[aria-label*="New in Hand"]').length;
  assert.equal(marks(), 0);
  const pick = id('select.Power Grid');
  await tap(pick);
  assert.ok(state(pick).checked);
  assert.equal(native(box(pick)).style.borderColor, c.selectedCard);
  assert.ok(box(pick).querySelector('[data-icon="search"]'));
  await tap('tab.2');
  const hand = id('cards.scroll');
  const project = get('[data-id="cards.hand"] [data-id="details.Power Grid"]');
  assert.match(label(project), /Power Grid.*New in Hand/);
  assert.match(label(id('details.Allied Bank')), /New in Hand/);
  assert.equal(marks(), 2);
  const prelude = box(id('details.Allied Bank'));
  assert.equal(native(prelude).style.borderColor, c.gold);
  const kind = Array.from(prelude.querySelectorAll('span')).find(node => node.textContent === 'Prelude');
  assert.ok(kind);
  await act(() => measure(kind, 42, 12));
  const gap = prelude.querySelector('[data-id="move.hand"]')!;
  assert.ok(native(gap).style.left > 42);
  assert.equal(gap.textContent, 'New in Hand');
  assert.equal(native(box(id('details.Mine'))).style.borderColor, c.metal);
  assert.doesNotMatch(label(pick), /New in Hand/);
  await tap('filters.search');
  const search = (query: string) => act(() => Reflect.get(native(id('filters.query')), 'onChangeText')(query));
  await search('Mine');
  assert.equal(marks(), 1);
  await search('');
  assert.equal(marks(), 2);
  await tap('filters.done');
  await tap('cards.side.board');
  assert.equal(marks(), 0);
  await tap('cards.side.hand');
  await tap('seat.red');
  assert.equal(marks(), 0);
  await tap('seat.blue');
  assert.equal(marks(), 2);
  t.mock.timers.tick(3000);
  await render(play());
  assert.equal(marks(), 0);
  await tap('tab.0');
  assert.ok(state(pick).checked);
  await tap('tab.2');
  assert.equal(id('cards.scroll'), hand);
  assert.equal(marks(), 0);
});

test('the gold label needs both dimensions, without changing the face, hint, price, tags or grid', async t => {
  t.mock.timers.enable({apis: ['Date'], now: 1000});
  const {get, tap, render} = await draw(t, play(false));
  await tap('tab.2');
  const button = get('[data-id="cards.hand"] [data-id="details.Power Grid"]');
  const card = box(button);
  const before = native(card).style;
  const content = card.textContent;
  const tag = card.querySelector('[data-art="tag-power"]');
  assert.ok(tag && content?.includes('18'));
  await render(play());
  assert.equal(native(card).style.borderColor, c.gold);
  assert.deepEqual(native(card).style, {...before, borderColor: c.gold});
  const gap = () => card.querySelector<HTMLElement>('[data-id="move.hand"]')!;
  const badge = gap().firstElementChild!;
  assert.equal(native(gap()).style.position, 'absolute');
  assert.equal(Reflect.get(native(gap()), 'pointerEvents'), 'none');
  assert.equal(gap().getAttribute('aria-hidden'), 'true');
  assert.equal(badge.textContent, 'New in Hand');
  assert.equal(Reflect.get(native(badge), 'numberOfLines'), undefined);
  assert.equal(native(badge).style.position, 'absolute');
  assert.equal(card.textContent?.replace('New in Hand', ''), content);
  assert.equal(card.querySelector('[data-art="tag-power"]'), tag);
  for (const [w, height, show] of [[78, 20, true], [77, 20, false], [78, 19, false]] as const) {
    await act(() => {
      measure(gap(), w, height);
      measure(badge, 78, 20);
    });
    assert.equal(native(badge).style.opacity, show ? 1 : 0);
    assert.match(label(button), /New in Hand/);
    assert.equal(native(card).style.borderColor, c.gold);
  }
  await act(() => measure(gap(), 80, 20));
  assert.equal(native(badge).style.opacity, 1);
  screen.fontScale = 2;
  await render(play());
  assert.equal(native(gap().firstElementChild!).style.opacity, 0, 'wait for fresh measurements at the new scale');
  await act(() => {
    measure(gap(), 90, 24);
    measure(gap().firstElementChild!, 140, 36);
  });
  assert.equal(native(gap().firstElementChild!).style.opacity, 0);
  assert.match(label(button), /New in Hand/);
  await render(play(false));
  assert.ok(!gap());
  assert.doesNotMatch(label(button), /New in Hand/);
});

test('a three-column card leaves the requirement, coin and tag clear on a narrow face', async t => {
  t.mock.timers.enable({apis: ['Date'], now: 1000});
  const rows = ['Algae', 'Mine', 'Power Grid'].map(name => ({card: {name}}));
  const marked = () => h(CardRows, {rows, feedback: {...feedback, hand: ['Algae']}});
  const {id, render} = await draw(t, h(CardRows, {rows}));
  const original = box(id('details.Algae')).querySelector('[data-art="oceans"]')!.parentElement!.parentElement;
  await render(marked());
  const button = id('details.Algae');
  const card = box(button);
  const req = card.querySelector('[data-art="oceans"]')!.parentElement!.parentElement!;
  assert.ok(req !== original);
  assert.match(label(button), /New in Hand/);
  assert.ok(!id('move.hand'));
  await act(() => measure(req, 30, 18));
  const gap = id('move.hand');
  const {left, right} = native(gap).style;
  assert.ok(left >= 20 + 30 && right >= 16);
  const available = native(card).style.width - 4 - left - right;
  assert.ok(available > 0 && available < 78);
  await act(() => {
    measure(gap, available, 34);
    measure(gap.firstElementChild!, 78, 20);
  });
  assert.equal(native(gap.firstElementChild!).style.opacity, 0);
  assert.equal(native(card).style.borderColor, c.gold);
  assert.match(label(button), /New in Hand/);
  screen.fontScale = 2;
  await render(marked());
  assert.ok(!id('move.hand'), 'wait for a fresh requirement width when text size changes');
});

test('Mars marks stay behind seats and preserve zoom, List and offsets through expiry', async t => {
  t.mock.timers.enable({apis: ['Date'], now: 1000});
  const {get, id, tap, render} = await draw(t, play(false));
  await tap('tab.1');
  const scroll = id('mars.scroll');
  scroll.scrollTop = 98;
  Object.assign(scroll, {scrollTo: () => assert.fail('passive mark scrolled Mars')});
  await tap(get('[aria-label="Zoom"]'));
  const tile = id('map.14');
  const bounds = native(tile).style;
  const boardName = () => Array.from(id('map.board').querySelectorAll('span')).find(node => node.textContent === 'Tharsis');
  const name = boardName();
  assert.ok(name);
  await render(play());
  assert.ok(name === boardName());
  await render(play(false));
  assert.ok(name === boardName());
  await render(play());
  assert.match(label(tile), /Seat .*C1.*City.*Just placed/);
  assert.match(label(id('map.15')), /Greenery.*Just placed/);
  assert.equal(native(tile.firstElementChild!.firstElementChild!).style.tintColor, c.gold);
  assert.equal(tile.lastElementChild?.textContent, String(label(tile).match(/Seat (\d+)/)?.[1]));
  assert.deepEqual(native(tile).style, bounds);
  assert.ok(!state(tile).selected && get('[aria-label="Fit"]') && !get('[aria-label="Clear highlight"]'));
  const caption = id('move.mars');
  assert.match(caption.textContent!, /City at C1.*Greenery at C2/);
  await act(() => {
    measure(caption, 180, 20);
    measure(caption.firstElementChild!, 180, 20);
  });
  assert.equal(native(caption.firstElementChild!).style.opacity, 1);
  await act(() => measure(caption, 179, 20));
  assert.equal(native(caption.firstElementChild!).style.opacity, 0);
  await tap(get('[aria-label="List"]'));
  const row = id('list.14');
  assert.match(label(row), /Just placed/);
  assert.equal(native(row).style.borderColor, c.gold);
  assert.equal(state(row).selected, false);
  await tap('tab.2');
  assert.doesNotMatch(label(row), /Just placed/);
  t.mock.timers.tick(2999);
  await tap('tab.1');
  assert.match(label(row), /Just placed/);
  t.mock.timers.tick(1);
  await render(play());
  assert.equal(id('list.14'), row);
  assert.doesNotMatch(label(row), /Just placed/);
  assert.equal(scroll.scrollTop, 98);
  const back = Array.from(id('map.board').querySelectorAll('button')).find(b => b.textContent === 'Back to map');
  assert.ok(back);
  await tap(back);
  assert.ok(get('[aria-label="Fit"]'));
  assert.doesNotMatch(label(id('map.14')), /Just placed/);
});

test('History and legal selections take precedence over passive placement marks', async t => {
  t.mock.timers.enable({apis: ['Date'], now: 1000});
  const {get, id, tap, render} = await draw(t, play());
  await tap('tab.3');
  assert.doesNotMatch(label(id('map.14')), /Just placed/);
  await tap(get('#city'));
  assert.ok(state(id('map.14')).selected);
  assert.equal(native(id('map.14').firstElementChild!.firstElementChild!).style.tintColor, c.minimum);
  assert.doesNotMatch(label(id('map.14')), /Just placed/);
  const pick = t.mock.fn();
  await render(h(PlayMap, {view, allowed: ['14', '15'], selected: '14', onPick: pick, feedback}));
  await act(() => measure(id('map.board'), 343, 390));
  assert.ok(state(id('map.14')).selected);
  assert.doesNotMatch(label(id('map.15')), /Just placed/);
  await tap('map.15');
  assert.deepEqual(pick.mock.calls[0].arguments, ['15']);
});

for (const [name, tag] of [['Power Grid', 'power'], ['Algae', 'plant']]) {
  test(name + ' keeps its printed Hand tag target through feedback expiry', async t => {
    t.mock.timers.enable({apis: ['Date'], now: 1000});
    const page = () => h(PlaySession, {...play().props, view: {...view, cardsInHand: [{name}, {name: 'Mine'}]},
      feedback: {...feedback, hand: [name]}});
    const {get, tap, render} = await draw(t, page());
    await tap('tab.2');
    const hand = (id: string) => get('[data-id="cards.hand"] [data-id="' + id + '"]');
    const card = () => box(hand('details.' + name));
    assert.match(label(hand('details.' + name)), /New in Hand/);
    const measureTag = () => act(() => measure(card().querySelector('[data-art="tag-' + tag + '"]')!.parentElement!, 16, 16));
    const pressTag = () => tap(card().querySelector<HTMLElement>('[data-id="card.tagStrip"] > button')!);
    await measureTag();
    await pressTag();
    assert.ok(state(hand('filters.tag.' + tag)).selected);
    assert.ok(!hand('details.Mine'));
    await measureTag();
    assert.match(label(hand('details.' + name)), /New in Hand/);
    t.mock.timers.tick(3000);
    await render(page());
    assert.doesNotMatch(label(hand('details.' + name)), /New in Hand/);
    await pressTag();
    assert.ok(!state(hand('filters.tag.' + tag)).selected);
    assert.ok(hand('details.Mine'));
    assert.ok(!get('aside'));
  });
}
