import assert from 'node:assert/strict';
import {test, type TestContext} from 'node:test';
import {act, createElement as h} from 'react';
import {c, size} from '../src/design.ts';
import type {PlayerView} from '../src/game.ts';
import {draw, native, screen} from './draw.ts';

const {AccessibilityInfo, AppState, Clipboard, Platform} = await import('react-native');
const {default: ReviewSheet} = await import('../src/ReviewSheet.tsx');
const {LoadGame} = await import('../src/navigation.ts');

function game(copy?: true) {
  const players = ['red', 'blue'].map((color, i) => ({
    color, name: color, megacredits: 10,
    victoryPointsBreakdown: {total: 31 + i, terraformRating: 26, milestones: 0, awards: 0, greenery: 3, city: 2, victoryPoints: i},
  })) as PlayerView['players'];
  return {players, thisPlayer: players[0], color: 'red', copy, game: {phase: 'end', generation: 2}} as PlayerView;
}

type Load = (signal: AbortSignal) => Promise<string>;
const sheet = (load?: Load, view = game(true)) => h(LoadGame, {value: load}, h(ReviewSheet, {view, close() {}}));

// A load that the test answers.
function held() {
  const asked: Array<{signal: AbortSignal; answer: (text: string) => Promise<void>; fail: () => Promise<void>}> = [];
  const load: Load = signal => {
    const {promise, resolve, reject} = Promise.withResolvers<string>();
    asked.push({signal, answer: text => act(async () => resolve(text)), fail: () => act(async () => reject(Error('Offline')))});
    return promise;
  };
  return {asked, load};
}

function phone(t: TestContext) {
  const copied: Array<string> = [];
  const spoken: Array<string> = [];
  t.mock.method(Clipboard, 'setString', (text: string) => copied.push(text));
  Object.assign(AccessibilityInfo, {announceForAccessibility: (text: string) => spoken.push(text)});
  t.after(() => {Reflect.deleteProperty(AccessibilityInfo, 'announceForAccessibility');});
  return {copied, spoken};
}

function define(t: TestContext, target: object, name: string, value: unknown) {
  const prior = Object.getOwnPropertyDescriptor(target, name);
  Object.defineProperty(target, name, {configurable: true, value});
  t.after(() => {
    if (prior) Object.defineProperty(target, name, prior);
    else Reflect.deleteProperty(target, name);
  });
}

const settle = () => act(() => new Promise<void>(resolve => {setImmediate(resolve);}));
const failure = 'Could not copy. Try again';
const shown = (button: HTMLElement) => button.querySelector('u')?.getAttribute('data-icon');

test('the copy icon is on every page of the review, and only when the service and the app can copy', async t => {
  const {load} = held();
  const {id, tap, render} = await draw(t, sheet(load));
  assert.equal(shown(id('review.copy')), 'copy-outline');
  assert.equal(id('review.copy').getAttribute('aria-label'), 'Copy game');
  assert.deepEqual([native(id('review.copy')).style.width, native(id('review.copy')).style.height], [44, 44]);
  await tap('review.tab.pace');
  assert.ok(id('review.copy'));
  await render(sheet(load, game()));
  assert.ok(!id('review.copy') && id('review.close'));
  await render(sheet());
  assert.ok(!id('review.copy') && id('review.close'));
});

test('a tap dims the icon at once, and the check comes only with the text on the clipboard and then goes', async t => {
  t.mock.timers.enable({apis: ['setTimeout']});
  const {copied, spoken} = phone(t);
  const {asked, load} = held();
  const {id, tap} = await draw(t, sheet(load));
  await tap('review.copy');
  assert.equal(id('review.copy').querySelector('u')!.getAttribute('data-color'), c.muted);
  assert.equal(Reflect.get(native(id('review.copy')), 'disabled'), false);
  assert.equal(shown(id('review.copy')), 'copy-outline');
  await tap('review.copy');
  assert.equal(asked.length, 1);
  assert.deepEqual([copied, spoken], [[], []]);
  await asked[0].answer('{"whole": "game"}');
  assert.deepEqual([copied, spoken], [['{"whole": "game"}'], ['Copied']]);
  assert.equal(shown(id('review.copy')), 'checkmark-sharp');
  await act(async () => t.mock.timers.tick(2000));
  assert.equal(shown(id('review.copy')), 'copy-outline');
  await tap('review.copy');
  assert.equal(asked.length, 1);
  assert.equal(copied.length, 2);
});

test('a failed load says so in place of the title, and either control tries again', async t => {
  const {copied, spoken} = phone(t);
  const {asked, load} = held();
  const {id, get, tap, text} = await draw(t, sheet(load));
  for (const [i, control] of ['review.retry', 'review.copy'].entries()) {
    await tap('review.copy');
    await asked[i * 2].fail();
    assert.equal(text(id('review.retry')), failure);
    assert.equal(text(get('[data-role="header"]').parentElement!), failure);
    assert.equal(shown(id('review.copy')), 'copy-outline');
    assert.deepEqual([copied.length, spoken.at(-1)], [0, failure]);
    await tap(control);
    assert.ok(!id('review.retry'));
    await asked[i * 2 + 1].fail();
    assert.ok(id('review.retry'));
  }
});

test('an answer without text leaves the clipboard alone and the next tap loads again', async t => {
  const {copied} = phone(t);
  const {asked, load} = held();
  const {id, tap, text} = await draw(t, sheet(load));
  await tap('review.copy');
  await asked[0].answer(undefined!);
  assert.deepEqual(copied, []);
  assert.equal(text(id('review.retry')), failure);
  await tap('review.retry');
  await asked[1].answer('game');
  assert.deepEqual(copied, ['game']);
});

