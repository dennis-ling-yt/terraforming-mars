import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
import {test, type TestContext} from 'node:test';
import {setImmediate as settle} from 'node:timers/promises';
import {act, createElement as h} from 'react';
import {draw, native} from './draw.ts';
import {bundledArt} from './bundledArt.ts';

const listeners = new Set<(state: string) => void>();
const alerts = {open(_table: string) {}};
Object.assign(globalThis, {listeners, alerts});
window.HTMLElement.prototype.scrollTo = () => {};
const modules: Record<string, string> = {
  'react-native': `
    export const Linking = {}, Clipboard = {}, KeyboardAvoidingView = p => p.children;
    export const AppState = {currentState: 'active', addEventListener(_, fn) {
      listeners.add(fn);
      return {remove: () => listeners.delete(fn)};
    }};
  `,
  'react-native-safe-area-context': 'export const SafeAreaProvider = p => p.children, SafeAreaView = SafeAreaProvider',
  'expo': 'export const uuid = {}',
  'expo-status-bar': 'export const StatusBar = () => null',
  'expo-font': 'export const useFonts = () => [true]',
  'expo-secure-store': 'export const getItemAsync = async () => "local", setItemAsync = async () => {}, deleteItemAsync = async () => {}',
  './alerts': `
    export const permissionDenied = async () => false, authorizedDevice = async () => null,
      register = async () => {}, listen = fn => {alerts.open = fn; return () => {};}, watchDevice = () => () => {};
  `,
};
const hooks = registerHooks({
  resolve(name, context, next) {
    if (!Object.hasOwn(modules, name)) return next(name, context);
    const base = name.startsWith('react-native') ? 'export * from ' + JSON.stringify(next(name, context).url) + ';' : '';
    return {shortCircuit: true, url: 'data:text/javascript,' + encodeURIComponent(base + modules[name])};
  },
});
export const {default: App} = await import('../src/App.tsx');
const {AccessibilityInfo} = await import('react-native');
test.after(() => hooks.deregister());

export const here = {id: 'one', title: 'First', host: 'sol', joined: true, muted: false, phase: 'action', generation: 2, turn: false,
  names: [{name: 'sol', joined: 1}, {name: 'luna', joined: 1}]};
export const next = {...here, id: 'two', title: 'Second', turn: true, generation: 4,
  names: [{name: 'sol', joined: 1}, {name: 'terra', joined: 1}]};
export const home = {name: 'sol', marker: 'home', games: [here, next]};
const owner = {name: 'sol', color: 'red', isActive: true, tableau: [], tags: {}, terraformRating: 20,
  megacredits: 33, steel: 8, steelValue: 2, titanium: 3, titaniumValue: 3, plants: 3, energy: 0, heat: 3,
  megacreditProduction: 0, steelProduction: 1, titaniumProduction: 0, plantProduction: 3, energyProduction: 0, heatProduction: 2};
const rival = {...owner, name: 'luna', color: 'blue', isActive: false};
export const before = {
  marker: '6:2:v2', requestId: 'gain', color: 'red', thisPlayer: owner, players: [owner, rival],
  waitingFor: {type: 'option', title: 'Gain heat', buttonLabel: 'Play'},
  cardsInHand: [], preludeCardsInHand: [], draftedCards: [], dealtProjectCards: [], dealtPreludeCards: [], dealtCorporationCards: [],
  game: {phase: 'action', generation: 2, gameOptions: {boardName: 'Tharsis', showVP: 'none'}, passedPlayers: [],
    spaces: [], temperature: -30, oxygenLevel: 0, oceans: 0, milestones: [], awards: []},
};
const inactive = {...owner, isActive: false, heat: 5};
export const waiting = {...before, marker: '7:2:v2', waitingFor: undefined, requestId: undefined,
  thisPlayer: inactive, players: [{...rival, isActive: true}, inactive]};
const green = {...owner, color: 'green'};
export const destination = {...before, marker: '15:2:v2', requestId: 'other', color: 'green',
  thisPlayer: green, players: [{...rival, name: 'terra'}, green], game: {...before.game, generation: 4},
  waitingFor: {...before.waitingFor, title: 'Gain plants', buttonLabel: 'Take plants'}};

let time = Date.now();
export async function app(t: TestContext, lobby: object = home) {
  await bundledArt(t);
  const announcements: string[] = [];
  AccessibilityInfo.announceForAccessibilityWithOptions = (message, options) => {
    assert.ok(options.queue);
    announcements.push(message);
  };
  t.mock.timers.enable({apis: ['Date', 'setTimeout'], now: Date.now()});
  const calls: {path: string; body: object; signal: AbortSignal; reply: (data: unknown, status?: number) => void; fail: () => void}[] = [];
  t.mock.method(globalThis, 'fetch', (url: string, init: RequestInit) => new Promise<Response>((resolve, reject) => {
    calls.push({path: new URL(url).pathname, body: JSON.parse(String(init.body)), signal: init.signal!,
      reply: (data, status = 200) => resolve(Response.json(data, {status})), fail: () => reject(new Error('Aborted'))});
  }));
  const ui = await draw(t, h(App));
  const run = async (job: () => void) => {
    await act(async () => {job(); await settle();});

    // A finished check cancels the reads it no longer needs.
    for (const call of calls.filter(call => call.signal.aborted && call.path !== '/changes')) calls.splice(calls.indexOf(call), 1);
  };
  function take(path: string) {
    const call = calls.shift();
    assert.equal(call?.path, path);
    return call!;
  }
  const reply = (path: string, value: unknown, status = 200) => run(() => take(path).reply(value, status));
  const button = (name: string) => ui.get('[aria-label="' + name + '"]');
  function advanceInput(ms: number) {
    time = Math.max(time, Date.now()) + ms;
    return time;
  }
  const press = (target: HTMLElement) => run(() => {
    assert.ok(target);
    assert.ok(!Reflect.get(native(target), 'disabled'));
    Reflect.get(native(target), 'onPress')({nativeEvent: {timestamp: advanceInput(500), pageX: 310, pageY: 535}});
  });
  async function open(view: object = before, title = 'First') {
    const watch = take('/changes');
    await press(ui.get('[aria-label^="Open ' + title + ',"]'));
    assert.ok(watch.signal.aborted);
    await reply('/view', view);
  }
  async function submit() {
    const watch = take('/changes');
    await press(ui.id('turn.submit'));
    assert.ok(watch.signal.aborted);
    return take('/move');
  }
  await reply('/home', lobby);
  return {...ui, calls, run, take, reply, button, press, open, submit, advanceInput, announcements};
}
