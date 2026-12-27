import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
import {test, type TestContext} from 'node:test';
import {act, createElement as h} from 'react';
import {draw, measure, native, screen} from './draw.ts';
import {c, layout} from '../src/design.ts';
import type {ActivityEntry, PlayerView, Space} from '../src/game.ts';

const {default: PlaySession} = await import('../src/PlaySession.tsx');
const hooks = registerHooks({
  resolve(name, context, next) {
    if (name === 'expo-secure-store') return {url: 'data:text/javascript,', shortCircuit: true};
    return next(name, context);
  },
});
const {default: Activity} = await import('../src/Activity.tsx');
hooks.deregister();

const tile = {id: '36', event: '1:2:36'};
const steps = (count: number) => Array.from({length: count}, (_, i) => i);
function game() {
  const players = ['blue', 'red'].map((color, i) => ({
    name: i ? 'Sol' : 'Luna', color, tags: {}, tableau: [], terraformRating: 22, isActive: !!i,
    victoryPointsBreakdown: {total: 24},
  }));
  const spaces: Space[] = steps(61).map(i => ({id: String(i), spaceType: i === 1 || i === 60 ? 'ocean' : 'land', bonus: []}));
  Object.assign(spaces[36], {tileType: 2, a9: 'E8', color: 'red', placement: {event: tile.event, source: 'Research Outpost'}});
  return {
    color: 'blue', thisPlayer: players[0], players, requestId: 'first',
    cardsInHand: [{name: 'Research Outpost', calculatedCost: 7}], preludeCardsInHand: [], draftedCards: [], dealtProjectCards: [],
    game: {generation: 1, gameOptions: {boardName: 'Tharsis', showVP: 'yours'}, phase: 'action', passedPlayers: [],
      temperature: 8, oxygenLevel: 14, oceans: 6, spaces, globalTracks: {
        temperature: {steps: steps(20).map(i => i * 2 - 30), bonuses: []},
        oxygen: {steps: steps(15), bonuses: []}, oceans: {steps: steps(10), bonuses: []},
      },
      milestones: [{name: 'Mayor', scores: [{color: 'blue', score: 3, claimable: true}]}],
      awards: [{name: 'Banker', scores: []}]},
  } as unknown as PlayerView;
}

function entry(action: string, text: string, card?: string, cost?: number): ActivityEntry {
  return {text: text + (card ?? ''), timestamp: 1000, private: false, history: {turn: 'one', actor: 'red', action, cost},
    parts: card ? [{text}, {card, text: card}] : undefined};
}
const placed = {...entry('second', 'Sol placed city tile at 36'), history: {...entry('second', '').history, tile}};
const paired = [entry('second', 'Sol gained 2 plants'), placed, entry('second', 'Sol played ', 'Research Outpost', 16),
  entry('first', 'Sol gained 4 M€'), entry('first', 'Sol played ', 'Earth Catapult', 23)];

function log(t: TestContext, entries = paired) {
  const reads: number[] = [];
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    assert.equal(new URL(url).pathname, '/activity');
    reads.push(JSON.parse(String(init.body)).generation);
    return Response.json(entries);
  });
  return reads;
}

const expired = () => assert.fail('Unexpected sign-out');
function play(view: PlayerView, delayed = false) {
  return h(PlaySession, {
    view, service: 'local', table: 'one', account: 'luna', title: 'Test', busy: false, delayed,
    onSubmit: () => assert.fail('Unexpected move'), save() {}, onBack() {}, onRematch() {}, async onRefresh() {},
    onPreview: () => assert.fail(), onPreviewFailure: () => assert.fail(),
    history: route => h(Activity, {...route, id: 'one', token: 'local', foreground: true, generation: view.game.generation,
      expired, spaces: view.game.spaces, names: {red: 'Sol'}}),
  });
}

const state = (node: Element) => Reflect.get(native(node), 'accessibilityState');
const label = (node: Element) => node.getAttribute('aria-label')!;

