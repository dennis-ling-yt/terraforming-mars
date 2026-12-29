import {openBoard} from './openBoard.ts';
import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
import {test, type TestContext} from 'node:test';
import {act, createElement as h} from 'react';
import {draw, measure, native} from './draw.ts';
import {bundledArt} from './bundledArt.ts';
import {emptyPayment} from '../src/game.ts';

const modules: Record<string, string> = {
  'react-native': `
    export const Linking = {}, Clipboard = {}, KeyboardAvoidingView = p => p.children,
      AppState = {currentState: 'active', addEventListener: () => ({remove() {}})};
  `,
  'react-native-safe-area-context': 'export const SafeAreaProvider = p => p.children, SafeAreaView = SafeAreaProvider',
  'expo': 'export const uuid = {}',
  'expo-status-bar': 'export const StatusBar = () => null',
  'expo-font': 'export const useFonts = () => [true]',
  'expo-secure-store': 'export const getItemAsync = async () => "local", setItemAsync = async () => {}, deleteItemAsync = async () => {}',
  './alerts': `
    export const permissionDenied = async () => false, authorizedDevice = async () => null,
      register = async () => {}, listen = () => () => {}, watchDevice = () => () => {};
  `,
};
const hooks = registerHooks({
  resolve(name, context, next) {
    if (!Object.hasOwn(modules, name)) return next(name, context);
    const base = name.startsWith('react-native') ? 'export * from ' + JSON.stringify(next(name, context).url) + ';' : '';
    return {shortCircuit: true, url: 'data:text/javascript,' + encodeURIComponent(base + modules[name])};
  },
});
const {AccessibilityInfo} = await import('react-native');
Object.assign(AccessibilityInfo, {isScreenReaderEnabled: async () => false, addEventListener: () => ({remove() {}})});
const {default: App} = await import('../src/App.tsx');
test.after(() => hooks.deregister());

const owner = {name: 'sol', color: 'red', isActive: true, tableau: [], tags: {}, terraformRating: 20,
  megacredits: 33, steel: 8, steelValue: 2, titanium: 3, titaniumValue: 3, plants: 3, energy: 0, heat: 3,
  megacreditProduction: 0, steelProduction: 1, titaniumProduction: 0, plantProduction: 3, energyProduction: 0, heatProduction: 2};
const rival = {...owner, name: 'luna', color: 'blue', isActive: false};
const land = {id: '14', a9: 'C1', spaceType: 'land', bonus: [1]};
const project = {type: 'projectCard', title: 'Standard projects', buttonLabel: 'Build',
  cards: [{name: 'City', calculatedCost: 25, standardProjectCanPayWith: {}, stage: true}]};
const before = {
  marker: '6:2:v2', requestId: 'build', color: 'red', thisPlayer: owner, players: [owner, rival],
  waitingFor: {type: 'or', title: 'Take your first action', buttonLabel: 'Choose', options: [project]},
  cardsInHand: [{name: 'Mine'}], preludeCardsInHand: [], draftedCards: [], dealtProjectCards: [],
  game: {phase: 'action', generation: 1, gameOptions: {boardName: 'Tharsis', showVP: 'none'}, passedPlayers: [],
    spaces: [land], temperature: -30, oxygenLevel: 0, oceans: 0, milestones: [], awards: []},
};
const paid = {...owner, megacredits: 8, megacreditProduction: 1};
const city = {...land, color: 'red', tileType: 2, placement: {event: '1:8:14', actor: 'red', source: 'City', tileType: 2}};
const after = {...before, marker: '8:2:v2', requestId: 'next', thisPlayer: paid, players: [paid, rival],
  waitingFor: {type: 'option', title: 'Gain heat', buttonLabel: 'Continue'},
  cardsInHand: [...before.cardsInHand, {name: 'Power Grid'}], game: {...before.game, spaces: [city]}};
