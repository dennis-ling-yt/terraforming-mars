import assert from 'node:assert/strict';
import {createRequire, registerHooks} from 'node:module';
import {test, type TestContext} from 'node:test';
import {setImmediate as settle} from 'node:timers/promises';
import React, {act} from 'react';
import {transpile} from './transpile.ts';
import type {Home, Table} from '../src/client.ts';

// Render the actual app, session, request and Activity code with the native
// controls replaced by their props. Delayed replies deliberately ignore abort.
const require = createRequire(import.meta.url);
const {JSDOM} = require('jsdom');
const {window} = new JSDOM('<main></main>');
const ui = {
  listeners: new Set<(state: string) => void>(),
  launchStates: [] as string[],
  reminder: '',
  lobby: {} as {home: Home; busy: boolean; open: (table: Table) => void; retry: () => void; create: () => void},
  play: {} as React.ComponentProps<typeof import('../src/Play').default>,
  mount: {},
  useRef: React.useRef,
  use: React.use,
  LoadGame: {} as typeof import('../src/navigation').LoadGame,
  loadGame: undefined as ((signal: AbortSignal) => Promise<string>) | undefined,
  tools: new Map<string, () => void>(),
  removeDevice: () => {},
  fonts: true,
};
Object.assign(globalThis, {window, document: window.document, IS_REACT_ACT_ENVIRONMENT: true, ui});
const {createRoot} = require('react-dom/client');
const mocks: Record<string, string> = {
  'react-native': `
    export const AppState = {
      get currentState() {return ui.launchStates.shift() ?? 'active';},
      addEventListener(_, fn) {
        ui.listeners.add(fn);
        return {remove: () => ui.listeners.delete(fn)};
      },
    };
    export const Platform = {OS:'ios'}, useWindowDimensions = () => ({width:440, fontScale:1});
    export function Pressable(p) {
      if (p.testID?.startsWith("reminder.") && p["aria-checked"]) ui.reminder = p.testID;
      return p.children;
    }
    export const View = p => p.children, Text = View, ScrollView = View,
      KeyboardAvoidingView = View, Modal = p => p.visible && p.children,
      ActivityIndicator = () => null, TextInput = ActivityIndicator;
    export const StyleSheet = {flatten: style => Object.assign({}, ...[style].flat(Infinity)), create: styles => styles}, AccessibilityInfo = {}, Keyboard = {dismiss() {}}, Linking = {};
  `,
  'react-native-safe-area-context': 'export const SafeAreaProvider = p => p.children, SafeAreaView = SafeAreaProvider',
  'expo-status-bar': 'export const StatusBar = () => null',
  'expo': 'export const uuid = {namespace: {}, v5: () => "test"}',
  'expo-secure-store': `
    export const getItemAsync = async () => "local", deleteItemAsync = async () => {}, setItemAsync = async () => {};
  `,
  './alerts': `
    export const permissionDenied = async () => false, authorizedDevice = async () => null,
      register = async () => {}, listen = () => () => {};
    export function watchDevice(update) {
      ui.removeDevice = () => update(null);
      return () => { ui.removeDevice = () => {}; };
    }
  `,
  '@expo/vector-icons/Ionicons': 'export default () => null',
  'expo-font': 'export const useFonts = () => [ui.fonts]',
  './boardArt': 'export const boardArt = {font: 1}',
  './UI': `
    export {Pressable as Control} from 'react-native';
    export const styles = {}, c = {}, Tool = p => { ui.tools.set(p.label, p.onPress); return null; },
      Button = Tool, Backdrop = () => null, Banner = Tool, Field = Tool, Toggle = Tool;
  `,
  './CardRow': 'export const CardRow = () => null',
  './ActivityLine': 'export default () => null',
  './ActionResults': `
    export const actionCard = () => undefined, describedAction = () => false;
    export const ActionResults = () => null, Tile = () => null;
  `,
  './NamedPlayer': 'export const NamedPlayer = () => null',
  './StockTable': `
    export const UnderStock = p => p.children;
    export class StockState {subscribe = () => () => undefined; set() {}}
  `,
  './Play': 'export default function Play(p) { ui.play = p; ui.loadGame = ui.use(ui.LoadGame); ui.mount = ui.useRef({}).current; return p.notice; }',
  './LobbyView': 'export const CopyButton = () => null, Lobby = p => { ui.lobby = p; return null; }',
};
const hooks = registerHooks({
  resolve(name, context, next) {
    if (Object.hasOwn(mocks, name)) {
      return {shortCircuit: true, url: 'data:text/javascript,' + encodeURIComponent(mocks[name])};
    }
    if (name === './Phone' || name === './Activity' || name === './DraftOptions') return next(name + '.tsx', context);
    return next(name.startsWith('./') && !name.includes('.', 2) ? name + '.ts' : name, context);
  },
  load(url, context, next) {
    if (!url.endsWith('.tsx')) return next(url, context);
    return {shortCircuit: true, format: 'module', source: transpile(url)};
  },
});
const {default: App} = await import('../src/App.tsx');
ui.LoadGame = (await import('../src/navigation.ts')).LoadGame;
test.after(() => hooks.deregister());

