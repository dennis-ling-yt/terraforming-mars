import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
import {test, type TestContext} from 'node:test';
import {act, createElement as h} from 'react';
import {draw, measure, native, screen} from './draw.ts';
import {c, layout} from '../src/design.ts';
import {localDate} from '../src/localDate.ts';
import type {Home} from '../src/client.ts';
import type {PlayerView, Prompt} from '../src/game.ts';

const {Platform, StyleSheet} = await import('react-native');
const storage = new Map<string, string>();
const phone = {foreground: new Set<(state: string) => void>(), revoke: () => {}};
Object.assign(process.env, {EXPO_PUBLIC_TABLE_URL: 'https://table.example.invalid', EXPO_PUBLIC_MARS_BETA: '1'});
Object.assign(globalThis, {storage, phone, require(name: string) {
  if (name === 'expo') return {requireOptionalNativeModule: (key: string) => key === 'ExpoGlassEffect'};
  if (name !== 'expo-glass-effect') return name;
  return {
    isGlassEffectAPIAvailable: () => true, isLiquidGlassAvailable: () => true,
    GlassView: (props: {tintColor: string}) => h('i', {'data-tint': props.tintColor}),
  };
}});
Object.assign(Platform, {Version: '26.1'});
Object.assign(StyleSheet, {flatten: (style: object) => Object.assign({}, ...[style].flat(5))});
const modules: Record<string, string> = {
  'react-native': `
    export const Linking = {}, Clipboard = {}, KeyboardAvoidingView = p => p.children;
    export const AppState = {currentState: 'active', addEventListener(_, fn) {
      phone.foreground.add(fn);
      return {remove: () => phone.foreground.delete(fn)};
    }};
  `,
  'react-native-safe-area-context': 'export const SafeAreaProvider = p => p.children, SafeAreaView = SafeAreaProvider',
  'expo': 'export const uuid = {namespace: {}, v5: () => "local"}',
  'expo-status-bar': 'export const StatusBar = () => null',
  'expo-font': 'export const useFonts = () => [true]',
  'expo-secure-store': `
    export const getItemAsync = async key => storage.get(key) ?? null,
      setItemAsync = async (key, value) => storage.set(key, value), deleteItemAsync = async key => {
        if (storage.has('locked')) throw Error('Locked');
        storage.delete(key);
      };
  `,
  './client': `export * from '${new URL('../src/client.ts', import.meta.url).href}'; export const beta = true;`,
  './alerts': `
    export const permissionDenied = async () => storage.has('denied'), authorizedDevice = async () => storage.has('denied') ? null : {token: 'test'},
      register = async () => {}, listen = () => () => {}, watchDevice = update => {
        phone.revoke = () => update(null);
        return () => {};
      };
  `,
};
const hooks = registerHooks({
  resolve(name, context, next) {
    if (!Object.hasOwn(modules, name)) return next(name, context);
    const base = name.startsWith('react-native') ? 'export * from ' + JSON.stringify(next(name, context).url) + ';' : '';
    return {shortCircuit: true, url: 'data:text/javascript,' + encodeURIComponent(base + modules[name])};
  },
});
test.after(() => hooks.deregister());
const {default: App} = await import('../src/App.tsx');
const {default: PlaySession} = await import('../src/PlaySession.tsx');
const {default: Activity} = await import('../src/Activity.tsx');
const {Payment, MoveActions} = await import('../src/PlayForm.tsx');
const {endpoint, previousAlerts, remember} = await import('../src/client.ts');

const game = {title: 'Valley', id: 'one', host: 'sol', joined: true, turn: true, muted: false, names: []};
const home: Home = {
  name: 'sol', supportsComputers: true, supportsLinks: true,
  sleep: false, pilot: true, enabled: false, reminder: 12, pushAvailable: false,
  games: [game, {...game, id: 'two', title: 'Lake', joined: false, host: 'leo'}, {...game, id: 'three', phase: 'end'}],
  pending: [{id: 'four', host: true, open: 1, count: 2, createdAt: 1000, frozen: false}],
  simulatedAlerts: ['one', 'lost'].map(table => ({table, id: table, title: table, at: 1000, kind: 'turn'})),
};
const prop = (node: Element, name: string) => Reflect.get(native(node), name);
const typeIn = (node: Element, value: string) => act(() => prop(node, 'onChangeText')(value));
const state = (node: Element) => prop(node, 'accessibilityState');

