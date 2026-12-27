import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
import {test} from 'node:test';
import {act, createElement as h} from 'react';
import {draw} from './draw.ts';
import type {Home, PendingGame, Table} from '../src/client.ts';

const mocks: Record<string, string> = {
  'expo-secure-store': '',
  'expo': 'export const uuid = {namespace:{}, v5: value => value, v4: () => crypto.randomUUID()}',
};
const hooks = registerHooks({
  resolve(name, context, next) {
    if (Object.hasOwn(mocks, name)) return {shortCircuit: true, url: 'data:text/javascript,' + encodeURIComponent(mocks[name])};
    if (name === 'react-native') {
      const {url} = next(name, context);
      const source = 'export * from "' + url + '"; export const Clipboard = {}, Platform = {OS:"web"}';
      return {shortCircuit: true, url: 'data:text/javascript,' + encodeURIComponent(source)};
    }
    return next(name, context);
  },
});
const {useCreation, clearBrowserFriends} = await import('../src/Setup.tsx');
const {Lobby} = await import('../src/LobbyView.tsx');
hooks.deregister();

const storage = new Map<string, string>();
Object.assign(globalThis, {sessionStorage: {
  getItem: (key: string) => storage.get(key) ?? null,
  setItem: (key: string, value: string) => storage.set(key, value),
  removeItem: (key: string) => storage.delete(key),
}});
test.beforeEach(() => {storage.clear(); clearBrowserFriends();});

const game: Table = {id: 'a', title: 'Mars A', host: 'sol', automatic: true, createdAt: 1234567890000,
  joined: true, muted: false, names: [{name: 'sol', joined: 1}, {name: 'lea', joined: 1}]};
const home: Home = {name: 'sol', games: [game], automaticTitles: true, pilot: true, supportsLinks: true,
  enabled: false, pushAvailable: false, reminder: 0, sleep: false};
const form = {friends: ['lea'], computers: [], draft: true, showVP: 'yours' as const, open: 1};

test('same-minute repeats show the shared title on screen and in the copied invite', async t => {
  const first = {...game, names: [game.names[0], {name: 'lea', joined: 0}]};
  const games = [first, {...first, title: 'Mars B', id: 'b'}];
  let copied = '';
  Object.assign(navigator, {clipboard: {writeText: async (text: string) => {copied = text;}}});
  const {get, text} = await draw(t, h(Lobby, {home: {...home, games}, busy: false, open() {}, create() {}, retry() {}}));
  await act(async () => get('[aria-label="Copy invite message for Mars B"]').click());
  assert.match(copied, /Mars B/);
  assert.match(text(), /Mars A.*Mars B/);
});

function setup() {
  const sends: object[] = [];
  const failures: string[] = [];
  const status: object[] = [];
  let hook: ReturnType<typeof useCreation>;
  let current = home;
  function Screen({selected}: {selected: string[]}) {
    hook = useCreation({
      home: current, selected, update: next => {current = next;}, done: async () => assert.fail('Unexpected success'),
      run: async job => {
        try { await job(); } catch (e) { failures.push(String(e)); }
      },
      api: async <T,>(path: string, body?: object) => {
        if (path === '/home') return current as T;
        if (path === '/create-status') {
          status.push(body!);
          return {} as T;
        }
        sends.push(body!);
        if (sends.length > 1) return {state: 'cancelled'} as T;
        throw Error('Lost reply');
      },
    });
    return hook.recovery;
  }
  return {
    sends, failures, status, screen: (selected = form.friends) => h(Screen, {selected}),
    submit: (body: Parameters<typeof hook.submit>[0] = form) => act(async () => {await hook.submit(body);}),
    offline: () => {current = {...home, games: [{...game, offline: true}]};},
  };
}

test('web sign-in recovers an uncertain create and handles cancellation on retry', async t => {
  const flow = setup();
  const {render, get, text} = await draw(t, null);
  await act(async () => {await render(flow.screen());});
  await flow.submit();
  assert.equal(flow.sends.length, 1);
  await render(null);
  clearBrowserFriends();
  await act(async () => {await render(flow.screen());});
  assert.deepEqual(flow.status, [{requestId: (flow.sends[0] as {requestId: string}).requestId}]);
  await act(async () => get('[aria-label="Retry original game"]').click());
  assert.deepEqual(flow.sends[1], flow.sends[0]);
  assert.match(text(), /was cancelled/);
  assert.equal(storage.size, 0);
});

for (const foreground of [true, false]) {
  test('a stale rematch requires reselection after ' + (foreground ? 'foreground refresh' : 'submit'), async t => {
    const flow = setup();
    const {render} = await draw(t, null);
    await act(async () => {await render(flow.screen());});
    flow.offline();
    if (foreground) await render(flow.screen());
    await flow.submit();
    await render(flow.screen());
    await flow.submit();
    assert.equal(flow.sends.length, 0);
    assert.match(flow.failures.join(' '), /player list changed/);
    await render(flow.screen([]));
    await render(flow.screen());
    await flow.submit();
    assert.equal(flow.sends.length, 1);
  });
}

test('Stack Ranking is only sent to tables that still support it', async t => {
  const {DraftOptions} = await import('../src/DraftOptions.tsx');
  const flow = setup();
  const {render, get, text} = await draw(t, null);
  await act(async () => {await render(flow.screen());});
  await flow.submit({...form, draft: 'stack'});
  assert.equal(flow.sends.length, 0);
  assert.equal(storage.size, 0);
  assert.match(flow.failures.join(' '), /Stack Ranking is unavailable/);
  const picks: unknown[] = [];
  const options = (supported: boolean) => h(DraftOptions, {value: 'stack', supported, busy: false, onChange: mode => picks.push(mode)});
  await render(options(false));
  assert.match(text(get('[data-role="alert"]')), /Choose another draft mode/);
  await act(() => get('[aria-label="Stack Ranking"]').click());
  await act(() => get('[aria-label="Regular draft"]').click());
  assert.deepEqual(picks, [true]);
  await render(options(true));
  assert.ok(!get('[data-role="alert"]'));
});

test('pending seats show the host one shared invitation and the confirmed draft setting', async t => {
  const {OpenGame} = await import('../src/Setup.tsx');
  const pending = {id: 'one', host: true, open: 2, count: 4, createdAt: 1, frozen: false, draft: true};
  function render(game: PendingGame) {
    return h(Lobby, {home: {...home, games: [], pending: [game]}, busy: false, create() {}, open() {}, retry() {},
      seats: g => h(OpenGame, {key: g.id, game: g, home, busy: false, api: async () => assert.fail(), run: async () => {}, reload: async () => {}})});
  }
  const ui = await draw(t, render(pending));
  assert.match(ui.text(), /Waiting for players · 1.*Draft on.*One link for both seats/);
  await ui.render(render({...pending, draft: 'stack'}));
  assert.match(ui.text(), /4 players · Stack Ranking.*One link for both seats/);
  await ui.render(render({...pending, host: false}));
  assert.doesNotMatch(ui.text(), /Draft on|One link/);
});