for (const [width, height, fontScale] of [[375, 667, 1], [440, 956, 1], [375, 667, 1.8], [440, 956, 1.8]]) {
  test(`paired History links open the recorded city and return to the same action at ${width} × ${fontScale}`, async t => {
    Object.assign(screen, {width, height, fontScale});
    const view = game();
    log(t);
    const {get, id, tap, text} = await draw(t, play(view));
    await tap('tab.3');
    const list = id('history.entries');
    assert.match(text(list), /Sol · 2 actions.*Gained 2 plants.*Placed a city.*Played Research Outpost.*Gained 4 M€.*Played Earth Catapult/);
    list.scrollTop = 100;
    await tap(get('[aria-label="Sol · 2 actions"]'));
    assert.match(text(list), /Action 2.*Sol gained 2 plants.*Sol placed a city.*Sol played Research Outpost.*Action 1.*Sol gained 4 M€.*Sol played Earth Catapult/);
    for (const [name, paid, printed] of [['Earth Catapult', 23, 23], ['Research Outpost', 16, 18]] as const) {
      const link = get(`[aria-label="${name}, ${paid} megacredits"]`);
      assert.equal(native(link.querySelector('span span')!).style.textDecorationLine, 'underline');
      assert.ok(native(link).style.minHeight >= layout.tap);
      assert.ok(native(link).style.paddingHorizontal >= layout.small, 'keep the underline inside the curved edge');
      await tap(link);
      assert.ok(label(id('reader.face').firstElementChild!).includes('Printed price ' + printed + ' megacredits'));
      assert.equal(text(id('reader.summary')), '');
      assert.ok(!id('card.start'));
      await tap(get('[aria-label="Done"]'));
    }
    await tap(get('[aria-label="Show city on Mars"]'));
    const scroll = id('mars.scroll');
    const offsets: number[] = [];
    Object.assign(scroll, {getInnerViewRef: () => scroll, scrollTo: ({y}: {y: number}) => offsets.push(y)});
    const board = {width: width - 2 * layout.gutter, height: 390, y: 220};
    await act(() => native(id('map.board')).onLayout({nativeEvent: {layout: board}}));
    Object.assign(id('map.36'), {measureLayout: (_: Element, done: (...values: number[]) => void) => done(0, 395, 38, 33)});
    await act(() => measure(scroll, width, height - 140));
    assert.equal(offsets.at(-1), 220, 'land on the map with the scales above the viewport');
    assert.ok(state(id('map.36')).selected && !state(id('map.35')).selected);
    assert.equal(native(id('map.36').firstElementChild!.children[1]).style.backgroundColor, c.minimum);
    await tap('map.36');
    const sheet = get('aside');
    assert.match(text(sheet), /Tharsis · E8.*City.*Sol.*Placed byResearch Outpost/);
    const source = get('[aria-label="Placed by Research Outpost"]');
    assert.ok(source);
    await tap(source);
    assert.match(label(id('reader.face').firstElementChild!), /Research Outpost.*Printed price 18/);
    assert.ok(!id('card.start') && !text(id('reader.summary')));
    await tap(get('[aria-label="Close details"]'));
    assert.equal(get('aside'), sheet);
    await tap(get('[aria-label="Back to Mars"]'));
    assert.ok(!state(id('map.36')).selected);
    await tap('tab.3');
    assert.equal(id('history.entries'), list);
    assert.equal(list.scrollTop, 100);
    assert.match(text(list), /Action 2/);
  });

  test(`Mars totals, track completion and goal review follow the current view at ${width} × ${fontScale}`, async t => {
    Object.assign(screen, {width, height, fontScale});
    const view = game();
    view.game.generation = 11;
    view.waitingFor = {type: 'or', title: 'Take your first action', buttonLabel: '', options: [
      {type: 'or', title: 'Claim a milestone', buttonLabel: '', options: [
        {type: 'option', title: 'Mayor', buttonLabel: 'Claim', goal: {action: 'Claim', cost: 8, description: 'Own 3 cities'}},
      ]},
    ]};
    const {id, text, tap, render} = await draw(t, play(view));
    await tap('tab.1');
    assert.equal(native(id('game.stats')).style.flex, 1);
    assert.equal(Reflect.get(native(id('game.stats')), 'horizontal'), true);
    assert.match(text(id('game.stats')), /G(en )?11.*22.*24 VP.*8°.*14%.*6\/9/);
    assert.match(text(id('mars.scroll')), /Oceans 6 \/ 9.*Tharsis.*Milestones.*Mayor.*Awards/);
    assert.ok(!id('tracks.complete'));
    await tap('goal.Mayor');
    assert.ok(id('goal.review.Mayor'));
    await render(play(view, true));
    assert.ok(!id('goal.review.Mayor'));
    const next = structuredClone(view);
    next.game.oceans = 9;
    await render(play(next));
    assert.equal(text(id('tracks.complete')), 'Mars is terraformed!');
    assert.equal(native(id('tracks.complete')).style.backgroundColor, c.panel);
    assert.equal(text(id('game.oceans')), '9/9');
    assert.equal(id('game.globals').querySelectorAll('[data-icon="checkmark-circle"]').length, 3);
    await tap('goal.review.Mayor');
    assert.equal(text(id('turn.submit')), 'Claim Mayor · 8 M€');
  });

  test(`Turn offers the same top and bottom oceans on the map and list at ${width} × ${fontScale}`, async t => {
    Object.assign(screen, {width, height, fontScale});
    const view = game();
    view.waitingFor = {type: 'space', title: 'Select space for ocean tile', buttonLabel: 'Place ocean', spaces: ['1', '60']};
    const {id, tap, text, render} = await draw(t, play(view));
    await act(() => measure(id('map.board'), width - 2 * layout.gutter, 390));
    assert.ok(state(id('map.0')).disabled && state(id('turn.submit')).disabled);
    assert.equal(label(id('map.show')), 'Map');
    assert.equal(label(id('map.list')), 'List');
    await tap('map.1');
    assert.ok(state(id('map.1')).selected);
    await tap('map.list');
    assert.ok(state(id('list.1')).checked && !id('list.0'));
    assert.ok(native(id('list.60')).style.minHeight >= layout.tap);
    await tap('list.60');
    await tap('map.show');
    assert.ok(state(id('map.60')).selected && !state(id('map.1')).selected);
    assert.match(text(id('turn.actions')), /60 · Ocean reserve.*Place ocean/);
    assert.ok(native(id('turn.actions')).style.marginBottom > 80);
    const changed = structuredClone(view);
    changed.game.spaces.pop();
    await render(play(changed));
    assert.ok(state(id('turn.submit')).disabled);
    assert.match(text(id('map.board')), /1 available/);
    await tap('turn.submit');
    await tap('map.1');
    assert.ok(!state(id('turn.submit')).disabled);
  });
}