test('the failure text is one line that fits large text and covers the hidden title', async t => {
  Object.assign(screen, {width: 375, fontScale: 2.4});
  const {asked, load} = held();
  const {id, get, tap} = await draw(t, sheet(load));
  await tap('review.copy');
  await asked[0].fail();
  const retry = id('review.retry');
  const line = native(retry.querySelector('span')!);
  assert.equal(Reflect.get(line, 'numberOfLines'), 1);
  assert.equal(Reflect.get(line, 'adjustsFontSizeToFit'), true);
  assert.equal(line.style.fontSize, size.body);
  assert.equal(line.style.lineHeight, undefined);
  assert.equal(native(get('[data-role="header"]')).style.opacity, 0);
});

test('a load that ends in the background fails, and the next tap copies what it kept', async t => {
  const {copied} = phone(t);
  const {asked, load} = held();
  const {id, get, tap} = await draw(t, sheet(load));
  await tap('review.copy');
  const away = t.mock.property(AppState, 'currentState', 'background');
  await asked[0].answer('game');
  assert.deepEqual(copied, []);
  assert.ok(id('review.retry'));
  away.mock.restore();
  const focus = t.mock.method(AccessibilityInfo, 'sendAccessibilityEvent', () => {});
  await tap('review.retry');
  await settle();
  assert.deepEqual([copied, asked.length], [['game'], 1]);
  assert.deepEqual(focus.mock.calls.map(call => call.arguments), [[get('[data-role="header"]'), 'focus']]);
});

test('nothing reaches the clipboard after the review closes', async t => {
  const {copied, spoken} = phone(t);
  const {asked, load} = held();
  const {tap, render} = await draw(t, sheet(load));
  await tap('review.copy');
  await render(null);
  assert.ok(asked[0].signal.aborted);
  await asked[0].answer('late');
  assert.deepEqual([copied, spoken], [[], []]);
});

// Stands for a browser clipboard that takes a promise, as Safari's does.
function browser(t: TestContext, refuse = false) {
  t.mock.property(Platform, 'OS', 'web');
  const copied: Array<string> = [];
  const calls: Array<string> = [];
  const take = (text: string) => {
    if (refuse) throw new DOMException('Denied', 'NotAllowedError');
    copied.push(text);
  };
  define(t, globalThis, 'ClipboardItem', class {
    data: Record<string, Promise<Blob>>;
    constructor(data: Record<string, Promise<Blob>>) {
      this.data = data;
    }
  });
  define(t, navigator, 'clipboard', {
    write: async ([{data}]: Array<{data: Record<string, Promise<Blob>>}>) => {
      calls.push('write');
      take(await (await data['text/plain']).text());
    },
    writeText: async (text: string) => {
      calls.push('writeText');
      take(text);
    },
  });
  return {copied, calls, allow() {refuse = false;}};
}

test('a browser is asked inside the tap, before the text is here', async t => {
  const {copied, calls} = browser(t);
  const {asked, load} = held();
  const {id, tap} = await draw(t, sheet(load));
  const before = tap('review.copy');
  assert.deepEqual(calls, ['write']);
  await before;
  const spoken = id('review.spoken');
  assert.equal(spoken.textContent, '');
  assert.notEqual(shown(id('review.copy')), 'checkmark-sharp');
  await asked[0].answer('game');
  await settle();
  assert.deepEqual(copied, ['game']);
  assert.equal(shown(id('review.copy')), 'checkmark-sharp');
  assert.equal(id('review.spoken'), spoken);
  assert.equal(spoken.textContent, 'Copied');
});

test('a browser that refuses before the load ends says so, whatever the load does then', async t => {
  browser(t);
  Object.assign(navigator.clipboard, {write: async () => {throw new DOMException('Denied', 'NotAllowedError');}});
  const {asked, load} = held();
  const {id, tap} = await draw(t, sheet(load));
  await tap('review.copy');
  await settle();
  assert.ok(id('review.retry'));
  assert.equal(id('review.spoken').textContent, failure);
  await asked[0].fail();
  await settle();
  assert.ok(id('review.retry'));
});

test('a browser that refuses after the load gets the kept text inside the next tap', async t => {
  const {copied, calls, allow} = browser(t, true);
  const {asked, load} = held();
  const {id, tap, text} = await draw(t, sheet(load));
  await tap('review.copy');
  await asked[0].answer('game');
  await settle();
  assert.equal(text(id('review.retry')), failure);
  assert.deepEqual(copied, []);
  allow();
  const again = tap('review.retry');
  assert.deepEqual(calls, ['write', 'writeText']);
  await again;
  await settle();
  assert.deepEqual(copied, ['game']);
  assert.equal(asked.length, 1);
  assert.ok(!id('review.retry'));
});

test('a browser without ClipboardItem copies after the load, and a failed load or no clipboard says so', async t => {
  const {copied, calls} = browser(t);
  define(t, globalThis, 'ClipboardItem', undefined);
  const {asked, load} = held();
  const {id, tap} = await draw(t, sheet(load));
  await tap('review.copy');
  await asked[0].fail();
  await settle();
  assert.ok(id('review.retry'));
  await tap('review.retry');
  await asked[1].answer('game');
  await settle();
  assert.deepEqual([copied, calls], [['game'], ['writeText']]);
  define(t, navigator, 'clipboard', undefined);
  await act(async () => id('review.copy').click());
  await settle();
  assert.ok(id('review.retry'));
});

test('a browser copy that the review gave up leaves the clipboard as it was', async t => {
  const {copied} = browser(t);
  const {asked, load} = held();
  const {tap, render} = await draw(t, sheet(load));
  await tap('review.copy');
  await render(null);
  await asked[0].answer('late');
  await settle();
  assert.deepEqual(copied, []);
});