const games = ['one', 'two'].map(id => ({id, joined: true, title: id, names: []}));
const home = {name: 'sol', games, pilot: true, marker: 'lobby'};
function view(marker: string, generation = 1) {
  return {marker, color: 'red', requestId: 'choice', thisPlayer: {name: 'sol', color: 'red'},
    players: [{name: 'sol', color: 'red'}],
    game: {generation, phase: 'action'}, waitingFor: {type: 'card'}};
}

async function render(t: TestContext, initial: object = home, status = 200) {
  t.mock.timers.enable({apis: ['setTimeout', 'Date']});
  const calls: {path: string; body: {id?: string; marker?: string; generation?: number; base?: string};
    signal: AbortSignal; reply: (value: unknown, status?: number) => void}[] = [];
  t.mock.method(globalThis, 'fetch', (url: string, init: RequestInit) =>
    new Promise<Response>(resolve => calls.push({
      path: new URL(url).pathname, body: JSON.parse(String(init.body)), signal: init.signal!,
      reply: (value, status = 200) => resolve(Response.json(value, {status})),
    })));
  const root = createRoot(window.document.querySelector('main'));
  t.after(async () => {
    await act(() => root.unmount());
    assert.equal(ui.listeners.size, 0);
  });
  const run = async (fn: () => void) => act(async () => { fn(); await settle(); });
  function take(path: string) {
    const call = calls.shift();
    assert.equal(call?.path, path);
    return call!;
  }
  const respond = (path: string, value: unknown, status = 200) => run(() => take(path).reply(value, status));
  const state = (value: string) => run(() => ui.listeners.forEach(fn => fn(value)));
  const tick = (ms: number) => run(() => t.mock.timers.tick(ms));
  async function open(index = 0) {
    const lobby = take('/changes');
    await run(() => ui.lobby.open(ui.lobby.home.games[index]));
    assert.ok(lobby.signal.aborted);
    await respond('/view', view('start'));
  }
  await run(() => root.render(React.createElement(App)));
  await respond('/home', initial, status);
  return {run, take, respond, state, tick, open, calls};
}

