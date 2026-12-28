import {openBoard} from './openBoard.ts';
import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
import {test, type TestContext} from 'node:test';
import {setImmediate as settle} from 'node:timers/promises';
import {act, createElement as h} from 'react';
import {draw, measure, native, screen} from './draw.ts';
import {c} from '../src/design.ts';
import {bundledArt} from './bundledArt.ts';
import type {PlayerView} from '../src/game.ts';
import {SessionDrafts, tableKey, type TurnDraft} from '../src/turnDraft.ts';

const players = ['red', 'blue', 'green', 'black', 'yellow'].map((color, index) => ({
  color, name: 'Player ' + index, tableau: [], tags: {}, terraformRating: 26, needsToDraft: true,
  megacredits: 108, megacreditProduction: -3, steel: 12, steelValue: 3,
}));
const cards = ['Birds', 'Mine', 'Windmills', 'Fish'].map(name => ({name}));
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
const refreshed = {...view, marker: 'second', players: view.players.map((p, i) => i === 1 ? {...p, needsToDraft: false} : p),
  waitingFor: {...prompt, title: {data: [{value: 'blue', type: 2}], message: prompt.title.message},
    cards: cards.map(card => ({...card, facts: {owner: 'red'}})), type: 'card'}};
const pair = {...view, waitingFor: {...prompt, min: 2, max: 2, title: 'Select two cards to keep'}};
function repick(count: number) {
  return {...view, marker: 'accepted', requestId: 'change', draftedCards: cards.slice(0, count),
    waitingFor: {...prompt, title: 'You can change your selection', optional: true, min: count, max: count,
      cards: [...cards.slice(count), ...cards.slice(0, count).map(card => ({...card, isDisabled: count === 1}))]}};
}
const pick = (...cards: string[]) => ({step: 0, draft: {cards}});
const unsure = 'We couldn’t confirm your draft pick.';
const changed = unsure + ' See your cards in Drafted.';

// One text starts with the other, so compare the whole label of the notice on the open tab.
function shownNotice(message: string) {
  const visible = Array.from(document.querySelectorAll<HTMLElement>('button[aria-label*="draft pick"], button[aria-label*="still pending"]'))
    .filter(node => !node.closest('[hidden]') && !node.querySelector('[hidden]'));
  assert.deepEqual(visible.map(node => node.getAttribute('aria-label')), message ? [message] : []);
  if (message) assert.equal(visible[0].textContent, message);
}

test('the same table and seat on two services keep independent picks', () => {
  const drafts = new SessionDrafts();
  const first = tableKey('local', 'sol', 'one');
  const second = tableKey('other', 'sol', 'one');
  drafts.save(first, view, pick('Birds'));
  assert.equal(drafts.restore(second, view), undefined);
  drafts.save(second, view, pick('Mine'));
  assert.deepEqual(drafts.restore(first, refreshed), pick('Birds'));
  assert.deepEqual(drafts.restore(second, refreshed), pick('Mine'));
});

test('a matching draft still requires distinct, enabled offers within the limit', () => {
  const drafts = new SessionDrafts();
  for (const [offer, invalid] of [
    [view, pick('Comet')], [repick(1), pick('Birds')], [view, pick('Mine', 'Fish')],
    [pair, pick('Mine', 'Mine')], [pair, pick('Mine', 'Comet')], [view, pick()],
    [{...view, waitingFor: {...prompt, cards: []}}, pick('Mine')],
    [{...view, waitingFor: {...prompt, cards: [cards[1], cards[1]]}}, pick('Mine')],
    [{...view, waitingFor: {...prompt, min: 2, max: 1}}, pick('Mine')],
  ] satisfies Array<[PlayerView, TurnDraft]>) {
    drafts.save('one', offer, pick('Mine'));
    drafts.save('one', offer, invalid);
    assert.equal(drafts.restore('one', offer), undefined);
  }
});

test('an incomplete draft cannot establish the generation or committed picks', () => {
  const drafts = new SessionDrafts();
  const noRound = structuredClone(view);
  Reflect.deleteProperty(noRound, 'draftedCards');
  const noGeneration = structuredClone(view);
  Reflect.deleteProperty(noGeneration.game, 'generation');
  for (const incomplete of [noRound, noGeneration]) {
    drafts.save('one', incomplete, pick('Birds'));
    assert.equal(drafts.restore('one', incomplete), undefined);
  }
});

test('a seat change, closed prompt or changed offer invalidates only that game, even on return', () => {
  const drafts = new SessionDrafts();
  drafts.save('two', pair, pick('Mine'));
  for (const next of [
    {...view, color: 'blue', thisPlayer: {...view.thisPlayer, color: 'blue'},
      players: view.players.map(p => p.color === 'blue' ? {...p, name: view.thisPlayer.name} : p)},
    {...view, players: view.players.slice(1)}, {...view, thisPlayer: {...view.thisPlayer, color: 'blue'}},
    {...view, waitingFor: undefined}, {...view, requestId: undefined}, {...view, requestId: 'next'},
    {...view, waitingFor: {...prompt, cards: [{...cards[0], isDisabled: true}, ...cards.slice(1)]}},
    {...view, waitingFor: {...prompt, cards: cards.slice(1)}}, repick(1), repick(2),
  ]) {
    drafts.save('one', view, pick('Birds'));
    assert.equal(drafts.restore('one', next), undefined);
    assert.equal(drafts.restore('one', view), undefined);
    assert.deepEqual(drafts.restore('two', pair), pick('Mine'));
  }
  drafts.save('one', view, pick('Fish'));
  drafts.clear();
  assert.equal(drafts.restore('two', pair), undefined);
  assert.equal(drafts.restore('one', refreshed), undefined);
});

// Extend draw's native controls to mount the real lobby, App, PlaySession and card reader together.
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

