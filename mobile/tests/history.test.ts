import {openBoard} from './openBoard.ts';
import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
import {test, type TestContext} from 'node:test';
import React, {act, createElement as h} from 'react';
import {draw, measure, native, screen} from './draw.ts';
import type {ActivityEntry, PlayerView, Space} from '../src/game.ts';
import {c, phoneScale, playerColors} from '../src/design.ts';
import {localDate} from '../src/localDate.ts';

const {default: PlaySession} = await import('../src/PlaySession.tsx');
const hooks = registerHooks({
  resolve(name, context, next) {
    if (name === 'expo-secure-store') return {url: 'data:text/javascript,', shortCircuit: true};
    return next(name, context);
  },
});
const {default: Activity} = await import('../src/Activity.tsx');
const {AccessibilityInfo} = await import('react-native');
hooks.deregister();

function city(id: string): Space {
  return {id, bonus: [], spaceType: id.startsWith('c') ? 'colony' : 'land', a9: id === '34' ? 'E8' : undefined,
    color: 'red', tileType: 2, placement: {event: 'first:' + id}};
}

function game() {
  const players = ['blue', 'red'].map((color, i) => ({
    name: i ? 'Luna' : 'Sol', color, tags: {}, tableau: [], megacredits: 25, terraformRating: 20, isActive: !!i,
    victoryPointsBreakdown: {total: 20 + i, terraformRating: 20, milestones: 0, awards: 0, greenery: 0, city: i, victoryPoints: 0},
  }));
  return {color: 'blue', thisPlayer: players[0], players, marker: 'first',
    cardsInHand: [], preludeCardsInHand: [], draftedCards: [], dealtProjectCards: [],
    game: {generation: 3, gameOptions: {boardName: 'Tharsis', showVP: 'yours'}, phase: 'action', passedPlayers: [],
      temperature: 6, oxygenLevel: 12, oceans: 7, spaces: ['34', 'c01', 'c02'].map(city), milestones: [], awards: []},
  } as unknown as PlayerView;
}

const tile = (id: string) => ({id, event: 'first:' + id});
const entry = (text: string, action = 'two'): ActivityEntry => ({
  text, timestamp: action === 'one' ? 1000 : 62000, private: false, history: {turn: 't', actor: 'red', action},
});
const place = {...entry('Luna placed city tile at 34'), history: {...entry('').history, role: 'result' as const, tile: tile('34')}};
function played(name: string, action = 'two'): ActivityEntry {
  const e = entry('Luna played ' + name, action);
  return {...e, parts: [{text: 'Luna played '}, {text: name, card: name}], history: {...e.history, role: 'action', cost: 16}};
}

// A gain that the saved totals do not hold keeps its own line.
function unrelated(name: string): ActivityEntry {
  const e = played(name);
  return {...e, history: {...e.history, effects: []}};
}
const pair: ActivityEntry[] = [
  place, played('Research Outpost'),
  {...entry('Luna gained 4 M€', 'one'), parts: [{text: 'Luna gained 4 '}, {icon: 'megacredits', text: 'M€'}]},
  played('Earth Catapult', 'one'),
];

const expired = () => assert.fail('Unexpected sign-out');
function play(view: PlayerView, scope = {}) {
  return h(PlaySession, {
    view, service: 'local', table: 'one', account: 'sol', title: 'A game', busy: false,
    onSubmit: () => assert.fail('History submitted a move'), save: () => assert.fail('History changed a draft'),
    onBack() {}, onRematch() {}, async onRefresh() {}, onPreview: () => assert.fail(), onPreviewFailure: () => assert.fail(),
    history: route => h(Activity, {...route, id: 'one', token: 'local', foreground: true, view,
      revision: view.marker, expired, spaces: view.game.spaces, names: {red: 'Luna', blue: 'Sol'}}),
    ...scope,
  });
}

function log(t: TestContext, entries = pair) {
  const reads: number[] = [];
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    assert.equal(new URL(url).pathname, '/activity');
    reads.push(JSON.parse(String(init.body)).generation);
    return Response.json(entries);
  });
  return reads;
}
const state = (node: Element) => (native(node) as {accessibilityState?: {selected?: boolean}}).accessibilityState;
const label = (node: Element) => node.getAttribute('aria-label');
const time = new Intl.DateTimeFormat(undefined, {hour: 'numeric', minute: '2-digit'});

test('History shows the pass and one line for the action with all its gains', async t => {
  const start = new Date(2026, 11, 26, 20, 39).getTime();
  const later = start + 120000;
  log(t, [
    {...entry('Luna passed'), timestamp: later},
    {...entry('Luna gained 2 steel'), timestamp: later},
    {...entry('Luna gained 1 TR from Research Outpost'), timestamp: later, history: {...entry('').history, role: 'result'}},
    {...place, timestamp: later},
    {...played('Research Outpost'), timestamp: start},
    {...entry('Luna gained 4 M€'), timestamp: later},
  ]);
  const {tap, id, text} = await draw(t, play(game()));
  await tap('tab.3');
  const list = id('history.entries');
  const rows = Array.from(list.querySelectorAll<HTMLElement>('[data-id="history.entry"]'), text);
  assert.equal(rows.length, 2);
  assert.equal(rows[0], 'Luna' + time.format(later) + 'Passed');
  assert.ok(rows[1].startsWith('Luna' + time.format(start) + 'Played Research Outpost-16+4+1+2E8'));
  assert.match(text(list), /Newest actions first/);
  assert.ok(!id('history.expand'));
});

test('a delayed result keeps the action under its own day', async t => {
  const start = new Date(2026, 11, 26, 23, 58).getTime();
  const midnight = start + 240000;
  const result = (timestamp: number): ActivityEntry => ({
    ...entry('Luna gained 1 steel because of Mine'), timestamp, history: {...entry('').history, role: 'result'},
  });
  log(t, [result(midnight + 60000), result(midnight), result(start), {...played('Mine'), timestamp: start}]);
  const {tap, id, text} = await draw(t, play(game()));
  await tap('tab.3');
  const list = id('history.entries');
  assert.deepEqual(Array.from(list.querySelectorAll<HTMLElement>('[data-id="history.controls"] ~ * [data-role="header"]'), text), [localDate(start)]);
  const row = text(id('history.entry'));
  assert.ok(row.startsWith('Luna' + time.format(start)));
  assert.match(row, /Played Mine-16\+3/);
});

test('a delayed project tile keeps its lower tap area above the next entry', async t => {
  const project = entry('Luna used City standard project');
  project.timestamp = 2000;
  project.parts = [{text: 'Luna used '}, {text: 'City', card: 'City'}, {text: ' standard project'}];
  project.history = {...project.history, role: 'action', cost: 25};
  log(t, [place, project, entry('Luna used Greenery standard project', 'one')]);
  const {tap, id, text} = await draw(t, play(game()));
  await tap('tab.3');
  const row = id('history.entry');
  assert.match(text(row), /Built City-25E8/);
  assert.ok(native(row).style.paddingBottom >= 9);
});

test('a reader on a separate gain survives prepends but closes when only the linked event metadata changes', async t => {
  const view = game();
  const gain: ActivityEntry = {
    ...entry('Luna gained 1 steel because of Mine'), history: entry('').history,
    parts: [{text: 'Luna gained 1 steel because of '}, {text: 'Mine', card: 'Mine'}],
  };
  const rows = [gain, unrelated('Mine')];
  log(t, rows);
  const {tap, get, render} = await draw(t, play(view));
  await tap('tab.3');
  await tap(get('[aria-label="Mine"]'));
  const reader = get('aside');
  assert.ok(reader);
  rows.unshift({...gain});
  await render(play({...view, marker: 'append'}));
  assert.equal(get('aside'), reader);
  rows[1] = {...gain, history: {...gain.history, action: 'other'}};
  await render(play({...view, marker: 'change'}));
  assert.ok(!get('aside'));
});

test('a new effect or action in the same turn does not dismiss the reader of the previous card', async t => {
  const view = game();
  const entries = pair.slice(2);
  entries[0] = {...entries[0], history: {...entries[0].history, role: 'result'}};
  log(t, entries);
  const {get, tap, render, id, text} = await draw(t, play(view));
  await tap('tab.3');
  assert.match(text(), /Newest actions first.*Luna.*Played Earth Catapult.*\+4/);
  const link = () => get('[aria-label="Earth Catapult, 16 megacredits"]');
  const trigger = link();
  await tap(trigger);
  const reader = get('aside');
  assert.ok(reader);
  const plant = entry('Luna gained 1 plant', 'one');
  entries.unshift({...plant, history: {...plant.history, role: 'result'}});
  await render(play({...view, marker: 'more-effects'}));
  assert.match(text(id('history.entries')), /Luna.*Played Earth Catapult.*\+4\+1/);
  assert.ok(link() === trigger && get('aside') === reader, 'a newer effect must keep the original reader');
  entries.unshift(...pair.slice(0, 2));
  await render(play({...view, marker: 'second-action'}));
  assert.match(text(id('history.entries')), /Research Outpost.*Earth Catapult.*\+4\+1/);
  assert.ok(link() === trigger && get('aside') === reader, 'a second action must keep the original reader');
});

test('History is the fifth game tab from Waiting and Recap. Results opens All in Players', async t => {
  const view = game();
  const reads = log(t);
  const {main, tap, text, get, id, render} = await draw(t, play(view));
  assert.deepEqual(Array.from(main.querySelectorAll('[data-id^="tab."]'), label), ['Turn', 'Mars', 'Cards', 'Players', 'History']);
  assert.ok(id('game.globals') && !id('game.activity'));
  await tap('tab.3');
  assert.ok(state(id('tab.3'))?.selected);
  assert.ok(!get('aside') && !get('[aria-label="Close activity"]'));
  assert.match(text(), /History.*Generation 3.*Research Outpost/);
  assert.doesNotMatch(text(), /Recent activity|Standard projects/);
  assert.deepEqual(reads, [3]);
  await tap('tab.0');
  view.waitingFor = {type: 'option', title: 'Choose', buttonLabel: 'Pass'};
  view.recap = {sinceMove: true, entries: [{text: 'A short recap', private: false, timestamp: 1}]};
  await render(play(view));
  await tap('recap.toggle');
  assert.match(text(), /A short recap/);
  await tap('recap.all');
  assert.ok(state(id('tab.3'))?.selected);
  assert.doesNotMatch(text(), /A short recap/);
  await tap('tab.0');
  view.waitingFor = undefined;
  view.game.phase = 'end';
  await render(play(view));
  await tap(get('[aria-label="View players"]'));
  assert.ok(state(id('tab.4'))?.selected && state(id('players.all'))?.selected);
  assert.ok(id('comparison.row.red') && !state(id('tab.2'))?.selected);
  await tap('tab.3');
  assert.ok(state(id('tab.3'))?.selected);
  await render(play(view, {busy: true}));
  await tap('tab.0');
  await tap('tab.3');
  assert.ok(state(id('tab.0'))?.selected);
});