test('History only offers adjacent generations and keeps the live header while browsing older actions', async t => {
  const view = game();
  const reads = log(t);
  const {tap, get, id, text, render} = await draw(t, play(view));
  await tap('tab.3');
  const previous = () => get('[aria-label="Previous generation"]');
  const next = () => get('[aria-label="Next generation"]');
  assert.ok(!previous() && !next());
  assert.match(text(), /History.*Generation 1/);
  await act(() => measure(id('history.entries'), 343, 330));
  await render(play({...view, game: {...view.game, generation: 3}}));
  assert.ok(!previous() && next());
  await tap(next());
  assert.ok(previous() && next());
  await tap(get('[aria-label="Generation 2"]'));
  await tap(get('[aria-label="Go to generation 3"]'));
  assert.ok(previous() && !next());
  await tap(previous());
  assert.equal(text(id('game.phase')), 'G3');
  assert.match(text(), /History.*Generation 2/);
  assert.deepEqual(reads, [1, 2, 3, 2]);
});

test('a project and the Standard project with the same title have distinct spoken links and printed prices', async t => {
  const view = game();
  const entries = [entry('second', 'Sol used ', 'Power Plant:SP', 8), entry('first', 'Sol played ', 'Power Plant', 2)];
  log(t, entries);
  const {get, id, tap, text} = await draw(t, play(view));
  await tap('tab.3');
  const links = id('history.entries').querySelectorAll<HTMLElement>('[data-role="link"]');
  assert.deepEqual(Array.from(links, label), ['Power Plant, Standard project, 8 megacredits', 'Power Plant, 2 megacredits']);
  for (const [i, price] of [11, 4].entries()) {
    await tap(links[i]);
    const title = label(id('reader.face').firstElementChild!);
    assert.equal(title.includes('Standard project'), i === 0);
    assert.ok(title.includes('Printed price ' + price + ' megacredits'));
    assert.equal(text(id('reader.summary')), '');
    await tap(get('[aria-label="Done"]'));
  }
});