let touch = 0;
async function app(t: TestContext) {
  await bundledArt(t);
  t.mock.timers.enable({apis: ['setTimeout']});
  const home = {name: 'sol', marker: 'lobby', games: ['one', 'two'].map(id => (
    {id, title: id, joined: true, names: [], turn: true}
  ))};
  const moves: unknown[] = [];
  const reads: string[] = [];
  let change = Promise.withResolvers<Response>();
  const server = {home, moves, reads, next: view, status: 200, hold: undefined as Promise<Response> | undefined};
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body));
    switch (new URL(url).pathname) {
    case '/home': return Response.json(home);
    case '/changes':
      change = Promise.withResolvers<Response>();
      return change.promise;
    case '/view':
      reads.push(body.id);
      return server.hold ? (await server.hold).clone() : Response.json(server.next);
    case '/activity': return Response.json([]);
    case '/login': return Response.json({token: 'local'});
    case '/logout': return Response.json({});
    case '/move':
      moves.push(body);
      return Response.json(server.next, {status: server.status});
    default: throw new Error('Unexpected request');
    }
  });
  const {tap, get, id, text} = await draw(t, h(App));
  const press = (label: string) => tap(get('[aria-label="' + label + '"]'));
  const open = (table = 'one') => tap(get('[aria-label^="Open ' + table + ',"]'));
  const back = () => press('Back to games');
  const notify = () => act(async () => { change.resolve(Response.json({changed: true})); await settle(); });
  const state = (value: string) => act(() => listeners.forEach(fn => fn(value)));
  const pull = (list: string) => act(async () => {
    await Reflect.get(native(id(list)), 'refreshControl').props.onRefresh();
  });
  const submit = () => act(async () => {
    touch = Math.max(touch, Date.now()) + 500;
    Reflect.get(native(id('turn.submit')), 'onPress')({nativeEvent: {timestamp: touch}});
  });
  function selected(...names: string[]) {
    const checked = cards.filter(({name}) => {
      const card = id('select.' + name);
      return card && Reflect.get(native(card), 'accessibilityState')?.checked;
    });
    assert.deepEqual(checked.map(card => card.name), names);
    assert.equal(Reflect.get(native(id('turn.submit')), 'disabled'), names.length < server.next.waitingFor!.min!);
  }
  return {server, tap, get, id, text, press, open, back, notify, state, pull, selected, submit};
}

for (const [width, height, fontScale] of [[375, 667, 1], [440, 956, 1], [375, 667, 1.6], [440, 956, 1.6]]) {
  test(`a rival board retry keeps the owner's draft at ${width}, scale ${fontScale}`, async t => {
    Object.assign(screen, {width, height, fontScale});
    const saved = t.mock.method(SessionDrafts.prototype, 'save');
    const {server, tap, id, get, open, press, pull, selected, submit} = await app(t);
    const round = (state: PlayerView) => ({...state, draftedCards: [{name: 'Mine'}, {name: 'Acquired Company'}],
      waitingFor: {...state.waitingFor!, cards: state.waitingFor!.cards!.slice(2)}});
    server.next = round(view);
    await open();
    await tap('select.Windmills');
    const [key, actor, turn] = saved.mock.calls[0].arguments;
    assert.deepEqual(JSON.parse(key).slice(1), ['sol', 'one']);
    assert.deepEqual([actor.requestId, actor.color, actor.thisPlayer.name], ['pick', 'red', 'Player 0']);
    assert.deepEqual(turn, pick('Windmills'));
    await tap('tab.2');
    for (const {name} of server.next.draftedCards!) {
      await tap(get('[data-id="cards.scroll"] [data-id="details.' + name + '"]'));
      assert.ok(id('reader.face') && !id('card.start'));
      await press('Close details');
    }
    await openBoard(tap, 'blue');
    server.hold = Promise.resolve(Response.json({}, {status: 503}));
    await pull('board.blue');
    assert.equal(Reflect.get(native(id('turn.submit')), 'disabled'), true);
    server.hold = undefined;
    server.next = round(refreshed);
    await press('Updates delayed. Retry');
    assert.ok(id('board.stock.blue') && id('game.stock'));
    await tap('players.all');
    await tap('comparison.row.red');
    assert.ok(id('board.red') && !id('board.stock.red'));
    await tap('tab.2');
    await tap('cards.side.board');
    assert.ok(Reflect.get(native(id('cards.side.board')), 'accessibilityState').selected);
    await tap('tab.0');
    await tap('details.Fish');
    await press('Close details');
    selected('Windmills');
    assert.equal(saved.mock.callCount(), 1);
    assert.deepEqual(server.moves, []);
    await submit();
    assert.deepEqual(server.moves, [{id: 'one', requestId: 'pick', action: {type: 'card', cards: ['Windmills']}}]);
  });

  test('a double tap reopening a game cannot submit the restored draft at ' + width + ', scale ' + fontScale, async t => {
    Object.assign(screen, {width, height, fontScale});
    const {server, tap, get, id, open, back, selected, submit} = await app(t);
    await open();
    await tap('select.Mine');
    server.home.games.unshift(...Array.from({length: 12}, (_, i) => ({...server.home.games[0], id: String(i), title: 'Game ' + i})));
    await back();
    server.next = refreshed;
    touch = Math.max(touch, Date.now());
    const hit = (target: HTMLElement, delay: number) => act(async () => {
      touch += delay;
      Reflect.get(native(target), 'onPress')({nativeEvent: {timestamp: touch, pageX: width / 2, pageY: height - 120}});
    });
    await hit(get('[aria-label^="Open one,"]'), 500);
    selected('Mine');
    await hit(id('turn.submit'), 45);
    assert.deepEqual(server.moves, []);
    selected('Mine');
    await submit();
    assert.deepEqual(server.moves, [{id: 'one', requestId: 'pick', action: {type: 'card', cards: ['Mine']}}]);
  });

  test('returning waits for a fresh draft and never sends a move at ' + width + ', scale ' + fontScale, async t => {
    Object.assign(screen, {width, height, fontScale});
    const {server, tap, id, press, open, back, notify, state, pull, selected} = await app(t);
    await open();
    await tap('select.Birds');
    await tap('details.Mine');
    await press('Close details');
    selected('Birds');
    await tap('details.Mine');
    await press('Select card');
    selected('Mine');
    await tap('tab.1');
    await tap('tab.2');
    await pull('cards.scroll');
    await tap('tab.3');
    await tap('tab.0');
    selected('Mine');
    server.next = refreshed;
    await notify();
    selected('Mine');
    await state('background');
    await state('active');
    await pull('turn.scroll');
    selected('Mine');

    const stale = Promise.withResolvers<Response>();
    server.hold = stale.promise;
    await notify();
    await back();
    server.hold = undefined;
    await open('two');
    selected();
    await tap('select.Fish');
    await act(async () => { stale.resolve(Response.json({...view, requestId: 'stale'})); await settle(); });
    selected('Fish');
    await back();
    const fresh = Promise.withResolvers<Response>();
    server.hold = fresh.promise;
    await open();
    assert.ok(!id('select.Mine'));
    await act(async () => { fresh.resolve(Response.json(refreshed)); await settle(); });
    selected('Mine');
    assert.deepEqual(server.reads, ['one', 'one', 'one', 'one', 'one', 'one', 'two', 'one']);
    server.hold = Promise.resolve(Response.json({}, {status: 503}));
    await pull('turn.scroll');
    server.hold = undefined;
    await press('Updates delayed. Retry');
    selected('Mine');
    await tap('select.Mine');
    await back();
    await open();
    selected();
    await back();
    await open('two');
    selected('Fish');
    server.next = {...view, requestId: 'rotated'};
    await notify();
    selected();
    assert.deepEqual(server.moves, []);
  });
}