for (const width of [375, 440]) {
  test('History shows the clock above the action with a single space before links at ' + width, async t => {
    screen.width = width;
    log(t, [played('Mine'), entry('Luna passed'), played('Asteroid')]);
    const {tap, id} = await draw(t, play(game()));
    await tap('tab.3');
    const list = id('history.entries');
    const rows = [...list.querySelectorAll('[data-id="history.entry"]')];
    assert.equal(rows.length, 3);
    assert.equal(Reflect.get(native(list), 'contentContainerStyle').gap ?? 0, 0);
    for (const row of rows) {
      assert.ok(native(row).style.paddingBottom >= 6);
      const body = row.querySelector('[data-id="history.body"]')!;
      const line = body.lastElementChild!;
      assert.equal(body.firstElementChild!.textContent, 'Luna' + time.format(62000));
      assert.ok(native(body).style.gap < native(row).style.paddingBottom);
      const link = line.querySelector('[data-role="link"]');
      if (!link) continue;
      assert.match(link.textContent!, /^Played (Mine|Asteroid)-16$/);
      const style = native(link).style;
      const stack = link.firstElementChild!;
      assert.deepEqual(Array.from(stack.children, child => child.textContent!.replace(/^Played .*/, 'name')), ['name', '-16']);
      assert.equal(native(stack).style.gap, native(link.parentElement!).style.gap);
      assert.equal(style.paddingHorizontal ?? 0, 0);
      assert.equal(style.paddingVertical ?? 0, 0);
      assert.equal(style.minHeight, 44);
      assert.ok(style.minWidth >= 44);
      assert.equal(Reflect.get(native(link), 'hitSlop'), undefined);
    }
    assert.equal(list.querySelectorAll('[data-role="link"]').length, 2);
  });

  test('card and inline placement links stay distinct at ' + width, async t => {
    screen.width = width;
    const view = game();
    log(t);
    const {get, id, text, tap, render} = await draw(t, play(view));
    await tap('tab.3');
    const list = id('history.entries');
    assert.match(text(list), /Luna.*Played Research Outpost.*E8.*Luna.*Played Earth Catapult.*\+4/);
    assert.doesNotMatch(text(list), /34|Show .* on Mars|Action 1/);
    assert.ok(list.querySelector('[data-art="megacredits"]'));
    const link = () => get('[aria-label="Research Outpost, 16 megacredits"]');
    const cityLink = () => get('[aria-label="Show city on Mars"]');
    assert.ok(cityLink().querySelector('[data-art="city"]'));
    assert.ok(native(cityLink()).style.minHeight >= 44 && native(link()).style.minHeight >= 44);
    await tap(link());
    assert.match(text(get('aside')), /research outpost/i);
    assert.doesNotMatch(text(get('aside')), /Play price|Current comparison/);
    await tap(get('[aria-label="Close details"]'));
    assert.doesNotMatch(text(list), /Action 1/);
    await tap(cityLink());
    assert.ok(state(id('tab.1'))?.selected);
    await tap('tab.3');
    assert.equal(id('history.entries'), list);
    assert.equal(list.querySelectorAll('[data-id="history.entry"]').length, 2);
    assert.match(text(list), /Luna.*Played Research Outpost.*E8.*Luna.*Played Earth Catapult.*\+4/);
    assert.doesNotMatch(text(list), /34|Show .* on Mars/);
    assert.ok(text(list).includes(time.format(1000)) && text(list).includes(time.format(62000)));
    await tap(cityLink());
    await tap('tab.3');
    assert.match(text(list), /Research Outpost.*E8/);
    const replaced = structuredClone(view);
    replaced.game.spaces[0].placement = {event: 'other'};
    await render(play(replaced));
    assert.ok(!cityLink());
    assert.match(text(list), /placed city tile at E8/i);
  });
}

test('an open card, the scrolled group and its generation survive a refresh and renewed decision until rollback', async t => {
  const view = game();
  const entries = [...pair];
  const reads = log(t, entries);
  const {get, tap, render, id, text} = await draw(t, play(view));
  await tap('tab.3');
  const list = id('history.entries');
  await act(() => measure(list, 375, 360));
  assert.equal(Reflect.get(native(list), 'maintainVisibleContentPosition').minIndexForVisible, 0);
  const group = id('history.entry');
  const link = get('[aria-label="Research Outpost, 16 megacredits"]');
  await tap(link);
  const reader = get('aside');
  assert.ok(reader);
  entries.unshift({text: 'New event', timestamp: 70000, private: false});
  await render(play({...view, marker: 'next'}));
  assert.ok(get('[aria-label="Research Outpost, 16 megacredits"]') === link, 'refresh must keep the original card link');
  assert.equal(link.closest('[data-id="history.entry"]'), group);
  assert.match(text(group), /Research Outpost.*E8/);
  assert.match(text(list), /New event/);
  assert.equal(get('aside'), reader);
  const next = {...view, marker: 'renewed', requestId: 'changed', game: {...view.game, generation: 4},
    waitingFor: {type: 'option', title: 'New decision', buttonLabel: 'Pass'}};
  await render(play(next));
  assert.equal(get('aside'), reader);
  assert.equal(id('history.entries'), list);
  assert.ok(state(id('tab.3'))?.selected);
  assert.equal(label(id('tab.0')), 'Your turn');
  assert.ok(!reads.includes(4));
  await tap(get('[aria-label="Close details"]'));
  assert.match(text(), /Generation 3.*Research Outpost.*E8/);
  await tap('tab.2');
  await tap('tab.3');
  assert.equal(id('history.entries'), list);
  assert.match(text(), /Generation 4/);
  assert.ok(reads.includes(4));
  await render(play({...next, game: {...next.game, generation: 2}}));
  assert.match(text(), /Generation 2/);
  assert.ok(!group.isConnected);
  await render(play(next));
  assert.match(text(), /Generation 2/);
  await tap(get('[aria-label="Next generation"]'));
  assert.match(text(), /Generation 3/);
  for (const scope of [{account: 'another'}, {table: 'two'}, {service: 'other'}]) {
    await render(play(view, scope));
    assert.equal(id('history.entries'), null);
    assert.ok(state(id('tab.0'))?.selected);
    await tap('tab.3');
  }
});

test('single placements and both orbital cities highlight and announce only the recorded hex', async t => {
  const view = game();
  const orbit = ['Ganymede Colony', 'Phobos Space Haven'].map((name, i) => ({
    ...played(name), history: {tile: tile('c0' + (i + 1))},
  }));
  log(t, [place, ...orbit]);
  const announced: string[] = [];
  Object.assign(AccessibilityInfo, {announceForAccessibility: (message: string) => announced.push(message)});
  t.after(() => {Reflect.deleteProperty(AccessibilityInfo, 'announceForAccessibility');});
  const {get, id, text, tap, render, main} = await draw(t, play(view));
  await tap('tab.3');
  assert.doesNotMatch(text(), /Action|Show c0|34/);
  assert.ok(get('[aria-label="Ganymede Colony"]') && get('[aria-label="Phobos Space Haven"]'));
  const offsets: number[] = [];
  await tap('tab.1');
  const map = id('mars.scroll');
  Object.assign(map, {getInnerViewRef: () => map, scrollTo: ({y}: {y: number}) => offsets.push(y)});
  await act(() => {
    measure(map, 343, 330);
    measure(id('map.board'), 343, 400);
  });
  view.game.spaces.forEach(({id: key}, i) => {
    Object.assign(id('map.' + key), {measureLayout: (parent: Element, done: (x: number, y: number, w: number, h: number) => void) => {
      assert.equal(parent, map);
      done(0, i ? 615 : 395, 40, 35);
    }});
  });
  await tap('tab.3');
  for (const [i, name] of ['E8', 'Ganymede', 'Phobos'].entries()) {
    const space = view.game.spaces[i];
    await tap(main.querySelectorAll<HTMLElement>('[aria-label="Show city on Mars"]')[i]);
    assert.ok(state(id('tab.1'))?.selected);
    await act(() => measure(id('map.board'), 343, 400));
    assert.ok(state(id('map.' + space.id))?.selected);
    const y = i ? 615 : 395;
    assert.ok(offsets.at(-1)! <= y && offsets.at(-1)! + 330 - 95 >= y + 35);
    assert.equal(announced.at(-1), name + ' · City · Luna');
    assert.equal(announced.length, i + 1);
    await tap('map.' + space.id);
    assert.match(text(get('aside')), /City/);
    const changed = structuredClone(view);
    changed.game.spaces[i].placement = {event: 'replacement'};
    await render(play(changed));
    assert.ok(!get('aside') && !state(id('map.' + space.id))?.selected);
    assert.doesNotMatch(text(), /Clear highlight/);
    await render(play(view));
    assert.ok(!state(id('map.' + space.id))?.selected);
    await tap('tab.3');
  }
});

test('private and stale placements stay plain, known visible cards link in order and mixed payments keep their units', async t => {
  const view = game();
  const hidden = {...place, private: true};
  const stale = {...place, history: {tile: {...tile('34'), event: 'old'}}};
  const mixed = played('Mine');
  mixed.history = {paid: {steel: 2, megacredits: 1}};
  const cards = {text: 'Luna drew Fish, Birds, Unknown', timestamp: 10, private: true, parts: [
    {text: 'Luna drew '}, {text: 'Fish', card: 'Fish'}, {text: ', '}, {text: 'Birds', card: 'Birds'},
    {text: ', '}, {text: 'Unknown', card: 'Unknown'},
  ]};
  log(t, [hidden, stale, {...place, history: undefined}, mixed, cards,
    {...place, history: {tile: {id: 'c02', event: 'first:c01'}}}]);
  const {id, text, tap, get} = await draw(t, play(view));
  await tap('tab.3');
  const list = id('history.entries');
  assert.match(text(list), /Only you.*placed city tile at 34.*Paid 2 steel · 1 M€.*Only you.*Unknown/);
  assert.deepEqual(Array.from(list.querySelectorAll('[data-role="link"]'), label), ['Mine', 'Fish', 'Birds']);
  assert.ok(!get('[aria-label="Show city on Mars"]') && !list.querySelector('[data-art="city"]'));
});

test('only a current public placement replaces its location, and other tile types keep their names', async t => {
  const view = game();
  view.game.spaces[0].tileType = 0;
  log(t, [{...place, text: 'Luna placed greenery tile at 34'}]);
  const {tap, id, get, text} = await draw(t, play(view));
  await tap('tab.3');
  assert.match(text(id('history.entries')), /Luna.*PlacedE8/);
  assert.ok(get('[aria-label="Show greenery on Mars"] [data-art="greenery"]'));
  assert.doesNotMatch(text(id('history.entries')), /34|city/);
  await tap(get('[aria-label="Show greenery on Mars"]'));
  assert.ok(state(id('tab.1'))?.selected);
  await tap(get('[aria-label="Clear highlight"]'));
  assert.doesNotMatch(text(), /Clear highlight/);
});

test('a changed turn at the same position cannot inherit another action’s reader', async t => {
  const view = game();
  const rows = [...pair];
  log(t, rows);
  const {tap, render, get} = await draw(t, play(view));
  await tap('tab.3');
  await tap(get('[aria-label="Research Outpost, 16 megacredits"]'));
  assert.ok(get('aside'));
  rows.splice(0, rows.length, ...pair.map(row => ({...row, history: {...row.history, turn: 'later'}})));
  await render(play({...view, marker: 'new'}));
  assert.ok(!get('aside'));
});