async function app(t: TestContext, initial?: Home, read?: () => PlayerView) {
  storage.clear();
  if (initial) await remember('local');
  const unexpected: string[] = [];
  t.mock.method(globalThis, 'fetch', async (url: string) => {
    const path = new URL(url).pathname;
    if (path === '/home' && initial) return Response.json(initial);
    if (path === '/view' && read) return Response.json(read());
    if (path === '/view') return Response.json({message: 'Game unavailable'}, {status: 400});
    unexpected.push(path);
    throw Error(path);
  });
  t.after(() => assert.deepEqual(unexpected, []));
  const ui = await draw(t, h(App));
  const label = (text: string) => ui.get('[aria-label="' + text + '"]');
  const button = (text: string) => Array.from(ui.main.querySelectorAll('button')).find(node => node.textContent === text)!;
  return {...ui, label, button};
}

function visible(target: HTMLElement) {
  for (let parent: HTMLElement | null = target; parent && parent.tagName !== 'MAIN'; parent = parent.parentElement) {
    assert.equal(native(parent).style.opacity ?? 1, 1);
  }
}

function flat(...nodes: HTMLElement[]) {
  for (const node of nodes) {
    assert.equal(node.dataset.role, 'button');
    assert.ok(!node.querySelector('[data-tint]'));
    const style = native(node).style;
    assert.ok(style.minHeight >= layout.tap && style.minWidth >= layout.tap);
    assert.equal(style.borderWidth, undefined);
    visible(node);
  }
}

function controls(...nodes: HTMLElement[]) {
  for (const node of nodes) {
    assert.ok(node);
    const target = node.tagName === 'B' ? node.parentElement! : node;
    assert.ok(!target.querySelector('[data-tint]'));
    const style = native(target).style;
    if (target === node) {
      assert.ok(style.minHeight >= layout.tap && style.minWidth >= layout.tap);
      assert.ok((style.borderRadius ?? 0) <= layout.radius);
    } else {
      assert.equal(style.borderWidth, 1);
      assert.ok(style.borderColor);
      assert.ok(native(node).style.minHeight >= layout.tap);
    }
    visible(target);
  }
}

const player = {name: 'sol', color: 'blue', megacredits: 20, tableau: [], tags: {}, terraformRating: 20,
  victoryPointsBreakdown: {total: 21, victoryPoints: 1, detailsCards: [{cardName: 'Mine', victoryPoint: 1}]}};
const entry = {text: 'Played Mine', parts: [{text: 'Played '}, {text: 'Mine', card: 'Mine'}],
  private: false, timestamp: 1000, history: {actor: 'blue', turn: 'one', action: 'first'}};
const amount = {type: 'amount', title: 'Choose amount', buttonLabel: 'Select', min: 1, max: 2};
const view = {
  thisPlayer: player, players: [player, {...player, name: 'leo', color: 'red'}], color: 'blue', requestId: 'choice',
  recap: {sinceMove: false, entries: [{...entry, history: {...entry.history, actor: 'red'}}]},
  cardsInHand: [{name: 'Mine'}], preludeCardsInHand: [], draftedCards: [],
  waitingFor: {type: 'and', title: 'Choose', buttonLabel: 'Confirm', options: [amount, amount]},
  game: {generation: 2, phase: 'action', passedPlayers: [], gameOptions: {showVP: 'yours', boardName: 'Tharsis'},
    spaces: [{id: '36', tileType: 2, placement: {event: 'city'}, spaceType: 'land', bonus: []}],
    awards: [{name: 'Banker', scores: []}], milestones: [{name: 'Mayor', scores: []}]},
} as unknown as PlayerView;

