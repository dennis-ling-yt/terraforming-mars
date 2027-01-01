import assert from 'node:assert/strict';
import {mkdtemp, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {test, type TestContext} from 'node:test';
import {setImmediate as settle} from 'node:timers/promises';
import {act, createElement as h} from 'react';
import {bundledArt} from './bundledArt.ts';
import {draw, native, recapLayout, renders} from './draw.ts';
import {App} from './nextGameApp.ts';
import type {PlayerView} from '../src/game.ts';

// Random games played by an app that stays open, compared with an app that has just opened the same save.
// MARS_FRESH_LOAD=<games> plays that many games to the end and compares every step, MARS_FRESH_FAST=1 in Fast mode.
const long = Number(process.env.MARS_FRESH_LOAD) || 0;
const first = Number(process.env.MARS_FRESH_SEED) || 1;
const names = ['sol', 'luna', 'nova'];

const {listeners} = globalThis as typeof globalThis & {listeners: Set<(state: string) => void>};
type Command = Record<string, unknown>;
type State = {requestIds: Array<string | null>; saved: {generation: number}};
type Step = {views: Array<PlayerView>; log: Array<unknown>; seat?: number; command?: Command};

const dir = await mkdtemp(join(tmpdir(), 'fresh-load-'));
const {bundle} = await import(new URL('../cloudflare/build.mjs', import.meta.url).href);
await bundle(dir, '../tests/recordedGame.mjs');
const engine = await import(join(dir, 'worker.mjs'));
await rm(dir, {recursive: true, force: true});

function generator(seed: number) {
  let state = seed * 7919;
  return (size: number) => {
    state = (state * 1103515245 + 12345) % 2147483648;
    return Math.floor(state / 2147483648 * size);
  };
}

// What the service sends each seat after every move.
function record(seed: number, length: number) {
  const pick = generator(seed);
  let state: State = engine.create(names, false, 'yours', !!process.env.MARS_FRESH_FAST);
  const steps: Array<Step> = [];
  const startedAt = Date.now() - 50000;
  while (steps.length < length) {
    const {views, log} = engine.inspect(state, true);
    const marker = steps.length + ':3:v2';
    const step: Step = {log, views: views.map((view: PlayerView & {id: string}) => {
      const {id, game, players, thisPlayer, ...rest} = view;
      const turnWindow = engine.turnWindowFor(view, log, state);
      const strip = ({id, ...player}: PlayerView['thisPlayer'] & {id?: string}) => player;
      const end = game.phase === 'end';
      const time = (elapsedMs: number, seat: number) => end ? {responseSummary: {elapsedMs, responses: steps.length}} :
        {timeTaken: {total: elapsedMs, since: views[seat].waitingFor ? startedAt + steps.length * 1000 : undefined}};
      return JSON.parse(JSON.stringify({...rest, turnWindow, recap: rest.waitingFor && turnWindow && engine.recapPreview(turnWindow),
        marker, invitedNames: [], game: {...game, startedAt, endedAt: end ? startedAt + steps.length * 1000 : undefined},
        players: players.map(p => ({...strip(p), ...time(steps.length * 1000, names.indexOf(p.name))})), thisPlayer: strip(thisPlayer)}));
    })};
    steps.push(step);
    if (views[0].game.phase === 'end') break;
    const seats = [...views.keys()].filter(i => views[i].waitingFor && !views[i].waitingFor.optional);
    const seat = seats[pick(seats.length)];
    const commands: Array<Command> = engine.choices(engine.computerViews(state, [seat])[0], 'normal');

    // Mostly the computer's choice, so games finish, and any legal one now and then.
    const order = pick(3) ? commands : [commands[pick(commands.length)], ...commands];
    for (const command of order) {
      try {
        state = engine.play(state, seat, command);
      } catch {
        continue;
      }
      Object.assign(step, {seat, command});
      break;
    }
    assert.ok(step.command, 'no legal move');
  }
  return steps;
}

// Everything an element shows or says, and whether it can be used. Parts kept ready out of sight are left out.
function picture(node: Element, except?: Element | null): unknown {
  const {style, disabled, accessibilityState, accessibilityValue, accessibilityHint, pointerEvents} =
    (native(node) ?? {}) as unknown as Record<string, unknown>;
  const own = [...node.childNodes].filter(child => child !== except && !(child as HTMLElement).hidden).map(child => child.nodeType === 3 ? child.textContent : picture(child as Element, except));
  return [node.tagName, ...[...node.attributes].filter(({value, name}) => value || name !== 'style').map(({name, value}) => name + '=' + value), {style, disabled, accessibilityState,
    accessibilityValue, accessibilityHint, pointerEvents}, own];
}

// Every tile carries the number that the header gives its owner.
function checkNumbers(map: HTMLElement, {game, players}: PlayerView) {
  for (const {id, color} of game.spaces) {
    if (color) assert.equal(map.querySelector('[data-id="map.' + id + '"]')!.lastElementChild!.textContent, String(players.findIndex(p => p.color === color) + 1));
  }
}

async function follow(t: TestContext, steps: Array<Step>, seat: number, versions: boolean, every: number, seed: number) {
  await bundledArt(t);
  t.mock.timers.enable({apis: ['Date', 'setTimeout'], now: Date.now()});
  const pick = generator(seed + seat + 1);
  let at = 0;
  let moves = 0;
  let waiting: Array<() => void> = [];
  const view = () => ({...steps[at].views[seat], ...versions && {version: 'seat ' + seat + ' step ' + at}});
  const answer = (base?: string) => versions && base === view().version ? {version: base} : view();
  function home() {
    const {game, waitingFor} = steps[at].views[seat];
    return {name: names[seat], marker: String(at), games: [{id: 'one', title: 'Recorded', host: 'sol', joined: true, muted: false,
      phase: game.phase, generation: game.generation, turn: !!waitingFor, names: names.map(name => ({name, joined: 1}))}]};
  }
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body));
    const reply = () => {
      switch (new URL(url).pathname) {
        case '/home': return home();
        case '/view': return answer(body.base);
        case '/activity': return new engine.GameLogs().getLogsForGameView('p', {gameLog: steps[at].log}, body.generation)
          .map((entry: unknown) => engine.historyEntry(entry, steps[at].views[seat].players, steps[at].views[seat].color)).reverse();
        case '/changes': return {changed: true, ...body.id && body.view && {view: answer(body.base)}};
        case '/move': {
          const {command, seat: actor} = steps[at];
          assert.equal(actor, seat);
          assert.equal(body.requestId, view().requestId);
          assert.deepEqual(body.action, JSON.parse(JSON.stringify(command)));
          at++;
          moves++;
          return view();
        }
        default: return {};
      }
    };
    const current = () => body.marker === (body.id ? view().marker : home().marker);
    if (new URL(url).pathname === '/changes' && current()) {
      await new Promise<void>(resolve => waiting.push(resolve));
    }
    return Response.json(reply());
  });
  const rest = async (ms = 4000) => {
    for (let i = 0; i < 3; i++) await act(async () => {await settle();});
    await act(async () => {t.mock.timers.tick(ms); await settle();});
    for (let i = 0; i < 2; i++) await act(async () => {await settle();});
  };
  async function enter(ui: Awaited<ReturnType<typeof draw>>) {
    if (!ui.get('[aria-label^="Open Recorded,"]')) await ui.tap('lobby.finished');
    await ui.tap(ui.get('[aria-label^="Open Recorded,"]'));
  }
  async function open(place?: HTMLElement) {
    recapLayout.action = 50;
    const ui = await draw(t, h(App), place);
    await rest(500);
    await enter(ui);
    await rest();
    return ui;
  }

  // The props the app gives its game screen, read from the page itself.
  function session(ui: Awaited<ReturnType<typeof open>>) {
    const node = ui.id('game.header');
    let fiber = Reflect.get(node, Object.keys(node).find(key => key.startsWith('__reactFiber$'))!);
    while (!fiber.memoizedProps?.onSubmit || !fiber.memoizedProps.view) fiber = fiber.return;
    return fiber.memoizedProps as {view: PlayerView; onSubmit: (action: unknown) => void};
  }
  const live = await open();

  // Things a player does between moves. None of them may change what the game shows.
  const habits = [
    () => live.tap('tab.' + pick(5)),
    async () => {await live.tap('game.stock'); await live.tap('game.stock');},
    async () => {
      await live.tap('tab.2');
      if (!live.id('filters.ready')) return;
      await live.tap('filters.ready');
      await live.tap('filters.ready');
    },
    async () => {
      for (const state of ['inactive', 'active']) await act(async () => {listeners.forEach(fn => fn(state)); await settle();});
    },
    async () => {
      const back = live.get('[aria-label="Back to games"]');
      if (!back) return;
      await live.tap(back);
      if (pick(2)) await rest(500);
      await enter(live);
      await rest(500);
    },
  ];
  let compared = 0;
  while (at + 1 < steps.length) {
    if (!pick(3)) await habits[pick(habits.length)]();
    await rest();
    if (steps[at].seat === seat) {
      const {onSubmit} = session(live);
      await act(async () => {onSubmit(steps[at].command); await settle();});
    } else {
      at++;
      const ready = waiting;
      waiting = [];
      await act(async () => {ready.forEach(resolve => resolve()); await settle();});
    }
    await rest();
    const context = 'seed ' + seed + ', seat ' + seat + ', step ' + at;
    const {view: shown} = session(live);
    assert.deepEqual(shown, view(), context);
    // Steps 2 and 3 are the opening before and after the last player has picked.
    if (at % every && at !== 2 && at !== 3 && at + 1 < steps.length) continue;
    const place = window.document.createElement('main');
    const fresh = await open(place);

    // Recap keeps its rows during one decision, so that a move by someone else cannot push the choices down.
    const held = !!shown.waitingFor && steps[at - 1].views[seat].requestId === shown.requestId;
    const seen = (ui: typeof live) => picture(ui.main, held ? ui.id('recap.panel') ?? ui.id('recap.toggle')?.parentElement : undefined);
    for (const tab of [0, 1, 2, 3, 4]) {
      for (const ui of [live, fresh]) await ui.tap('tab.' + tab);
      await rest(500);
      assert.deepEqual(seen(live), seen(fresh), context + ', tab ' + tab);

      // The map zoomed too, also when it is open for placing a tile, and both sides of Cards.
      // Each goes back to where the player had it.
      const map = tab === 1 ? 'mars.scroll' : 'turn.scroll';
      const [there, back] = tab < 2 ? ['Zoom', 'Fit'].map(name => '[data-id="' + map + '"] [aria-label="' + name + '"]') :
        tab === 2 ? ['board', 'hand'].map(side => '[data-id="cards.side.' + side + '"]') : [];
      if (!there || !live.get(there)) continue;
      if (tab < 2) checkNumbers(live.id(map), shown);
      for (const ui of [live, fresh]) await ui.tap(ui.get(there));
      await rest(500);
      assert.deepEqual(seen(live), seen(fresh), context + ', tab ' + tab + ' ' + there);
      if (tab < 2) checkNumbers(live.id(map), shown);
      for (const ui of [live, fresh]) await ui.tap(ui.get(back));
    }
    for (const ui of [live, fresh]) await ui.tap('game.stock');
    assert.deepEqual(seen(live), seen(fresh), context + ', resource table');
    for (const ui of [live, fresh]) await ui.tap('game.stock');
    compared++;
    await act(() => fresh.close());

    // The log of renders holds the elements of every closed screen.
    renders.length = 0;
  }
  return {moves, compared};
}

for (let seed = first; seed < first + (long || 1); seed++) {
  const steps = record(seed, long ? 5000 : 60);
  for (const seat of names.keys()) {
    test('an open game equals a fresh load after every move, game ' + seed + ', seat ' + seat, async t => {
      const {moves, compared} = await follow(t, steps, seat, seat !== 1, long ? 1 : 12, seed);
      assert.ok(moves && compared);
    });
  }
}