test('a visible link cannot point to an unknown, ambiguous or mismatched record', async t => {
  const view = game();
  view.game.spaces.push({...city('34'), placement: {event: 'other'}});
  view.game.spaces[1].tileType = 999;
  const unknown = {...place, history: {tile: tile('c01')}};
  const incorrect = played('Birds');
  incorrect.parts![1].card = 'Fish';
  log(t, [place, unknown, incorrect]);
  const {tap, id, text} = await draw(t, play(view));
  await tap('tab.3');
  assert.equal(id('history.entries').querySelectorAll('[data-role="link"]').length, 0);
  assert.match(text(), /Placed city tile at E8.*Birds/);
  assert.doesNotMatch(text(), /Fish|special tile/i);
});

test('returning to History never reopens a reader from a hidden tab or a different seat', async t => {
  const view = game();
  const entries = [...pair];
  log(t, entries);
  const {get, tap, render, id} = await draw(t, play(view));
  await tap('tab.3');
  await tap(get('[aria-label="Research Outpost, 16 megacredits"]'));
  await tap('tab.1');
  assert.ok(!get('aside'));
  await tap('tab.3');
  assert.ok(!get('aside'));
  await tap(get('[aria-label="Research Outpost, 16 megacredits"]'));
  entries.splice(0, entries.length, {text: 'Only the draw is visible', timestamp: 1, private: false});
  await render(play({...view, marker: 'changed'}));
  assert.ok(!get('aside'));
  await render(play({...view, color: 'red', thisPlayer: view.players[1]}));
  assert.ok(state(id('tab.0'))?.selected && !id('history.entries'));
});

test('History preserves the placement announcement across a new decision and clears the outline when dismissed', async t => {
  const view = game();
  log(t, [place]);
  const messages: string[] = [];
  Object.assign(AccessibilityInfo, {announceForAccessibility: (message: string) => messages.push(message)});
  t.after(() => {Reflect.deleteProperty(AccessibilityInfo, 'announceForAccessibility');});
  const {tap, get, id, text, render} = await draw(t, play(view));
  await tap('tab.3');
  await tap(get('[aria-label="Show city on Mars"]'));
  const next = {...view, requestId: 'next', waitingFor: {type: 'option', title: 'Pass', buttonLabel: 'Pass'}};
  await render(play(next));
  assert.deepEqual(messages, ['E8 · City · Luna', 'Your turn']);
  await act(() => measure(id('map.board'), 343, 400));
  await tap('map.34');
  await tap(get('[aria-label="Close tile"]'));
  assert.doesNotMatch(text(), /Clear highlight/);
  assert.ok(!state(id('map.34'))?.selected);
});

test('single public History entries center the time against the full card link', async t => {
  log(t, [played('Helion')]);
  const {tap, get} = await draw(t, play(game()));
  await tap('tab.3');
  const row = get('[aria-label^="Helion"]').closest('[data-id="history.entry"]')!;
  assert.equal(native(row).style.alignItems, 'center');
});

function position(list: HTMLElement, heading: HTMLElement, height = 52) {
  const offsets: number[] = [];
  const scroll = (value: number) => Reflect.get(native(list), 'onScroll')({nativeEvent: {contentOffset: {y: value}}});
  Object.assign(list, {scrollTo({y}: {y: number}) { offsets.push(y); scroll(y); }});
  const layout = {y: 0, width: 343, height};
  const ready = async () => {
    await act(() => {
      measure(list, 375, 460);
      native(heading).onLayout({nativeEvent: {layout}});
    });
    const content = Reflect.get(native(list), 'contentContainerStyle');
    assert.ok(content.minHeight >= 460);
    assert.ok(content.paddingBottom >= 84);
    await act(() => Reflect.get(native(list), 'onContentSizeChange')(375, content.minHeight));
  };
  return {offsets, ready, scroll: (value: number) => act(() => scroll(value)),
    anchor: () => Reflect.get(native(list), 'maintainVisibleContentPosition').minIndexForVisible};
}

test('Saved tab 3 opens History alone and retains its scroll through switches and placement until a hidden rollover', async t => {
  const view = game();
  const reads = log(t);
  const {tap, id, text, get, render} = await draw(t, play(view));
  assert.equal(label(id('tab.3')), 'History');
  assert.equal(text(id('tab.3')), 'History');
  assert.ok(id('tab.3').querySelector('[data-icon="time-outline"]'));
  await tap('tab.3');
  const list = id('history.entries');
  assert.ok(!id('comparison.table') && !list.querySelector('[data-id="comparison"]'));
  const heading = id('history.controls');
  assert.ok(list.contains(heading));
  assert.match(text(list), /^History.*Generation 3/);
  assert.deepEqual(Reflect.get(native(list), 'stickyHeaderIndices'), [1]);
  const top = native(id('history.top'));
  assert.equal(top.style.position, 'absolute');
  assert.equal(top.style.top, 0);
  assert.equal(top.style.bottom, 0);
  const {ready, scroll, offsets, anchor} = position(list, heading);
  await ready();
  assert.deepEqual(offsets, []);
  assert.ok(!anchor());
  await render(play({...view, requestId: 'new', waitingFor: {type: 'option', title: 'Choose', buttonLabel: 'Pass'}}));
  assert.ok(state(id('tab.3'))?.selected && id('history.entries') === list);
  assert.equal(label(id('tab.3')), 'History');
  await scroll(0);
  await tap(get('[aria-label="Previous generation"]'));
  assert.ok(!id('comparison.table'));
  assert.equal(id('history.entries'), list);
  assert.deepEqual(offsets, []);
  await scroll(515);
  await tap(get('[aria-label="Show city on Mars"]'));
  assert.ok(state(id('tab.1'))?.selected);
  await tap('tab.3');
  assert.equal(id('history.entries'), list);
  assert.deepEqual(offsets, []);
  assert.deepEqual(reads, [3, 2, 2]);
  assert.match(text(list), /History.*Generation 2/);
  await tap('tab.1');
  await render(play({...view, requestId: 'renewed', game: {...view.game, generation: 4}}));
  assert.deepEqual(reads, [3, 2, 2]);
  await tap('tab.3');
  assert.equal(id('history.entries'), list);
  assert.deepEqual(offsets, [0]);
  assert.deepEqual(reads, [3, 2, 2, 4]);
  assert.match(text(list), /History.*Generation 4/);
  assert.ok(!get('[aria-label="Next generation"]'));
  await render(play(view, {table: 'other'}));
  assert.ok(!list.isConnected);
  await tap('tab.3');
  assert.ok(!get('[aria-label="Next generation"]'));
});

// Opens History from Recap in a choice, then ends the choice.
async function openDirectly({render, tap}: Pick<Awaited<ReturnType<typeof draw>>, 'render' | 'tap'>, view: PlayerView) {
  await render(play({...view, waitingFor: {type: 'option', title: 'Choose', buttonLabel: 'Pass'},
    recap: {sinceMove: true, entries: [{text: 'A short recap', private: false, timestamp: 1}]}}));
  await tap('recap.toggle');
  await tap('recap.all');
  await render(play(view));
}

test('Waiting and Recap target History once, before the first response, even for empty and failed logs', async t => {
  const focused: Element[] = [];
  t.mock.method(AccessibilityInfo, 'sendAccessibilityEvent', (node: Element) => focused.push(node));
  const view = game();
  const pending: Array<(response: Response) => void> = [];
  t.mock.method(globalThis, 'fetch', () => new Promise<Response>(resolve => pending.push(resolve)));
  const {tap, id, get, text, render} = await draw(t, play(view));
  await openDirectly({render, tap}, view);
  const list = id('history.entries');
  const {ready, offsets, scroll} = position(list, id('history.controls'));
  await ready();
  assert.deepEqual(offsets, [0]);
  assert.ok(focused.some(node => node?.textContent === 'History'));
  await scroll(145);
  await act(() => pending.shift()!(Response.json([])));
  assert.match(text(list), /No activity yet/);
  await act(() => Reflect.get(native(list), 'onContentSizeChange')(375, 790));
  assert.deepEqual(offsets, [0]);
  await tap('tab.0');
  view.waitingFor = {type: 'option', title: 'Choose', buttonLabel: 'Pass'};
  view.marker = 'recap';
  view.recap = {sinceMove: true, entries: [entry('A short recap')]};
  await render(play(view));
  await tap('recap.toggle');
  await tap('recap.all');
  assert.deepEqual(offsets, [0, 0]);
  await act(() => pending.shift()!(Response.json({}, {status: 503})));
  assert.match(text(list), /Couldn’t load history/);
  await tap(get('[aria-label="Retry"]'));
  await act(() => pending.shift()!(Response.json([entry('Short log')])));
  assert.match(text(list), /Short log/);
  assert.deepEqual(offsets, [0, 0]);
});

test('a long generation menu stays below visible controls and clear of the tabs at large type', async t => {
  Object.assign(screen, {width: 375, height: 667, fontScale: 1.8});
  const view = game();
  view.game.generation = 80;
  log(t);
  const {tap, id, get} = await draw(t, play(view));
  await tap('tab.3');
  const list = id('history.entries');
  const heading = id('history.controls');
  assert.ok(!id('comparison.table') && !list.querySelector('[data-id="comparison"]'));
  const first = id('history.entry');
  const {ready, offsets, scroll, anchor} = position(list, heading, 124);
  await ready();
  const row = (y: number) => {
    const layout = {width: 343, height: 130, y};
    return act(() => native(first).onLayout({nativeEvent: {layout}}));
  };
  await row(1190);
  await scroll(1400);
  assert.ok(anchor());
  const toggle = () => tap(get('[aria-label="Generation 80"]'));
  await toggle();
  const menu = id('history.menu');
  assert.ok(heading.contains(menu));
  assert.equal(Reflect.get(native(heading), 'accessibilityViewIsModal'), true);
  assert.ok(get('[aria-label="Show city on Mars"]').closest('[aria-hidden="true"]'));
  assert.ok(get('[aria-label="Research Outpost, 16 megacredits"]').closest('[aria-hidden="true"]'));
  assert.equal(native(menu).style.height, native(menu).style.maxHeight);
  await row(1432);
  assert.ok(anchor(), 'the expanded menu must not release the older row');
  assert.ok(menu.contains(get('[aria-label="Go to generation 1"]')));
  assert.ok(menu.contains(get('[aria-label="Go to generation 80"]')));
  assert.ok(native(menu).style.maxHeight >= 44 && native(menu).style.maxHeight <= 460 - 84 - 124);
  assert.equal(Reflect.get(native(list), 'scrollEnabled'), false);
  assert.equal(id('history.controls'), heading);
  assert.ok(!id('comparison.table'));
  await toggle();
  assert.equal(id('history.entry'), first);
  assert.deepEqual(offsets, []);
  await toggle();
  await tap(get('[aria-label="Go to generation 7"]'));
  assert.deepEqual(offsets, [0]);
  assert.ok(!id('history.menu') && !first.isConnected);
  assert.equal(id('history.entries'), list);
  assert.ok(get('[aria-label="Generation 7"]') && get('[aria-label="Next generation"]'));
});