for (const [width, height, fontScale] of [[375, 667, 1], [440, 956, 1], [375, 667, 1.8], [440, 956, 1.8]]) {
  const size = width + ' at ' + fontScale;
  test('native sign-in fields keep their focus chain while editing, ' + size, async t => {
    Object.assign(screen, {width, height, fontScale});
    const {id, label, get, tap} = await app(t);
    const username = id('field.Username');
    const password = id('auth.password');
    const invite = label('Invite word');
    controls(username, password, invite);
    flat(label('Show password'), id('auth.submit'));
    assert.ok(prop(password, 'secureTextEntry'));
    const focus = t.mock.method(password, 'focus');
    await typeIn(username, 'sol');
    assert.ok(!get('[data-tint]'));
    assert.equal(native(username.parentElement!).style.backgroundColor, c.panel);
    assert.equal(id('field.Username'), username);
    prop(username, 'onSubmitEditing')();
    assert.equal(focus.mock.callCount(), 1);
    const next = t.mock.method(invite, 'focus');
    prop(password, 'onSubmitEditing')();
    assert.equal(next.mock.callCount(), 1);
    await tap(label('Sign in instead'));
    controls(id('auth.password'));
    flat(label('Sign in'));
    assert.ok(state(id('auth.submit')).disabled);
    assert.ok(!label('Invite word'));
  });

  test('My games, invites and dismissible failures, ' + size, async t => {
    Object.assign(screen, {width, height, fontScale});
    const {id, label, button, tap, get} = await app(t, home);
    controls(id('lobby.open'), id('lobby.create'), id('lobby.finished'), button('Join with a link'));
    flat(id('lobby.join'));
    assert.equal(native(id('lobby.open')).style.borderColor, c.hot);
    await tap('lobby.finished');
    assert.ok(state(id('lobby.finished')).expanded);
    await tap(label('Manage open seats'));
    flat(label('Cancel game'), label('Share link'));
    await tap(button('Join with a link'));
    const link = id('field.Game link');
    controls(link);
    flat(label('Join game'));
    assert.ok(prop(link, 'secureTextEntry') && state(label('Join game')).disabled);
    await typeIn(link, endpoint + '/join#' + 'a'.repeat(64));
    assert.ok(!state(label('Join game')).disabled);
    await tap(label('Cancel'));
    await tap('lobby.open');
    const error = get('[data-role="alert"]');
    controls(error);
    assert.equal(native(error).style.backgroundColor, c.error);
    await tap(error);
    assert.ok(!get('[data-role="alert"]'));
  });

  test('saved friends, seat limits, native toggles and draft help, ' + size, async t => {
    Object.assign(screen, {width, height, fontScale});
    const {id, label, button, tap, text, get} = await app(t, home);
    await tap(label('Friends'));
    await typeIn(id('field.Username'), 'leo');
    await tap(label('Save friend'));
    flat(label('Remove leo'));
    await tap(label('Back to games'));
    await tap('lobby.create');
    assert.ok(get('[aria-hidden="true"] [data-icon="link-outline"]'));
    controls(button('Friends'), button('Add by username'), id('table.computer'), label('Regular draft'), label('No draft'));
    flat(label('Add open seat'), label('Remove open seat'));
    assert.ok(state(label('Remove open seat')).disabled && state(id('table.invite')).disabled);
    await tap(button('Add by username'));
    await typeIn(id('field.Username'), 'sol');
    assert.ok(state(label('Add to game')).disabled);
    await typeIn(id('field.Username'), 'nova');
    await tap(label('Add to game'));
    await tap(button('leo'));
    assert.ok(state(button('leo')).checked);
    await tap('table.computer');
    assert.doesNotMatch(text(), /Atlas · Computer/);
    await tap(label('Atlas · Hard'));
    assert.ok(state(label('Atlas · Hard')).checked);
    await tap(label('Add open seat'));
    assert.ok(state(label('Add open seat')).disabled && !state(id('table.invite')).disabled);
    assert.ok(state(label('Regular draft')).checked && !label('Stack Ranking'));
    assert.match(text(), /Keep one card and pass the rest.*5 players · Regular draft/);
    await tap(label('No draft'));
    assert.ok(state(label('No draft')).checked && !state(label('Regular draft')).checked);
    assert.match(text(), /Draw your own projects.*5 players · No draft/);
    assert.ok(!get('[data-tint]'));
    assert.equal(native(button('leo')).style.borderBottomWidth, undefined);
    assert.ok(button('leo').querySelector('[data-icon="checkmark-circle"]'));
    await tap(label('Remove open seat'));
    assert.match(text(), /4 players · No draft/);
  });

  test('Add by username aligns with Add computer when closed and open, ' + size, async t => {
    Object.assign(screen, {width, height, fontScale});
    const {tap, label, id} = await app(t, home);
    await tap('lobby.create');
    const computer = native(id('table.computer')).style;
    for (const expanded of [false, true]) {
      const row = label('Add by username');
      assert.equal(state(row).expanded, expanded);
      assert.equal(row.firstElementChild?.getAttribute('data-icon'), expanded ? 'chevron-up' : 'person-add-outline');
      assert.equal(row.querySelectorAll('[data-icon]').length, 1);
      assert.equal(native(row).style.paddingHorizontal, computer.paddingHorizontal);
      assert.equal(native(row).style.gap, computer.gap);
      assert.ok(native(row).style.minHeight >= layout.tap);
      await tap(row);
    }
  });

  test('updated tables default to Stack Ranking with mutually exclusive setup choices, ' + size, async t => {
    Object.assign(screen, {width, height, fontScale});
    const {tap, label, text, get} = await app(t, {...home, supportsStackRanking: true});
    await tap('lobby.create');
    await tap(label('Add open seat'));
    const choices = ['Stack Ranking', 'Regular draft', 'No draft'].map(label);
    controls(...choices);
    const selected = () => choices.filter(node => state(node).checked).map(node => node.getAttribute('aria-label'));
    assert.deepEqual(selected(), ['Stack Ranking']);
    const help = 'Rank each pack you see, favorite first, without waiting for the others. Once everyone finishes, you get your highest remaining pick on each pass, then you choose what to buy.';
    const update = 'Everyone needs the latest version of the app.';
    assert.ok(text().includes(help + ' ' + update));
    for (const index of [1, 2, 0]) {
      await tap(choices[index]);
      assert.deepEqual(selected(), [choices[index].getAttribute('aria-label')]);
      assert.ok(text().includes('2 players · ' + choices[index].getAttribute('aria-label')));
      assert.equal(text().includes(update), index === 0);
    }
    await tap(label('Remove open seat'));
    await tap(label('Add computer'));
    assert.ok(text().includes(help) && !text().includes(update));
    const add = label('Add computer');
    const atlas = label('Remove Atlas').parentElement!;
    assert.equal(add.firstElementChild?.getAttribute('data-icon'), 'hardware-chip-outline');
    assert.equal(add.querySelectorAll('[data-icon]').length, 1);
    assert.equal(native(add).style.gap, native(atlas).style.gap);
    assert.equal(native(add).style.paddingHorizontal ?? 0, 0);
    assert.ok(native(add).style.minHeight >= layout.tap);
    await tap(label('Add by username'));
    await typeIn(get('[data-id="field.Username"]'), 'lea');
    await tap(label('Add to game'));
    assert.ok(text().includes(help + ' ' + update));
  });

  test('settings distinguish alert destinations from unavailable messages, ' + size, async t => {
    Object.assign(screen, {width, height, fontScale});
    const {tap, label, get, id} = await app(t, home);
    await tap(label('Settings'));
    const alert = get('[aria-label^="Open one from"]');
    const lost = get('[aria-label^="lost,"]');
    controls(alert, id('reminder.12'));
    flat(label('Sign out'));
    assert.equal(lost.dataset.role, 'text');
    assert.ok(!lost.querySelector('[data-tint]'));
    await tap(lost);
    assert.ok(id('settings.heading'));
    assert.equal(native(id('reminder.12')).style.borderBottomWidth, undefined);
    for (const n of [0, 12]) {
      assert.equal(native(id('reminder.' + n).firstElementChild as HTMLElement).style.color, n ? c.cyan : c.muted);
    }
    await tap(alert);
    assert.equal(get('[data-role="alert"]').getAttribute('aria-label'), 'Game unavailable');
  });

  test('turn links, scores, filters, comparison and goals, ' + size, async t => {
    Object.assign(screen, {width, height, fontScale});
    const {id, tap, get, text} = await draw(t, h(PlaySession, {
      view, service: 'local', account: 'sol', table: 'one', title: 'Test', busy: false, delayed: true,
      save() {}, onBack() {}, onRematch() {}, async onRefresh() {}, onPreviewFailure: () => assert.fail(),
      onPreview: () => assert.fail(), onSubmit: () => assert.fail(),
    }));
    flat(get('[aria-label="Updates delayed. Retry"]'), id('turn.submit'));
    assert.ok(!id('recap.all'));
    await tap('recap.toggle');
    controls(id('recap.toggle'), id('recap.all'), get('[data-role="link"]'), id('part.0'), id('part.1'));
    await tap('tab.2');
    for (const key of ['filters.search', 'filters.sort']) {
      const tool = id(key);
      controls(tool);
      assert.equal(native(tool).style.backgroundColor, undefined);
      assert.equal(native(tool).style.borderWidth, undefined);
    }
    for (const seat of [id('seat.blue'), id('seat.red')]) {
      assert.ok(!seat.querySelector('[data-tint]'));
      assert.equal(seat.dataset.role, 'button');
      assert.ok(native(seat).style.minHeight >= layout.tap);
    }
    await tap('filters.search');
    controls(id('filters.query'));
    assert.ok(!get('[aria-label="Clear search"]'));
    await typeIn(id('filters.query'), 'M');
    const clear = get('[aria-label="Clear search"]');
    flat(clear);
    assert.equal(native(clear).style.backgroundColor, undefined);
    await tap('filters.done');
    await tap('cards.side.board');
    assert.ok(!id('board.compare'));
    controls(id('score.summary'));
    await tap('score.summary');
    controls(id('score.victoryPoints'));
    assert.ok(!get('[data-tint]'));
    assert.equal(native(id('seat.blue')).style.backgroundColor, undefined);
    assert.ok(!id('game.underline'));
    assert.equal(native(id('order.ring.blue').nextElementSibling!).style.color, c.cyan);
    await tap('tab.4');
    controls(id('comparison.row.red'));
    assert.equal(native(id('comparison.row.red')).style.backgroundColor, undefined);
    await tap('comparison.row.red');
    assert.ok(!get('aside') && state(id('tab.4')).selected);
    assert.ok(state(id('players.switch.red')).selected && id('board.red'));
    await tap('tab.1');
    await act(() => measure(id('map.board'), width - 2 * layout.gutter, 300));
    assert.ok(!id('map.36').querySelector('[data-tint]'));
    assert.ok(!get('[aria-label="List"]'));
    controls(get('[aria-label="Zoom"]'), id('goal.Mayor'), id('goal.Banker'));
    await tap('goal.Mayor');
    assert.ok(state(id('goal.Mayor')).expanded);
    assert.match(text(), /Mayor/);
    assert.ok(id('goal.Mayor').querySelector('[data-icon="remove"]'));
    assert.ok(id('goal.Banker').querySelector('[data-icon="add"]'));
    await tap(get('[aria-label="Zoom"]'));
    controls(get('[aria-label="Fit"]'));
    assert.equal(native(id('map.36')).style.width, 56);
  });
}