for (const [width, height] of [[375, 667], [440, 956]]) {
  test('the first delayed frame separates a partial ocean pill at ' + width, async t => {
    Object.assign(screen, {width, height, fontScale: 1});
    const {open, server, pull, get, id} = await app(t);
    await open();
    const proto = Object.getPrototypeOf(id('game.globals'));
    const original = proto.getBoundingClientRect;
    t.after(() => {proto.getBoundingClientRect = original;});
    proto.getBoundingClientRect = function() {
      const stat = width === 375 ? 36 : 48;
      return {width: this.dataset.id === 'game.globals' ? 3 * stat + 20 : stat};
    };
    const buttons = Object.getPrototypeOf(get('[aria-label="Back to games"]'));
    const previous = buttons.getBoundingClientRect;
    t.after(() => {buttons.getBoundingClientRect = previous;});
    buttons.getBoundingClientRect = () => ({width: 142});
    server.hold = Promise.resolve(Response.json({}, {status: 503}));
    await pull('turn.scroll');
    const retry = get('[aria-label="Updates delayed. Retry"]');
    const margin = native(retry).style.marginRight;
    const page = native(id('game.globals').parentElement!).style.minWidth;
    assert.equal(margin, width === 375 ? page - 142 : 0);
    const row = id('game.stats');
    const end = width === 375 ? 4 + 128 + 4 + 36 : 4 + 48;
    const report = Reflect.get(native(row), 'onContentSizeChange');
    await act(() => report(page + end, 44));
    assert.deepEqual(Reflect.get(native(row), 'snapToOffsets'), [0, end]);
    await act(() => report(page * 3, 44));
    assert.equal(Reflect.get(native(row), 'snapToOffsets'), undefined);
  });

  test('the normal header never inherits the Retry overflow arrow or spacing at ' + width, async t => {
    Object.assign(screen, {width, height, fontScale: 1});
    const {id, open, server, pull, press} = await app(t);
    await open();
    const stats = ['phase', 'temperature', 'oxygen', 'oceans'];
    await act(() => {
      for (const [i, key] of stats.entries()) {
        measure(id('game.' + key), [18, 44, 36, 55][i], 18);
      }
      assert.equal(id('seat.red').textContent, '1You26 TR');
      Reflect.get(native(id('game.stats')), 'onContentSizeChange')(width - 84, 42);
    });
    const gap = native(id('game.globals')).style.gap;
    assert.ok(gap > 4);
    assert.ok(!id('game.overflow'));
    server.hold = Promise.resolve(Response.json({}, {status: 503}));
    await pull('turn.scroll');
    assert.equal(id('game.overflow').getAttribute('aria-hidden'), 'true', 'exclude the decorative arrow subtree');
    await act(() => {
      stats.forEach(key => measure(id('game.' + key), 28, 18));
      Reflect.get(native(id('game.stats')), 'onContentSizeChange')(width + 100, 44);
    });
    server.hold = undefined;
    await press('Updates delayed. Retry');
    assert.ok(!id('game.overflow'));
    assert.equal(native(id('game.globals')).style.gap, gap);
  });

  test('pulling keeps Draft visible without submitting or moving the game stats at ' + width, async t => {
    Object.assign(screen, {width, height, fontScale: 1});
    const {tap, open, server, id, submit, selected} = await app(t);
    await open();
    await tap('select.Birds');
    const held = Promise.withResolvers<Response>();
    server.hold = held.promise;
    const control = () => Reflect.get(native(id('turn.scroll')), 'refreshControl').props;
    await act(async () => { void control().onRefresh(); await settle(); });
    assert.ok(control().refreshing);
    assert.ok(control().progressViewOffset < 0, 'keep the fading indicator above the first line');
    assert.ok(control().progressViewOffset > -15, 'keep the 30 pt spinner inside the scroll area');
    assert.equal(control().accessibilityLabel, 'Updating game');
    const action = native(id('turn.submit'));
    assert.equal(Reflect.get(action, 'accessibilityLabel'), 'Draft');
    assert.equal(Reflect.get(action, 'disabled'), true);
    assert.ok(!Reflect.get(action, 'accessibilityState').busy);
    assert.ok(!id('turn.submit').querySelector('span[hidden]'));
    assert.ok(!id('game.overflow'));
    await submit();
    await act(async () => { held.resolve(Response.json(refreshed)); await settle(); });
    selected('Birds');
    assert.deepEqual(server.moves, []);
  });

  test('the pull indicator clears before content returns and resets on the next drag at ' + width, async t => {
    Object.assign(screen, {width, height, fontScale: 1});
    const {open, id, pull, tap, server} = await app(t);
    await open();
    const list = (name: string) => native(id(name));
    const ring = (name: string) => Reflect.get(list(name), 'refreshControl').props;
    const begin = (name: string) => act(() => Reflect.get(list(name), 'onScrollBeginDrag')?.());
    const color = ring('turn.scroll').tintColor;
    assert.notEqual(color, 'transparent');
    assert.ok(ring('turn.scroll').progressViewOffset >= -10, 'leave space for the expanded spokes');
    await pull('turn.scroll');
    assert.equal(ring('turn.scroll').tintColor, 'transparent');
    await tap('tab.2');
    await begin('cards.scroll');
    assert.equal(ring('cards.scroll').tintColor, color);
    server.hold = Promise.resolve(Response.json({}, {status: 503}));
    await pull('cards.scroll');
    assert.equal(ring('cards.scroll').tintColor, 'transparent');
    await begin('cards.scroll');
    assert.equal(ring('cards.scroll').tintColor, color);
    assert.deepEqual(server.moves, []);
  });

  test('a completed iOS pull moves the native fade out of only its own viewport at ' + width, async t => {
    Object.assign(screen, {width, height, fontScale: 1.35});
    const {open, pull, tap, id} = await app(t);
    const ring = (name: string) => Reflect.get(native(id(name)), 'refreshControl').props;
    await open();
    await tap('tab.2');
    await pull('cards.scroll');
    await tap('cards.side.board');
    const board = 'board.red';
    const control = ring(board);
    assert.equal(control.tintColor, ring('turn.scroll').tintColor);
    assert.notEqual(control.tintColor, 'transparent');
    assert.ok(ring('cards.scroll').progressViewOffset <= -44);
    assert.ok(control.progressViewOffset >= -10);
    await pull(board);
    assert.ok(ring(board).progressViewOffset <= -44);
    await act(() => Reflect.get(native(id(board)), 'onScrollBeginDrag')());
    assert.equal(ring(board).progressViewOffset, control.progressViewOffset);
  });

  test('iOS releases a full pull once without changing the inset under the finger at ' + width, async t => {
    Object.assign(screen, {width, height, fontScale: 1});
    const {open, tap, id, server, selected, submit} = await app(t);
    await open();
    await tap('select.Birds');
    const reads = server.reads.length;
    const list = () => native(id('turn.scroll'));
    const drag = async (y: number) => {
      const indicator = () => Reflect.get(list(), 'refreshControl').props;
      await act(() => Reflect.get(list(), 'onScrollBeginDrag')());
      await act(() => Reflect.get(list(), 'onScroll')({nativeEvent: {contentOffset: {y: -105}}}));
      assert.equal(indicator().ready, true);
      await act(() => Reflect.get(list(), 'onScroll')({nativeEvent: {contentOffset: {y}}}));
      assert.equal(indicator().ready, y < -80);
      assert.equal(Reflect.get(list(), 'contentInset')?.top ?? 0, 0);
      assert.equal(server.reads.length, reads);
      await act(async () => {
        Reflect.get(list(), 'onScrollEndDrag')({nativeEvent: {contentOffset: {y}}});
        await settle();
      });
    };
    await drag(-28);
    assert.equal(server.reads.length, reads);
    const held = Promise.withResolvers<Response>();
    server.hold = held.promise;
    await drag(-100);
    assert.equal(Reflect.get(list(), 'refreshControl').props.ready, false);
    assert.equal(server.reads.length, reads + 1);
    assert.ok(Reflect.get(native(id('select.Birds')), 'accessibilityState')?.checked);
    await submit();
    assert.equal(Reflect.get(native(id('turn.submit')), 'disabled'), true);
    await act(async () => { held.resolve(Response.json(refreshed)); await settle(); });
    selected('Birds');
    assert.equal(Reflect.get(native(id('turn.submit')), 'disabled'), false);
    assert.deepEqual(server.moves, []);
  });

  test('an older recovery response arriving after Retry cannot restore a previous pack at ' + width, async t => {
    Object.assign(screen, {width, height, fontScale: 1});
    const {open, tap, id, server, selected, press, submit} = await app(t);
    await open();
    await tap('select.Birds');
    const failed = Promise.withResolvers<Response>();
    server.hold = failed.promise;
    const request = Reflect.get(native(id('turn.scroll')), 'refreshControl').props;
    await act(async () => { void request.onRefresh(); });
    const pending = Promise.withResolvers<Response>();
    server.hold = pending.promise;
    await act(async () => {
      failed.resolve(Response.json({message: 'Refresh failed'}, {status: 503}));
      await settle();
    });
    assert.equal(server.reads.length, 3);
    await press('Refresh failed');
    server.next = {...view, requestId: 'next', waitingFor: {...prompt, cards: cards.slice(1)}};
    server.hold = undefined;
    await press('Updates delayed. Retry');
    assert.equal(server.reads.length, 4);
    const newPack = () => {
      assert.ok(!id('select.Birds'));
      assert.ok(id('select.Mine'));
      selected();
      assert.deepEqual(server.moves, []);
    };
    newPack();
    await act(async () => { pending.resolve(Response.json(refreshed)); await settle(); });
    newPack();
    await submit();
    newPack();
  });

  for (const timeout of [false, true]) {
    test('Draft waits for a current view after ' + (timeout ? 'timeout' : '503') + ' at ' + width, async t => {
      Object.assign(screen, {width, height, fontScale: 1});
      const {open, tap, server, id, press, selected, submit} = await app(t);
      await open();
      await tap('select.Birds');
      const stale = Promise.withResolvers<Response>();
      server.hold = stale.promise;
      await act(async () => { void Reflect.get(native(id('turn.scroll')), 'refreshControl').props.onRefresh(); });
      const retry = Promise.withResolvers<Response>();
      server.hold = retry.promise;
      await act(async () => {
        if (timeout) t.mock.timers.tick(25000);
        else stale.resolve(Response.json({message: 'Refresh failed'}, {status: 503}));
        await settle();
      });
      assert.equal(server.reads.length, 3, 'automatic recovery started');
      const blocked = async () => {
        assert.equal(Reflect.get(native(id('turn.submit')), 'disabled'), true);
        assert.equal(Reflect.get(native(id('select.Birds')), 'accessibilityState').checked, true);
        await submit();
        assert.deepEqual(server.moves, []);
      };
      await blocked();
      await press(timeout ? 'Could not reach the table service. Refresh before repeating a move.' : 'Refresh failed');
      await blocked();
      await tap('details.Mine');
      await press('Close details');
      if (timeout) {
        await act(async () => { stale.resolve(Response.json(pair)); await settle(); });
        await blocked();
      } else {
        server.hold = undefined;
        server.next = refreshed;
        await press('Updates delayed. Retry');
      }
      await act(async () => { retry.resolve(Response.json(timeout ? refreshed : pair)); await settle(); });
      selected('Birds');
      assert.deepEqual(server.moves, []);
      await submit();
      assert.deepEqual(server.moves, [{id: 'one', requestId: 'pick', action: {type: 'card', cards: ['Birds']}}]);
    });
  }
}