test('only older events anchor on insertion, including after a direct link, retry and the final pinned read', async t => {
  const view = game();
  const reads: number[] = [];
  const pending: Array<(response: Response) => void> = [];
  t.mock.method(globalThis, 'fetch', (_url: string, init: RequestInit) => {
    reads.push(JSON.parse(String(init.body)).generation);
    return new Promise<Response>(resolve => pending.push(resolve));
  });
  const {tap, id, get, text, render} = await draw(t, play(view));
  await openDirectly({render, tap}, view);
  const list = id('history.entries');
  const {ready, offsets, scroll, anchor} = position(list, id('history.controls'));
  await ready();
  const reply = (response: Response) => act(() => pending.shift()!(response));
  await reply(Response.json(pair));
  const first = (y: number) => {
    const layout = {width: 343, height: 80, y};
    return act(() => native(id('history.entry')).onLayout({nativeEvent: {layout}}));
  };
  await first(410);
  assert.ok(!anchor());
  await scroll(200);
  await render(play({...view, marker: 'next'}));
  await reply(Response.json([entry('New'), ...pair]));
  assert.ok(!anchor());
  await scroll(0);
  const rollover = {...view, marker: 'changed', game: {...view.game, generation: 4}};
  await render(play(rollover));
  assert.deepEqual(reads, [3, 3, 3]);
  assert.ok(get('[aria-label="Next generation"]'));
  await reply(Response.json({}, {status: 500}));
  await first(535);
  await scroll(450);
  assert.ok(!anchor());
  await tap(get('[aria-label="Retry"]'));
  await first(410);
  await scroll(0);
  await reply(Response.json([entry('Final'), ...pair]));
  assert.match(text(list), /History.*Generation 3.*Final/);
  assert.ok(!anchor());
  await first(410);
  await scroll(437);
  assert.ok(!anchor());
  await scroll(439);
  assert.equal(anchor(), 3);
  await tap(get('[aria-label="Next generation"]'));
  await tap(get('[aria-label="Previous generation"]'));
  await reply(Response.json([entry('Stale')]));
  assert.doesNotMatch(text(list), /Stale/);
  await reply(Response.json([entry('Final'), ...pair]));
  await first(410);
  await scroll(439);
  assert.equal(anchor(), 3);
  const older = list.querySelectorAll('[data-id="history.entry"]')[1];
  await tap('tab.0');
  await tap('tab.3');
  await reply(Response.json([entry('Replacement'), entry('Final'), ...pair]));
  assert.ok(older.isConnected && anchor());
  await scroll(0);
  assert.equal(anchor(), 0);
  await tap('tab.0');
  await tap('tab.3');
  await reply(Response.json([entry('Another'), entry('Replacement'), entry('Final'), ...pair]));
  assert.equal(anchor(), 0);
  await scroll(439);
  assert.equal(anchor(), 3);
  assert.deepEqual(offsets, [0, 0]);
});

test('dragging before the first direct link settles cancels it, and a hidden rollover opens the new generation', async t => {
  const view = game();
  const entries = [...pair];
  const reads = log(t, entries);
  const {tap, id, get, render, text} = await draw(t, play(view));
  await openDirectly({render, tap}, view);
  const list = id('history.entries');
  const {ready, offsets, scroll, anchor} = position(list, id('history.controls'));
  await act(() => Reflect.get(native(list), 'onScrollBeginDrag')());
  await scroll(90);
  await ready();
  assert.deepEqual(offsets, []);
  await tap('tab.0');
  await render(play({...view, game: {...view.game, generation: 4}}));
  assert.deepEqual(reads, [3]);
  entries.unshift(entry('Last move'));
  await openDirectly({render, tap}, {...view, game: {...view.game, generation: 4}});
  assert.deepEqual(reads, [3, 4]);
  assert.deepEqual(offsets, [0, 0]);
  assert.match(text(list), /History.*Generation 4.*Last move/);
  assert.ok(!get('[aria-label="Next generation"]') && !anchor());
  await scroll(140);
  await tap(get('[aria-label="Generation 4"]'));
  await tap(get('[aria-label="Go to generation 2"]'));
  assert.deepEqual(offsets, [0, 0, 0]);
});

test('a direct History link scrolls when native accessibility events are not available', async t => {
  log(t);
  const view = game();
  const {tap, id, get, render} = await draw(t, play(view));
  await openDirectly({render, tap}, view);
  const {ready, offsets} = position(id('history.entries'), id('history.controls'));
  const send = AccessibilityInfo.sendAccessibilityEvent;
  Reflect.deleteProperty(AccessibilityInfo, 'sendAccessibilityEvent');
  try {
    await ready();
    assert.deepEqual(offsets, [0]);
  } finally {
    AccessibilityInfo.sendAccessibilityEvent = send;
  }
});

test('the picker hides every underlying row through the dock and sizes its panel to the numbers', async t => {
  log(t);
  const {id, tap, get} = await draw(t, play(game()));
  await tap('tab.3');
  const row = id('history.entry');
  await tap(get('[aria-label="Generation 3"]'));
  assert.equal(native(row.firstElementChild!).style.opacity, 0);
  assert.equal(native(id('history.menu')).style.backgroundColor, undefined);
  await tap(get('[aria-label="Generation 3"]'));
  assert.equal(id('history.entry'), row);
  assert.notEqual(native(row.firstElementChild!).style.opacity, 0);
});

test('the History tab fits its spoken name on one line at large type', async t => {
  screen.fontScale = 2.4;
  const {id} = await draw(t, play(game()));
  const tab = id('tab.3');
  assert.equal(label(tab), 'History');
  const caption = native(tab.querySelector('span')!);
  assert.equal(Reflect.get(caption, 'numberOfLines'), 1);
  assert.equal(Reflect.get(caption, 'adjustsFontSizeToFit'), true);
});

for (const width of [375, 440]) {
  test('a pinned picker leaves older event positions unchanged when dismissed or reselected at ' + width, async t => {
    screen.width = width;
    const view = game();
    const reads = log(t, Array.from({length: 28}, (_, i) => entry('Event ' + i)));
    const {id, tap, get} = await draw(t, play(view));
    await tap('tab.3');
    const list = id('history.entries');
    const controls = id('history.controls');
    const {ready, offsets, scroll, anchor} = position(list, controls);
    await ready();
    await act(() => measure(list, width, width === 375 ? 542 : 789));
    const layout = {width, y: 400, height: 44};
    await act(() => native(id('history.entry')).onLayout({nativeEvent: {layout}}));
    await scroll(810);
    for (const close of ['Generation 3', 'Go to generation 3']) {
      await tap(get('[aria-label="Generation 3"]'));
      const height = native(id('history.menu')).style.height;
      assert.ok(height > 0);
      assert.equal(height + native(controls).style.marginBottom, 0);
      assert.ok(anchor());
      await tap(get('[aria-label="' + close + '"]'));
      assert.equal(id('history.menu'), null);
      assert.deepEqual(offsets, []);
      assert.deepEqual(reads, [3]);
    }
    await tap(get('[aria-label="Generation 3"]'));
    await tap(get('[aria-label="Go to generation 2"]'));
    assert.deepEqual(offsets, [0]);
    assert.deepEqual(reads, [3, 2]);
  });
}

test('only a generation change clears the sticky translation from the previous log', async t => {
  log(t);
  const focused: Element[] = [];
  t.mock.method(AccessibilityInfo, 'sendAccessibilityEvent', (node: Element) => focused.push(node));
  const {id, get, tap} = await draw(t, play(game()));
  await tap('tab.3');
  const list = id('history.entries');
  const controls = id('history.controls');
  const {ready, scroll, offsets} = position(list, controls);
  await ready();
  await scroll(745);
  await tap(get('[aria-label="Generation 3"]'));
  await tap(get('[aria-label="Go to generation 3"]'));
  assert.ok(id('history.controls') === controls);
  await tap(get('[aria-label="Generation 3"]'));
  await tap(get('[aria-label="Go to generation 2"]'));
  assert.ok(!controls.isConnected);
  assert.equal(focused.length, 0);
  const next = id('history.controls');
  for (const height of [52, 53]) {
    const layout = {y: 0, width: 343, height};
    await act(() => native(next).onLayout({nativeEvent: {layout}}));
  }
  assert.equal(focused.length, 1);
  assert.ok(focused[0] === get('[aria-label="Generation 2"]'));
  assert.deepEqual(offsets, [0]);
  await tap(get('[aria-label="Next generation"]'));
  assert.ok(id('history.entries') === list);
  assert.ok(get('[aria-label="Generation 3"]'));
});

test('History keeps card and placement links bare and returns focus only to visible actions', async t => {
  log(t);
  const focus = t.mock.method(AccessibilityInfo, 'sendAccessibilityEvent');
  const {id, get, tap} = await draw(t, play(game()));
  await tap('tab.3');
  t.mock.timers.enable({apis: ['setTimeout']});
  const card = get('[aria-label="Research Outpost, 16 megacredits"]');
  const city = get('[aria-label="Show city on Mars"]');
  for (const link of [card, city]) {
    assert.equal(link.dataset.role, 'link');
    assert.ok(native(link).style.minWidth >= 44 && native(link).style.minHeight >= 44);
    assert.equal(native(link).style.backgroundColor, undefined);
    assert.equal(native(link).style.borderWidth, undefined);
    assert.ok(Array.from(link.querySelectorAll('span')).some(text => Object.is(native(text).style.color, c.revision)));
  }
  await tap(card);
  await tap(get('[aria-label="Close details"]'));
  await act(() => t.mock.timers.tick(600));
  assert.equal(focus.mock.calls.at(-1)?.arguments[0], card);
  await tap(card);
  await tap(get('[aria-label="Close details"]'));
  focus.mock.resetCalls();
  await tap('tab.2');
  await act(() => t.mock.timers.tick(600));
  assert.ok(!focus.mock.calls.some(call => Object.is(call.arguments[0], card)));
  await tap(city);
  assert.ok(state(id('tab.2'))?.selected && !id('reader.face'));
});

test('History returns to a searched rival board or All without moving the hand into view', async t => {
  const view = game();
  view.cardsInHand = [{name: 'AI Central'}];
  view.players[1].tableau = [{name: 'Fish'}, {name: 'Mine'}];
  log(t);
  const {tap, id, text, render} = await draw(t, play(view));
  await tap('tab.2');
  assert.ok(id('details.AI Central'));
  await openBoard(tap, 'red');
  const rival = (name: string) => id('board.red').querySelector<HTMLElement>('[data-id="' + name + '"]')!;
  const scrolls = (name: string) => Reflect.get(native(id(name)), 'scrollsToTop');
  assert.ok(state(id('tab.4'))?.selected && !state(id('tab.2'))?.selected);
  assert.ok(scrolls('board.red') && !scrolls('cards.scroll'));
  await tap(rival('filters.search'));
  await act(() => Reflect.get(native(rival('filters.query')), 'onChangeText')('fish'));
  await act(() => Reflect.get(native(rival('filters.query')), 'onSubmitEditing')());
  await tap('tab.3');
  assert.ok(state(id('tab.3'))?.selected && !id('players.switcher'));
  assert.ok(scrolls('history.entries') && !scrolls('board.red') && !scrolls('cards.scroll'));
  await render(play({...view, requestId: 'renewed', players: view.players.toReversed()}));
  await tap('tab.4');
  await tap('comparison.row.red');
  assert.ok(state(id('players.switch.red'))?.selected);
  assert.ok(rival('filters.remove.query') && rival('details.Fish') && !rival('details.Mine'));
  assert.ok(scrolls('board.red') && !scrolls('history.entries'));
  assert.doesNotMatch(text(), /AI CENTRAL/i);
  await tap('players.all');
  await tap('tab.3');
  await tap('tab.4');
  assert.ok(state(id('players.all'))?.selected && id('comparison.row.red'));
  assert.ok(!scrolls('board.red') && !scrolls('history.entries'));
  await tap('tab.2');
  assert.ok(scrolls('cards.scroll') && id('details.AI Central'));
});