test('the lobby loads while the fonts do, and nothing shows before both', async t => {
  t.mock.timers.enable({apis: ['setTimeout', 'Date']});
  const paths: string[] = [];
  t.mock.method(globalThis, 'fetch', async (url: string) => {
    paths.push(new URL(url).pathname);
    return paths.length === 1 ? Response.json(home) : new Promise(() => {});
  });
  ui.fonts = false;
  Object.assign(ui, {lobby: undefined});
  const root = createRoot(window.document.querySelector('main'));
  t.after(() => {
    ui.fonts = true;
    return act(() => root.unmount());
  });
  await act(async () => {root.render(React.createElement(App)); await settle();});
  assert.equal(paths[0], '/home');
  assert.equal(ui.lobby as unknown, undefined);
  ui.fonts = true;
  await act(async () => {root.render(React.createElement(App)); await settle();});
  assert.equal(ui.lobby.home.name, 'sol');
  assert.equal(paths.filter(path => path === '/home').length, 1);
});

test('a burst catches up from the applied view and stops on the final board', async t => {
  const {open, respond, take, calls, run} = await render(t);
  await open();
  await respond('/changes', {changed: true});
  await respond('/view', view('next'));
  assert.equal(ui.play.view.marker, 'next');
  const check = take('/changes');
  assert.deepEqual(check.body, {id: 'one', marker: 'next'});
  await run(() => check.reply({changed: true}));
  await respond('/view', {...view('end'), game: {phase: 'end'}, waitingFor: undefined});
  assert.equal(ui.play.view.game.phase, 'end');
  assert.equal(calls.length, 0);
});

test('a finished game loads its own record, and an ended session asks for a new sign-in', async t => {
  const {open, respond, run, take} = await render(t);
  await open(1);
  await respond('/changes', {changed: true});
  await respond('/view', {...view('end'), game: {phase: 'end'}, waitingFor: undefined, copy: true});
  const {signal} = new AbortController();
  const load = () => {
    const answer = ui.loadGame!(signal);
    answer.catch(() => {});
    return answer;
  };
  const first = load();
  const call = take('/record');
  assert.deepEqual(call.body, {id: 'two'});
  call.reply({text: 'whole game'});
  assert.equal(await first, 'whole game');
  const failed = load();
  await respond('/record', {}, 503);
  await assert.rejects(failed);
  assert.doesNotMatch(window.document.body.textContent, /Welcome back/);
  const last = load();
  await run(() => take('/record').reply({}, 401));
  await assert.rejects(last);
  assert.match(window.document.body.textContent, /Welcome back/);
});

test('a check that finds the same game renders nothing and keeps its moves', async t => {
  const {run, respond, open, calls, tick, state} = await render(t);
  await open();
  const before = ui.play;
  await respond('/changes', {changed: true});
  await respond('/view', view('start'));
  assert.equal(ui.play, before);
  await tick(1000);
  await respond('/changes', {changed: true});
  await respond('/view', {...view('next'), players: [{name: 'sol', color: 'red'}, {name: 'eli', color: 'blue'}]});
  assert.notEqual(ui.play.view, before.view);
  assert.equal(ui.play.view.thisPlayer, before.view.thisPlayer, 'unchanged parts stay the same objects');
  assert.equal(ui.play.view.players[0], before.view.players[0]);
  await run(() => {void ui.play.onSubmit({type: 'card', cards: []}, 'Choose');});
  assert.deepEqual(calls.filter(call => call.path === '/move').length, 1);
  await state('background');
});

test('background cancels a read, resume and reconnect catch up once, and late errors cannot sign out', async t => {
  const {open, respond, take, state, tick, run, calls} = await render(t);
  await open();
  await respond('/changes', {changed: true});
  const old = take('/view');
  await state('background');
  assert.ok(old.signal.aborted);
  await tick(60000);
  assert.equal(calls.length, 0);
  await state('active');
  await state('active');
  await respond('/view', {}, 503);
  await tick(1000);
  await respond('/view', view('fresh'));
  await run(() => old.reply({}, 401));
  assert.equal(ui.play.view.marker, 'fresh');
  await respond('/changes', {changed: true});
  const late = take('/view');
  await run(ui.play.onBack);
  await respond('/home', home);
  await open(1);
  await run(() => late.reply(view('old-table')));
  assert.equal(take('/changes').body.id, 'two');
  assert.equal(ui.play.view.marker, 'start');
});