test('lobby banner hides the decorative planet from accessibility', async t => {
  const {get} = await app(t);
  assert.ok(get('[aria-hidden="true"] [data-icon="planet"]'));
});

test('draft picks stay private to each account and expire on sign out', async t => {
  const {server, tap, press, open, back, selected, text, id} = await app(t);
  await open();
  await tap('select.Mine');
  server.home.name = 'luna';
  await back();
  await open();
  selected();
  await tap('select.Fish');
  server.home.name = 'sol';
  await back();
  await open();
  selected('Mine');
  await back();
  await press('Settings');
  await press('Sign out');
  assert.match(text(), /Welcome back/);
  await act(() => {
    Reflect.get(native(id('field.Username')), 'onChangeText')(server.home.name);
    Reflect.get(native(id('auth.password')), 'onChangeText')('x'.repeat(12));
  });
  await act(async () => { id('auth.submit').click(); });
  await open();
  selected();
  assert.deepEqual(server.moves, []);
});

test('an alert opens the table for the account from the refreshed lobby', async t => {
  const {server, tap, open, back, selected} = await app(t);
  await open();
  await tap('select.Mine');
  await back();
  server.home.name = 'luna';
  await act(async () => alerts.open('one'));
  selected();
  assert.deepEqual(server.moves, []);
});