for (const fontScale of [1, 1.6]) {
  test('all game screens scale interface text from 440 at accessibility ' + fontScale, async t => {
    log(t);
    const {main, render, tap, id} = await draw(t, null);
    const sizes = new Map<string, number>();
    const differences: string[] = [];
    for (const width of [440, 375]) {
      Object.assign(screen, {width, height: width === 440 ? 956 : 667, fontScale});
      const view = game();
      view.thisPlayer.isActive = true;
      for (const color of ['green', 'yellow', 'black']) {
        view.players.push({...view.players[1], color, name: color === 'green' ? 'alexandramontgomery' : color});
      }
      view.cardsInHand = [{name: 'AI Central'}];
      view.players[1].tableau = [{name: 'Inventrix'}];
      const show = async (phase: string, waitingFor?: PlayerView['waitingFor']) => {
        await render(null);
        await render(play({...view, requestId: waitingFor ? 'request' : undefined,
          game: {...view.game, phase}, waitingFor} as PlayerView));
      };
      function check(page: string) {
        const counts = new Map<string, number>();
        let compared = 0;
        for (const node of main.querySelectorAll('span, b')) {
          if (node.closest('[hidden], [data-id^="reader."], [data-id="card.face"]')) continue;
          const {fontSize, lineHeight} = native(node).style;
          const owner = node.closest('[data-id]');
          const id = owner?.getAttribute('data-id');

          // Large text in the resource row gives way until all six fit, sooner on a narrow phone.
          if (fontScale > 1 && id?.startsWith('stock.')) continue;

          // A name above a score column is only as small as its column needs.
          if (page === 'Scores' && id?.startsWith('review.') && node === owner?.querySelector('span')) continue;
          const content = id?.startsWith('seat.') ? owner?.getAttribute('aria-label') :
            id?.startsWith('comparison.') && id.includes('.name') ? owner?.closest('[data-role="button"]')?.getAttribute('aria-label') : node.textContent;
          const label = page + '/' + id + '/' + content;
          const index = counts.get(label) ?? 0;
          counts.set(label, index + 1);
          for (const [field, value] of Object.entries({fontSize, lineHeight})) {
            if (typeof value !== 'number') continue;
            const key = label + '/' + index + '/' + field;
            if (width === 440) sizes.set(key, value);
            const reference = sizes.get(key);
            if (reference === undefined) {
              differences.push('Missing 440 match for ' + key);
              continue;
            }
            if (width === 375) sizes.delete(key);
            compared++;
            if (Math.abs(value - reference * width / 440) > 0.01) differences.push(key + ': ' + reference + ' to ' + value);
          }
        }
        assert.ok(compared > 0, page);
        if (width === 375) t.diagnostic(page + ' compared ' + compared + ' text measurements');
      }
      await show('action', {type: 'or', title: 'Take your next action', buttonLabel: 'Choose', options: [
        {type: 'option', title: 'End Turn', buttonLabel: 'End Turn'},
        {type: 'option', title: 'Pass for this generation', buttonLabel: 'Pass'},
      ]});
      assert.ok(id('option.0'));
      check('Turn');
      await show('action');
      assert.ok(id('waiting.scroll'));
      check('Waiting');
      for (const [tab, name] of [['1', 'Mars'], ['2', 'Cards'], ['4', 'Players'], ['3', 'History']]) {
        await tap('tab.' + tab);
        assert.ok(id(['', 'map.board', 'cards.hand', 'history.entries', 'players.switcher'][Number(tab)]), name);
        check(name);
        if (tab === '2') {
          await tap('filters.search');
          assert.ok(id('filters.query'));
          check('Search');
          await tap('filters.done');
        }
        if (tab === '4') {
          await tap('players.all');
          assert.ok(id('comparison.overview'));
          check('All');
        }
      }
      const cards = [{name: 'Mine'}, {name: 'Fish'}];
      await show('research', {type: 'card', title: 'Select cards to buy', cards, min: 0, max: 2, buttonLabel: 'Buy'});
      assert.ok(id('select.Mine'));
      check('Research');
      await show('drafting', {type: 'card', title: 'Select a card to keep and pass the rest to Luna',
        buttonLabel: 'Select', cards, min: 1, max: 1});
      assert.ok(id('select.Fish'));
      check('Draft');
      await show('drafting', {type: 'rankPack', title: 'Rank', cards, index: 0, total: 3, generation: 3, buttonLabel: 'Lock pack'});
      assert.ok(id('ranking.lock'));
      check('Ranking');
      await show('end');
      await tap('review.open');
      assert.ok(id('review.scores'));
      check('Scores');
    }
    for (const key of sizes.keys()) differences.push('Missing 375 match for ' + key);
    assert.deepEqual(differences, []);
  });
}

test('a money production entry shows the unit once in the production box', async t => {
  const {default: ActivityLine} = await import('../src/ActivityLine.tsx');
  const line = {...entry('Luna gained 2 M€ production'),
    parts: [{text: 'Luna gained 2 '}, {text: 'M€', icon: 'megacredits'}, {text: ' production'}]};
  const {main, text} = await draw(t, h(ActivityLine, {entry: line}));
  assert.equal(text(main).trim(), 'Luna gained 2');
  assert.equal(main.querySelectorAll('[data-art="megacredits"]').length, 1);
  assert.ok(main.querySelector('[data-art="production box"]'));
});

for (const [width, fontScale] of [[375, 1], [375, 1.35], [440, 1], [440, 1.35]]) {
  test('History separates complete actions more than wrapped lines and direct results at ' + width + ' × ' + fontScale, async t => {
    Object.assign(screen, {width, fontScale});
    const effect = {...entry('Luna gained 3 plants'), history: {...entry('').history, role: 'result' as const}};
    const free = played('Beam From A Thorium Asteroid');
    free.history!.cost = 0;
    log(t, [effect, free, entry('Luna passed', 'one')]);
    const {tap, id, text} = await draw(t, play(game()));
    await tap('tab.3');
    const row = id('history.entry');
    const body = row.querySelector('[data-id="history.body"]')!;
    const inside = native(body).style.gap;
    assert.match(text(row), /Beam From A Thorium Asteroid.*\+3/);
    assert.doesNotMatch(text(row), /passed/);
    assert.ok(native(row).style.paddingTop >= inside + 4);
    assert.ok(native(row).style.paddingBottom >= inside + 4);
    const result = body.querySelector<HTMLElement>('[aria-label="+3 plants"]')!;
    assert.ok(result.querySelector('[data-art="plants"]'));
    assert.equal(native(result).style.minHeight, 26);
    const link = row.querySelector('[data-role="link"]')!;
    assert.ok(native(link).style.minHeight >= 44);
    assert.equal(native(link).style.justifyContent, 'center');
  });
}

test('History shortens computer names in plain rows and beside card links', async t => {
  log(t, [entry('Atlas · Hard CPU passed'), {...entry('Vega · Normal CPU played Mine'),
    parts: [{text: 'Vega · Normal CPU played '}, {text: 'Mine', card: 'Mine'}]}]);
  const {tap, id, text} = await draw(t, play(game()));
  await tap('tab.3');
  const rows = text(id('history.entries'));
  assert.match(rows, /Atlas passed/);
  assert.match(rows, /Vega played Mine/);
});

test('a delayed Players press cannot switch away under History', async t => {
  log(t);
  const {id, tap} = await draw(t, play(game()));
  const stale = Reflect.get(native(id('tab.4')), 'onPress');
  await tap('tab.3');
  await act(() => stale({nativeEvent: {}}));
  assert.ok(state(id('tab.3'))?.selected);
  await tap('tab.4');
  assert.ok(state(id('tab.4'))?.selected && state(id('players.all'))?.selected);
});

test('History puts a city before the rival’s grouped amounts in reading order', async t => {
  const root = played('Noctis City');
  root.history!.effects = [
    {kind: 'production', player: 'blue', unit: 'megacredits', amount: 1},
    {kind: 'stock', player: 'red', unit: 'plants', amount: 2},
    {kind: 'tile', player: 'red', tileType: 2, space: '34'},
    {kind: 'stock', player: 'blue', unit: 'steel', amount: 3},
  ];
  log(t, [place, root]);
  const {id, tap, text, get} = await draw(t, play(game()));
  await tap('tab.3');
  assert.match(text(id('history.body')), /Noctis City\+2E8Sol\+1\+3/);
  assert.equal(text(get('[aria-label="Sol +3 steel"]').parentElement!), 'Sol+1+3');
});

test('History prints played cards once beside their public outcomes and keeps unsourced and private rows', async t => {
  const root = played('Research Outpost');
  root.history!.effects = [
    {kind: 'payment', player: 'red', unit: 'megacredits', amount: -18},
    {kind: 'production', player: 'blue', unit: 'megacredits', amount: 1},
    {kind: 'tile', player: 'red', tileType: 2, space: '34'},
  ];
  log(t, [entry('Luna passed'), {...entry('Your private draw'), private: true}, entry('Luna gained heat'), place, root]);
  const {id, tap, text, get, main} = await draw(t, play(game()));
  await tap('tab.3');
  assert.ok(id('recap.card.Research Outpost'));
  assert.match(text(), /Luna.*Passed.*Only you.*Your private draw.*Luna.*Research Outpost.*-18.*Sol.*\+1.*Gained heat/);
  assert.equal(main.querySelectorAll('[aria-label="Show city on Mars"]').length, 1);
  assert.equal(native(get('[aria-label="Show city on Mars"]')).style.justifyContent, 'flex-start');
  assert.ok(get('[data-art="production box"]'));
  await tap('recap.card.Research Outpost');
  assert.ok(id('reader.face'));
  await tap(get('[aria-label="Close details"]'));
  await tap(get('[aria-label="Show city on Mars"]'));
  assert.ok(state(id('tab.1'))?.selected);
});

