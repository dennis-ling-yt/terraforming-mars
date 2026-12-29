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
  return {text: text + (card ?? ''), timestamp: 1000, private: false, history: {turn: 'one', actor: 'red', action, cost, role: card ? 'action' : undefined},
    parts: card ? [{text}, {card, text: card}] : undefined};
}
const placed = {...entry('second', 'Sol placed city tile at 36'), history: {...entry('second', '').history, role: 'result' as const, tile}};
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
    history: route => h(Activity, {...route, id: 'one', token: 'local', foreground: true, view,
      expired, spaces: view.game.spaces, names: {red: 'Sol'}}),
  });
}

const state = (node: Element) => Reflect.get(native(node), 'accessibilityState');
const label = (node: Element) => node.getAttribute('aria-label')!;

for (const [width, height, fontScale] of [[375, 667, 1], [440, 956, 1], [375, 667, 1.8], [440, 956, 1.8]]) {
  test(`History action and result links open the recorded city and return to the same action at ${width} × ${fontScale}`, async t => {
    Object.assign(screen, {width, height, fontScale});
    const view = game();
    log(t);
    const {get, id, tap, text} = await draw(t, play(view));
    await tap('tab.3');
    const list = id('history.entries');
    assert.match(text(list), /Sol.*Played Research Outpost.*E8\+2.*Sol.*Played Earth Catapult.*\+4/s);
    assert.ok(list.querySelector('[aria-label="+2 plants"]') && list.querySelector('[aria-label="+4 megacredits"]'));
    list.scrollTop = 100;
    const action = get('[aria-label="Show city on Mars"]').closest<HTMLElement>('[data-id="history.entry"]')!;
    assert.match(text(action), /Sol.*Played Research Outpost.*E8/);
    if (fontScale > 1) {
      assert.equal(native(action).style.flexDirection, 'row');
      assert.ok(native(action).style.paddingTop >= layout.small);
      assert.equal(native(action).style.gap, 12 * (screen.width / 440));
    }
    assert.doesNotMatch(text(action), /plants|Earth Catapult/);
    for (const [name, paid, printed] of [['Earth Catapult', 23, 23], ['Research Outpost', 16, 18]] as const) {
      const link = get(`[aria-label="${name}, ${paid} megacredits"]`);
      assert.equal(native(link.querySelector('span span')!).style.color, c.revision);
      assert.ok(native(link).style.minHeight >= layout.tap);
      assert.equal(native(link).style.paddingHorizontal ?? 0, 0);
      assert.ok(native(link).style.minWidth >= layout.tap);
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
    assert.equal(native(id('map.36').firstElementChild!.firstElementChild!).style.tintColor, c.minimum);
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
    assert.equal(get('[aria-label="Show city on Mars"]').closest('[data-id="history.entry"]'), action);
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
    assert.match(text(id('game.stats')), /G(en )?11.*8°.*14%.*6\/9/);
    assert.equal(text(id('seat.blue')), '1You22 TR');
    assert.equal(text(id('game.ownScore')), '24 VP');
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

  test(`Turn offers top and bottom oceans directly on the board at ${width} × ${fontScale}`, async t => {
    Object.assign(screen, {width, height, fontScale});
    const view = game();
    view.waitingFor = {type: 'space', title: 'Select space for ocean tile', buttonLabel: 'Place ocean', spaces: ['1', '60']};
    const {id, tap, text, render} = await draw(t, play(view));
    await act(() => measure(id('map.board'), width - 2 * layout.gutter, 390));
    assert.ok(state(id('map.0')).disabled && state(id('turn.submit')).disabled);
    assert.ok(!id('map.show') && !id('map.list'));
    const scroll = id('turn.scroll');
    const heading = scroll.querySelector('[data-role="header"]')!;
    assert.equal(native(heading).accessibilityHint, undefined);
    assert.ok(!scroll.parentElement!.parentElement!.previousElementSibling, 'no empty pinned row');
    await tap('map.1');
    assert.ok(state(id('map.1')).selected);
    await act(() => measure(scroll, width, 210));
    await tap('map.60');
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
  assert.equal(text(id('game.phase')), 'Gen 3');
  assert.match(text(), /History.*Generation 2/);
  assert.deepEqual(reads, [1, 1, 2, 3, 2]);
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
  assert.match(text(id('history.entries')), /Placed city tile at 36/);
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

test('History keeps the highlighted tip clear of the tab bar when only the button fits', async t => {
  Object.assign(screen, {width: 375, height: 667, fontScale: 1});
  log(t, [placed]);
  const {id, get, tap} = await draw(t, play(game()));
  await tap('tab.3');
  await tap(get('[aria-label="Show city on Mars"]'));
  const scroll = id('mars.scroll');
  const offsets: number[] = [];
  Object.assign(scroll, {getInnerViewRef: () => scroll, scrollTo: ({y}: {y: number}) => offsets.push(y)});
  const cell = id('map.36');
  Object.assign(cell, {measureLayout: (_: Element, read: (...bounds: number[]) => void) => read(190, 222, 38, 33)});
  await act(() => measure(scroll, 375, 350));
  const half = native(cell.firstElementChild!.firstElementChild!).style.height / 2;
  assert.ok(offsets.at(-1)! + 350 - 94 >= 222 + 33 / 2 + half);
});

test('the zoomed board opens the linked tile and returns from its Standard project', async t => {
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
  assert.ok(!tool('List') && !tool('Back to map') && !get('[aria-label="List"]'));
  assert.ok(state(id('map.36')).selected);
  assert.ok(offsets.at(-1)! <= 500 && offsets.at(-1)! + 350 - 94 >= 549);
  assert.ok(horizontal.at(-1)! <= 392 && horizontal.at(-1)! + 343 >= 448);
  await tap('map.36');
  await tap(get('[aria-label="Placed by City, Standard project"]'));
  assert.match(label(id('reader.face').firstElementChild!), /City, Standard project, Printed price 25/);
  await tap(get('[aria-label="Done"]'));
  await tap(get('[aria-label="Close tile"]'));
  assert.ok(tool('Fit'));
  assert.ok(!state(id('map.36')).selected);
});

test('the space retains its accessible name and helper height when selected', async t => {
  Object.assign(screen, {width: 375, height: 667, fontScale: 1});
  const view = game();
  view.waitingFor = {type: 'space', title: 'Select space for ocean tile', buttonLabel: 'Place ocean', spaces: ['1', '60']};
  const {id, tap, get} = await draw(t, play(view));
  await act(() => measure(id('map.board'), 343, 400));
  const helper = () => native(id('turn.actions').firstElementChild!).style.lineHeight;
  const height = helper();
  const padding = Reflect.get(native(id('turn.scroll')), 'contentContainerStyle');
  assert.ok(Object.assign({}, ...padding).paddingBottom <= layout.gap);
  const cell = id('map.60');
  assert.equal(label(cell), '60 · Ocean reserve');
  assert.ok(!state(cell).selected);
  await tap(cell);
  assert.ok(state(cell).selected);
  assert.equal(label(cell), '60 · Ocean reserve');
  assert.ok(height && helper() === height);
  await tap('tab.1');
  assert.equal(label(get('[data-id="mars.scroll"] [data-id="map.36"]')), 'Seat 1, E8 · City · Sol');
});

test('every Tharsis space has a named button in Fit and Zoom without placement facts', async t => {
  const view = game();
  const board = steps(61).map<Space>(i => ({id: String(i + 3).padStart(2, '0'), spaceType: 'land', bonus: []}));
  board.push({id: 'c01', spaceType: 'colony', bonus: []}, {id: 'c02', spaceType: 'colony', bonus: []});
  view.game.spaces = board;
  const spaces = board.map(s => s.id);
  view.waitingFor = {type: 'space', title: 'Choose a space', buttonLabel: 'Place', spaces};
  const {id, get, tap, text} = await draw(t, play(view));
  await act(() => measure(id('map.board'), 343, 400));
  for (const scale of ['Zoom', 'Fit']) {
    const cells = Array.from(id('map.board').querySelectorAll('button[data-id^="map."]'));
    assert.equal(cells.length, board.length);
    assert.ok(!id('turn.scroll').querySelector('[data-id^="list."], [data-role="radio"]'));
    assert.deepEqual(cells.filter(cell => !state(cell).disabled).map(cell => cell.getAttribute('data-id')), spaces.map(key => 'map.' + key));
    for (const cell of cells) {
      assert.equal(cell.getAttribute('data-role'), 'button');
      assert.ok(label(cell));
    }
    await act(() => measure(id('turn.scroll'), 375, 190));
    for (const key of ['03', '63', 'c01', 'c02']) {
      await tap('map.' + key);
      assert.ok(state(id('map.' + key)).selected);
      assert.ok(text(id('turn.actions')).includes(label(id('map.' + key))));
    }
    await tap(get('[aria-label="' + scale + '"]'));
    assert.ok(state(id('map.c02')).selected);
  }
});

test('the first and last row highlights fit inside the board through rotation', async t => {
  const view = game();
  view.waitingFor = {type: 'space', title: 'Claim', buttonLabel: 'Claim', spaces: ['0', '60']};
  const {id, get, tap, render} = await draw(t, play(view));
  for (const [width, height, padding] of [[375, 667, 6], [440, 667, 6], [440, 956, 10], [667, 375, 8], [375, 667, 6]]) {
    Object.assign(screen, {width, height, fontScale: 1.8});
    await render(play(view));
    await act(() => measure(id('map.board'), Math.min(width, layout.maxWidth) - 32, 400));
    for (const zoom of [false, true]) {
      if (zoom) await tap(get('[aria-label="Zoom"]'));
      const row = native(id('map.board').lastElementChild!);
      const {paddingVertical} = Object.assign({}, ...Reflect.get(row, 'contentContainerStyle'));
      const size = zoom ? 56 : Math.min(56, Math.floor((width - 32) / 9));
      for (const key of ['map.0', 'map.60']) {
        await tap(key);
        const cell = id(key);
        assert.ok(state(cell).selected);
        assert.equal(native(cell).style.width, size);
        assert.equal(native(cell).style.height, Math.ceil(size * 0.866));
        const ink = native(cell.firstElementChild!.firstElementChild!).style.height;
        assert.ok(ink <= native(cell).style.height + paddingVertical * 2, key + ' at ' + width);
      }
      assert.equal(paddingVertical, zoom ? 10 : padding);
    }
    await tap(get('[aria-label="Fit"]'));
  }
});

test('a pick without placement facts stays visible through zoom and lost height', async t => {
  const view = game();
  view.waitingFor = {type: 'space', title: 'Claim', buttonLabel: 'Claim', spaces: ['37', '60']};
  const {id, get, tap} = await draw(t, play(view));
  const scroll = id('turn.scroll');
  const vertical = t.mock.fn();
  const horizontal = t.mock.fn();
  Object.assign(scroll, {getInnerViewRef: () => scroll, scrollTo: vertical});
  const panel = window.HTMLDivElement.prototype;
  Object.assign(panel, {getInnerViewRef() {return this;}, scrollTo: horizontal});
  t.after(() => {
    Reflect.deleteProperty(panel, 'getInnerViewRef');
    Reflect.deleteProperty(panel, 'scrollTo');
  });
  const bounds = function(this: HTMLElement, _parent: Element, done: (...values: number[]) => void) {
    if (this.dataset.id === 'map.37') done(448, 160, 56, 49);
    if (this.dataset.id === 'map.60') done(228, 300, 38, 33);
  };
  t.mock.method(window.HTMLElement.prototype as HTMLElement & {measureLayout: typeof bounds}, 'measureLayout', bounds);
  await act(() => {
    measure(id('map.board'), 343, 400);
    measure(scroll, 375, 350);
  });
  await tap('map.60');
  vertical.mock.resetCalls();
  await act(() => measure(scroll, 375, 334));
  assert.ok(vertical.mock.calls.some(({arguments: [{y}]}) => y <= 295 && y + 334 >= 338));
  await tap('map.37');
  horizontal.mock.resetCalls();
  await tap(get('[aria-label="Zoom"]'));
  assert.ok(horizontal.mock.calls.some(({arguments: [{x}]}) => x <= 448 && x + 343 >= 504));
  assert.ok(state(id('map.37')).selected);
});

test('resizing a second map pans to the selected edge without scrolling the focused map', async t => {
  const view = game();
  const claim = {type: 'space', title: 'Claim', buttonLabel: 'Claim', spaces: ['37', '60']};
  view.waitingFor = {type: 'and', title: 'Claim spaces', buttonLabel: 'Claim', options: [claim, {...claim}]};
  const {id, tap, text} = await draw(t, play(view));
  const scroll = id('turn.scroll');
  const vertical = t.mock.fn();
  Object.assign(scroll, {getInnerViewRef: () => scroll, scrollTo: vertical});
  const [first, second] = scroll.querySelectorAll<HTMLElement>('[data-id="map.board"]');
  await act(() => {
    for (const board of [first, second]) measure(board, 343, 400);
    measure(scroll, 375, 225);
  });
  await tap(second.querySelector<HTMLElement>('[aria-label="Zoom"]')!);
  const edge = second.querySelector<HTMLElement>('[data-id="map.37"]')!;
  const row = edge.parentElement!.parentElement!.parentElement!;
  const pan = t.mock.fn();
  Object.assign(row, {getInnerViewRef: () => row, scrollTo: pan});
  Object.assign(edge, {measureLayout: (_: Element, read: (...bounds: number[]) => void) => read(448, 600, 56, 49)});
  await tap(edge);
  assert.ok(vertical.mock.calls.some(({arguments: [{y}]}) => y <= 592 && y + 225 >= 657));
  await tap(first.querySelector<HTMLElement>('[data-id="map.60"]')!);
  assert.match(text(id('turn.actions')), /60 · Ocean reserve/);
  pan.mock.resetCalls();
  vertical.mock.resetCalls();
  await act(() => measure(second, 320, 400));
  assert.equal(vertical.mock.callCount(), 0);
  assert.ok(pan.mock.calls.some(({arguments: [{x}]}) => x <= 448 && x + 320 >= 504));
  assert.ok(state(edge).selected);
  assert.match(text(id('turn.actions')), /60 · Ocean reserve/);
});

for (const [width, height, fontScale, padding] of [[375, 667, 1, 4], [375, 667, 1.35, 4], [375, 667, 1.8, 0], [440, 956, 1.8, 4]]) {
  test(`compound space hint and selection leave room for the action at ${width} × ${fontScale}`, async t => {
    Object.assign(screen, {width, height, fontScale});
    const view = game();
    const claim = {type: 'space', title: 'Claim', buttonLabel: 'Claim', spaces: ['37', '60']};
    view.waitingFor = {type: 'and', title: 'Claim spaces', buttonLabel: 'Claim', options: [claim, {...claim}]};
    const {id, tap, text} = await draw(t, play(view));
    const boards = id('turn.scroll').querySelectorAll<HTMLElement>('[data-id="map.board"]');
    await act(() => boards.forEach(board => measure(board, width - 2 * layout.gutter, 400)));
    const actions = id('turn.actions');
    const top = () => Reflect.get(native(actions), 'contentContainerStyle').paddingTop;
    assert.equal(top(), 4);
    await tap(boards[0].querySelector<HTMLElement>('[data-id="map.60"]')!);
    assert.match(text(actions), /Choose an available space.*60 · Ocean reserve/);
    assert.ok(state(id('turn.submit')).disabled);
    assert.equal(top(), padding);
    await tap(boards[1].querySelector<HTMLElement>('[data-id="map.37"]')!);
    assert.equal(top(), 4);
    assert.ok(!state(id('turn.submit')).disabled);
    assert.equal(label(id('turn.submit')), 'Claim · Claim');
  });
}

test('refocusing a selected space in the first map reveals its clipped tip', async t => {
  Object.assign(screen, {width: 375, height: 667, fontScale: 1});
  const view = game();
  const claim = {type: 'space', title: 'Claim', buttonLabel: 'Claim', spaces: ['37', '60']};
  view.waitingFor = {type: 'and', title: 'Claim spaces', buttonLabel: 'Claim', options: [claim, {...claim}]};
  const {id, tap, text} = await draw(t, play(view));
  const scroll = id('turn.scroll');
  const calls: number[] = [];
  Object.assign(scroll, {getInnerViewRef: () => scroll, scrollTo: ({y}: {y: number}) => calls.push(y)});
  const [first, second] = scroll.querySelectorAll<HTMLElement>('[data-id="map.board"]');
  await act(() => {
    for (const board of [first, second]) measure(board, 343, 400);
    measure(scroll, 375, 225);
  });
  const tile = first.querySelector<HTMLElement>('[data-id="map.60"]')!;
  Object.assign(tile, {measureLayout: (_: Element, read: (...bounds: number[]) => void) => read(100, 300, 38, 33)});
  await tap(tile);
  const other = second.querySelector<HTMLElement>('[data-id="map.37"]')!;
  Object.assign(other, {measureLayout: (_: Element, read: (...bounds: number[]) => void) => read(100, 600, 38, 33)});
  await tap(other);
  assert.match(text(id('turn.actions')), /37/);
  calls.length = 0;
  await act(() => Reflect.get(native(scroll), 'onScroll')({nativeEvent: {contentOffset: {y: 298}}}));
  await tap(tile);
  assert.match(text(id('turn.actions')), /60 · Ocean reserve/);
  assert.equal(calls.length, 1);
  assert.ok(calls[0] <= 295 && calls[0] + 225 >= 338);
  await act(() => measure(second, 320, 400));
  assert.equal(calls.length, 1);
  assert.ok(state(other).selected);
});

test('a space choice without any recorded options cannot enable the whole map', async t => {
  const view = game();
  view.waitingFor = {type: 'space', title: 'Select space for ocean tile', buttonLabel: 'Place ocean'};
  const {id, tap, text} = await draw(t, play(view));
  await act(() => measure(id('map.board'), 343, 400));
  assert.ok(state(id('map.1')).disabled);
  await tap('map.1');
  assert.ok(!state(id('map.1')).selected && state(id('turn.submit')).disabled);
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
  assert.match(text(hand), /\+0/);
  const art = Array.from(hand.querySelectorAll('[data-art]')).filter(node => Reflect.get(native(node), 'onLoadStart'));
  const [image] = art;
  await act(() => Reflect.get(native(image), 'onLoadStart')());
  assert.doesNotMatch(text(hand), /\+0/);
  await act(() => art.forEach(node => Reflect.get(native(node), 'onLoadEnd')()));
  assert.match(text(hand), /\+0/);
  const lens = id('details.Media Archives');
  screen.fontScale = 1.8;
  await render(play(view));
  assert.equal(id('details.Media Archives'), lens);
  await act(() => hand.querySelectorAll('[data-id^="details."]').forEach(node =>
    measure(node.parentElement!.parentElement!.parentElement!, 343, 180)));
  assert.match(text(hand), /\+0/);
});

test('Awards shows a shared price only when the available funding choices agree', async t => {
  const view = game();
  view.game.awards.unshift({name: 'Landlord', scores: []});
  const fund = (title: string, cost: number) => ({type: 'option', title, buttonLabel: 'Fund',
    goal: {action: 'Fund' as const, cost, description: title}});
  const moves: unknown[] = [];
  function page(price: number) {
    const choices = [null!, fund('Landlord', 8), fund('Banker', price)];
    const options = [{type: 'or', title: 'Fund an award', buttonLabel: '', options: choices}];
    const waitingFor = {type: 'or', title: 'Take your next action', buttonLabel: '', options};
    return h(PlaySession, {...play(view).props, onSubmit: move => moves.push(move), view: {...view, waitingFor}});
  }
  const {id, tap, text, render} = await draw(t, page(8));
  await tap('tab.1');
  assert.match(text(id('mars.scroll')), /3 slots left · Fund 8\sM€/);
  await render(page(14));
  assert.doesNotMatch(text(id('mars.scroll')), /slots left · Fund/);
  await tap('goal.Landlord');
  await tap('goal.Banker');
  assert.match(text(id('goal.review.Landlord')), /8 M€/);
  assert.match(text(id('goal.review.Banker')), /14 M€/);
  await tap('goal.review.Banker');
  assert.equal(text(id('turn.submit')), 'Fund Banker · 14 M€');
  assert.deepEqual(moves, []);
  await act(async () => Reflect.get(native(id('turn.submit')), 'onPress')({nativeEvent: {timestamp: Date.now() + 500}}));
  assert.deepEqual(moves, [{type: 'or', index: 0, response: {type: 'or', index: 2, response: {type: 'option'}}}]);
});

for (const [action, name, cost] of [['Claim', 'Mayor', 8], ['Fund', 'Banker', 20]] as const) {
  test('Mars and Turn keep the original ' + action + ' choice after a missing first entry', async t => {
    const view = game();
    const goal = {type: 'option', title: name, buttonLabel: action, goal: {action, cost, description: name}};
    view.waitingFor = {type: 'or', title: 'Take your next action', buttonLabel: '', options: [
      {type: 'option', title: 'Pass for this generation', buttonLabel: ''},
      {type: 'or', title: action, buttonLabel: '', options: [null!, goal]},
    ]};
    const moves: unknown[] = [];
    const {id, get, tap, text} = await draw(t, h(PlaySession, {...play(view).props, onSubmit: move => moves.push(move)}));
    assert.ok(id('option.0') && !Reflect.get(native(id('option.1')), 'disabled'));
    await tap('tab.1');
    await tap('goal.' + name);
    assert.ok(text(id('goal.review.' + name)).includes(cost + ' M€'));
    await tap('goal.review.' + name);
    const label = action + ' ' + name + ' · ' + cost + ' M€';
    assert.equal(text(id('turn.submit')), label);
    await tap(get('[data-id="choice.change"][aria-label^="' + name + '"]'));
    assert.ok(!id('option.0') && id('option.1'));
    await tap('option.1');
    assert.equal(text(id('turn.submit')), label);
    assert.deepEqual(moves, []);
    await act(async () => Reflect.get(native(id('turn.submit')), 'onPress')({nativeEvent: {timestamp: Date.now() + 500}}));
    assert.deepEqual(moves, [{type: 'or', index: 1, response: {type: 'or', index: 1, response: {type: 'option'}}}]);
  });
}

test('a duplicate or invalid funding offer cannot set a section price from the other award', async t => {
  const view = game();
  view.game.awards.unshift({name: 'Landlord', scores: []});
  const fund = (title: string, cost: number) => ({type: 'option', title, buttonLabel: 'Fund',
    goal: {action: 'Fund' as const, cost, description: title}});
  const page = (duplicate: boolean) => {
    const entries = duplicate ? [fund('Landlord', 8), fund('Landlord', 8)] : [fund('Landlord', 1.5)];
    const options = [{type: 'or', title: 'Fund an award', buttonLabel: '', options: [...entries, fund('Banker', 14)]}];
    return play({...view, waitingFor: {type: 'or', title: 'Take your next action', buttonLabel: '', options}});
  };
  const {id, tap, render, text} = await draw(t, page(true));
  await tap('tab.1');
  await tap('goal.Banker');
  for (const duplicate of [true, false]) {
    await render(page(duplicate));
    assert.doesNotMatch(text(id('mars.scroll')), /slots left · Fund/);
    assert.match(text(id('goal.review.Banker')), /14 M€/);
  }
});

test('History stacks a printed card with space below the action at maximum text', async t => {
  Object.assign(screen, {width: 375, height: 667, fontScale: 2.4});
  log(t);
  const {get, tap} = await draw(t, play(game()));
  await tap('tab.3');
  const action = get('[aria-label="Show city on Mars"]').closest<HTMLElement>('[data-id="history.entry"]');
  assert.ok(action);
  assert.equal(native(action).style.flexDirection, 'column');
  assert.equal(native(action).style.gap, 12 * (screen.width / 440));
});