test('an alert switching accounts hides the previous seat while waiting for the new view', async t => {
  const {server, tap, open, back, id, selected} = await app(t);
  await open();
  await tap('select.Mine');
  await back();
  await open();
  selected('Mine');
  server.home.name = 'luna';
  const fresh = Promise.withResolvers<Response>();
  server.hold = fresh.promise;
  await act(async () => alerts.open('one'));
  assert.ok(!id('select.Mine'));
  await act(async () => { fresh.resolve(Response.json(view)); await settle(); });
  selected();
  assert.deepEqual(server.moves, []);
});

test('a draft conflict points to the visible Drafted cards without guessing which pick counted', async t => {
  const {server, open, tap, submit, id, get, text, press, notify} = await app(t);
  await open();
  await tap('select.Mine');
  server.status = 409;
  server.next = repick(1);
  await submit();
  checkReference(id('draft.reference'), ['Birds']);
  shownNotice(changed);
  assert.doesNotMatch(text(), /Check History/);
  await tap('tab.3');
  shownNotice(unsure);
  await tap('tab.1');
  shownNotice(unsure);
  await tap('tab.0');
  server.hold = Promise.resolve(Response.json({}, {status: 503}));
  await notify();
  assert.ok(get('[aria-label="Updates delayed. Retry"]'));
  await press(changed);
  shownNotice('');
  assert.doesNotMatch(text(), /couldn’t confirm/);
  assert.equal(server.moves.length, 1);
});

test('a draft conflict without a visible reference leaves the pick unconfirmed', async t => {
  const {server, open, tap, submit, id, text} = await app(t);
  await open();
  await tap('select.Mine');
  server.status = 409;
  server.next = {...view, requestId: 'next'};
  await submit();
  assert.ok(!id('draft.reference'));
  shownNotice(unsure);
  assert.doesNotMatch(text(), /Check History/);
  assert.equal(server.moves.length, 1);
});

test('a rejected draft remains editable after reopening without a second submission', async t => {
  const {server, tap, open, back, selected, submit} = await app(t);
  await open();
  await tap('select.Mine');
  server.status = 400;
  await submit();
  selected('Mine');
  await back();
  await open();
  selected('Mine');
  assert.equal(server.moves.length, 1);
});

test('a successful resubmission of the same pair clears the pending pair even if the prompt repeats', async t => {
  const {server, tap, open, back, selected, submit} = await app(t);
  server.next = repick(2);
  await open();
  await tap('select.Birds');
  await tap('select.Mine');
  selected('Birds', 'Mine');
  await submit();
  assert.equal(server.moves.length, 1);
  selected();
  await back();
  await open();
  selected();
  assert.equal(server.moves.length, 1);
});

for (const count of [1, 2]) {
  test('a submitted pick starts a clean ' + count + '-card repick and only new choices survive', async t => {
    const {server, tap, id, selected, open, back, submit} = await app(t);
    server.next = count === 1 ? view : pair;
    await open();
    await tap('select.Birds');
    if (count === 2) await tap('select.Mine');
    server.next = repick(count);
    await submit();
    const submitted = {type: 'card', cards: ['Birds', 'Mine'].slice(0, count)};
    assert.deepEqual(server.moves, [{id: 'one', requestId: 'pick', action: submitted}]);
    selected();
    assert.equal(id('select.Birds').dataset.role, count === 1 ? 'button' : 'checkbox');
    await tap('select.Fish');
    await back();
    await open();
    selected('Fish');
    if (count === 2) {
      await tap('select.Birds');
      await back();
      await open();
      selected('Birds', 'Fish');
    }
    assert.equal(server.moves.length, 1);
  });
}