test('History hides a counted draw only beside its public effects and keeps sources and private cards', async t => {
  const root = played('Research');
  root.history!.effects = [{kind: 'draw', player: 'red', amount: 2}];
  log(t, [
    {...entry('Luna drew 1 card(s)'), history: {...entry('', 'one').history, counted: true}},
    {...entry('Sol drew 3 card(s)'), history: {...entry('').history, actor: 'blue', counted: true}},
    {...entry('You drew Mine'), private: true},
    {...entry('Luna drew 2 card(s)'), history: {...entry('').history, turn: 'split', counted: true}},
    entry('Luna gained 2 M€ because of Mine'),
    {...entry('Luna gained 1 TR from Research'), history: {...entry('').history, role: 'result'}},
    root,
  ]);
  const {id, tap, text} = await draw(t, play(game()));
  await tap('tab.3');
  const list = text(id('history.entries'));
  assert.doesNotMatch(list, /drew 2 card|1 TR from Research|Drew\+2/i);
  assert.equal(id('history.entries').querySelectorAll('[aria-label="+2 cards"]').length, 1);
  assert.equal(id('history.entries').querySelectorAll('[aria-label="+1 tr"]').length, 1, 'the totals leave out this rating');
  assert.match(list, /Luna.*Drew\+1.*Sol.*Drew\+3.*Only you.*Drew Mine.*Luna.*From Mine\+2.*Research.*\+2/);
});

test('History shows production changes on their own play when only the parent Prelude has effects', async t => {
  const parent = played('Ecology Experts');
  parent.history!.effects = [{kind: 'production', player: 'red', unit: 'plants', amount: 1}];
  const counted = {...entry('').history, counted: true};
  log(t, [
    {...entry('Luna gained 2 plants production'), history: counted},
    {...entry('Luna lost 1 M€ production'), history: counted},
    {...entry('Luna gained 1 TR from Cloud Seeding'), history: {...entry('').history, role: 'result'}},
    played('Cloud Seeding'), parent,
  ]);
  const {id, tap, text} = await draw(t, play(game()));
  await tap('tab.3');
  const list = text(id('history.entries'));
  assert.match(list, /Played Cloud Seeding-16\+1-1\+2.*Played Ecology Experts\+1/);
});

test('History links both Great Aquifer oceans once across a private draw', async t => {
  const view = game();
  const root = played('Great Aquifer');
  const spaces = ['34', '35'];
  view.game.spaces = spaces.map((id, i) => ({...city(id), tileType: 1, a9: i ? 'E9' : 'E8'}));
  root.history!.effects = spaces.map(space => ({kind: 'tile', player: 'red', tileType: 1, space}));
  log(t, [
    {...entry('Luna placed ocean tile at 35'), history: {...entry('').history, turn: 'split', tile: tile('35')}},
    {...entry('Luna placed ocean tile at 34'), history: {...entry('').history, tile: tile('34')}},
    root,
  ]);
  const {id, get, tap} = await draw(t, play(view));
  await tap('tab.3');
  const list = id('history.entries');
  assert.equal(list.querySelectorAll('[data-id="history.entry"]').length, 1);
  assert.equal(list.querySelectorAll('[aria-label^="Show ocean "]').length, 2);
  for (const space of view.game.spaces) {
    await tap(get('[aria-label="Show ocean ' + space.a9 + ' on Mars"]'));
    assert.ok(state(id('map.' + space.id))?.selected);
    await tap('tab.3');
  }
});

test('a later source reference is not a second play and an unrelated result keeps its placement', async t => {
  const root = played('Research Outpost');
  root.history!.effects = [{kind: 'payment', player: 'red', unit: 'megacredits', amount: -16}];
  const gain = {...entry('Luna gained 1 M€ because of Research Outpost'),
    parts: [{text: 'Luna gained 1 M€ because of '}, {text: 'Research Outpost', card: 'Research Outpost'}]};
  const other = {...place, history: {...place.history, turn: 'another'}};
  log(t, [gain, other, root]);
  const {main, tap, text} = await draw(t, play(game()));
  await tap('tab.3');
  assert.equal(main.querySelectorAll('[data-id="recap.card.Research Outpost"]').length, 1);
  assert.equal(main.querySelectorAll('[aria-label="Show city on Mars"]').length, 1);
  assert.match(text(), /Luna.*From Research Outpost\+1.*PlacedE8.*-16/);
});

test('enlarged History keeps the printed card beside the results with a clear gap', async t => {
  Object.assign(screen, {width: 375, height: 667, fontScale: 1.6});
  const root = played('Research Outpost');
  root.history!.effects = [
    {kind: 'payment', player: 'red', unit: 'megacredits', amount: -16},
    {kind: 'production', player: 'red', unit: 'energy', amount: 1},
  ];
  log(t, [root]);
  const {id, tap} = await draw(t, play(game()));
  await tap('tab.3');
  const row = id('history.entry');
  assert.ok(row.contains(id('recap.card.Research Outpost')));
  assert.ok(row.querySelector('[aria-label="paid -16 megacredits"]'));
  assert.ok(row.querySelector('[aria-label="+1 energy production"]'));
  const style = Reflect.get(native(row), 'style');
  assert.equal(style.flexDirection, 'row');
  assert.ok(style.gap >= 8);
});

test('an old project shows its draws and gains once after the verified actor and the clock', async t => {
  const project = entry('Luna used Aquifer standard project');
  project.parts = [{text: 'Luna used '}, {text: 'Aquifer', card: 'Aquifer'}, {text: ' standard project'}];
  project.history = {...project.history, role: 'action', cost: 18};
  const pending = {...project, history: entry('').history};
  log(t, [entry('Luna drew 1 card(s)'), entry('Luna drew 12 card(s)'), entry('Luna gained 1 steel'), project, pending]);
  const {id, tap, text} = await draw(t, play(game()));
  await tap('tab.3');
  const rows = Array.from(id('history.entries').querySelectorAll<HTMLElement>('[data-id="history.body"]'), text);
  assert.deepEqual(rows, ['Built Aquifer-18+1+13', 'Built Aquifer']
    .map(line => 'Luna' + time.format(project.timestamp) + line));
  await tap(id('history.entries').querySelector('[aria-label="Aquifer, Standard project, 18 megacredits"]')!);
  assert.ok(id('reader.face'));
});

test('a resource from a named source keeps its own row and card link', async t => {
  const gain = {...entry('Luna gained 3 M€ because of Standard Technology'), parts: [
    {text: 'Luna gained 3 '}, {icon: 'megacredits', text: 'M€'}, {text: ' because of '},
    {card: 'Standard Technology', text: 'Standard Technology'},
  ]};
  log(t, [gain, unrelated('Mine')]);
  const {id, tap, text, get} = await draw(t, play(game()));
  await tap('tab.3');
  const row = id('history.entry');
  assert.match(text(row), /Luna.*From Standard Technology\+3/);
  assert.ok(row.querySelector('[data-art="megacredits"]'));
  assert.ok(row.querySelector('[aria-label="+3 megacredits"]'));
  assert.doesNotMatch(text(row), /Mine/);
  await tap(get('[aria-label="Standard Technology"]'));
  assert.ok(id('reader.face'));
});

for (const {text: line, unit, card, label, expected} of [
  {text: 'Luna added 2 Animal to Fish', unit: 'Animal', card: 'Fish', label: '+2 animal', expected: 'Added to Fish+2'},
  {text: 'Luna removed 1 Microbe from Tardigrades', unit: 'Microbe', card: 'Tardigrades', label: '-1 microbe', expected: 'Removed from Tardigrades-1'},
  {text: 'Luna removed 1 Microbe from Sol\'s Tardigrades', unit: 'Microbe', card: 'Tardigrades', label: '-1 microbe',
    expected: 'Removed from Sol’s Tardigrades-1'},
  {text: 'Luna added 1 Microbe to Tardigrades from Viral Enhancers', unit: 'Microbe', card: 'Tardigrades', expected: 'Added 1 Microbe to Tardigrades from Viral Enhancers'},
  {text: 'Luna removed a science from Olympus Conference to draw a card', unit: 'science', card: 'Olympus Conference', label: '-1 science',
    expected: 'Draw with Olympus Conference-1'},
]) {
  test('History shows ' + line, async t => {
    const [before, rest] = line.split(unit);
    const [middle, after] = rest.split(card);
    const icon = 'res-' + unit.toLowerCase();
    const change = {...entry(line), parts: [{text: before}, {text: unit, icon}, {text: middle}, {text: card, card}, {text: after}].filter(p => p.text)};
    log(t, [change]);
    const {id, tap, text} = await draw(t, play(game()));
    await tap('tab.3');
    const row = id('history.entry');
    assert.equal(text(row).replace(/\s+/g, ' '), ('Luna' + time.format(change.timestamp) + expected).replace(/\s+/g, ' '));
    assert.ok(row.querySelector((label ? '[aria-label="' + label + '"] ' : '') + '[data-art="' + icon + '"]'));
    await tap(row.querySelector('[data-role="link"][aria-label$="' + card + '"]')!);
    assert.ok(id('reader.face'));
  });
}

for (const [line, before, unit, middle, after, expected] of [
  ['Luna stole 2 steel from Sol', 'Luna stole 2 ', 'steel', ' from ', '', /Stole from\s+Sol\+2$/],
  ['Luna lost 3 plants because of Sol', 'Luna lost 3 ', 'plants', ' because of ', '', /Lost to\s+Sol-3$/],
  ['Luna removed 1 Animal from Sol\'s Birds', 'Luna removed 1 ', 'Animal', ' from ', '\'s ', /Removed from\s+Sol’s Birds-1$/],
] as const) {
  // An older service names the player without a color.
  for (const marked of [true, false]) {
    test('History marks the other player in ' + line + (marked ? '' : ' from an older service'), async t => {
      const parts = [{text: before}, {text: unit, icon: unit === 'Animal' ? 'res-animal' : unit}, {text: middle}, {text: 'Sol', ...marked && {player: 'blue'}},
        ...(after ? [{text: after}, {text: 'Birds', card: 'Birds'}] : [])];
      log(t, [{...entry(line), parts}]);
      const {id, tap, text} = await draw(t, play(game()));
      await tap('tab.3');
      const row = id('history.entry');
      assert.match(text(row), expected);
      const dots = Array.from(row.querySelectorAll<HTMLElement>('div')).map(node => native(node).style)
        .filter(style => style.width === 8 && style.height === 8).map(style => style.backgroundColor);
      assert.deepEqual(dots, [playerColors.red, playerColors.blue]);
    });
  }
}

test('History keeps the Phobos Space Haven price below its name when the city placement is revoked', async t => {
  const view = game();
  const root = played('Phobos Space Haven');
  root.history = {...root.history, cost: 25, tile: tile('c02')};
  log(t, [root]);
  const {get, id, tap, text, render} = await draw(t, play(view));
  await tap('tab.3');
  const city = get('[data-role="link"][aria-label="Show city on Mars"]');
  assert.equal(text(city), 'Phobos');
  const action = id('history.body').lastElementChild!;
  assert.deepEqual(Array.from(action.children, child => child.textContent), ['Played Phobos Space Haven', '-25Phobos']);
  assert.equal(native(action).style.gap, 2 * phoneScale(screen.width));
  assert.equal(native(city.parentElement!).style.minHeight, 26);
  const replaced = structuredClone(view);
  replaced.game.spaces[2].placement = {event: 'replacement'};
  await render(play(replaced));
  const refreshed = id('history.body').lastElementChild!;
  assert.deepEqual(Array.from(refreshed.children, child => child.textContent), ['Played Phobos Space Haven', '-25']);
  assert.ok(!get('[aria-label="Show city on Mars"]'));
  assert.ok(!action.querySelector('[data-art="city"]'));
});