test('History exposes separate inline links for an action and its result without a disclosure', async t => {
  const tile = {id: '36', event: 'city'};
  const older = {timestamp: 500, private: false, history: {...entry.history, turn: 'previous'}};
  const locations: unknown[] = [];
  t.mock.method(globalThis, 'fetch', async () => Response.json([
    {...entry, text: 'Placed a city', parts: undefined, history: {...entry.history, role: 'result', tile}},
    {...entry, history: {...entry.history, role: 'action'}},
    {...older, text: 'sol gained 2 steel'},
    {...older, text: 'sol paid 4 M€'},
  ]));
  const {get, tap, text} = await draw(t, h(Activity, {
    id: 'one', token: 'local', view, spaces: view.game.spaces, names: {blue: 'sol'},
    foreground: true, visible: true, clearance: 0, expired: () => assert.fail(), locate: target => locations.push(target),
  }));
  const card = get('[aria-label="Mine"]');
  const city = get('[aria-label="Show city on Mars"]');
  controls(card, city);
  assert.ok(!get('[aria-label="sol · Action"]'));
  assert.ok(!get('[data-id="history.entry"] [data-role="button"]'));
  const history = text(get('[data-id="history.entries"]'));
  assert.match(history, /Gained\+2.*Paid 4 M€/);
  assert.ok(get('[aria-label="+2 steel"]'));
  assert.doesNotMatch(history, /Action|2 actions/);
  await tap(card);
  assert.ok(get('aside'));
  assert.deepEqual(locations, []);
  await tap(get('[aria-label="Close details"]'));
  await tap(city);
  assert.deepEqual(locations, [tile]);
  assert.ok(!get('aside'));
});