for (const release of [-100, -28]) {
  test('Draft stays guarded between reads until the next pull ' + (release < -80 ? 'finishes' : 'reverses'), async t => {
    const {server, tap, id, open, submit, selected} = await app(t);
    await open();
    await tap('select.Birds');
    const reads = server.reads.length;
    const list = () => native(id('turn.scroll'));
    const drag = (name: string, y = -100) => act(() => {
      Reflect.get(list(), name)({nativeEvent: {contentOffset: {y}}});
    });
    const first = Promise.withResolvers<Response>();
    server.hold = first.promise;
    await drag('onScrollBeginDrag');
    await drag('onScroll');
    await drag('onScrollEndDrag');
    await drag('onScrollBeginDrag');
    await drag('onScroll');
    await act(async () => { first.resolve(Response.json(refreshed)); await settle(); });
    assert.equal(server.reads.length, reads + 1);
    assert.equal(Reflect.get(list(), 'refreshControl').props.ready, true);
    await submit();
    assert.deepEqual(server.moves, []);
    assert.equal(Reflect.get(native(id('turn.submit')), 'disabled'), true);
    const second = Promise.withResolvers<Response>();
    server.hold = second.promise;
    await drag('onScroll', release);
    await drag('onScrollEndDrag', release);
    if (release < -80) {
      await submit();
      assert.deepEqual(server.moves, []);
      await act(async () => { second.resolve(Response.json(refreshed)); await settle(); });
    }
    assert.equal(server.reads.length, reads + (release < -80 ? 2 : 1));
    selected('Birds');
    await submit();
    assert.deepEqual(server.moves, [{id: 'one', requestId: 'pick', action: {type: 'card', cards: ['Birds']}}]);
  });
}

const kept = [{name: 'Mine'}, {name: 'Acquired Company'}];
const later = {...view, draftedCards: kept, waitingFor: {...prompt, cards: cards.slice(2)}};
const twins = [...view.players.slice(0, 4), {...view.thisPlayer, color: 'yellow'}];

function checkReference(group: HTMLElement, names: string[]) {
  assert.ok(group, 'missing Draft-only reference group');
  assert.equal(group.querySelector('[data-role="header"]')?.textContent, 'Drafted · ' + names.length);
  const bodies = Array.from(group.querySelectorAll<HTMLElement>('[data-id^="details."]'));
  assert.deepEqual(bodies.map(body => body.dataset.id), names.map(name => 'details.' + name));
  assert.ok(!group.querySelector('[data-id^="select."]'));
  return bodies;
}

function readOnly(reader: HTMLElement) {
  assert.ok(reader.querySelector('[data-id="reader.face"]'));
  assert.ok(!reader.querySelector('[aria-label="Select card"], [aria-label="Undo selection"]'));
  const done = reader.querySelector<HTMLElement>('[aria-label="Done"]');
  assert.ok(done);
  return done;
}

test('only an identified seat with accepted cards sees Drafted directly under the offer', async t => {
  const {server, open, id, pull, tap, text} = await app(t);
  await open();
  assert.ok(!id('draft.reference'));
  for (const changes of [
    {thisPlayer: {...view.thisPlayer, color: 'orange'}}, {thisPlayer: {...view.thisPlayer, name: 'Unknown'}},
    {players: view.players.slice(1)}, {players: twins},
    {game: {...view.game, phase: 'initial_drafting'}},
    {waitingFor: {...prompt, type: 'option'}},
  ]) {
    server.next = {...later, ...changes};
    await pull('turn.scroll');
    assert.ok(!id('draft.reference'));
  }
  server.next = later;
  await pull('turn.scroll');
  const group = id('draft.reference');
  assert.ok(id('turn.scroll').contains(group));
  assert.ok(id('cards.seats').compareDocumentPosition(id('cards.picker')) & window.Node.DOCUMENT_POSITION_FOLLOWING);
  assert.ok(group.previousElementSibling?.contains(id('cards.picker')));
  checkReference(group, ['Mine', 'Acquired Company']);
  await tap('tab.2');
  assert.match(text(id('cards.scroll')), /Drafted · 2/);
  assert.ok(id('cards.scroll').querySelector('[data-id="details.Mine"]'));
  assert.ok(!id('cards.scroll').contains(group));
});

test('reading earlier picks leaves the unsent card intact through dismissal, refresh and return', async t => {
  const saves = t.mock.method(SessionDrafts.prototype, 'save');
  const {server, tap, id, open, back, selected, notify, get, press} = await app(t);
  server.next = later;
  await open();
  await tap('select.Windmills');
  const unchanged = () => {
    selected('Windmills');
    assert.equal(saves.mock.callCount(), 1);
    assert.deepEqual(server.moves, []);
  };
  await tap(get('[data-id="cards.picker"] [data-id="details.Fish"]'));
  await press('Close details');
  unchanged();
  const group = id('draft.reference');
  const [mine, company] = checkReference(group, ['Mine', 'Acquired Company']);
  await tap(mine);
  const reader = group.querySelector<HTMLElement>('aside')!;
  const done = readOnly(reader);
  server.next = {...later, marker: 'new', players: refreshed.players};
  await notify();
  assert.ok(reader.isConnected);
  unchanged();
  const hit = (target: HTMLElement, delay: number) => act(() => {
    touch = Math.max(touch, Date.now()) + delay;
    Reflect.get(native(target), 'onPress')({nativeEvent: {timestamp: touch, pageX: 180, pageY: 550}});
  });
  await hit(done, 500);
  await hit(id('turn.submit'), 45);
  assert.ok(!get('aside'));
  unchanged();
  await act(() => {
    company.click();
    company.click();
  });
  assert.equal(group.querySelectorAll('aside').length, 1);
  const next = group.querySelector<HTMLElement>('aside')!;
  readOnly(next);
  await act(() => Reflect.get(native(next), 'onRequestClose')());
  assert.ok(!get('aside'));
  unchanged();
  await back();
  await open();
  checkReference(id('draft.reference'), ['Mine', 'Acquired Company']);
  unchanged();
});