test('a duplicate event invalidates the highlight, tile and source together and never guesses a replacement', async t => {
  const view = game();
  log(t, [placed]);
  const {get, id, tap, text, render} = await draw(t, play(view));
  await tap('tab.3');
  await tap(get('[aria-label="Show city on Mars"]'));
  await act(() => measure(id('map.board'), 343, 400));
  await tap('map.36');
  const source = Array.from(get('aside').querySelectorAll('button')).find(node => text(node).includes('Placed by'))!;
  await tap(source);
  assert.ok(id('reader.face'));
  const changed = structuredClone(view);
  changed.game.spaces[30].placement = changed.game.spaces[36].placement;
  await render(play(changed));
  assert.ok(!get('aside') && !state(id('map.36')).selected);
  await tap('map.36');
  assert.match(text(get('aside')), /Source not recorded/);
  assert.doesNotMatch(text(get('aside')), /Research Outpost/);
  await tap(get('[aria-label="Close tile"]'));
  await tap('tab.3');
  assert.ok(!get('[aria-label="Show city on Mars"]'));
  assert.match(text(id('history.entries')), /placed city tile at 36/);
});

test('a missing source cannot open a reader, even when a matching project is in hand', async t => {
  const view = game();
  view.game.spaces[36].placement = {event: tile.event};
  log(t, [{...placed, private: true}, {...placed, history: undefined}, placed]);
  const {id, get, tap, text, render} = await draw(t, play(view));
  await tap('tab.3');
  assert.equal(id('history.entries').querySelectorAll('[data-role="link"]').length, 1);
  await tap(get('[aria-label="Show city on Mars"]'));
  await act(() => measure(id('map.board'), 343, 400));
  await tap('map.36');
  assert.match(text(get('aside')), /Source not recorded/);
  assert.ok(!get('aside [aria-label^="Placed by"]'));
  const removed = structuredClone(view);
  delete removed.game.spaces[36].tileType;
  await render(play(removed));
  assert.ok(!get('aside') && !state(id('map.36')).selected);
});