for (const status of [200, 409, 504]) {
  test('a submit takes priority over a read and survives resume, status ' + status, async t => {
    const {open, respond, take, run, state, tick, calls} = await render(t);
    await open();
    await respond('/changes', {changed: true});
    const old = take('/view');
    const submit = ui.play.onSubmit;
    await run(() => {
      submit({type: 'option'}, 'Play');
      submit({type: 'option'}, 'Play');
    });
    assert.ok(old.signal.aborted);
    const move = take('/move');
    await state('background');
    await state('active');
    await run(() => old.reply(view('stale')));
    assert.equal(ui.play.view.marker, 'start');
    assert.equal(calls.length, 0);
    assert.equal(move.signal.aborted, false);
    await run(() => move.reply(view('accepted'), status));
    if (status === 409) await respond('/view', {}, 503);
    if (status !== 200) {
      assert.ok(ui.play.confirmMove);
      await respond('/view', {}, 503);
      await tick(1000);
    }
    await respond('/view', view('start'));
    assert.equal(ui.play.confirmMove, undefined);
    await respond('/changes', {changed: true});
    await respond('/view', view('later'));
    assert.equal(ui.play.view.marker, 'later');
    if (status !== 200) assert.match(window.document.body.textContent, /still pending/);
    assert.deepEqual(calls.map(call => call.path), ['/changes']);
  });
}

test('manual refresh cancels the check, a current 401 signs out', async t => {
  const {open, respond, take, run, calls} = await render(t);
  await open();
  const watch = take('/changes');
  await run(() => { void ui.play.onRefresh(); });
  assert.ok(watch.signal.aborted);
  await respond('/view', view('manual'));
  await respond('/changes', {message: 'Session expired'}, 401);
  assert.match(window.document.body.textContent, /Session expired/);
  assert.equal(calls.length, 0);
});

test('a restored view clears a failed manual refresh but keeps a validation error', async t => {
  const {open, respond, run, take, state} = await render(t);
  await open();
  take('/changes');
  await run(() => { void ui.play.onRefresh(); });
  await respond('/view', {message: 'Offline'}, 503);
  assert.match(window.document.body.textContent, /Offline/);
  await respond('/view', view('start'));
  assert.doesNotMatch(window.document.body.textContent, /Offline/);
  take('/changes');
  await state('background');
  await state('active');
  await respond('/view', view('fresh'));
  assert.doesNotMatch(window.document.body.textContent, /Offline/);
  take('/changes');
  await run(() => ui.play.onSubmit({type: 'option'}, 'Play'));
  await respond('/move', {message: 'Invalid choice'}, 400);
  await respond('/changes', {changed: true});
  await respond('/view', view('again'));
  assert.match(window.document.body.textContent, /Invalid choice/);
});

test('a delayed lobby result cannot reopen the list after sign out', async t => {
  const {respond, take, run, calls} = await render(t);
  await respond('/changes', {changed: true});
  const old = take('/home');
  await run(ui.tools.get('Settings')!);
  assert.ok(old.signal.aborted);
  await run(ui.tools.get('Sign out')!);
  await respond('/logout', {});
  await run(() => old.reply(home));
  assert.match(window.document.body.textContent, /Welcome back/);
  assert.equal(calls.length, 0);
});

test('expiration during recovery of a lost submit signs out without replaying it', async t => {
  const {open, respond, run, take, calls} = await render(t);
  await open();
  take('/changes');
  await run(() => ui.play.onSubmit({type: 'option'}, 'Play'));
  await respond('/move', {}, 504);
  await respond('/view', {message: 'Sign in again'}, 401);
  assert.match(window.document.body.textContent, /Sign in again/);
  assert.equal(calls.length, 0);
});