test('the ocean below a measured Aquifer project keeps a 44 point target on a line as tall as the others', async t => {
  const view = game();
  view.game.spaces[0].tileType = 1;
  const project = entry('Luna used Aquifer standard project');
  project.parts = [{text: 'Luna used '}, {text: 'Aquifer', card: 'Aquifer'}, {text: ' standard project'}];
  project.history = {...project.history, role: 'action', effects: [
    {kind: 'payment', player: 'red', unit: 'megacredits', amount: -18},
    {kind: 'tile', player: 'red', tileType: 1, space: '34'},
  ]};
  log(t, [{...place, text: 'Luna placed ocean tile at 34'}, project]);
  const {get, tap} = await draw(t, play(view));
  await tap('tab.3');
  const ocean = get('[aria-label="Show ocean E8 on Mars"]');
  const target = native(ocean).style;
  const tile = ocean.parentElement!;
  assert.ok(target.minHeight >= 44);
  assert.equal(target.minHeight + target.marginTop + target.marginBottom, 26);
  assert.equal(native(tile).style.minHeight, 26);
  assert.equal(native(tile).style.alignItems, 'center');
  assert.equal(native(tile.parentElement!).style.gap, 2 * phoneScale(screen.width));
  assert.equal(native(get('[aria-label="paid -18 megacredits"]')).style.minHeight, 26);
});

test('History puts the tile on its own line below the production', async t => {
  const root = played('Self-Sufficient Settlement');
  root.history!.effects = [
    {kind: 'production', player: 'red', unit: 'megacredits', amount: 2},
    {kind: 'tile', player: 'red', tileType: 2, space: '34'},
  ];
  log(t, [place, root]);
  const {get, tap} = await draw(t, play(game()));
  await tap('tab.3');
  const target = native(get('[aria-label="Show city on Mars"]')).style;
  const gains = get('[aria-label="+2 megacredits production"]').parentElement!;
  assert.ok(target.minHeight >= 44);
  assert.ok(!gains.contains(get('[aria-label="Show city on Mars"]')));
});

test('a pass without a recorded actor keeps its wording and cached rows reject an ambiguous seat', async t => {
  const view = game();
  log(t, [{...entry('Luna passed'), history: {}}, entry('Luna drew 1 card(s)')]);
  const {tap, id, text, render, main} = await draw(t, play(view));
  await tap('tab.3');
  assert.equal(text(id('history.entry')), 'Luna' + time.format(entry('').timestamp) + 'Passed');
  const rival = {...view.players[1], name: 'Mars'};
  for (const players of [[view.players[0], rival], [...view.players, rival]]) {
    await render(play({...view, players}));
    assert.match(text(main.querySelectorAll<HTMLElement>('[data-id="history.entry"]')[1]), /Luna drew 1 card/);
  }
});

test('earlier ocean and card links center their content without a trailing empty line', async t => {
  const view = game();
  view.game.spaces[0].tileType = 1;
  const source = {...entry('Luna gained 3 M€ because of Standard Technology', 'one'), parts: [
    {text: 'Luna gained 3 '}, {icon: 'megacredits', text: 'M€'}, {text: ' because of '},
    {card: 'Standard Technology', text: 'Standard Technology'},
  ]};
  log(t, [{...place, text: 'Luna placed ocean tile at 34'}, played('Aquifer'), source]);
  const {get, tap} = await draw(t, play(view));
  await tap('tab.3');
  const ocean = get('[aria-label="Show ocean E8 on Mars"]');
  const card = get('[aria-label="Standard Technology"]');
  assert.equal(native(ocean).style.alignItems, 'center');
  assert.equal(native(card).style.justifyContent, 'center');
  for (const link of [ocean, card]) assert.ok(native(link).style.minHeight >= 44);
});

test('History uses the same conversion, tile, ocean bonus and loose card resources as Recap', async t => {
  const pets = {...entry('Luna added 1 Animal to Pets', 'one'), history: undefined,
    parts: [{text: 'Luna added 1 Animal to '}, {text: 'Pets', card: 'Pets'}]};
  log(t, [pets, entry('Luna gained 2 M€ from 1 ocean(s)'), {...place, history: {...entry('').history, tile: tile('34')}},
    entry('Luna used Convert Plants standard action')]);
  const {id, text, tap, get} = await draw(t, play(game()));
  await tap('tab.3');
  const list = id('history.entries');
  assert.equal(list.querySelectorAll('[data-id="history.entry"]').length, 2);
  assert.match(text(list), /Luna.*Pets.*\+1.*Luna.*Converted plants.*\+2.*E8/);
  assert.ok(list.querySelector('[data-art="res-animal"]'));
  await tap(get('[aria-label="Added to Pets"]'));
  assert.ok(id('reader.face'));
});

test('the printed card reader survives a gain arriving for the same play', async t => {
  const view = game();
  const events = [played('Earth Catapult')];
  log(t, events);
  const {tap, id, render} = await draw(t, play(view));
  await tap('tab.3');
  await tap('recap.card.Earth Catapult');
  const reader = id('reader.face');
  assert.ok(reader);
  events.unshift(entry('Luna gained 4 M€'));
  await render(play({...view, marker: 'updated'}));
  assert.equal(id('reader.face'), reader);
});

test('a public draw keeps each revealed card readable', async t => {
  log(t, [{...entry('Luna drew Arctic Algae, Moss'), parts: [
    {text: 'Luna drew '}, {card: 'Arctic Algae', text: 'Arctic Algae'}, {text: ', '}, {card: 'Moss', text: 'Moss'},
  ]}]);
  const {tap, get, id, text} = await draw(t, play(game()));
  await tap('tab.3');

  // The comma never starts a line of its own when the next card wraps.
  assert.equal(text(get('[aria-label="Arctic Algae"]')), 'Arctic Algae,');
  for (const card of ['Arctic Algae', 'Moss']) {
    assert.equal(native(get('[aria-label="' + card + '"]')).style.minHeight, 32);
    await tap(get('[aria-label="' + card + '"]'));
    assert.ok(id('reader.face'));
    await tap(get('[aria-label="Close details"]'));
  }
});

test('a card outside the local catalogue keeps its public payment and has no fake reader', async t => {
  log(t, [played('Future card')]);
  const {tap, id, text} = await draw(t, play(game()));
  await tap('tab.3');
  const action = id('history.entry');
  assert.match(text(action), /Played Future card-16/);
  assert.ok(action.querySelector('[aria-label="paid -16 megacredits"]'));
  assert.ok(!action.querySelector('[data-role="link"]'));
});

test('an older priced card and a card resource leave the same gap above the formula', async t => {
  const pets = {...entry('Luna added 1 Animal to Pets', 'one'),
    parts: [{text: 'Luna added 1 Animal to '}, {text: 'Pets', card: 'Pets'}]};
  log(t, [pets, entry('Luna gained 2 plants'), played('Farming')]);
  const {get, tap} = await draw(t, play(game()));
  await tap('tab.3');
  for (const label of ['Added to Pets', 'Farming, 16 megacredits']) {
    const target = native(get('[aria-label="' + label + '"]')).style;
    assert.ok(target.minHeight >= 44);
    assert.equal(target.minHeight + 2 * target.marginVertical, 18);
  }
});

test('bought cards show the recorded price before the cards', async t => {
  const bought = (count: number, paid?: {megacredits: number}): ActivityEntry =>
    ({text: 'Luna bought ' + count + ' card(s)', timestamp: 1000, private: false, history: paid && {actor: 'red', paid}});
  log(t, [bought(2, {megacredits: 10}), bought(3)]);
  const {main, tap} = await draw(t, play(game()));
  await tap('tab.3');
  const results = Array.from(main.querySelectorAll('[aria-label]'), node => node.getAttribute('aria-label')!)
    .filter(label => /^paid | cards$/.test(label));
  assert.deepEqual(results, ['paid -10 megacredits', '+2 cards', '+3 cards']);
});

test('History totals the action, lists each ocean with its bonus and gives a rival their own line', async t => {
  const view = game();
  view.game.spaces = ['34', '35'].map((id, i) => ({...city(id), tileType: 1, a9: i ? 'E9' : 'E8'}));
  const root = played('Great Aquifer');
  root.history!.effects = [
    {kind: 'stock', player: 'red', unit: 'titanium', amount: 2},
    {kind: 'stock', player: 'red', unit: 'megacredits', amount: 5},
    {kind: 'global', unit: 'oceans', amount: 2},
    {kind: 'tile', player: 'red', tileType: 1, space: '34', gains: [{kind: 'stock', unit: 'titanium', amount: 2}]},
    {kind: 'tile', player: 'red', tileType: 1, space: '35', gains: [{kind: 'stock', unit: 'megacredits', amount: 2}]},
    {kind: 'stock', player: 'blue', unit: 'plants', amount: -3},
  ];
  const covered = {...entry('Sol lost 3 plants because of Luna'), actor: 'blue',
    history: {...entry('').history, counted: true}};
  log(t, [
    covered,
    {...entry('Luna placed ocean tile at 35'), history: {...entry('').history, tile: tile('35')}},
    {...entry('Luna placed ocean tile at 34'), history: {...entry('').history, tile: tile('34')}},
    root,
  ]);
  const {id, tap} = await draw(t, play(view));
  await tap('tab.3');
  const list = id('history.entries');
  assert.equal(list.querySelectorAll('[data-id="history.entry"]').length, 1);
  const lines = (name: string) => Array.from(list.querySelectorAll('[data-id="history.' + name + '"]'), node => node.textContent);
  assert.deepEqual(lines('summary'), ['+3+2']);
  assert.deepEqual(lines('placement'), ['E8+2', 'E9+2']);
  assert.deepEqual(lines('other'), ['Sol-3']);
  assert.ok(list.querySelector('[aria-label="Sol -3 plants"]'));

  // Two tile links share the space between them, so neither covers the other.
  const [first, second] = Array.from(list.querySelectorAll('[aria-label$="on Mars"]'), node => native(node).style);
  for (const {minHeight, minWidth, marginTop, marginBottom, marginRight, paddingRight} of [first, second]) {
    assert.equal(minHeight, 44);
    assert.equal(minHeight + marginTop + marginBottom, 26);

    // A short position, or a card name of 24 points, leaves the same gap before its amounts as a long one.
    assert.equal(minWidth, 44);
    assert.ok(paddingRight >= 20 && marginRight === -paddingRight);
  }
  assert.ok(first.marginBottom + second.marginTop === 0);
});