test('List exposes the linked tile and its Standard project, then returns to the map', async t => {
  const view = game();
  view.game.spaces[36].placement = {event: tile.event, source: 'City'};
  log(t, [placed]);
  const {id, get, tap, text} = await draw(t, play(view));
  await tap('tab.3');
  await tap(get('[aria-label="Show city on Mars"]'));
  const scroll = id('mars.scroll');
  const offsets: number[] = [];
  Object.assign(scroll, {getInnerViewRef: () => scroll, scrollTo: ({y}: {y: number}) => offsets.push(y)});
  await act(() => {
    measure(scroll, 343, 350);
    measure(id('map.board'), 343, 400);
  });
  const tool = (title: string) => Array.from(id('map.board').querySelectorAll('button')).find(node => text(node) === title)!;
  const measureTile = function(this: HTMLElement, _parent: Element, done: (x: number, y: number, w: number, h: number) => void) {
    if (this.dataset.id === 'list.36') done(0, 2400, 343, 52);
    if (this.dataset.id === 'map.36') done(392, 500, 56, 49);
  };
  const prototype = window.HTMLElement.prototype as HTMLElement & {measureLayout: typeof measureTile};
  t.mock.method(prototype, 'measureLayout', measureTile);
  const horizontal: number[] = [];
  const panel = window.HTMLDivElement.prototype;
  Object.assign(panel, {
    getInnerViewRef() {return this;},
    scrollTo({x}: {x: number}) {horizontal.push(x);},
  });
  t.after(() => {
    Reflect.deleteProperty(panel, 'getInnerViewRef');
    Reflect.deleteProperty(panel, 'scrollTo');
  });
  assert.equal(label(tool('Zoom')), 'Zoom');
  await tap(tool('Zoom'));
  assert.equal(label(tool('Fit')), 'Fit');
  assert.equal(label(tool('List')), 'List');
  assert.ok(state(id('map.36')).selected);
  assert.ok(offsets.at(-1)! <= 500 && offsets.at(-1)! + 350 - 94 >= 549);
  assert.ok(horizontal.at(-1)! <= 392 && horizontal.at(-1)! + 343 >= 448);
  await tap(tool('List'));
  assert.ok(state(id('list.36'))?.selected);
  assert.ok(offsets.at(-1)! <= 2400 && offsets.at(-1)! + 350 - 94 >= 2452);
  await tap('list.36');
  await tap(get('[aria-label="Placed by City, Standard project"]'));
  assert.match(label(id('reader.face').firstElementChild!), /City, Standard project, Printed price 25/);
  await tap(get('[aria-label="Done"]'));
  await tap(get('[aria-label="Close tile"]'));
  await tap(tool('Back to map'));
  assert.ok(!state(id('map.36')).selected);
});

test('the placement List reads only the space and keeps the same helper line when checked', async t => {
  Object.assign(screen, {width: 375, height: 667, fontScale: 1});
  const view = game();
  view.waitingFor = {type: 'space', title: 'Select space for ocean tile', buttonLabel: 'Place ocean', spaces: ['1', '60']};
  const {id, tap, get} = await draw(t, play(view));
  await act(() => measure(id('map.board'), 343, 400));
  const helper = () => native(id('turn.actions').firstElementChild!).style.lineHeight;
  const height = helper();
  const padding = Reflect.get(native(id('turn.scroll')), 'contentContainerStyle');
  assert.ok(Object.assign({}, ...padding).paddingBottom <= layout.gap);
  await tap('map.list');
  const cell = id('list.60');
  assert.equal(label(cell), cell.firstElementChild!.textContent);
  assert.ok(!state(cell).checked);
  await tap('list.60');
  assert.ok(state(cell).checked);
  assert.equal(label(cell), cell.firstElementChild!.textContent);
  assert.ok(height && helper() === height);
  await tap('tab.1');
  await tap(get('[data-id="mars.scroll"] [aria-label="List"]'));
  assert.equal(label(id('list.36')), id('list.36').firstElementChild!.textContent);
});

test('a space choice without any recorded options cannot enable the whole map', async t => {
  const view = game();
  view.waitingFor = {type: 'space', title: 'Select space for ocean tile', buttonLabel: 'Place ocean'};
  const {id, tap, text} = await draw(t, play(view));
  await act(() => measure(id('map.board'), 343, 400));
  assert.ok(state(id('map.1')).disabled);
  await tap('map.list');
  assert.ok(!id('list.1'));
  assert.match(text(id('map.board')), /0 available/);
});

test('when the blur module lookup is unavailable, completion covers just the scales', async t => {
  const view = game();
  view.game.oceans = 9;
  const {tap, id} = await draw(t, play(view));
  await tap('tab.1');
  assert.equal(native(id('tracks.complete')).style.backgroundColor, c.panel);
  assert.equal(id('tracks').nextElementSibling, id('map.board'));
});