test('resuming from offline startup restores the session with one read', async t => {
  const {state, respond, calls} = await render(t, {}, 503);
  await state('background');
  await state('active');
  await respond('/home', home);
  assert.deepEqual(calls.map(call => call.path), ['/changes']);
});

test('resuming on New game keeps the form and does not reload My games twice on Back', async t => {
  const {run, respond, state, take, calls} = await render(t);
  take('/changes');
  await run(ui.lobby.create);
  await state('background');
  await state('active');
  assert.equal(calls.length, 0);
  await run(ui.tools.get('Back to games')!);
  await respond('/home', home);
  assert.deepEqual(calls.map(call => call.path), ['/changes']);
});

test('a launch becoming active before subscription starts a single check', async t => {
  ui.launchStates.push('inactive', 'active');
  const {calls} = await render(t);
  assert.deepEqual(calls.map(call => call.path), ['/changes']);
});

test('expired Activity on a finished board returns to sign in and stops retries', async t => {
  const {open, respond, run, tick, calls} = await render(t);
  await open();
  await respond('/changes', {changed: true});
  await respond('/view', {...view('end'), game: {phase: 'end', generation: 3}});
  await run(ui.play.onActivity);
  await respond('/activity', {message: 'Sign in again'}, 401);
  assert.match(window.document.body.textContent, /Sign in again/);
  await tick(30000);
  assert.equal(calls.length, 0);
});

test('a finished board checks the session once on return without an idle watch', async t => {
  const {open, respond, state, tick, calls} = await render(t);
  await open();
  const final = {...view('end'), game: {phase: 'end', generation: 3}};
  await respond('/changes', {changed: true});
  await respond('/view', final);
  await state('background');
  await state('active');
  await respond('/view', final);
  await tick(90000);
  assert.equal(calls.length, 0);
});

test('leaving an uncertain move does not repeatedly reload the lobby', async t => {
  const {open, respond, run, take, calls} = await render(t);
  await open();
  take('/changes');
  await run(() => ui.play.onSubmit({type: 'option'}, 'Play'));
  await respond('/move', {}, 504);
  const guard = take('/view');
  await run(ui.play.onBack);
  assert.ok(guard.signal.aborted);
  await respond('/home', home);
  assert.deepEqual(calls.map(call => call.path), ['/changes']);
  await open();
  assert.match(window.document.body.textContent, /still pending/);
});

test('valid choices survive another seat acting, expired decisions clear old drafts and results', async t => {
  const {open, respond, run, take} = await render(t);
  await open();
  const draft = {step: 1, draft: {}};
  const original = ui.mount;
  ui.play.save(draft);
  await respond('/changes', {changed: true});
  await respond('/view', view('another'));
  assert.deepEqual(ui.play.initial, draft);
  assert.equal(ui.mount, original);
  take('/changes');
  await run(() => ui.play.onSubmit({type: 'option'}, 'Play'));
  await respond('/move', {}, 504);
  await respond('/view', view('another'));
  assert.match(window.document.body.textContent, /still pending/);
  await respond('/changes', {changed: true});
  await respond('/view', {...view('new'), requestId: 'different'});
  assert.equal(ui.play.initial, undefined);
  assert.notEqual(ui.mount, original);
  assert.doesNotMatch(window.document.body.textContent, /still pending/);
});

test('an idle lobby reconciles every 90 seconds, repeated failures and rapid checks back off', async t => {
  const {tick, respond, take, calls} = await render(t, {...home, games: []});
  for (let i = 0; i < 5; i++) {
    await tick(18000);
    await respond('/changes', {changed: false});
  }
  await respond('/home', home);
  assert.equal(ui.lobby.home.games.length, 2);
  await respond('/changes', {changed: false});
  assert.equal(calls.length, 0);
  await tick(1000);
  await respond('/changes', {}, 503);
  for (const delay of [1000, 2000, 4000, 8000, 15000, 15000]) {
    await tick(delay - 1);
    assert.equal(calls.length, 0);
    await tick(1);
    await respond('/home', {}, 503);
  }
  await tick(15000);
  await respond('/home', {...home, marker: 'again'});
  const check = take('/changes');
  assert.equal(check.body.marker, 'again');
  await tick(25000);
  assert.ok(check.signal.aborted);
});

