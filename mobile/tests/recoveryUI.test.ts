import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
import {test} from 'node:test';
import {setImmediate as settle} from 'node:timers/promises';
import {act, createElement as h} from 'react';
import {draw} from './draw.ts';

const ui = {
  create() {},
  settings() {},
  reminder: '',
  notify(_id: string) {},
  play: {} as React.ComponentProps<typeof import('../src/Play').default>,
};
Object.assign(globalThis, {ui});

// Mount App and the real creation and request effects. Keep notification taps under test control.
const modules: Record<string, string> = {
  'react-native': `
    export const View = p => p.children, ScrollView = View, Text = View, KeyboardAvoidingView = View,
      Pressable = p => {
        if (p.testID?.startsWith('reminder.') && p['aria-checked']) ui.reminder = p.testID;
        return p.children;
      },
      ActivityIndicator = () => null, RefreshControl = ActivityIndicator, TextInput = ActivityIndicator,
      useWindowDimensions = () => ({width: 440, height: 956, fontScale: 1}),
      Platform = {OS:'ios'}, AccessibilityInfo = {announceForAccessibility() {}}, StyleSheet = {flatten: style => Object.assign({}, ...[style].flat(Infinity)), create: styles => styles}, Keyboard = {}, Linking = {},
      AppState = {currentState:'active', addEventListener: () => ({remove(){}})};
  `,
  'react-native-safe-area-context': 'export const SafeAreaProvider = p => p.children, SafeAreaView = SafeAreaProvider',
  'expo-status-bar': 'export const StatusBar = () => null',
  'expo': 'export const uuid = {namespace: {}, v5: () => "test"}',
  'expo-secure-store': 'export const getItemAsync = async key => key.includes("session") ? "local" : null',
  'expo-font': 'export const useFonts = () => [true]',
  './alerts': `
    export const permissionDenied = async () => false, authorizedDevice = async () => null, register = async () => {},
      listen = fn => { ui.notify = fn; }, watchDevice = () => () => {};
  `,
  './Activity': 'export default () => null',
  './UI': `
    export {Pressable as Control} from 'react-native';
    export const InMenu = p => p.children;
    export const styles = {}, c = {}, Tool = p => {
      if (p.label === 'Settings') ui.settings = p.onPress;
      return null;
    }, Button = Tool, Backdrop = Tool, Banner = Tool, Field = Tool, Toggle = Tool;
  `,
  './PlaySession.tsx': 'export default p => { ui.play = p; return p.notice; }',
  './LobbyView': 'export const CopyButton = () => null, Lobby = p => { ui.create = p.create; return null; }',
};
const hooks = registerHooks({
  resolve(name, context, next) {
    if (Object.hasOwn(modules, name)) return {shortCircuit: true, url: 'data:text/javascript,' + encodeURIComponent(modules[name])};
    return next(name, context);
  },
});
const {default: App} = await import('../src/App.tsx');
test.after(() => hooks.deregister());

test('a notification waits for setup recovery and the opened game points to History after a move conflict', async t => {
  const home = {name: 'sol', games: [{id: 'one', joined: true, title: 'Mars', names: []}],
    beta: true, pushAvailable: true, automaticTitles: true};
  const view = {color: 'red', thisPlayer: {name: 'sol', color: 'red'}, players: [{name: 'sol', color: 'red'}],
    requestId: 'first', game: {generation: 1}, waitingFor: {type: 'card'}};
  const setup = Promise.withResolvers<Response>();
  let reads = 0;
  let moved = false;
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    switch (new URL(url).pathname) {
    case '/home': return ++reads === 2 ? setup.promise : Response.json(home);
    case '/view':
      assert.equal(JSON.parse(String(init.body)).id, 'one');
      return Response.json({...view, requestId: moved ? 'next' : 'first'});
    case '/move':
      moved = true;
      return Response.json({}, {status: 409});
    default: throw Error('Unexpected request');
    }
  });
  const {text} = await draw(t, h(App));
  await act(async () => { ui.create(); await settle(); });
  await act(() => ui.notify('one'));
  await act(async () => { setup.resolve(Response.json(home)); await settle(); });
  assert.equal(ui.play.view?.requestId, 'first');
  await act(async () => { void ui.play.onSubmit({type: 'card', cards: []}, 'Pass'); await settle(); });
  assert.match(text(), /The decision changed. Check History\./);
});

for (const delayed of [false, true]) {
  test('an unavailable rematch keeps its error with delayed scores ' + delayed, async t => {
    const game = {id: 'done', joined: true, title: 'Mars', names: [], phase: 'end'};
    const home = {name: 'sol', games: [game], beta: true, pushAvailable: true, automaticTitles: true};
    let views = 0;
    t.mock.method(globalThis, 'fetch', async (url: string) => {
      if (new URL(url).pathname === '/home') return Response.json(views ? {...home, games: []} : home);
      views++;
      if (delayed && (views === 2 || views === 3)) return Response.json({}, {status: 503});
      return Response.json({color: 'red', thisPlayer: {name: 'sol'}, game: {phase: 'end', generation: 12}});
    });
    const {text} = await draw(t, h(App));
    await act(async () => { ui.notify(game.id); await settle(); });
    if (delayed) {
      await act(async () => { void ui.play.onRefresh(); await settle(); });
      assert.equal(ui.play.delayed, true);
    }
    await act(async () => { ui.play.onRematch?.(); await settle(); });
    assert.equal(ui.play.delayed, false);
    assert.match(text(), /This game is unavailable for a rematch/);
    assert.equal(views, delayed ? 4 : 1);
  });
}

test('opening Settings while the lobby is delayed recovers the current reminder', async t => {
  let reads = 0;
  t.mock.method(globalThis, 'fetch', async (url: string) => {
    if (new URL(url).pathname === '/changes') return Response.json({}, {status: 503});
    return Response.json({name: 'sol', games: [], pilot: true, marker: 'first', reminder: ++reads === 1 ? 24 : 48});
  });
  await draw(t, h(App));
  await act(async () => { ui.settings(); await settle(); });
  assert.equal(reads, 2);
  assert.equal(ui.reminder, 'reminder.48');
});
