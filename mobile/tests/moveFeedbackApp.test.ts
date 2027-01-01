import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
import {test, type TestContext} from 'node:test';
import {setImmediate as settle} from 'node:timers/promises';
import {act, createElement as h} from 'react';
import {draw} from './draw.ts';
import type {Table} from '../src/client.ts';

type PlayProps = React.ComponentProps<typeof import('../src/Play').default>;
const ui = {
  play: {} as PlayProps,
  results: new Set<PlayProps['feedback']>(),
  listeners: new Set<(state: string) => void>(),
  notify(_table: string) {},
  open(_table: Table) {},
  tools: new Map<string, () => void>(),
  vibrations: 0,
  signOuts: 0,
};
Object.assign(globalThis, {ui});

// Observe what reaches the keyed Play, including any transient result during recovery.
const modules: Record<string, string> = {
  'react-native': `
    export const Linking = {}, KeyboardAvoidingView = p => p.children,
      Vibration = {vibrate() {ui.vibrations++;}},
      AppState = {currentState: 'active', addEventListener(_, fn) {
        ui.listeners.add(fn);
        return {remove: () => ui.listeners.delete(fn)};
      }};
  `,
  'react-native-safe-area-context': 'export const SafeAreaProvider = p => p.children, SafeAreaView = SafeAreaProvider',
  'expo': 'export const uuid = {namespace: {}, v5: () => "test"}',
  'expo-status-bar': 'export const StatusBar = () => null',
  'expo-font': 'export const useFonts = () => [true]',
  'expo-secure-store': `
    export const getItemAsync = async key => key.includes('session') ? 'local' : null,
      setItemAsync = async () => {}, deleteItemAsync = async () => {ui.signOuts++;};
  `,
  './alerts': `
    export const permissionDenied = async () => false, authorizedDevice = async () => null,
      register = async () => {}, listen = fn => {ui.notify = fn; return () => {};}, watchDevice = () => () => {};
  `,
  './UI': `
    export {Pressable as Control} from 'react-native';
    export const styles = {}, c = {}, Tool = p => {ui.tools.set(p.label, p.onPress); return null;},
      Revision = Tool, Button = Tool, Backdrop = Tool, Banner = Tool, Field = Tool, Toggle = Tool;
  `,
  './LobbyView': 'export const CopyButton = () => null, Lobby = p => {ui.open = p.open; return null;}',
  './Play': `export default p => {
    ui.play = p;
    if (p.feedback) ui.results.add(p.feedback);
    return p.notice;
  }`,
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

const table: Table = {id: 'one', joined: true, title: 'Mars', names: [], host: 'sol', muted: false};
const home = {name: 'sol', games: [table], beta: true, pushAvailable: true, marker: 'home'};
const action = {type: 'option'};
function view(revision: number, heat: number) {
  const owner = {name: 'sol', color: 'red', heat, megacredits: 33, steel: 8, titanium: 3, plants: 3, energy: 0,
    megacreditProduction: -2, steelProduction: 1, titaniumProduction: 0, plantProduction: 3, energyProduction: 0,
    heatProduction: 2, isActive: true, actionsTakenThisRound: 0, cardsInHandNbr: 0, cardCost: 3, steelValue: 2,
    titaniumValue: 3, tableau: [], tags: {}, terraformRating: 20,
    victoryPointsBreakdown: {total: 20, terraformRating: 20, milestones: 0, awards: 0, greenery: 0, city: 0, victoryPoints: 0}};
  return {
    color: owner.color, thisPlayer: owner, players: [owner, {...owner, color: 'blue', name: 'luna', isActive: false}],
    marker: revision + ':2:v2', requestId: 'choice' + revision, game: {generation: 1, phase: 'action', spaces: []},
    waitingFor: {...action, title: 'Gain heat', buttonLabel: 'Play'}, cardsInHand: [], preludeCardsInHand: [],
    dealtCorporationCards: [], dealtPreludeCards: [], dealtProjectCards: [], draftedCards: [], pickedCorporationCard: [],
  };
}
const before = view(6, 3);
const after = view(7, 5);

async function app(t: TestContext, initial: object = before, account = home) {
  t.mock.timers.enable({apis: ['setTimeout', 'Date']});
  ui.results.clear();
  ui.vibrations = 0;
  ui.signOuts = 0;
  ui.tools.clear();
  const calls: {path: string; body: object; signal: AbortSignal; reply: (value: unknown, status?: number) => void;
    lose: () => void}[] = [];
  t.mock.method(globalThis, 'fetch', (url: string, init: RequestInit) =>
    new Promise<Response>((resolve, reject) => calls.push({
      path: new URL(url).pathname, body: JSON.parse(String(init.body)), signal: init.signal!,
      reply: (value, status = 200) => resolve(Response.json(value, {status})),
      lose: () => reject(Error('Disconnected')),
    })));
  const {render, text} = await draw(t, h(App));
  t.after(() => {
    assert.equal(ui.vibrations, 0);
    assert.equal(ui.listeners.size, 0);
  });
  const run = (job: () => void) => act(async () => {job(); await settle();});
  const tick = (ms: number) => run(() => t.mock.timers.tick(ms));
  const state = (value: string) => run(() => ui.listeners.forEach(fn => fn(value)));
  function take(path: string) {
    const call = calls.shift();
    assert.equal(call?.path, path);
    return call!;
  }
  const reply = (path: string, value: unknown, status = 200) => run(() => take(path).reply(value, status));
  async function open(next: object) {
    const lobby = take('/changes');
    await run(() => ui.open(table));
    assert.ok(lobby.signal.aborted);
    await reply('/view', next);
  }
  async function submit(accepted?: () => void) {
    const watch = take('/changes');
    await run(() => ui.play.onSubmit(action, 'Play', accepted));
    assert.ok(watch.signal.aborted);
    return take('/move');
  }
  await reply('/home', account);
  await open(initial);
  return {calls, run, tick, state, take, reply, submit, open, render, text};
}

test('one POST yields one result on the new decision for three seconds from acceptance', async t => {
  const {calls, run, tick, take, render} = await app(t);
  const {onSubmit, decision} = ui.play;
  const watch = take('/changes');
  let accepted = 0;
  await run(() => {
    onSubmit(action, 'Play', () => accepted++);
    onSubmit(action, 'Play', () => accepted++);
  });
  assert.ok(watch.signal.aborted);
  const move = take('/move');
  assert.deepEqual(move.body, {id: table.id, requestId: before.requestId, action});
  assert.equal(calls.length, 0);
  await tick(1500);
  await run(() => move.reply(after));
  assert.equal(accepted, 1);
  assert.notEqual(ui.play.decision, decision);
  assert.equal(ui.play.busy, false);
  const result = ui.play.feedback;
  assert.deepEqual(result, {resources: {heat: {stock: 2}}, expiresAt: Date.now() + 3000});
  await tick(2999);
  await render(h(App));
  assert.equal(ui.play.feedback, result);
  await tick(1);
  assert.equal(ui.play.feedback, undefined);
  assert.equal(ui.results.size, 1);
  assert.deepEqual(take('/changes').body, {id: table.id, marker: after.marker});
  assert.equal(calls.length, 0);
});

test('an immediate follow-up clears the first result and a late timer cannot clear the second', async t => {
  const {submit, run, tick} = await app(t);
  const timers = t.mock.method(globalThis, 'setTimeout');
  const cleared = t.mock.method(globalThis, 'clearTimeout');
  const first = await submit();
  await run(() => first.reply(after));
  const old = timers.mock.calls.find(call => call.arguments[1] === 3000);
  assert.ok(old);
  await tick(351);
  const second = await submit();
  assert.ok(cleared.mock.calls.some(call => call.arguments[0] === old.result));
  assert.equal(ui.play.feedback, undefined);
  assert.deepEqual(second.body, {id: table.id, requestId: after.requestId, action});
  await run(() => second.reply(view(8, 4)));
  const result = ui.play.feedback;
  assert.deepEqual(result, {resources: {heat: {stock: -1}}, expiresAt: Date.now() + 3000});
  await tick(2649);
  await run(() => old.arguments[0]());
  assert.equal(ui.play.feedback, result);
  await tick(351);
  assert.equal(ui.play.feedback, undefined);
  assert.equal(ui.results.size, 2);
});

test('the submitted command count is fixed when the request is sent', async t => {
  const {take, run, reply} = await app(t);
  const actions = [action, action];
  take('/changes');
  await run(() => ui.play.onSubmit({type: 'staged', actions}, 'Confirm'));
  actions.pop();
  await reply('/move', view(8, 6));
  assert.deepEqual(ui.play.feedback?.resources, {heat: {stock: 3}});
});

test('a late timer cannot replay expired feedback on a session render', async t => {
  const {submit, run} = await app(t);
  const move = await submit();
  await run(() => move.reply(after));
  assert.ok(ui.play.feedback);
  t.mock.timers.setTime(Date.now() + 3000);
  await run(() => ui.play.onBodyLayout?.(75));
  assert.equal(ui.play.feedback, undefined);
});

test('refresh replaces the exact view even if the request and marker are unchanged', async t => {
  const {submit, run, reply, take, calls} = await app(t);
  const move = await submit();
  await run(() => move.reply(after));
  const stale = ui.play.onSubmit;
  assert.ok(ui.play.feedback);
  take('/changes');
  await run(ui.play.onRefresh);
  await reply('/view', after);
  assert.equal(ui.play.feedback, undefined);
  const watch = take('/changes');
  await run(() => stale(action, 'Old'));
  assert.equal(watch.signal.aborted, false);
  assert.equal(calls.length, 0);
});

test('leaving and reopening the same decision cannot revive feedback or submit an old callback', async t => {
  const {submit, run, reply, take, open, calls} = await app(t);
  const move = await submit();
  await run(() => move.reply(after));
  const stale = ui.play.onSubmit;
  assert.ok(ui.play.feedback);
  take('/changes');
  await run(ui.play.onBack);
  await reply('/home', home);
  await open(after);
  assert.equal(ui.play.feedback, undefined);
  await run(() => stale(action, 'Old'));
  assert.deepEqual(calls.map(call => call.path), ['/changes']);
});

test('unmount abandons the in-flight callback even after the same account and game reopen', async t => {
  const {submit, run, render, reply, open, calls} = await app(t);
  let accepted = false;
  const stale = ui.play.onSubmit;
  const move = await submit(() => accepted = true);
  await render(null);
  await render(h(App));
  await reply('/home', home);
  await open(before);
  await run(() => move.reply(after));
  await run(() => stale(action, 'Old'));
  assert.equal(accepted, false);
  assert.equal(ui.results.size, 0);
  assert.equal(ui.play.view.marker, before.marker);
  assert.deepEqual(calls.map(call => call.path), ['/changes']);
});

test('a late conflict read cannot sign out a reopened session', async t => {
  const {submit, run, take, render, reply, open} = await app(t);
  const move = await submit();
  await run(() => move.reply({}, 409));
  const recovery = take('/view');
  await render(null);
  await render(h(App));
  await reply('/home', home);
  await open(before);
  await run(() => recovery.reply({}, 401));
  assert.equal(ui.signOuts, 0);
  assert.equal(ui.results.size, 0);
});

test('background and resume during submission preserve acceptance and suppress feedback', async t => {
  const {submit, run, reply, state, calls} = await app(t);
  let accepted = 0;
  const move = await submit(() => accepted++);
  await state('background');
  await state('active');
  assert.equal(move.signal.aborted, false);
  assert.equal(calls.length, 0);
  await run(() => move.reply(after));
  assert.equal(accepted, 1);
  assert.equal(ui.play.view.marker, after.marker);
  await reply('/view', after);
  assert.equal(ui.results.size, 0);
  assert.deepEqual(calls.map(call => call.path), ['/changes']);
});

test('inactivity immediately clears feedback through resume and catch-up', async t => {
  const {submit, run, reply, take, state} = await app(t);
  const move = await submit();
  await run(() => move.reply(after));
  assert.ok(ui.play.feedback);
  take('/changes');
  await state('inactive');
  assert.equal(ui.play.feedback, undefined);
  await state('active');
  assert.equal(ui.play.feedback, undefined);
  await reply('/view', view(8, 6));
  assert.equal(ui.play.feedback, undefined);
});

test('a pending alert waits for the submit, then a different account and seat replace the viewer', async t => {
  const {submit, run, reply, take, calls} = await app(t);
  const move = await submit();
  await run(() => ui.notify(table.id));
  assert.equal(calls.length, 0);
  await run(() => move.reply(after));
  const stale = ui.play.onSubmit;
  assert.ok(ui.play.feedback);
  assert.ok(take('/changes').signal.aborted);
  await reply('/home', {...home, name: 'luna'});

  // The game asked for along with the list is read again for the new account.
  take('/view');
  await reply('/view', {...after, thisPlayer: after.players[1], color: 'blue'});
  assert.equal(ui.play.view.thisPlayer.name, 'luna');
  assert.equal(ui.play.feedback, undefined);
  take('/changes');
  await run(() => stale(action, 'Old'));
  assert.equal(calls.length, 0);
});

test('a saved Draft pick survives rejection and clears before restoring an identical offer on success', async t => {
  const draft = {...before, marker: '6:2', game: {...before.game, phase: 'drafting'},
    waitingFor: {type: 'card', title: 'Keep one', min: 1, max: 1, cards: [{name: 'Mine'}, {name: 'Fish'}]}};
  const {run, take, reply} = await app(t, draft);
  const pick = {step: 0, draft: {cards: ['Mine']}};
  ui.play.save(pick);
  let accepted = 0;
  const send = () => {
    take('/changes');
    const {save, onSubmit} = ui.play;
    return run(() => onSubmit({type: 'card', cards: ['Mine']}, 'Draft', () => {
      accepted++;
      save({step: 0, draft: {}});
    }));
  };
  await send();
  await reply('/move', {message: 'Pick again'}, 400);
  assert.equal(accepted, 0);
  assert.equal(ui.play.confirmMove, undefined);
  take('/changes');
  await run(ui.play.onRefresh);
  await reply('/view', draft);
  assert.deepEqual(ui.play.initial, pick);
  await send();
  await reply('/move', {...draft, marker: '7:2', cardsInHand: [{name: 'Mine'}]});
  assert.equal(accepted, 1);
  assert.equal(ui.play.initial, undefined);
  assert.equal(ui.results.size, 0);
});

for (const status of [409, 408, 503, 'lost', 'timeout'] as const) {
  test('failed recovery keeps the duplicate guard and the changed decision stays silent after ' + status, async t => {
    const {run, submit, tick, reply, calls, text} = await app(t);
    let accepted = 0;
    const move = await submit(() => accepted++);
    if (status === 'timeout') await tick(25000);
    else if (status === 'lost') await run(move.lose);
    else await run(() => move.reply({}, status));
    if (status === 409) await reply('/view', {}, 503);
    await reply('/view', {}, 503);
    assert.ok(ui.play.confirmMove);
    await run(() => ui.play.onSubmit(action, 'Repeat'));
    assert.equal(calls.length, 0);
    await tick(1000);
    await reply('/view', after);
    assert.equal(ui.play.confirmMove, undefined);
    assert.match(text(), /decision changed. Check History/);
    assert.equal(accepted, 0);
    assert.equal(ui.results.size, 0);
    assert.deepEqual(calls.map(call => call.path), ['/changes']);
  });
}

test('preview, automatic reads, alerts and computer retry cannot create feedback', async t => {
  const {run, reply, take, calls} = await app(t);
  const preview = ui.play.onPreview([action]);
  await reply('/changes', {changed: true});
  await reply('/preview', {...after, boundary: 'draw'});
  await preview;
  assert.equal(ui.play.view.marker, before.marker);
  await reply('/view', after);
  take('/changes');
  await run(() => ui.notify(table.id));
  await reply('/home', home);
  await reply('/view', view(8, 6));
  await reply('/changes', {changed: true});
  await reply('/view', {...view(9, 7), computerStatus: 'paused'});
  take('/changes');
  await run(ui.tools.get('Retry computer turn')!);
  await reply('/retry-computer', view(10, 8));
  assert.equal(ui.play.view.marker, '10:2:v2');
  assert.equal(ui.results.size, 0);
  assert.deepEqual(calls.map(call => call.path), ['/changes']);
});

for (const reason of ['mixed revisions', 'local service', 'another seat']) {
  test('acceptance stays independent of attribution for ' + reason, async t => {
    const {submit, run, calls} = await app(t, before, {...home, beta: reason !== 'local service'});
    const next = reason === 'mixed revisions' ? view(8, 5) :
      reason === 'another seat' ? {...after, thisPlayer: after.players[1], color: 'blue'} : after;
    let accepted = 0;
    const move = await submit(() => accepted++);
    await run(() => move.reply(next));
    assert.equal(accepted, 1);
    assert.equal(ui.play.view.marker, next.marker);
    assert.equal(ui.results.size, 0);
    assert.deepEqual(calls.map(call => call.path), ['/changes']);
  });
}

test('session expiry discards the old submit callback', async t => {
  const {submit, run, calls, text} = await app(t);
  const stale = ui.play.onSubmit;
  const move = await submit();
  await run(() => move.reply({message: 'Expired'}, 401));
  assert.match(text(), /Expired/);
  await run(() => stale(action, 'Old'));
  assert.equal(ui.results.size, 0);
  assert.equal(calls.length, 0);
});

test('an exception after acceptance never starts lost-move recovery', async t => {
  const {submit, run, calls} = await app(t);
  const move = await submit(() => {throw Error('Failed to clear selection');});
  await run(() => move.reply(after));
  assert.equal(ui.play.view.marker, after.marker);
  assert.equal(ui.play.confirmMove, undefined);
  assert.deepEqual(calls.map(call => call.path), ['/changes']);
});

test('a failed poll blocks an old press even before the delayed banner renders', async t => {
  const {calls, take} = await app(t);
  const submit = ui.play.onSubmit;
  await act(async () => {
    take('/changes').lose();
    await settle();
    submit(action, 'Play');
  });
  assert.ok(ui.play.delayed);
  assert.equal(calls.length, 0);
});