test('a delayed canceled check after recovery cannot impose the prior error backoff', async t => {
  const {tick, open, respond, calls} = await render(t);
  await open();
  await respond('/changes', {}, 503);
  for (const delay of [1000, 2000, 4000]) {
    await tick(delay);
    await respond('/view', {}, 503);
  }
  await tick(8000);
  await respond('/view', view('start'));
  await respond('/changes', {changed: false});
  await tick(1000);
  assert.deepEqual(calls.map(call => call.path), ['/changes']);
});

test('a device change wins over an older lobby response', async t => {
  const initial = {...home, pilot: false, beta: true, enabled: true, pushAvailable: true};
  const {run, respond, take} = await render(t, initial);
  await respond('/changes', {changed: true});
  const old = take('/home');
  await run(ui.removeDevice);
  await respond('/device', {});
  assert.equal(ui.lobby.home.enabled, false);
  await run(() => old.reply({...initial, marker: 'after'}));
  assert.equal(ui.lobby.home.enabled, false);
  assert.equal(take('/changes').body.marker, 'after');
});

test('resume picks up account settings changed on another device', async t => {
  const {state, take, respond} = await render(t);
  take('/changes');
  await state('background');
  await state('active');
  await respond('/home', {...home, reminder: 48, sleep: true});
  assert.equal(ui.lobby.home.reminder, 48);
  assert.equal(ui.lobby.home.sleep, true);
});

test('a restored Settings refresh applies the new reminder and clears the error', async t => {
  const {run, take, respond} = await render(t, {...home, reminder: 24});
  take('/changes');
  await run(ui.tools.get('Settings')!);
  assert.equal(ui.reminder, 'reminder.24');
  await run(ui.tools.get('Refresh')!);
  await respond('/home', {message: 'Offline'}, 503);
  assert.match(window.document.body.textContent, /Offline/);
  await respond('/home', {...home, reminder: 48});
  assert.doesNotMatch(window.document.body.textContent, /Offline/);
  assert.equal(ui.reminder, 'reminder.48');
});

test('a device change during resume retry keeps alerts off and takes the new reminder', async t => {
  const initial = {...home, pilot: false, beta: true, enabled: true, pushAvailable: true, reminder: 24};
  const {run, take, respond, state, tick} = await render(t, initial);
  take('/changes');
  await state('background');
  await state('active');
  await respond('/home', {}, 503);
  await run(ui.removeDevice);
  await respond('/device', {});
  await tick(1000);
  await respond('/home', {...initial, reminder: 48});
  assert.equal(ui.lobby.home.enabled, false);
  assert.equal(ui.lobby.home.reminder, 48);
});

for (const removed of [false, true]) {
  test('signal recovery applies account preferences, local device removed ' + removed, async t => {
    const initial = {...home, pilot: false, beta: true, enabled: true, pushAvailable: true, reminder: 24};
    const {run, respond, tick} = await render(t, initial);
    await respond('/changes', {}, 503);
    if (removed) {
      await run(ui.removeDevice);
      await respond('/device', {});
    }
    await tick(1000);
    await respond('/home', {...initial, reminder: 48, sleep: true});
    assert.equal(ui.lobby.home.enabled, !removed);
    assert.equal(ui.lobby.home.reminder, 48);
    assert.equal(ui.lobby.home.sleep, true);
  });
}

test('returning during a failed Settings change preserves the error while refreshing', async t => {
  const {run, state, respond, take, calls} = await render(t);
  take('/changes');
  await run(ui.tools.get('Settings')!);
  await run(ui.tools.get('Sign out')!);
  const action = take('/logout');
  await state('inactive');
  await state('active');
  await run(() => action.reply({message: 'Could not sign out'}, 503));
  await respond('/home', home);
  assert.match(window.document.body.textContent, /Could not sign out/);
  assert.equal(calls.length, 0);
});

