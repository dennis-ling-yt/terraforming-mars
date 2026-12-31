import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
import {test} from 'node:test';
import {act, createElement as h} from 'react';
import {localDate} from '../src/localDate.ts';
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

test('same-minute invitations match the copied title for the host and recipient', async t => {
  const first = {...game, names: [game.names[0], {name: 'lea', joined: 0}]};
  const games = [first, {...first, title: 'Mars B', id: 'b'}];
  let copied = '';
  Object.assign(navigator, {clipboard: {writeText: async (text: string) => {copied = text;}}});
  const lobby = (name: string, games: Table[]) => h(Lobby, {home: {...home, name, games}, busy: false, open() {}, create() {}, retry() {}});
  const {get, text, render} = await draw(t, lobby('sol', games));
  for (const table of games) assert.ok(text().includes(table.title));
  const second = get('[aria-label^="Copy invite message for lea"][aria-label*="game 2 of 2"]');
  assert.ok(second);
  assert.doesNotMatch(second.getAttribute('aria-label')!, /Mars B/);
  await act(async () => second.click());
  assert.match(copied, /Mars B/);
  await render(lobby('lea', games.map(g => ({...g, joined: false}))));
  for (const table of games) {
    const join = get('[aria-label^="Accept invitation for "][aria-label*="' + table.title + '"]');
    assert.ok(join && text(join.parentElement!).includes(table.title));
  }
  await render(lobby('sol', games.map(g => ({...g, names: game.names}))));
  assert.doesNotMatch(text(), /Mars A|Mars B/);
});

test('My games uses title metadata and only infers exact generated names when metadata is missing', async t => {
  const card = (table: Table, automaticTitles = true) => h(Lobby, {home: {...home, automaticTitles, games: [table]},
    busy: false, open() {}, create() {}, retry() {}});
  const title = 'Mars 62C57F';
  const {main, id, render, text} = await draw(t, card({...game, title}));
  assert.match(text(id('lobby.open')), /lea/);
  assert.match(id('lobby.open').getAttribute('aria-label')!, /Open lea/);
  assert.ok(text(id('lobby.open')).endsWith(localDate(game.createdAt!, true)));
  assert.doesNotMatch(main.innerHTML, /62C57F/);
  for (const table of [{...game, joined: false}, {...game, createdAt: NaN}, {...game, names: []},
    {...game, automatic: undefined, offline: true}]) {
    await render(card({...table, title}));
    assert.doesNotMatch(main.innerHTML, /62C57F|Invalid Date/);
  }
  await render(card({...game, title, automatic: undefined}, false));
  assert.doesNotMatch(main.innerHTML, /62C57F/);
  for (const chosen of [title, 'Mars 62c57f', 'Mars 62C57FF', 'Mars 62C57G', 'Winter']) {
    await render(card({...game, title: chosen, automatic: chosen === title ? false : undefined}, false));
    assert.ok(text().includes(chosen));
    assert.ok(id('lobby.open').getAttribute('aria-label')!.includes(chosen));
  }
});

function setup(recovered?: Table) {
  const sends: object[] = [];
  const failures: string[] = [];
  const status: object[] = [];
  let hook: ReturnType<typeof useCreation>;
  let current = recovered ? {...home, games: [recovered]} : home;
  function Screen({selected, busy}: {selected: string[]; busy: boolean}) {
    hook = useCreation({
      home: current, selected, busy, update: next => {current = next;}, done: async () => assert.fail('Unexpected success'),
      run: async job => {
        if (busy) return;
        try { await job(); } catch (e) { failures.push(String(e)); }
      },
      api: async <T,>(path: string, body?: object) => {
        if (path === '/home') return current as T;
        if (path === '/create-status') {
          status.push(body!);
          return (recovered ? {id: recovered.id} : {}) as T;
        }
        sends.push(body!);
        if (sends.length > 1) return {state: 'cancelled'} as T;
        throw Error('Lost reply');
      },
    });
    return hook.recovery;
  }
  return {
    sends, failures, status, screen: (selected = form.friends, busy = false) => h(Screen, {selected, busy}),
    submit: (body: Parameters<typeof hook.submit>[0] = form) => act(async () => {await hook.submit(body);}),
    offline: () => {current = {...home, games: [{...game, offline: true}]};},
  };
}

test('opening New game during a lobby refresh checks recovery when the refresh finishes', async t => {
  const flow = setup();
  const {render} = await draw(t, flow.screen([], true));
  await flow.submit();
  assert.equal(flow.sends.length, 0);
  await render(flow.screen());
  await flow.submit();
  assert.equal(flow.sends.length, 1);
});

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
  const options = (supported: boolean) => h(DraftOptions, {value: 'stack', supported, otherPlayers: true, busy: false, onChange: mode => picks.push(mode)});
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

test('a refresh cannot bypass recovery of a saved create request', async t => {
  const flow = setup();
  const {render} = await draw(t, flow.screen());
  await flow.submit();
  await render(null);
  await render(flow.screen([], true));
  assert.deepEqual(flow.status, []);
  await render(flow.screen());
  await flow.submit();
  assert.deepEqual(flow.status, [{requestId: (flow.sends[0] as {requestId: string}).requestId}]);
  assert.equal(flow.sends.length, 1);
});