test('payment info and the staged action retain separate targets', async t => {
  const prompt: Prompt = {type: 'projectCard', title: 'Play project card', buttonLabel: 'Play'};
  const {id, get, tap} = await draw(t, h(MoveActions, {
    busy: false, clearance: 0, staged: true, label: 'Confirm', onHeight() {}, onPress: () => assert.fail(),
  }, h(Payment, {view, draft: {}, prompt, card: {name: 'Mine', calculatedCost: 4}, onChange() {}})));
  controls(id('payment.details'), id('payment.change'));
  flat(id('stage.confirm'));
  await tap('payment.details');
  assert.ok(get('aside'));
  assert.ok(!get('[data-tint]'));
  await tap(get('[aria-label="Close details"]'));
  assert.ok(!get('aside'));
});

test('a changed opening notice dismisses without acting on the deal underneath', async t => {
  const option = {type: 'card', min: 1, max: 1, title: 'Pick', buttonLabel: 'Select'};
  const waitingFor = {type: 'initialCards', title: 'Opening', buttonLabel: 'Start', options: [
    {...option, cards: [{name: 'ThorGate'}]}, {...option, min: 0, cards: [{name: 'Mine'}]},
  ]};
  let cardCost = 2;
  const {id, get, tap} = await app(t, home, () => ({...view, waitingFor, thisPlayer: {...view.thisPlayer, cardCost: cardCost++}}));
  await tap('lobby.open');
  await act(() => prop(id('turn.scroll'), 'refreshControl').props.onRefresh());
  const notice = get('[aria-label^="Opening choices changed"]');
  controls(notice);
  assert.equal(native(notice).style.backgroundColor, c.line);
  await tap(notice);
  assert.ok(!get('[aria-label^="Opening choices changed"]') && state(id('turn.submit')).disabled);
});