for (const failed of [false, true]) {
  test('opening Settings keeps the resume read after interruption, failure ' + failed, async t => {
    const {run, state, respond, take, calls} = await render(t);
    take('/changes');
    await state('background');
    await state('active');
    const first = take('/home');
    if (failed) await run(() => first.reply({}, 503));
    await run(ui.tools.get('Settings')!);
    if (!failed) assert.ok(first.signal.aborted);
    await respond('/home', {...home, enabled: true});
    if (!failed) await run(() => first.reply({}, 401));
    assert.match(window.document.body.textContent, /No alerts yet/);
    assert.equal(calls.length, 0);
  });
}

test('a saturated signal retries without downloading the whole table every second', async t => {
  const {tick, open, respond, calls} = await render(t);
  await open();
  for (const delay of [1000, 2000, 4000]) {
    await respond('/changes', {}, 429);
    await tick(delay - 1);
    assert.equal(calls.length, 0);
    await tick(1);
  }
  await respond('/changes', {changed: true});
  await respond('/view', view('recovered'));
  assert.equal(ui.play.view.marker, 'recovered');
});

test('old and partial lobbies retry at 15 seconds, recover markers and handle a rollback', async t => {
  const {respond, tick, calls, take} = await render(t, {...home, marker: undefined});
  await tick(14999);
  assert.equal(calls.length, 0);
  await tick(1);
  const simulatedAlerts = [{title: 'Turn alert'}];
  await respond('/home', {...home, enabled: true, simulatedAlerts});
  assert.equal(ui.lobby.home.enabled, undefined);
  assert.deepEqual(ui.lobby.home.simulatedAlerts, simulatedAlerts);
  await respond('/changes', {}, 404);
  await tick(14999);
  assert.equal(calls.length, 0);
  await tick(1);
  await respond('/home', home);
  assert.equal(take('/changes').body.marker, home.marker);
});

test('Activity retains the current log on failure, retries and follows only the latest generation', async t => {
  const {open, respond, take, run, tick} = await render(t);
  await open();
  await run(ui.play.onActivity);
  const entries = (text: string) => [{text, timestamp: 1, private: false}];
  const first = take('/changes');
  await respond('/activity', entries('Original'));
  await run(() => first.reply({changed: true}));
  await respond('/view', view('move'));
  const next = take('/changes');
  await respond('/activity', {}, 503);
  assert.match(window.document.body.textContent, /Original/);
  await tick(1000);
  await respond('/activity', entries('Updated'));
  assert.match(window.document.body.textContent, /Updated/);
  assert.doesNotMatch(window.document.body.textContent, /Couldn’t load/);
  await run(() => next.reply({changed: true}));
  await respond('/view', view('rollover', 2));
  const check = take('/changes');
  const late = take('/activity');
  assert.equal(late.body.generation, 2);
  await run(ui.tools.get('Previous generation')!);
  await run(() => late.reply({}, 401));
  await respond('/activity', entries('Earlier'));
  await run(() => check.reply({changed: true}));
  await respond('/view', view('another', 3));
  assert.match(window.document.body.textContent, /Earlier/);
});

test('History is read again when an updated service sends the same game with a new version', async t => {
  const {open, respond, take, run, tick} = await render(t);
  await open();
  await run(ui.play.onActivity);
  const entries = (text: string) => [{text, timestamp: 1, private: false}];
  const check = take('/changes');
  await respond('/activity', entries('Before'));
  await run(() => check.reply({changed: true, view: {...ui.play.view, version: 'updated'}}));
  assert.match(window.document.body.textContent, /Before/);
  await respond('/activity', entries('After'));
  assert.match(window.document.body.textContent, /After/);
  await tick(1000);
  take('/changes');
});