for (const waiting of [true, false]) {
  test('recovery names the game only while an invitation is pending, waiting ' + waiting, async t => {
    const flow = setup();
    const {render, text} = await draw(t, flow.screen());
    await flow.submit();
    const {title} = flow.sends[0] as {title: string};
    await render(null);
    const recovered = setup({...game, title, names: [game.names[0], {...game.names[1], joined: waiting ? 0 : 1}]});
    await render(recovered.screen());
    assert.match(text(), /is in My games/);
    assert.equal(text().includes(title), waiting);
  });
}

test('an uncertain open seat and cancellation do not show a generated title', async t => {
  const flow = setup();
  const {get, text} = await draw(t, flow.screen([]));
  await flow.submit({...form, friends: []});
  const {title} = flow.sends[0] as {title: string};
  assert.match(text(), /1 open/);
  assert.ok(!text().includes(title));
  await act(async () => get('[aria-label="Retry original game"]').click());
  assert.match(text(), /was cancelled/);
  assert.ok(!text().includes(title));
});

for (const run of [
  {name: 'a game', home: {...home, games: [{...game, fastMode: true as const}]}},
  {name: 'an invitation', home: {...home, games: [{...game, host: 'lea', joined: false, fastMode: true as const}]}},
  {name: 'a waiting game of the host', home: {...home, games: [], pending: [{id: 'one', host: true, open: 2, count: 4, createdAt: 1, frozen: false, draft: true, fastMode: true as const}]}},
  {name: 'a waiting game of a player who took a seat', home: {...home, games: [], pending: [{id: 'one', host: false, open: 1, count: 4, createdAt: 1, frozen: false, fastMode: true as const}]}},
]) {
  test('the lobby says Fast mode once for ' + run.name, async t => {
    const {OpenGame} = await import('../src/Setup.tsx');
    const lobby = (next: Home) => h(Lobby, {home: next, busy: false, create() {}, open() {}, retry() {},
      seats: g => h(OpenGame, {key: g.id, game: g, home, busy: false, api: async () => assert.fail(), run: async () => {}, reload: async () => {}})});
    const {render, text, id} = await draw(t, lobby(run.home));
    assert.equal(text().split('Fast mode').length, 2);
    if (id('lobby.open')) assert.match(id('lobby.open').getAttribute('aria-label')!, /Fast mode/);
    const off = <T extends object>(list?: T[]) => list?.map(item => ({...item, fastMode: undefined}));
    await render(lobby({...run.home, games: off(run.home.games)!, pending: off('pending' in run.home ? run.home.pending : undefined)}));
    assert.doesNotMatch(text(), /Fast mode/);
  });
}

// A player whose service can lose support and replies.
function fastSetup(service: {fast?: boolean; reply?: boolean}) {
  const calls: string[] = [];
  const bodies: object[] = [];
  const failures: string[] = [];
  const current = () => ({...home, games: [], supportsComputers: true, supportsFastMode: service.fast});
  let hook: ReturnType<typeof useCreation>;
  function Screen() {
    hook = useCreation({
      home: current(), selected: [], busy: false, update() {}, done: async () => {},
      run: async job => {
        try { await job(); } catch (e) { failures.push(String(e)); }
      },
      api: async <T,>(path: string, body?: object) => {
        calls.push(path);
        if (path === '/home') return current() as T;
        if (path === '/create-status') return {} as T;
        bodies.push(body!);
        if (!service.reply) throw Error('Lost reply');
        return {id: 'new'} as T;
      },
    });
    return hook.recovery;
  }
  return {calls, bodies, failures, screen: () => h(Screen), submit: (body: Parameters<typeof hook.submit>[0]) => act(async () => {await hook.submit(body);})};
}

for (const open of [0, 2]) {
  test('retrying a Fast mode game waits for a service that has it, open seats ' + open, async t => {
    const service = {fast: true, reply: false};
    const first = fastSetup(service);
    const {render, get, text} = await draw(t, null);
    await act(async () => {await render(first.screen());});
    const retry = () => act(async () => get('[aria-label="Retry original game"]').click());
    await first.submit({...form, friends: [], computers: ['normal'], open, fastMode: true});
    assert.equal(first.bodies.length, 1);
    assert.deepEqual(first.calls.slice(-2), ['/home', open ? '/open' : '/create']);

    // An app without Fast mode never sends a record that does not start with a brace.
    const [record] = storage.values();
    assert.ok(record.startsWith('fast{'));

    service.fast = false;
    await retry();
    await render(null);
    clearBrowserFriends();
    const later = fastSetup(service);
    await act(async () => {await render(later.screen());});
    assert.match(text(), new RegExp('Previous game unconfirmed.*1 computer · ' + open + ' open · Fast mode'));
    await retry();
    for (const flow of [first, later]) assert.equal(flow.failures.at(-1), 'Error: Fast mode is unavailable. Check again later.');
    assert.equal(first.bodies.length + later.bodies.length, 1);
    assert.deepEqual([...storage.values()], [record]);

    Object.assign(service, {fast: true, reply: true});
    await retry();
    assert.deepEqual(later.bodies, first.bodies);
    assert.equal(storage.size, 0);
  });
}

test('a game without Fast mode is stored and retried as before', async t => {
  const flow = fastSetup({});
  const {get, render} = await draw(t, null);
  await act(async () => {await render(flow.screen());});
  await flow.submit({...form, friends: []});
  assert.ok([...storage.values()][0].startsWith('{'));
  flow.calls.length = 0;
  await act(async () => get('[aria-label="Retry original game"]').click());
  assert.deepEqual(flow.calls, ['/open']);
  assert.deepEqual(flow.bodies[1], flow.bodies[0]);
});