for (const [cause, pushAvailable, reason] of [
  ['the server cannot send', false, /The game server can’t send notifications right now/],
  ['iPhone Settings forbid them', true, /turned off for Terraformars in iPhone Settings.*Open iPhone Settings/],
] as const) {
  test('turn notifications are off and say why when ' + cause, async t => {
    const {tap, text, label, render} = await app(t, {...home, pilot: false, beta: false, enabled: true, pushAvailable});
    if (pushAvailable) {
      await render(null);
      storage.set('denied', 'yes');
      await render(h(App));
    }
    await tap(label('Settings'));
    const toggle = label('Turn notifications');
    assert.equal(prop(toggle, 'value'), false);
    assert.equal(prop(toggle, 'disabled'), true);
    assert.equal(state(toggle)?.disabled, true);
    assert.match(text(), reason);
    assert.doesNotMatch(text(), /Notify me when/);
  });
}

for (const [ended, restart] of [['opt-out', true], ['opt-out', false], ['device', true], ['device', false], ['lobby', false]] as const) {
  const optOut = ended === 'opt-out';
  test('allowing notifications again ' + (optOut ? 'respects an opt-out' : 'brings back the choice the ' + ended + ' reply ended') +
      (restart ? ' after a restart' : ''), async t => {
    storage.clear();
    await remember('local');
    let enabled = true;
    let hold: Promise<void> | undefined;
    const devices: unknown[] = [];
    t.mock.method(globalThis, 'fetch', async (url: string, {body}: {body: string}) => {
      if (new URL(url).pathname === '/device') {
        const {device} = JSON.parse(body);
        devices.push(device);
        enabled = !!device;
        await hold;
      }
      return Response.json({...home, pilot: false, beta: true, pushAvailable: true, enabled});
    });
    const {render, get, tap, text} = await draw(t, h(App));
    const toggle = () => get('[aria-label="Turn notifications"]');
    const foreground = () => act(async () => {
      phone.foreground.forEach(fn => fn('active'));
      await new Promise(setImmediate);
    });
    await tap(get('[aria-label="Settings"]'));
    if (optOut) await act(() => prop(toggle(), 'onValueChange')(false));
    storage.set('denied', 'yes');
    if (!optOut) {
      // The lobby can say the registration is gone before the reply that removed it.
      let reply = () => {};
      if (ended === 'lobby') hold = new Promise(resolve => { reply = resolve; });
      await act(async () => { void phone.revoke(); });
      if (ended === 'lobby') {
        await tap(get('[aria-label="Refresh"]'));
        await act(reply);
      }
    }
    await foreground();
    assert.equal(prop(toggle(), 'value'), false);
    assert.equal(prop(toggle(), 'disabled'), true);
    assert.deepEqual(devices, [null]);

    // iOS can close the app while the player is in Settings.
    if (restart) {
      await render(null);
      await render(h(App));
      await tap(get('[aria-label="Settings"]'));
      assert.deepEqual(devices, [null]);
    }
    storage.delete('denied');
    await foreground();
    assert.equal(prop(toggle(), 'disabled'), false);
    assert.equal(prop(toggle(), 'value'), !optOut);
    assert.deepEqual(devices, optOut ? [null] : [null, {token: 'test'}]);
    assert.match(text(), /Notify me when I need to make a choice/);
  });
}

test('an opt-out is remembered when the saved name cannot be deleted', async t => {
  storage.clear();
  await remember('local');
  let enabled = true;
  t.mock.method(globalThis, 'fetch', async (url: string) => {
    if (new URL(url).pathname === '/device') enabled = false;
    return Response.json({...home, pilot: false, beta: true, pushAvailable: true, enabled});
  });
  const {get, tap} = await draw(t, h(App));
  await tap(get('[aria-label="Settings"]'));
  const saved = () => [...storage].find(([key]) => key.includes('.alerts.'))?.[1];
  assert.equal(saved(), 'sol');
  storage.set('locked', 'yes');
  await act(() => prop(get('[aria-label="Turn notifications"]'), 'onValueChange')(false));
  assert.equal(saved(), '');

  // The next save works again.
  storage.delete('locked');
  await previousAlerts.remember(null);
});