for (const [change, next] of [
  ['another pack sharing Windmills', {...later, waitingFor: {...prompt, cards: [cards[0], cards[2]]}}],
  ['a new request', {...later, requestId: 'new'}],
  ['a new generation', {...later, game: {...view.game, generation: 3}}],
  ['different accepted cards', {...later, draftedCards: [kept[0]]}],
  ['research', {...later, game: {...view.game, phase: 'research'}}],
  ['another seat', {...later, color: 'green', thisPlayer: view.players[2], draftedCards: [cards[0]]}],
  ['another account', later],
] satisfies Array<[string, PlayerView]>) {
  test('an open drafted card and pick expire on ' + change, async t => {
    const saves = t.mock.method(SessionDrafts.prototype, 'save');
    const {server, open, id, tap, selected, notify, get} = await app(t);
    server.next = later;
    await open();
    await tap('select.Windmills');
    selected('Windmills');
    await tap(checkReference(id('draft.reference'), ['Mine', 'Acquired Company'])[0]);
    assert.ok(get('aside'));
    server.next = next;
    if (change === 'another account') {
      server.home.name = 'luna';
      const fresh = Promise.withResolvers<Response>();
      server.hold = fresh.promise;
      await act(async () => alerts.open('one'));
      assert.ok(!id('draft.reference'));
      assert.ok(!get('aside'));
      await act(async () => { fresh.resolve(Response.json(next)); await settle(); });
    } else {
      await notify();
    }
    assert.ok(!get('aside'));
    if (next.game.phase === 'research') assert.ok(!id('draft.reference'));
    else checkReference(id('draft.reference'), next.draftedCards.map(card => card.name));
    selected();
    assert.equal(saves.mock.callCount(), 1);
    assert.deepEqual(server.moves, []);
  });
}

const nextOffer = {...later, requestId: 'next', draftedCards: [...kept, {name: 'Windmills'}]};
const changeTitle = {...prompt.title, message: 'You can change your selection until all players have selected a card. Passing to ${0}'};

for (const [width, height, fontScale] of [[375, 667, 1], [375, 667, 1.6], [440, 956, 1], [440, 956, 1.6]]) {
  test('Change pick and move notices scale once with phone width at ' + width + ', accessibility ' + fontScale, async t => {
    Object.assign(screen, {width, height, fontScale});
    const {server, open, tap, submit, get} = await app(t);
    await open();
    await tap('select.Mine');
    server.status = 409;
    server.next = {...nextOffer, waitingFor: {...prompt, optional: true, title: changeTitle}};
    await submit();

    const scale = width / 440;
    const note = get('[aria-label^="Change pick · "]').parentElement!.nextElementSibling!;
    assert.match(note.textContent!, /until all players/);
    assert.equal(native(note).style.fontSize, 15 * scale);
    assert.equal(native(note).style.lineHeight, 22 * scale);
    for (const tab of ['tab.0', 'tab.1', 'tab.2', 'tab.4', 'tab.3']) {
      if (tab !== 'tab.0') await tap(tab);
      const notice = Array.from(document.querySelectorAll<HTMLElement>('button[aria-label*="draft pick"]'))
        .find(node => !node.closest('[hidden]') && !node.querySelector('[hidden]'))!;
      assert.equal(native(notice).style.marginHorizontal, 16);
      const label = native(notice.firstElementChild!).style;
      assert.equal(label.fontSize, 13 * scale);
      assert.equal(label.lineHeight, 21 * scale);
      assert.equal(native(notice).style.padding, 13 * scale);
      assert.ok(native(notice).style.minHeight >= 44);
      if (tab === 'tab.3') {
        assert.equal(native(notice.parentElement!).style.backgroundColor, c.bg);
        await tap(notice);
      }
    }
    shownNotice('');
    await tap('tab.0');
    shownNotice('');
  });
}

for (const [change, reopened, expected] of [
  ['the same offer', later, '“Draft” is still pending. Review before retrying.'],
  ['the next offer', nextOffer, changed],
  ['a chance to change the accepted pick', {...nextOffer, waitingFor: {...prompt, optional: true, title: changeTitle}}, changed],
  ['the first offer of its draft', {...view, requestId: 'next'}, unsure],
  ['a later draft', {...nextOffer, game: {...view.game, generation: 3}}, unsure],
  ['a wait for other players', {...nextOffer, requestId: undefined, waitingFor: undefined}, unsure],
  ['research', {...nextOffer, game: {...view.game, phase: 'research'}}, unsure],
  ['a seat that shares its name', {...nextOffer, players: twins}, unsure],
] satisfies Array<[string, PlayerView, string]>) {
  test('a draft pick whose reply was lost says only what Turn can show after ' + change, async t => {
    const {server, open, back, tap, submit, text} = await app(t);
    server.next = later;
    await open();
    await tap('select.Windmills');
    server.status = 503;
    server.hold = Promise.resolve(Response.json({}, {status: 503}));
    await submit();
    assert.match(text(), /Move unconfirmed/);
    await back();
    server.hold = undefined;
    server.next = reopened;
    await open();
    shownNotice(expected);
    assert.equal(text().includes('Change pick'), reopened.waitingFor?.optional === true);
    for (const tab of ['tab.1', 'tab.2']) {
      await tap(tab);
      shownNotice(expected === changed ? unsure : expected);
    }
    await tap('tab.0');
    shownNotice(expected);
    assert.equal(server.moves.length, 1);
  });
}

test('a draft notice follows the Drafted section through automatic refreshes and leaves with its offer', async t => {
  const {server, open, tap, submit, notify, text} = await app(t);
  server.next = later;
  await open();
  await tap('select.Windmills');
  server.status = 409;
  server.next = nextOffer;
  await submit();
  for (const [marker, players, message] of [
    ['third', refreshed.players, changed],
    ['fourth', twins, unsure],
    ['fifth', view.players, changed],
  ] as const) {
    server.next = {...nextOffer, marker, players};
    await notify();
    shownNotice(message);
  }
  server.next = {...nextOffer, marker: 'sixth', requestId: 'later'};
  await notify();
  shownNotice('');
  assert.doesNotMatch(text(), /couldn’t confirm/);
  assert.equal(server.moves.length, 1);
});