const start = {type: 'or', index: 0, response: {type: 'projectCard', card: 'City', payment: {...emptyPayment(), megacredits: 25}}};
const actions = [start, {type: 'space', spaceId: '14'}];
const label = (node: Element) => node.getAttribute('aria-label')!;

async function buildCity(t: TestContext, reply = after) {
  await bundledArt(t);
  t.mock.timers.enable({apis: ['Date', 'setTimeout'], now: Date.now()});
  const paths: string[] = [];
  const moves: unknown[] = [];
  const next = Promise.withResolvers<Response>();
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    const path = new URL(url).pathname;
    paths.push(path);
    const body = JSON.parse(String(init.body));
    switch (path) {
    case '/home': return Response.json({name: 'sol', marker: 'home', beta: true,
      games: [{id: 'one', title: 'one', joined: true, names: [], turn: true}]});
    case '/changes': return new Promise<Response>(() => {});
    case '/view': return Response.json(before);
    case '/preview': return Response.json(body.actions.length === 1 ?
      {prompt: {type: 'space', title: 'Place a city', buttonLabel: 'Place', spaces: ['14']}} : {boundary: 'draw'});
    case '/move':
      moves.push(body);
      return moves.length === 1 ? Response.json(reply) : next.promise;
    case '/activity': return Response.json([]);
    default: throw Error(path);
    }
  });
  const ui = await draw(t, h(App));
  const {tap, get, id} = ui;
  const tick = (ms: number) => act(() => t.mock.timers.tick(ms));
  const press = (name: string) => act(() => {
    const button = native(id(name));
    assert.ok(!Reflect.get(button, 'disabled'), name);
    Reflect.get(button, 'onPress')({nativeEvent: {timestamp: Date.now()}});
  });
  function silent() {
    assert.ok(!get('[data-id^="move."], [aria-label*="change in "], [aria-label*="New in Hand"], [aria-label*="Just placed"]'));
  }
  await tap(get('[aria-label^="Open one,"]'));
  await tap('option.0');
  await tap('select.City');
  await tick(500);
  await press('turn.submit');
  await act(() => measure(id('map.board'), 343, 390));
  await tap('map.14');
  await tick(500);
  await press('stage.next');
  silent();
  await tick(500);
  await press('stage.confirm');
  assert.deepEqual(moves, [{id: 'one', requestId: 'build', action: {type: 'staged', actions}}]);
  assert.deepEqual(paths, ['/home', '/changes', '/view', '/changes', '/preview', '/preview', '/move', '/changes']);
  assert.ok(id('turn.submit'));
  return {...ui, paths, moves, next, tick, press, silent};
}