test('a choice about notifications reaches the service after the registration already on its way', async t => {
  storage.clear();
  await remember('local');
  await previousAlerts.remember('sol');
  let enabled = false;
  let release = () => {};
  const hold = new Promise<void>(resolve => { release = resolve; });
  const asked: boolean[] = [];
  t.mock.method(globalThis, 'fetch', async (url: string, {body}: {body: string}) => {
    if (new URL(url).pathname === '/device') {
      const on = 'token' in (JSON.parse(body).device ?? {});
      asked.push(on);
      if (asked.length === 1) await hold;
      enabled = on;
    }
    return Response.json({...home, pilot: false, beta: true, pushAvailable: true, enabled});
  });
  const {get, tap} = await draw(t, h(App));
  await tap(get('[aria-label="Settings"]'));
  const toggle = () => get('[aria-label="Turn notifications"]');
  assert.deepEqual(asked, [true]);
  let done: Promise<void> | undefined;
  await act(async () => {
    done = prop(toggle(), 'onValueChange')(true);
    await new Promise(setImmediate);
  });
  assert.deepEqual(asked, [true]);
  await act(async () => {
    release();
    await done;
  });
  assert.equal(asked.length, 2);
  await act(() => prop(toggle(), 'onValueChange')(false));
  assert.equal(asked.length, 3);
  assert.ok(!asked[2] && !enabled);
  assert.equal(prop(toggle(), 'value'), false);
});

test('the empty lobby card and New game both open setup after reconnect', async t => {
  await remember('local');
  let offline = true;
  t.mock.method(globalThis, 'fetch', async () => offline ? Response.error() : Response.json({...home, games: [], pending: []}));
  const {get, tap, text, id, main} = await draw(t, h(App));
  const retry = get('[aria-label="Try again"]');
  flat(retry);
  offline = false;
  await tap(retry);
  const card = get('[aria-label="Start your first game"]');
  assert.ok(card && card.dataset.role === 'button');
  assert.match(text(card), /Start your first gamePlay against a computer, invite a friend, or share sol to join their game/);
  assert.ok(card.querySelector('[data-icon="chevron-forward"]'));
  assert.ok(main.querySelector('[aria-hidden="true"] [data-icon="planet-outline"]'));
  assert.equal(main.querySelectorAll('[data-id="lobby.create"]').length, 1);
  flat(id('lobby.create'));
  await tap(card);
  assert.ok(id('table.invite'));
  await tap(get('[aria-label="Back to games"]'));
  await tap('lobby.create');
  assert.ok(id('table.invite'));
});

test('Mute a game names the players, then the start, and speaks both', async t => {
  const games = [0, 1].map(i => ({
    ...game, id: String(i), automatic: true, title: 'Mars 11223' + i, createdAt: new Date(2026, 11, 28 + i, 9).getTime(), muted: i === 1,
    names: ['sol', 'lea', 'kai'].map(name => ({name, joined: 1})),
  }));
  const {tap, text, label, main} = await app(t, {...home, games: [...games, game], automaticTitles: true, pending: []});
  await tap(label('Settings'));
  assert.match(text(), /Mute a game.*lea, kaiStarted .*lea, kaiStarted /);
  assert.doesNotMatch(text(), /Mute lea|Mars 11223/);
  for (const {createdAt, muted} of games)
    assert.equal(prop(label('Mute the game with lea, kai, started ' + localDate(createdAt)), 'value'), muted);
  assert.ok(label('Mute Valley'));
  assert.equal(main.querySelectorAll('[aria-label^="Mute "]').length, 3);
});

test('the first game button describes the available ways to play', async t => {
  const {id} = await app(t, {...home, games: [], pending: []});
  assert.match(prop(id('lobby.first'), 'accessibilityHint'), /computer, invite a friend, or share sol/);
});

test('same-minute games in different sections have distinct mute switches', async t => {
  const games = [true, false].map(turn => ({
    ...game, id: String(turn), title: turn ? 'Mars 123456' : 'Mars 654321', turn, automatic: true,
    createdAt: 1234567890000, names: [{name: 'sol', joined: 1}, {name: 'lea', joined: 1}],
  }));
  const {tap, label, main} = await app(t, {...home, games, pending: [], automaticTitles: true});
  await tap(label('Settings'));
  const switches = Array.from(main.querySelectorAll('[aria-label^="Mute the game with lea"]'), el => el.getAttribute('aria-label'));
  assert.equal(switches.length, 2);
  assert.equal(new Set(switches).size, 2);
  assert.match(switches.join(' '), /Your move/);
  assert.match(switches.join(' '), /Waiting for players/);
});

test('Open names the computer once and retains the date, position and own seat', async t => {
  const opponent = 'Atlas · Normal CPU';
  const games = ['a', 'b'].map(id => ({
    ...game, id, automatic: true, title: 'Mars ABCDEF', createdAt: 1234567890000,
    names: [{name: 'sol', joined: 1}, {name: opponent, joined: 1, computer: 'normal' as const}],
  }));
  const {main} = await app(t, {...home, games, automaticTitles: true, pending: []});
  const rows = main.querySelectorAll('[data-id="lobby.open"]');
  assert.equal(rows.length, 2);
  rows.forEach((row, index) => {
    const label = row.getAttribute('aria-label')!;
    assert.equal(label.split('Atlas').length, 2);
    assert.doesNotMatch(row.textContent!, /CPU/);
    assert.match(label, /Open Atlas, .+?, game [12] of 2, Your move, sol$/);
    assert.ok(label.includes('game ' + (index + 1) + ' of 2'));
  });
});