for (const count of [1, 2]) {
  test('only the offer can edit a ' + count + '-card repick with overlapping drafted cards', async t => {
    const saves = t.mock.method(SessionDrafts.prototype, 'save');
    const {server, open, tap, id, selected, press} = await app(t);
    server.next = repick(count);
    await open();
    const offer = id('cards.picker');
    const inspect = (name: string) => tap(offer.querySelector<HTMLElement>('[data-id="details.' + name + '"]')!);
    const names = ['Birds', 'Mine'].slice(0, count);
    await inspect('Birds');
    if (count === 1) {
      await tap(readOnly(offer.querySelector<HTMLElement>('aside')!));
      selected();
      assert.equal(saves.mock.callCount(), 0);
    } else {
      await press('Select card');
      selected('Birds');
    }
    await inspect('Fish');
    await press('Select card');
    const pending = count === 1 ? ['Fish'] : ['Birds', 'Fish'];
    selected(...pending);
    const group = id('draft.reference');
    for (const body of checkReference(group, names)) {
      await tap(body);
      await tap(readOnly(group.querySelector<HTMLElement>('aside')!));
      selected(...pending);
      assert.equal(saves.mock.callCount(), count);
      assert.deepEqual(server.moves, []);
    }
    await inspect(count === 1 ? 'Fish' : 'Birds');
    await press('Undo selection');
    selected(...(count === 1 ? [] : ['Fish']));
    checkReference(id('draft.reference'), names);
    assert.equal(saves.mock.callCount(), count + 1);
    assert.deepEqual(server.moves, []);
  });
}

test('G2 passes to atlas above both pairs and submits Windmills only after confirmation', async t => {
  Object.assign(screen, {width: 440, height: 956, fontScale: 1});
  const {server, id, get, open, tap, text, press, notify, selected, submit} = await app(t);
  const colors = ['green', 'yellow', 'blue', 'black', 'red'];
  const names = ['alexandramontgomery', 'terra', 'ares', 'sol', 'atlas'];
  const players = colors.map((color, i) => ({...view.players[i], name: names[i], color,
    terraformRating: [22, 22, 24, 26, 23][i], victoryPointsBreakdown: {...view.players[i].victoryPointsBreakdown, total: i === 3 ? 26 : 999}}));
  server.next = {...later, players, color: 'black', thisPlayer: players[3],
    game: {...view.game, gameOptions: {...view.game.gameOptions, showVP: 'yours'}},
    waitingFor: {...prompt, title: {...prompt.title, data: [{type: 2, value: 'red'}]},
      cards: [{name: 'Windmills'}, {name: 'Designed Microorganisms'}]}};
  await open();
  const turn = id('turn.scroll');
  assert.ok(!get('[data-art="backdrop"]'));
  assert.match(text(turn), /^Keep 1 cardPass to atlas/);
  assert.equal(turn.querySelector('[data-role="header"]')?.getAttribute('aria-label'), 'Keep 1 card. Pass to atlas');
  assert.ok(!id('game.ownScore'));
  assert.ok(!turn.querySelector('[data-icon="arrow-forward"]'));
  const order = Array.from(id('cards.seats').children, n => n.textContent);
  assert.match(order[0]!, /^1alex.*…22 TR$/);
  assert.deepEqual(order.slice(1), ['2terra22 TR', '3ares24 TR', '4You26 TR26 VP', '5atlas23 TR']);
  for (const [i, color] of colors.entries()) {
    const seat = id('seat.' + color);
    const label = seat.getAttribute('aria-label')!;
    assert.ok(label.includes(names[i]) && label.includes('Position ' + (i + 1) + ' of 5'));
    assert.doesNotMatch(label, /Seat |999/);
    if (i === 3) assert.match(label, /26 victory points/);
    else assert.doesNotMatch(label, /victory points/);
    const ring = native(id('draft.ring.' + color)).style;
    assert.deepEqual([ring.width, ring.height, ring.borderWidth], [27, 27, 2]);
    assert.equal(ring.borderColor, ['#96e891', '#ffde70', '#6eafff', '#ffffff', '#ff7475'][i]);
    assert.equal(native(id('draft.ring.' + color).firstElementChild!).style.fontSize, 15);
    if (i === 4) continue;
    const arrow = id('draft.arrow.' + i);
    const shaft = native(arrow).style;
    assert.deepEqual([shaft.width, shaft.height, shaft.top + shaft.height / 2], [i >= 2 ? 45.875 : 30, 1.5, 13.5]);
    assert.equal(shaft.backgroundColor, i === 3 ? '#69d6ff' : '#a4b3c4');
    assert.deepEqual(shaft.transform, [{scaleX: 1}]);
    assert.equal(arrow.children.length, 2);
    for (const [j, head] of Array.from(arrow.children).entries()) {
      const stroke = native(head).style;
      const side = j === 0 ? -1 : 1;
      assert.equal(stroke.top, side * 2.5);
      assert.equal(stroke.right + stroke.width / 2, 3);
      assert.deepEqual(stroke.transform, [{rotate: -side * Math.atan2(5, 6) + 'rad'}]);
      assert.equal(stroke.width, Math.hypot(6, 5));
      assert.equal(stroke.height, shaft.height);
      assert.equal(stroke.backgroundColor, shaft.backgroundColor);
    }
  }
  await tap('select.Windmills');
  selected('Windmills');
  await tap('details.Windmills');
  assert.ok(id('reader.face'));
  await press('Close details');
  await tap(checkReference(id('draft.reference'), ['Mine', 'Acquired Company'])[1]);
  await tap(readOnly(id('draft.reference').querySelector<HTMLElement>('aside')!));
  server.next = {...server.next, marker: 'updated'};
  await notify();
  selected('Windmills');
  assert.deepEqual(server.moves, []);
  await submit();
  assert.deepEqual(server.moves, [{id: 'one', requestId: 'pick', action: {type: 'card', cards: ['Windmills']}}]);
});
