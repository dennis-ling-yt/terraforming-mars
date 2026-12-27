import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
import {test, type TestContext} from 'node:test';
import React, {act, createElement as h} from 'react';
import {draw, measure, native, screen} from './draw.ts';
import type {ActivityEntry, PlayerView, Space} from '../src/game.ts';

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
const place = {...entry('Luna placed city tile at 34'), history: {...entry('').history, tile: tile('34')}};
function played(name: string, action = 'two'): ActivityEntry {
  const e = entry('Luna played ' + name, action);
  return {...e, parts: [{text: 'Luna played '}, {text: name, card: name}], history: {...e.history, cost: 16}};
}
const pair: ActivityEntry[] = [
  place, played('Research Outpost'),
  {...entry('Luna gained 4 M€', 'one'), parts: [{text: 'Luna gained 4 '}, {icon: 'megacredits', text: 'M€'}]},
  played('Earth Catapult', 'one'),
];

function play(view: PlayerView, scope = {}) {
  return h(PlaySession, {
    view, service: 'local', table: 'one', account: 'sol', title: 'A game', busy: false,
    onSubmit: () => assert.fail('History submitted a move'), save: () => assert.fail('History changed a draft'),
    onBack() {}, onRematch() {}, async onRefresh() {}, onPreview: () => assert.fail(), onPreviewFailure: () => assert.fail(),
    history: route => h(Activity, {...route, id: 'one', token: 'local', foreground: true, generation: view.game.generation,
      revision: view.marker, expired: () => assert.fail(), spaces: view.game.spaces, names: {red: 'Luna'}}),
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
const state = (node: Element) => (native(node) as {accessibilityState?: {selected?: boolean; expanded?: boolean}}).accessibilityState;
const label = (node: Element) => node.getAttribute('aria-label');

test('History is the fifth game tab from Waiting and Recap. Results opens All in Players', async t => {
  const view = game();
  const reads = log(t);
  const {main, tap, text, get, id, render} = await draw(t, play(view));
  assert.deepEqual(Array.from(main.querySelectorAll('[data-id^="tab."]'), label), ['Turn', 'Mars', 'Cards', 'Players', 'History']);
  assert.ok(id('game.globals') && !id('game.activity'));
  await tap(get('[aria-label="Recent activity"]'));
  assert.ok(state(id('tab.3'))?.selected);
  assert.ok(!get('aside') && !get('[aria-label="Close activity"]'));
  assert.match(text(), /History.*Generation 3.*Research Outpost/);
  assert.doesNotMatch(text(), /Recent activity|Standard projects/);
  assert.deepEqual(reads, [3]);
  await tap('tab.0');
  view.waitingFor = {type: 'option', title: 'Choose', buttonLabel: 'Pass'};
  view.recap = {sinceMove: true, entries: [{text: 'A short recap', private: false, timestamp: 1}]};
  await render(play(view));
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
  test('card and inline placement links stay distinct in both layouts at ' + width, async t => {
    screen.width = width;
    const view = game();
    log(t);
    const {get, id, text, tap, render} = await draw(t, play(view));
    await tap('tab.3');
    const list = id('history.entries');
    assert.match(text(list), /Luna · 2 actions.*Placed a\s*city.*Research Outpost.*Gained 4.*Earth Catapult/);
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
    await tap(id('history.expand'));
    assert.match(text(list), /Action 2.*Luna placed a\s*city.*Luna played Research Outpost.*Action 1.*Luna gained 4.*Luna played Earth Catapult/);
    assert.doesNotMatch(text(list), /34|Show .* on Mars/);
    const time = new Intl.DateTimeFormat(undefined, {hour: 'numeric', minute: '2-digit'});
    assert.ok(text(list).includes(time.format(1000)) && text(list).includes(time.format(62000)));
    await tap(cityLink());
    await tap('tab.3');
    assert.match(text(), /Action 2/);
    const replaced = structuredClone(view);
    replaced.game.spaces[0].placement = {event: 'other'};
    await render(play(replaced));
    assert.ok(!cityLink());
    assert.match(text(list), /placed city tile at 34/i);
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
  const scroll = native(list) as ReturnType<typeof native> & {maintainVisibleContentPosition: {minIndexForVisible: number}};
  assert.equal(scroll.maintainVisibleContentPosition.minIndexForVisible, 0);
  await tap(get('[aria-label="Luna · 2 actions"]'));
  await tap(get('[aria-label="Research Outpost, 16 megacredits"]'));
  const reader = get('aside');
  const group = get('[aria-label="Luna · 2 actions"]');
  entries.unshift({text: 'New event', timestamp: 70000, private: false});
  await render(play({...view, marker: 'next'}));
  assert.equal(get('[aria-label="Luna · 2 actions"]'), group);
  assert.ok(state(group)?.expanded);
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
  await tap('tab.2');
  await tap('tab.3');
  assert.equal(id('history.entries'), list);
  assert.match(text(), /Generation 3.*Action 2/);
  await render(play({...next, game: {...next.game, generation: 2}}));
  assert.match(text(), /Generation 2/);
  assert.doesNotMatch(text(), /Action 2/);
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
  for (const [i, name] of ['E8', 'Ganymede Colony', 'Phobos Space Haven'].entries()) {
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
  assert.match(text(id('history.entries')), /Luna placed .*greenery/);
  assert.doesNotMatch(text(id('history.entries')), /34|city/);
  await tap(get('[aria-label="Show greenery on Mars"]'));
  assert.ok(state(id('tab.1'))?.selected);
  await tap(get('[aria-label="Clear highlight"]'));
  assert.doesNotMatch(text(), /Clear highlight/);
});

test('a changed actor or turn at the same position cannot inherit another group’s expansion', async t => {
  const view = game();
  const rows = [...pair];
  log(t, rows);
  const {tap, render, get, text} = await draw(t, play(view));
  await tap('tab.3');
  await tap(get('[aria-label="Luna · 2 actions"]'));
  assert.match(text(), /Action 2/);
  rows.splice(0, rows.length, ...pair.map(row => ({...row, history: {...row.history, turn: 'later'}})));
  await render(play({...view, marker: 'new'}));
  assert.doesNotMatch(text(), /Action 2/);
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
  assert.match(text(), /placed city tile at 34.*Birds/);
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

test('a new effect or action in the same turn does not dismiss the reader of the previous card', async t => {
  const view = game();
  const entries = pair.slice(2);
  log(t, entries);
  const {get, tap, render, id, text} = await draw(t, play(view));
  await tap('tab.3');
  await tap(id('history.expand'));
  assert.match(text(), /Latest first.*Luna gained 4.*Luna played Earth Catapult/);
  const link = () => get('[aria-label="Earth Catapult, 16 megacredits"]');
  const trigger = link();
  await tap(trigger);
  const reader = get('aside');
  assert.ok(reader);
  entries.unshift(entry('Luna gained 1 plant', 'one'));
  await render(play({...view, marker: 'more-effects'}));
  assert.match(text(id('history.entries')), /Latest first.*Luna gained 1 plant.*Luna gained 4.*Luna played Earth Catapult/);
  assert.ok(link() === trigger && get('aside') === reader, 'a newer effect must keep the original reader');
  entries.unshift(...pair.slice(0, 2));
  await render(play({...view, marker: 'second-action'}));
  assert.match(text(id('history.entries')), /Action 2.*Research Outpost.*Action 1.*Earth Catapult/);
  assert.ok(link() === trigger && get('aside') === reader, 'a second action must keep the original reader');
});

test('History returns to a searched rival board or All without moving the hand into view', async t => {
  const view = game();
  view.cardsInHand = [{name: 'AI Central'}];
  view.players[1].tableau = [{name: 'Fish'}, {name: 'Mine'}];
  log(t);
  const {tap, id, text, render} = await draw(t, play(view));
  await tap('tab.2');
  assert.ok(id('details.AI Central'));
  await tap('seat.red');
  const rival = (name: string) => id('board.red').querySelector<HTMLElement>('[data-id="' + name + '"]')!;
  const scrolls = (name: string) => Reflect.get(native(id(name)), 'scrollsToTop');
  assert.ok(state(id('tab.4'))?.selected && !state(id('tab.2'))?.selected);
  assert.ok(scrolls('board.red') && !scrolls('cards.scroll'));
  await tap(rival('filters.search'));
  await act(() => Reflect.get(native(rival('filters.query')), 'onChangeText')('fish'));
  await tap(rival('filters.done'));
  await tap('tab.3');
  assert.ok(state(id('tab.3'))?.selected && !id('players.switcher'));
  assert.ok(scrolls('history.entries') && !scrolls('board.red') && !scrolls('cards.scroll'));
  await render(play({...view, requestId: 'renewed', players: view.players.toReversed()}));
  await tap('tab.4');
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
