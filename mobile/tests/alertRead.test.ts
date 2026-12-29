import type {PlayerView} from '../src/game.ts';
import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
import {test, type TestContext} from 'node:test';
import {act, createElement as h, Fragment} from 'react';
import {draw, native} from './draw.ts';
import {bundledArt} from './bundledArt.ts';
import {pressGuard} from '../src/turnDraft.ts';

const players = ['red'].map((color, index) => ({
  color, name: 'Player ' + index, tableau: [], tags: {}, terraformRating: 26, needsToDraft: true,
  megacredits: 108, megacreditProduction: -3, steel: 12, steelValue: 3,
}));
const cards = ['Birds'].map(name => ({name}));
const prompt = {
  type: 'card', buttonLabel: 'Select', optional: false, min: 1, max: 1, cards,
  title: {message: 'Select a card to keep and pass the rest to ${0}', data: [{type: 2, value: 'blue'}]},
};
const view = {
  marker: 'start', requestId: 'pick', players, color: 'red', thisPlayer: players[0], waitingFor: prompt,
  draftedCards: [], dealtProjectCards: [], preludeCardsInHand: [], cardsInHand: [],
  game: {phase: 'drafting', generation: 2, temperature: -14, oxygenLevel: 0, oceans: 9,
    gameOptions: {boardName: 'Tharsis'}, passedPlayers: [], spaces: [], milestones: [], awards: []},
} as unknown as PlayerView;
const alerts = {open(_table: string) {}};
Object.assign(globalThis, {alerts});
window.HTMLElement.prototype.scrollTo = () => {};
const modules: Record<string, string> = {
  'react-native': `
    export const Linking = {}, Clipboard = {}, KeyboardAvoidingView = p => p.children;
    export const AppState = {currentState: 'active', addEventListener: () => ({remove() {}})};
  `,
  'react-native-safe-area-context': 'export const SafeAreaProvider = p => p.children, SafeAreaView = SafeAreaProvider',
  'expo': 'export const uuid = {}',
  'expo-status-bar': 'export const StatusBar = () => null',
  'expo-font': 'export const useFonts = () => [true]',
  'expo-secure-store': 'export const getItemAsync = async () => "local", setItemAsync = async () => {}, deleteItemAsync = async () => {}',
  './alerts': `
    export const permissionDenied = async () => false, authorizedDevice = async () => null,
      register = async () => {}, listen = fn => { alerts.open = fn; return () => {}; }, watchDevice = () => () => {};
  `,
};
const hooks = registerHooks({
  resolve(name, context, next) {
    if (!Object.hasOwn(modules, name)) return next(name, context);
    const base = name.startsWith('react-native') ? 'export * from ' + JSON.stringify(next(name, context).url) + ';' : '';
    return {shortCircuit: true, url: 'data:text/javascript,' + encodeURIComponent(base + modules[name])};
  },
});
const {default: App} = await import('../src/App.tsx');
test.after(() => hooks.deregister());

async function open(t: TestContext) {
  await bundledArt(t);
  t.mock.timers.enable({apis: ['setTimeout']});
  const home = {name: 'sol', marker: 'lobby', games: [{id: 'one', title: 'one', joined: true, names: [], turn: true}]};
  const server = {next: async () => Response.json(view)};
  t.mock.method(globalThis, 'fetch', async (url: string) => {
    switch (new URL(url).pathname) {
    case '/home': return Response.json(home);
    case '/changes': return new Promise<Response>(() => {});
    case '/view': return server.next();
    default: throw new Error('Unexpected request');
    }
  });
  const ui = await draw(t, h(App));
  await ui.tap('lobby.open');
  await ui.tap('select.Birds');
  return {...ui, server};
}

test('an incoming game alert cannot show a submitting spinner on an existing Draft', async t => {
  const {id, server, text} = await open(t);
  const held = Promise.withResolvers<Response>();
  server.next = () => held.promise;
  await act(async () => alerts.open('one'));
  const button = native(id('turn.submit'));
  assert.ok(Reflect.get(button, 'disabled'));
  assert.ok(!Reflect.get(button, 'accessibilityState')?.busy);
  assert.equal(text(id('turn.submit')), 'Draft');
  await act(async () => held.resolve(Response.json(view)));
  assert.ok(!Reflect.get(native(id('turn.submit')), 'disabled'));
});

test('a warning absorbs a second tap over the card but allows another target and later inspection', async t => {
  const {id, server, get} = await open(t);
  server.next = async () => Response.json({message: 'Refresh failed'}, {status: 503});
  await act(async () => Reflect.get(native(id('turn.scroll')), 'refreshControl').props.onRefresh());
  const notice = get('[aria-label="Refresh failed"]');
  const touch = (pageX: number, after: number) => ({nativeEvent: {timestamp: 8000 + after, pageX, pageY: 540}});
  await act(() => Reflect.get(native(notice), 'onPress')(touch(75, 0)));
  assert.ok(!get('[aria-label="Refresh failed"]'));
  const blocked = (x: number, ms: number) => pressGuard.captureRepeat(touch(x, ms) as Parameters<typeof pressGuard.captureRepeat>[0]);
  assert.ok(blocked(75, 120));
  assert.ok(!blocked(180, 120));
  assert.ok(!blocked(75, 500));
});

test('a failed alert for this table cannot release Draft until its view recovers', async t => {
  const {id, server} = await open(t);
  const recovery = Promise.withResolvers<Response>();
  let reads = 0;
  server.next = async () => ++reads === 1 ? Response.json({message: 'Refresh failed'}, {status: 503}) : recovery.promise;
  await act(async () => alerts.open('one'));
  assert.ok(Reflect.get(native(id('turn.submit')), 'disabled'));
  assert.equal(reads, 2);
  await act(async () => recovery.resolve(Response.json(view)));
  assert.ok(!Reflect.get(native(id('turn.submit')), 'disabled'));
  assert.ok(Reflect.get(native(id('select.Birds')), 'accessibilityState').checked);
});

test('a held read ends during the next drag without hiding its ring or announcing two updates', async t => {
  const {main, id, server, render} = await open(t);
  const held = Promise.withResolvers<Response>();
  server.next = () => held.promise;
  const list = () => native(id('turn.scroll'));
  const event = {nativeEvent: {contentOffset: {y: -100}}};
  const drag = async () => {
    await act(() => Reflect.get(list(), 'onScrollBeginDrag')(event));
    await act(() => Reflect.get(list(), 'onScroll')(event));
  };
  const updates = () => Array.from(main.querySelectorAll('[aria-label="Updating game"]'))
    .filter(node => !node.closest('[hidden], [aria-hidden="true"]'));
  await drag();
  await act(() => Reflect.get(list(), 'onScrollEndDrag')(event));
  await act(() => t.mock.timers.tick(400));
  assert.equal(updates().length, 1);
  await drag();
  await act(async () => held.resolve(Response.json(view)));
  assert.equal(updates().length, 0);
  const control = Reflect.get(list(), 'refreshControl');
  await render(h(Fragment, null, h(App), control));
  assert.ok(id('turn.scroll'));
  const indicator = Reflect.get(main.lastElementChild!, 'props');
  assert.equal(indicator.animating, true);
  assert.equal(indicator['aria-hidden'], true);
  assert.notEqual(indicator.color, 'transparent');
  assert.ok(indicator.style.transform[0].translateY >= -50);
});