test('returning from History keeps a single row readable without waiting for idle images', async t => {
  const view = game();
  view.thisPlayer.isActive = true;
  view.players[1].isActive = false;
  view.game.gameOptions.expansions = {};
  view.cardsInHand = [
    {name: 'Media Archives', calculatedCost: 5, playCheck: {playable: true, requirements: []},
      facts: {result: {unit: 'megacredits', production: false, when: 'play', count: 0, amount: 0, basis: 'events played'}}},
    {name: 'Mineral Deposit'}, {name: 'Mine'},
  ];
  view.waitingFor = {type: 'or', title: 'Take your next action', buttonLabel: 'Choose', options: [
    {type: 'projectCard', title: 'Play project card', buttonLabel: 'Play', cards: view.cardsInHand},
  ]};
  log(t);
  const {id, tap, text, render} = await draw(t, play(view));
  await tap('tab.3');
  await tap('tab.2');
  const hand = id('cards.hand');
  const assertPayout = () => {
    const result = hand.querySelector<HTMLElement>('[data-id="card.result"]')!;
    assert.equal(text(result), '+0');
    assert.ok(result.querySelector('[data-art="megacredits"]'));
  };
  assertPayout();
  const art = Array.from(hand.querySelectorAll('[data-art]')).filter(node => Reflect.get(native(node), 'onLoadStart'));
  const [image] = art;
  await act(() => Reflect.get(native(image), 'onLoadStart')());
  assert.ok(!text(hand).includes('+0'));
  await act(() => art.forEach(node => Reflect.get(native(node), 'onLoadEnd')()));
  assertPayout();
  const lens = id('details.Media Archives');
  screen.fontScale = 1.8;
  await render(play(view));
  assert.equal(id('details.Media Archives'), lens);
  await act(() => hand.querySelectorAll('[data-id^="details."]').forEach(node =>
    measure(node.parentElement!.parentElement!.parentElement!, 343, 180)));
  assertPayout();
});

test('a staged placement keeps the visible tile still and reveals only the covered edge', async t => {
  const {default: PlayMap} = await import('../src/PlayMap.tsx');
  const view = game();
  const vertical: number[] = [], horizontal: number[] = [];
  const scroll = Object.assign(document.createElement('div'), {
    getInnerViewRef() {return this;},
    scrollTo({y}: {y: number}) {vertical.push(y);},
  });
  const anchor = {offset: 175};
  const ref = {current: scroll} as unknown as NonNullable<Parameters<typeof PlayMap>[0]['viewport']>['ref'];
  const page = (height: number, selected?: string) => h(PlayMap, {view, allowed: ['1', '60'], selected,
    onPick() {}, viewport: {height, ref, anchor}});
  const {id, tap, get, render} = await draw(t, page(360));
  await tap(get('[aria-label="Zoom"]'));
  const strip = id('placement.pan');
  Object.assign(strip, {getInnerViewRef: () => strip, scrollTo: ({x}: {x: number}) => horizontal.push(x)});
  Reflect.get(native(strip), 'onScroll')({nativeEvent: {contentOffset: {x: 100}}});
  const measureTile = function(this: HTMLElement, _parent: Element, done: (x: number, y: number, w: number, h: number) => void) {
    if (this.dataset.id === 'map.60') done(370, 450, 56, 49);
    if (this.dataset.id === 'list.60') done(0, 1680, 343, 52);
  };
  t.mock.method(window.HTMLElement.prototype as HTMLElement & {measureLayout: typeof measureTile}, 'measureLayout', measureTile);
  await render(page(360, '60'));
  assert.deepEqual(vertical, []);
  assert.deepEqual(horizontal, []);
  await render(page(250, '60'));
  assert.deepEqual(vertical, [249]);
  assert.deepEqual(horizontal, []);
  assert.ok(get('[aria-label="Fit"]') && !get('[aria-label="Clear highlight"]'));
  await tap('map.list');
  assert.equal(vertical.at(-1), 1482);
  assert.ok(state(id('list.60')).checked);
  await render(page(250, '0'));
  assert.ok(!state(id('list.60')).checked);
  assert.deepEqual(vertical, [249, 1482]);
});