test('an open page of an earlier generation is read again after an update of the service, not after a move', async t => {
  const {open, respond, take, run, calls} = await render(t);
  await open();
  await run(ui.play.onActivity);
  const entries = (text: string) => [{text, timestamp: 1, private: false}];
  let check = take('/changes');
  await respond('/activity', entries('First'));
  const update = (marker: string, version: string) =>
    run(() => check.reply({changed: true, view: {...view(marker, 2), version}}));
  await update('rollover', 'aaaaaaaa1');
  check = take('/changes');
  await respond('/activity', entries('Second'));
  await run(ui.tools.get('Previous generation')!);
  await respond('/activity', entries('Earlier'));
  await update('move', 'aaaaaaaa2');
  check = take('/changes');
  assert.equal(calls.length, 0);
  await update('move', 'bbbbbbbb2');
  await respond('/activity', entries('Told differently'));
  assert.match(window.document.body.textContent, /Told differently/);
});

test('going back shows a usable lobby before it is checked again', async t => {
  const {run, take, respond, open, calls} = await render(t);
  await open();
  take('/changes');
  await run(() => ui.play.onBack());
  assert.ok(!ui.lobby.busy);
  const check = take('/home');
  await run(() => ui.lobby.open(ui.lobby.home.games[1]));
  assert.ok(check.signal.aborted);
  assert.equal(calls[0].body.id, 'two');
  await respond('/view', view('second'));
  await run(() => check.reply({...home, games: []}));
  assert.equal(ui.play.view.marker, 'second');
});

test('a service that sends versions answers a change in one trip and an unchanged check without a copy', async t => {
  const {run, take, respond, state, calls} = await render(t);
  take('/changes');
  await run(() => ui.lobby.open(ui.lobby.home.games[0]));
  const first = take('/view');
  assert.ok(!('base' in first.body));
  await run(() => first.reply({...view('start'), version: 'a'}));
  const changes = take('/changes');
  assert.deepEqual(changes.body, {id: 'one', marker: 'start', view: true, base: 'a', supportsStackRanking: true});
  await run(() => changes.reply({changed: true, view: {...view('rival'), version: 'b'}}));
  assert.equal(ui.play.view.marker, 'rival');
  assert.equal(take('/changes').body.base, 'b');
  assert.equal(calls.length, 0);
  const known = ui.play.view;
  await state('inactive');
  await state('active');
  const check = take('/view');
  assert.equal(check.body.base, 'b');
  await run(() => check.reply({version: 'b'}));
  assert.equal(ui.play.view, known);
  assert.ok(!ui.play.delayed);
});

test('an answer without a game never replaces another version', async t => {
  const {run, take, state} = await render(t);
  take('/changes');
  await run(() => ui.lobby.open(ui.lobby.home.games[0]));
  await run(() => take('/view').reply({...view('start'), version: 'a'}));
  take('/changes');
  await state('inactive');
  await state('active');
  await run(() => take('/view').reply({version: 'b'}));
  assert.ok(ui.play.delayed);
  assert.equal(ui.play.view.marker, 'start');
});

test('joining shows the game that the answer holds, or reads it from an older service', async t => {
  for (const together of [true, false]) {
    await t.test(String(together), async t => {
      const {run, take, respond, calls} = await render(t, {...home, games: [{...games[0], joined: false}]});
      take('/changes');
      await run(() => ui.lobby.open(ui.lobby.home.games[0]));
      const join = take('/join');
      assert.deepEqual(join.body, {id: 'one', view: true, supportsStackRanking: true});
      await run(() => join.reply(together ? {view: view('start')} : {}));
      if (!together) await respond('/view', view('start'));
      assert.equal(ui.play.view.marker, 'start');
      take('/changes');
      assert.equal(calls.length, 0);
    });
  }
});