test('one City reply shares a deadline across Turn, Hand and Mars without interrupting a swipe', async t => {
  const {tap, id, get, text, tick, paths, silent} = await buildCity(t);
  const money = () => label(get('[aria-label^="Megacredits, stock"]'));
  assert.match(money(), /stock 8, production \+1, change in stock −25, production \+1/);
  const layout = () => ['game.stock', 'game.stats', 'turn.scroll', 'turn.actions', 'turn.submit', 'game.tabs']
    .map(name => native(id(name)).style);
  const active = layout();
  await act(() => {
    measure(id('move.line'), 327, 22);
    measure(id('move.resources'), 144, 16);
    measure(id('move.tiles'), 80, 18);
  });
  assert.match(text(id('move.line')), /−25 M€.*\+1City at C1/);
  assert.ok(id('move.resources').querySelector('[data-art="production box"]'));
  assert.ok(id('move.resources').querySelector('[data-art="megacredits"]'));
  assert.doesNotMatch(text(), /Power Grid/);
  assert.ok(id('details.Power Grid').closest('[aria-hidden="true"]'));
  assert.ok(!get('[aria-label*="New in Hand"]'));
  await tick(900);
  await tap('tab.2');
  const hand = id('cards.scroll');
  assert.match(label(id('details.Power Grid')), /New in Hand/);
  assert.doesNotMatch(label(id('details.Mine')), /New in Hand/);
  assert.ok(!id('move.line'));
  await openBoard(tap, 'blue');
  silent();
  assert.doesNotMatch(text(), /Power Grid/);
  assert.ok(id('details.Power Grid').closest('[aria-hidden="true"]'));
  await tap('tab.2');
  await tick(900);
  await tap('tab.1');
  assert.ok(!get('[aria-label*="New in Hand"]'));
  assert.match(label(id('map.14')), /C1.*City.*Just placed/);
  assert.equal(paths.includes('/activity'), false);
  await tap('tab.3');
  silent();
  assert.match(text(), /No activity yet/);
  await tap('tab.1');
  await tap(get('[aria-label="Zoom"]'));
  const map = id('mars.scroll');
  map.scrollTop = 95;
  Object.assign(map, {scrollTo: () => assert.fail('expiry moved Mars')});
  await tick(1199);
  await tap('tab.2');
  assert.match(label(id('details.Power Grid')), /New in Hand/);
  assert.ok(!get('[aria-label*="Just placed"]'));
  await tap('tab.1');
  assert.match(label(id('map.14')), /Just placed/);
  assert.match(money(), /change in stock −25, production \+1/);
  let root: Element = id('game.tabs');
  while (!Reflect.get(native(root), 'onResponderRelease')) root = root.parentElement!;
  function fire(name: string, pageX: number) {
    const point = {pageX, pageY: 230, identifier: 1, timestamp: Date.now()};
    return Reflect.get(native(root), name)({nativeEvent: {...point, touches: name === 'onResponderRelease' ? [] : [point]}});
  }
  fire('onTouchStartCapture', 210);
  fire('onTouchStart', 210);
  assert.ok(fire('onMoveShouldSetResponderCapture', 120));
  fire('onResponderGrant', 120);
  await tick(1);
  silent();
  assert.ok(Reflect.get(native(id('tab.1')), 'accessibilityState').selected);
  await act(() => fire('onResponderRelease', 110));
  assert.ok(Reflect.get(native(id('tab.2')), 'accessibilityState').selected);
  assert.equal(id('cards.scroll'), hand);
  silent();
  await tap('tab.1');
  assert.equal(id('mars.scroll'), map);
  assert.ok(get('[aria-label="Fit"]'));
  assert.equal(map.scrollTop, 95);
  await tap('tab.0');
  assert.deepEqual(layout(), active);
  assert.equal(money(), 'Megacredits, stock 8, production +1');
  silent();
  await tap('tab.3');
  assert.deepEqual(paths.slice(8), ['/activity']);
});

test('the next press at 350 ms replaces City and survives the old deadline', async t => {
  const {get, tick, press, moves, next, silent} = await buildCity(t);
  assert.ok(get('[aria-label*="stock −25"]'));
  await tick(350);
  await press('turn.submit');
  assert.deepEqual(moves[1], {id: 'one', requestId: 'next', action: {type: 'option'}});
  silent();
  const warmer = {...paid, heat: 5};
  await act(async () => next.resolve(Response.json({...after, marker: '9:2:v2', requestId: 'again',
    thisPlayer: warmer, players: [warmer, rival]})));
  await tick(2650);
  assert.ok(get('[aria-label*="change in stock +2"]'));
  assert.ok(!get('[aria-label*="stock −25"]'));
  await tick(350);
  silent();
  assert.equal(moves.length, 2);
});

test('one extra revision accepts the same City without marking any surface', async t => {
  const {tap, id, get, silent} = await buildCity(t, {...after, marker: '9:2:v2'});
  assert.ok(get('[aria-label="Megacredits, stock 8, production +1"]'));
  silent();
  await tap('tab.2');
  assert.ok(id('details.Power Grid'));
  silent();
  await tap('tab.1');
  assert.match(label(id('map.14')), /C1.*City/);
  silent();
});