test('A human who shares the short computer name keeps their account and rematch seat', async () => {
  const {gameLabel, rematch} = await import('../src/friends.ts');
  const table = {...game, phase: 'end', automatic: true, createdAt: 1234567890000, names: [
    {name: 'sol', joined: 1}, {name: 'atlas', joined: 1}, {name: 'atlas_hard_cpu', joined: 1},
    {name: 'Atlas · Hard CPU', joined: 1, computer: 'hard' as const},
    {name: 'Vega · Easy CPU', joined: 1, computer: 'easy' as const},
  ]};
  assert.equal(gameLabel(table, 'sol'), 'atlas, atlas_hard_cpu, Atlas, Vega');
  assert.deepEqual(rematch(table, 'sol'), {friends: ['atlas', 'atlas_hard_cpu'], computers: ['hard', 'easy']});
});

test('computer difficulty shows the checked choice in bright text alone', async t => {
  const {tap, label} = await app(t, home);
  await tap('lobby.create');
  await tap('table.computer');
  await tap(label('Atlas · Hard'));
  for (const level of ['Easy', 'Normal', 'Hard']) {
    const button = label('Atlas · ' + level);
    assert.equal(state(button).checked, level === 'Hard');
    assert.equal(native(button).style.borderBottomWidth, undefined);
    assert.equal(native(button.firstElementChild!).style.color, level === 'Hard' ? c.cyan : c.muted);
  }
});

async function newGame(t: TestContext, homes: Home[]) {
  storage.clear();
  await remember('local');
  // The app names each request and game with this.
  Object.assign((await import('expo')).uuid, {v4: () => crypto.randomUUID()});
  const sent: Record<string, unknown>[] = [];
  t.mock.method(globalThis, 'fetch', async (url: string, init: {body: string}) => {
    if (new URL(url).pathname === '/home') return Response.json(homes.length > 1 ? homes.shift() : homes[0]);
    sent.push(JSON.parse(init.body));
    return Response.json({id: 'new'});
  });
  const ui = await draw(t, h(App));
  const label = (text: string) => ui.get('[aria-label="' + text + '"]');
  await ui.tap('lobby.create');
  await ui.tap('table.computer');
  return {
    ...ui, label, sent,
    turn: (on: boolean) => act(() => prop(label('Fast mode'), 'onValueChange')(on)),
    create: async () => {
      await ui.tap('table.invite');
      for (let i = 0; i < 20; i++) await act(async () => {});
    },
  };
}

for (const on of [false, true]) {
  test('New game has a Fast mode switch that starts off and sends only a choice, on ' + on, async t => {
    const {label, text, turn, create, sent} = await newGame(t, [{...home, supportsFastMode: true}]);
    const panel = (name: string) => label(name).parentElement!.parentElement;
    assert.equal(prop(label('Fast mode'), 'value'), false);
    assert.equal(panel('Fast mode'), panel('Show other players’ VP'));
    assert.match(text(), /Fast modeTake two actions every turn, or pass for the generation\./);
    if (on) await turn(true);
    assert.equal(/Only your VP visible · Fast mode/.test(text()), on);
    await create();
    assert.deepEqual(sent.map(body => body.fastMode), [on ? true : undefined]);
  });
}

test('Fast mode cannot be sent to a service without it, and the switch stays until it is off', async t => {
  const {label, text, turn, create, sent} = await newGame(t, [{...home, supportsFastMode: true}, home]);
  await turn(true);
  await create();
  assert.equal(sent.length, 0);
  assert.match(text(), /Fast mode is unavailable\. Review the options\./);
  assert.equal(prop(label('Fast mode'), 'value'), true);
  await turn(false);
  assert.ok(!label('Fast mode'));
  await create();
  assert.deepEqual(sent.map(body => body.fastMode), [undefined]);
});

test('an open lobby learns that the service has Fast mode', async t => {
  await remember('local');
  let homes = 0;
  let changes = 0;
  t.mock.method(globalThis, 'fetch', async (url: string) => {
    if (new URL(url).pathname === '/home') return Response.json({...home, marker: String(homes), supportsFastMode: homes++ > 0});
    return changes++ ? new Promise<Response>(() => {}) : Response.json({changed: true});
  });
  const {get, tap} = await draw(t, h(App));
  for (let i = 0; i < 20; i++) await act(async () => {});
  assert.equal(homes, 2);
  await tap('lobby.create');
  assert.ok(get('[aria-label="Fast mode"]'));
});