test('the tile links of one action stay evenly apart, reach far enough and never cover another link', async t => {
  const view = game();
  const ids = ['34', '35', '36'];
  view.game.spaces = ids.map((id, i) => ({...city(id), tileType: 1, a9: 'E' + i}));
  const tiles = ids.map(space => ({kind: 'tile' as const, player: 'red', tileType: 1, space}));
  const stock = (player: string) => ({kind: 'stock' as const, player, unit: 'plants' as const, amount: -1});
  for (const [count, summed] of [[1, false], [2, false], [2, true], [3, true]] as const) {
    const root = entry('Luna used Aquifer standard project');
    root.parts = [{text: 'Luna used '}, {text: 'Aquifer', card: 'Aquifer'}, {text: ' standard project'}];
    root.history = {...root.history, role: 'action',
      effects: [...summed ? [stock('red')] : [], ...tiles.slice(0, count), stock('blue')]};
    log(t, [...ids.slice(0, count).map(id => ({...entry('Luna placed ocean tile at ' + id),
      history: {...entry('').history, tile: tile(id)}})), root]);
    const {id, tap, close} = await draw(t, play(view));
    await tap('tab.3');
    const links = Array.from(id('history.entries').querySelectorAll('[aria-label$="on Mars"]'), link => native(link).style);
    assert.equal(links.length, count);
    const lines = Array.from(id('history.entries').querySelectorAll('[data-id="history.placement"]'), node => native(node).style);
    const {rowGap: gap = 2} = native(id('history.entries').querySelector('[data-id="history.placement"]')!.parentElement!).style;
    for (const [i, {minHeight, marginTop}] of links.entries()) {
      // Only a link between two others is shorter: a tile between two tiles, or the first one below the project's own link.
      const between = i < count - 1 && (!!i || !summed);
      assert.equal(minHeight, between ? 32 : 44, count + ' tiles');
      assert.ok(marginTop <= 0 && (!i || gap + links[i - 1].marginBottom + marginTop >= 0));
      assert.equal(lines[i].minHeight, 26);
    }
    assert.equal(gap, links.some(({minHeight}) => minHeight < 44) ? 6 : 2);

    // Without totals the first link follows the project's own, and the last one ends in the rival's line, which stands as close as the others.
    assert.equal(-links[0].marginTop > gap, summed);
    assert.equal(lines.at(-1)!.marginBottom, undefined);
    assert.ok(-links[count - 1].marginBottom <= gap + native(id('history.other')).style.minHeight);

    // The lines around a link cannot be tapped, so they take nothing from its edges.
    for (const line of [id('history.summary'), id('history.other')].filter(Boolean)) {
      assert.equal(Reflect.get(native(line), 'pointerEvents'), 'none');
    }
    assert.equal(!!id('history.summary'), summed);
    await close();
  }
});

test('a resource on another card gets a line with that card, and a rival names theirs after the player', async t => {
  const view = game();
  view.game.spaces = [{...city('34'), tileType: 2}];
  const root = played('Open City');
  root.history!.effects = [{kind: 'stock', player: 'red', unit: 'plants', amount: 2}, {kind: 'tile', player: 'red', tileType: 2, space: '34'},
    {kind: 'stock', player: 'blue', unit: 'megacredits', amount: 1}];
  const added = (name: string, unit: string, card: string, history: ActivityEntry['history']) =>
    ({...entry(name + ' added 1 ' + unit + ' to ' + card), history, parts: [{text: name + ' added 1 ' + unit + ' to '}, {text: card, card}]});
  const own = entry('').history;
  log(t, [{...added('Sol', 'Animal', 'Pets', {of: 'two'}), actor: 'blue'}, added('Luna', 'Microbe', 'Decomposers', own), added('Luna', 'Microbe', 'Decomposers', own),
    {...entry('Luna placed city tile at 34'), history: {...own, tile: tile('34')}}, root]);
  const {id, get, tap, render} = await draw(t, play(view));
  await tap('tab.3');
  const list = id('history.entries');
  assert.equal(list.querySelectorAll('[data-id="history.entry"]').length, 1);
  const lines = (name: string) => Array.from(list.querySelectorAll('[data-id="history.' + name + '"]'), node => node.textContent);
  assert.deepEqual([lines('summary'), lines('card'), lines('other')], [['+2'], ['Decomposers+2'], ['Sol+1Pets+1']]);

  // The three links share the space between them, and the outer ones keep their full height.
  const links = ['Show city on Mars', 'Decomposers', 'Sol, Pets'].map(label => native(get('[aria-label="' + label + '"]')).style);
  assert.deepEqual(links.map(link => link.minHeight), [44, 32, 44]);
  assert.ok(links.every((link, i) => !i || 6 + links[i - 1].marginBottom + link.marginTop >= 0));

  // In a row that wraps, a phone counts uneven margins only for a link that is not centered.
  assert.ok(links.every(({alignSelf}) => String(alignSelf) === 'flex-end'));

  // Only a short name needs more width, and a long one leaves the printed card beside it alone.
  assert.deepEqual(links.slice(1).map(({paddingRight}) => paddingRight > 0), [false, true]);

  // A card name stands closer to its own amount than to the amount before it.
  const rival = id('history.other');
  assert.deepEqual(Array.from(rival.children, node => node.textContent), ['Sol+1', 'Pets+1']);
  assert.ok(Array.from(rival.children).every(node => native(node).style.columnGap < native(rival).style.columnGap));

  // Each part of the line is as tall as the line and centers what it holds, so the player's name is level with the card's.
  assert.ok(Array.from(rival.children).every(node => String(native(node).style.alignContent) === 'center'));

  // The last link ends above the next entry.
  const {marginBottom} = native(rival).style;
  assert.ok(-links[2].marginBottom - marginBottom <= native(id('history.entry')).style.paddingBottom);

  // A tile that was replaced later opens nothing, so it leaves its touches to the links around it.
  const replaced = structuredClone(view);
  replaced.game.spaces[0].tileType = 0;
  await render(play(replaced));
  assert.ok(!get('[aria-label="Show city on Mars"]'));
  assert.equal(Reflect.get(native(get('[aria-label^="city "]')), 'pointerEvents'), 'none');
  await tap(get('[aria-label="Sol, Pets"]'));
  assert.ok(id('reader.face'));
});

test('card links of one action never cover the title, each other or an unknown card', async t => {
  const added = (name: string, card: string, history: ActivityEntry['history']) =>
    ({...entry(name + ' added 1 Animal to ' + card), history, parts: [{text: name + ' added 1 Animal to '}, {text: card, card}]});
  const open = {actor: 'red'};
  const style = (get: (query: string) => HTMLElement, label: string) => native(get('[aria-label="' + label + '"]')).style;

  // An unfinished action has a linked title. It reaches up, away from the card link below it.
  for (const cost of [0, 16]) {
    log(t, [added('Luna', 'Pets', open), {...played('Farming'), history: {...open, role: 'action', cost}}]);
    const {get, tap, close} = await draw(t, play(game()));
    await tap('tab.3');
    const title = style(get, cost ? 'Farming, 16 megacredits' : 'Farming, 0 megacredits');
    assert.ok(title.paddingBottom === undefined && title.paddingTop === 26, 'cost ' + cost);
    assert.ok(style(get, 'Pets').minHeight >= 44);
    await close();
  }

  // Two links on a line can wrap, and a card that the app does not know takes no space from the others.
  const root = played('Farming');
  root.history!.effects = [{kind: 'stock', player: 'red', unit: 'plants', amount: 1}];
  const own = entry('').history;
  log(t, [added('Sol', 'Fish', {of: 'two'}), added('Sol', 'Birds', {of: 'two'}), added('Luna', 'Card of Tomorrow', own), added('Luna', 'Pets', own), root]);
  const {get, tap} = await draw(t, play(game()));
  await tap('tab.3');
  for (const label of ['Sol, Fish', 'Sol, Birds']) {
    const {minHeight = 44, marginTop = 0, marginBottom = 0} = style(get, label);
    assert.deepEqual([minHeight, marginTop, marginBottom], [44, 0, 0]);
  }
  assert.equal(style(get, 'Pets').minHeight, 44);
  assert.ok(get('[aria-label="Card of Tomorrow"]'));
});

test('a tile link leaves the space below it to a card link that follows', async t => {
  const view = game();
  view.game.spaces = [{...city('34'), tileType: 0}];
  const root = played('Greenery');
  root.history!.effects = [{kind: 'payment', player: 'red', unit: 'megacredits', amount: -23}, {kind: 'tile', player: 'red', tileType: 0, space: '34'}];
  const blocked = {...entry('Preservation Program for Luna is blocking 1 TR'), history: {of: 'two'},
    parts: [{text: 'Preservation Program', card: 'Preservation Program'}, {text: ' for Luna is blocking 1 TR'}]};
  for (const notes of [[], [blocked]]) {
    log(t, [...notes, {...entry('Luna placed greenery tile at 34'), history: {...entry('').history, tile: tile('34')}}, root]);
    const {id, tap, text, close} = await draw(t, play(view));
    await tap('tab.3');
    assert.equal(/blocking/.test(text(id('history.entry'))), !!notes.length);
    const {minHeight, marginBottom = 0} = native(id('history.entries').querySelector('[aria-label$="on Mars"]')!).style;
    assert.ok(minHeight >= 44);
    assert.equal(marginBottom < 0, !notes.length);
    await close();
  }
});

test('two tile links and the card link after them share no space', async t => {
  const view = game();
  view.game.spaces = ['34', '35'].map(id => ({...city(id), tileType: 0}));
  const root = played('Greenery');
  root.history!.effects = [{kind: 'stock', player: 'red', unit: 'plants', amount: 1},
    ...['34', '35'].map(space => ({kind: 'tile' as const, player: 'red', tileType: 0, space}))];
  const blocked = {...entry('Preservation Program for Luna is blocking 1 TR'), history: {of: 'two'},
    parts: [{text: 'Preservation Program', card: 'Preservation Program'}, {text: ' for Luna is blocking 1 TR'}]};
  log(t, [blocked, ...['35', '34'].map(id => ({...entry('Luna placed greenery tile at ' + id),
    history: {...entry('').history, tile: tile(id)}})), root]);
  const {id, tap} = await draw(t, play(view));
  await tap('tab.3');
  const last = id('history.entries').querySelectorAll('[aria-label$="on Mars"]')[1];
  const lines = native(last.closest('[data-id="history.placement"]')!.parentElement!).style;
  assert.ok(-native(last).style.marginBottom <= lines.marginBottom);
});

test('two linked cards that are not a list keep their full tap height', async t => {
  log(t, [{...entry('Luna used Arctic Algae action with Moss'), parts: [
    {text: 'Luna used '}, {card: 'Arctic Algae', text: 'Arctic Algae'}, {text: ' action with '}, {card: 'Moss', text: 'Moss'},
  ]}]);
  const {tap, get} = await draw(t, play(game()));
  await tap('tab.3');
  for (const card of ['Arctic Algae', 'Moss']) assert.equal(native(get('[aria-label="' + card + '"]')).style.minHeight, 44);
});

test('every row about a player leads with that player and the time, including private and unmeasured rows', async t => {
  const row = (text: string, actor?: string, more = {}): ActivityEntry => ({text, timestamp: 62000, private: false, actor, ...more});
  log(t, [
    row('Luna passed', 'red', {history: {}}),
    row('Sol goes first this generation', 'blue'),
    row('Sol lost 3 plants because of Luna', 'blue'),
    row('You bought Mine', 'blue', {private: true}),
    row('Generation 2'),
  ]);
  const {id, tap, text} = await draw(t, play(game()));
  await tap('tab.3');
  const rows = Array.from(id('history.entries').querySelectorAll<HTMLElement>('[data-id="history.body"]'), text);
  const clock = time.format(62000);
  assert.deepEqual(rows, [
    'Luna' + clock + 'Passed',
    'Sol' + clock + 'Goes first this generation',
    'Sol' + clock + 'Lost to \u00a0Luna-3',
    'Sol' + clock + 'Only youBought Mine',
  ]);
});
