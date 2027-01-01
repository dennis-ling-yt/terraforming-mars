import assert from 'node:assert/strict';
import {test, type TestContext} from 'node:test';
import {act, createElement as h} from 'react';
import {draw, measure, native, recapLayout, renders, screen} from './draw.ts';
import type {PlayerView, TurnEntry} from '../src/game.ts';

const {AccessibilityInfo, Platform} = await import('react-native');
const {default: PlaySession} = await import('../src/PlaySession.tsx');
type Session = React.ComponentProps<typeof PlaySession>;

// Each action of Luna is a card with its own gain on a second line.
function actions(count: number): Array<TurnEntry> {
  return Array.from({length: count}, (_, i) => {
    const history = {actor: 'green', turn: 'one', action: 'a' + i};
    const shared = {timestamp: 1, generation: 2, private: false, actor: 'green'};
    return [
      {...shared, ordinal: 2 * i, text: 'Luna used Fish ' + i, kind: 'action', history},
      {...shared, ordinal: 2 * i + 1, text: 'Luna gained ' + (i + 1) + ' plants', kind: 'change', history, change: {unit: 'plants', amount: i + 1}},
    ] as Array<TurnEntry>;
  }).flat();
}

const menu = {type: 'or', title: 'Take your next action', buttonLabel: 'Choose', options: [
  {type: 'option', title: 'Convert 8 heat into temperature', buttonLabel: 'Convert'},
  {type: 'option', title: 'Pass for this generation', buttonLabel: 'Pass'},
]};
const question = {type: 'card', title: 'Select a card to keep', buttonLabel: 'Keep', cards: [{name: 'Birds'}, {name: 'Fish'}], min: 1, max: 1};

function view(count: number, {waitingFor = menu, boundary = 'cut', ...rest}: {waitingFor?: object | null; boundary?: string; requestId?: string} = {}) {
  const player = {name: 'Sol', color: 'red', tableau: [{name: 'Helion'}], tags: {}, heat: 9, isActive: !!waitingFor};
  const entries = actions(count);
  return {thisPlayer: player, players: [player, {...player, color: 'green', name: 'Luna'}], color: 'red', requestId: 'one',
    game: {generation: 2, phase: 'action', gameOptions: {}, temperature: -14, oxygenLevel: 4, oceans: 6, passedPlayers: [], spaces: []},
    cardsInHand: [], preludeCardsInHand: [], draftedCards: [], dealtProjectCards: [], waitingFor: waitingFor ?? undefined,
    turnWindow: {scope: 'turn', boundary, actions: {}, entries}, ...rest} as unknown as PlayerView;
}

function page(view: PlayerView, props: Partial<Session> = {}) {
  return h(PlaySession, {view, service: 'local', table: 'one', account: 'sol', title: 'Test', busy: false,
    onBack() {}, onRematch() {}, save() {}, async onRefresh() {}, onPreview: () => assert.fail(),
    onPreviewFailure: () => assert.fail(), onSubmit: () => assert.fail(), ...props});
}

// Room for the heading and three actions of 50.
async function show(t: TestContext, node: React.ReactNode, layout = {room: 44 + 3 * 50 + 49, action: 50}) {
  Object.assign(recapLayout, layout);
  const ui = await draw(t, node);
  const {id, main, text} = ui;
  return {...ui,
    shown: () => Array.from(main.querySelectorAll<HTMLElement>('[data-id="recap.action"]')).filter(e => !e.closest('[hidden]')).map(e => text(e)),
    spoken: (name: string) => id(name).getAttribute('aria-label'),
    expanded: (name = 'recap.toggle') => Reflect.get(native(id(name)), 'accessibilityState').expanded as boolean};
}
const newest = (count: number, from = 19) => Array.from({length: count}, (_, i) => 'Fish ' + (from - 1 - i));
const named = (lines: Array<string>) => lines.map(line => line.match(/Fish \d+/)?.[0]);

test('Recap starts with the newest whole actions that fit, and the heading opens the rest', async t => {
  const {id, tap, text, shown, spoken, expanded} = await show(t, page(view(19)));
  assert.deepEqual(named(shown()), newest(3));
  assert.match(shown()[0], /^Luna.*Fish 18.*19/);
  assert.equal(text(id('recap.toggle')), 'RecapShow 16 more');
  assert.equal(spoken('recap.toggle'), 'Show 16 more of Recap, 3 of 19 actions shown');
  assert.equal(id('recap.panel').querySelectorAll('button[data-id^="recap."]').length, 1);
  assert.ok(!expanded());
  await tap('recap.toggle');
  assert.deepEqual(named(shown()), newest(19));
  assert.ok(expanded());
  for (const name of ['recap.toggle', 'recap.fold']) {
    assert.match(text(id(name)), /Show less$/);
    assert.equal(spoken(name), 'Show less of Recap, 19 actions');
  }
});

for (const fold of ['recap.toggle', 'recap.fold']) {
  test(fold + ' folds without drawing the lines that stay again', async t => {
    const {tap, shown, main} = await show(t, page(view(19)));
    const line = main.querySelector('[data-id="recap.entry"]')!;
    const before = native(line);
    await tap('recap.toggle');
    await tap(fold);
    assert.deepEqual(named(shown()), newest(3));
    assert.ok(native(line) === before);
  });
}

test('only folding at the end returns to the top, and the heading stays under the finger', async t => {
  const {id, tap} = await show(t, page(view(19)));
  const list = id('turn.scroll');
  const offsets: Array<number> = [];
  Object.assign(list, {scrollTo: ({y}: {y: number}) => offsets.push(y), getBoundingClientRect: () => ({height: 400})});
  const scroll = (y: number) => act(() => Reflect.get(native(list), 'onScroll')({nativeEvent: {contentOffset: {x: 0, y}}}));
  const least = () => (Reflect.get(native(list), 'contentContainerStyle') as Array<object>).flat().reduce<number>((least, style) =>
    Number(Reflect.get(style || {}, 'minHeight') ?? least), 0);
  await tap('recap.toggle');
  await scroll(30);
  await tap('recap.toggle');
  assert.deepEqual(offsets, []);
  assert.equal(least(), 430);
  await scroll(0);
  assert.equal(least(), 0);
  await tap('recap.toggle');
  await scroll(900);
  await tap('recap.fold');
  assert.deepEqual(offsets, [0]);
  assert.equal(least(), 0);
});

test('a tap on the open Turn tab goes to the top of a Recap opened in full, which stays open beside the dot', async t => {
  const {id, tap, shown, text} = await show(t, page(view(19)));
  const offsets: Array<number> = [];
  Object.assign(id('turn.scroll'), {scrollTo: ({y}: {y: number}) => offsets.push(y)});
  await tap('recap.toggle');
  await tap('tab.0');
  assert.deepEqual(offsets, [0]);
  assert.equal(shown().length, 19);
  await tap('tab.2');
  await tap('tab.0');
  assert.deepEqual(offsets, [0]);
  assert.equal(shown().length, 19);
  await tap('recap.fold');
  assert.deepEqual(named(shown()), newest(3));
  assert.equal(text(id('recap.toggle')), 'RecapShow 16 more');
  assert.equal(id('tab.0').getAttribute('aria-label'), 'Your turn');
});

test('nothing fits: one line with the count and its button', async t => {
  const {id, tap, text, shown, spoken} = await show(t, page(view(19)), {room: 44 + 49, action: 50});
  assert.equal(text(id('recap.panel')), 'Recap · 19 actionsShow');
  assert.equal(spoken('recap.toggle'), 'Show Recap, 19 actions');
  await tap('recap.toggle');
  assert.equal(shown().length, 19);
  assert.equal(text(id('recap.toggle')), 'RecapHide');
  assert.equal(spoken('recap.fold'), 'Hide Recap, 19 actions');
  await tap('recap.fold');
  assert.equal(shown().length, 0);
});

test('everything fits: every action without a button, also when one more line would not', async t => {
  screen.height = 667;
  const {id, text, shown, main} = await show(t, page(view(3)), {room: 44 + 3 * 50 + 10, action: 50});
  assert.equal(shown().length, 3);
  assert.ok(!id('recap.toggle') && !id('recap.fold'));
  assert.match(text(id('recap.panel')), /^RecapLuna/);
  assert.equal(native(id('recap.panel')).style.paddingBottom, 10);
  const heading = main.querySelector('[aria-label="Recap, 3 actions"][data-role="header"]')!;
  assert.equal(Reflect.get(native(heading), 'maxFontSizeMultiplier'), 2);
});

test('the last action keeps its distance from the turn buttons on a small phone', async t => {
  screen.height = 667;
  const {id, shown} = await show(t, page(view(19)), {room: 44 + 3 * 50 + 9, action: 50});
  assert.equal(shown().length, 2);
  assert.equal(native(id('recap.panel')).style.paddingBottom, 10);
});

for (const [count, room, lines, dated] of [[19, 44 + 3 * 50 + 29, 3, false], [3, 44 + 3 * 50 + 29, 3, false], [3, 44 + 3 * 50 + 30, 3, true]] as const) {
  test('the generations of a Recap of ' + count + ' actions take no room from an action in ' + room, async t => {
    const game = view(count);
    game.game.generation = 3;
    const {id, tap, text, shown} = await show(t, page(game), {room, action: 50});
    assert.equal(shown().length, lines);
    assert.equal(!!id('recap.dates'), dated);
    if (count === lines) return assert.ok(!id('recap.toggle'));
    await tap('recap.toggle');
    assert.equal(text(id('recap.dates')), 'Generation 2');
  });
}

test('a folded Recap names no generation, also in a question and while waiting', async t => {
  for (const waitingFor of [question, null]) {
    const game = view(19, {waitingFor});
    game.game.generation = 3;
    const {id, tap, text, close} = await show(t, page(game));
    if (!waitingFor) await tap('recap.toggle');
    assert.equal(text(id('recap.panel')), 'Recap · 19 actionsShow');
    await tap('recap.toggle');
    assert.ok(id('recap.dates'));
    await close();
  }
});

test('a new Recap starts short, and the same Recap keeps what the player chose', async t => {
  let saved: string | undefined;
  const recapPreference = (_: string, value?: string) => saved = value ?? saved;
  const at = (count: number, options = {}) => page(view(count, options), {recapPreference});
  const {tap, render, expanded, shown} = await show(t, at(19));
  await tap('recap.toggle');
  await render(at(19, {requestId: 'second'}));
  assert.ok(expanded());
  await render(null);
  await render(at(19, {requestId: 'second'}));
  assert.ok(expanded());
  await render(at(12, {boundary: 'next'}));
  assert.deepEqual(named(shown()), newest(3, 12));
  await render(at(12, {boundary: 'next', waitingFor: null}));
  await render(at(14, {boundary: 'next'}));
  assert.deepEqual(named(shown()), newest(3, 14));
});

test('waiting shows the whole Recap with its button, and the turn that follows starts short', async t => {
  const {id, tap, render, text, shown} = await show(t, page(view(19, {waitingFor: null})));
  assert.equal(shown().length, 19);
  assert.equal(text(id('recap.toggle')), 'RecapHide');
  assert.ok(!id('recap.fold'));
  await tap('recap.toggle');
  assert.equal(text(id('recap.panel')), 'Recap · 19 actionsShow');
  await tap('recap.toggle');
  await render(page(view(20)));
  assert.deepEqual(named(shown()), newest(3, 20));
});

test('a turn starts short and a wait in full whatever the player did with the same Recap in the other', async t => {
  let saved: string | undefined;
  const recapPreference = (_: string, value?: string) => saved = value ?? saved;
  const at = (waitingFor?: null) => page(view(19, {waitingFor}), {recapPreference});
  const {tap, render, shown} = await show(t, at(null));
  await tap('recap.toggle');
  await tap('recap.toggle');
  await render(at());
  assert.deepEqual(named(shown()), newest(3));
  await render(null);
  await render(at());
  assert.deepEqual(named(shown()), newest(3));
  await tap('recap.toggle');
  await render(at(null));
  assert.equal(shown().length, 19);
  await render(at());
  await tap('recap.toggle');
  await render(at(null));
  assert.equal(shown().length, 19);
  await tap('recap.toggle');
  await render(null);
  await render(at(null));
  assert.equal(shown().length, 0);
});

test('a Recap opened in full stays open after the next action adds a line to it, also when the app starts again', async t => {
  let saved: string | undefined;
  const recapPreference = (_: string, value?: string) => saved = value ?? saved;
  const {tap, render, shown} = await show(t, page(view(19), {recapPreference}));
  await tap('recap.toggle');
  const next = view(19, {requestId: 'second'});
  next.turnWindow!.entries.push({timestamp: 2, generation: 2, private: false, actor: 'green', ordinal: 50, text: 'Luna lost 2 plants', kind: 'change'} as TurnEntry);
  await render(page(next, {recapPreference}));
  assert.equal(shown().length, 19);
  await render(null);
  await render(page(next, {recapPreference}));
  assert.equal(shown().length, 19);
});

test('between rivals who took turns the short Recap shows the last actions of each, under their names', async t => {
  const game = view(6);
  game.players.push({...game.players[1], color: 'blue', name: 'Ann'});
  for (const entry of game.turnWindow!.entries) {
    if (Math.floor(entry.ordinal / 2) % 2 === 0) continue;
    Object.assign(entry, {actor: 'blue', text: entry.text.replace('Luna', 'Ann'), history: {...entry.history, actor: 'blue'}});
  }
  const {id, tap, text, shown} = await show(t, page(game));
  assert.deepEqual(shown().map(line => line.match(/^(Ann|Luna)?.*?(Fish \d)/)?.slice(1)), [['Ann', 'Fish 5'], [undefined, 'Fish 3'], ['Luna', 'Fish 4']]);
  assert.equal(text(id('recap.toggle')), 'RecapShow 3 more');
  const ruled = () => [...id('recap.panel').querySelectorAll<HTMLElement>('[data-id="recap.entry"]')].filter(e => native(e).style.borderTopWidth).map(e => text(e).match(/Fish \d/)?.[0]);
  assert.deepEqual(ruled(), ['Fish 4']);
  await tap('recap.toggle');
  assert.deepEqual(named(shown()), ['Fish 5', 'Fish 3', 'Fish 1', 'Fish 4', 'Fish 2', 'Fish 0']);
  assert.deepEqual(ruled(), ['Fish 4']);
});

test('the button at the end hands the focus to one that stays', async t => {
  const focused: Array<string | undefined> = [];
  t.mock.method(AccessibilityInfo, 'sendAccessibilityEvent', (node: HTMLElement) => focused.push(node.dataset.id));
  const {tap, id} = await show(t, page(view(19)));
  focused.length = 0;
  await tap('recap.toggle');
  await tap('recap.toggle');
  await tap('recap.toggle');
  assert.deepEqual(focused, []);
  t.mock.property(Platform, 'OS', 'web');
  let web = 0;
  Object.assign(id('recap.toggle'), {focus: () => web++});
  await tap('recap.fold');
  assert.equal(web, 1);
});

test('nothing shows until the room is known', async t => {
  const {id, render, shown} = await show(t, page(view(19)), {room: -216, action: 50});
  const list = () => id('recap.action').parentElement!;
  assert.equal(native(list()).style.opacity, 0);
  recapLayout.room = 44 + 3 * 50 + 49;
  await render(page(view(19)));
  assert.notEqual(native(list()).style?.opacity, 0);
  assert.deepEqual(named(shown()), newest(3));
});

test('a question that opens by itself keeps Recap on one line until the player opens it', async t => {
  const {id, tap, text, shown} = await show(t, page(view(19, {waitingFor: question})));
  assert.equal(text(id('recap.panel')), 'Recap · 19 actionsShow');
  await tap('recap.toggle');
  assert.equal(shown().length, 19);
  await tap('recap.fold');
  assert.equal(text(id('recap.panel')), 'Recap · 19 actionsShow');
});

test('a changed text size or tab bar measures again, also while the whole Recap is open', async t => {
  const {id, tap, text, render, shown} = await show(t, page(view(19)));
  recapLayout.action = 80;
  Object.assign(screen, {fontScale: 1.3});
  await render(page(view(19)));
  assert.equal(shown().length, 2);
  recapLayout.room -= 60;
  await act(() => measure(id('recap.area'), 375, recapLayout.room));
  assert.equal(shown().length, 1);
  await tap('recap.toggle');
  Object.assign(recapLayout, {room: 44 + 2 * 80 + 49, panel: 44 + 19 * 80 + 44});
  await act(() => measure(id('recap.area'), 375, recapLayout.room));
  assert.match(text(id('recap.toggle')), /Show less$/);
  recapLayout.panel = 0;
  await tap('recap.toggle');
  assert.equal(shown().length, 2);
});

for (const height of [667, 956]) {
  test('a choice from the menu hides Recap, and Back shows the same lines again on a screen of ' + height, async t => {
    Object.assign(screen, {height});
    const {id, tap, shown} = await show(t, page(view(19)));
    await tap('option.0');
    assert.ok(id('recap.panel').hidden);
    recapLayout.room -= 100;
    renders.length = 0;
    await act(() => measure(id('recap.area'), 375, recapLayout.room));
    assert.ok(!renders.some(({name}) => name === 'TurnRecap'));
    recapLayout.room += 100;
    await tap('choice.change');
    assert.deepEqual(named(shown()), newest(3));
  });
}

test('a changed room behind another tab is measured on the return', async t => {
  const {id, tap, shown} = await show(t, page(view(19)));
  await tap('tab.2');
  recapLayout.room -= 100;
  renders.length = 0;
  await act(() => measure(id('recap.area'), 375, recapLayout.room));
  assert.ok(!renders.some(({name}) => name === 'TurnRecap'));
  await tap('tab.0');
  assert.equal(shown().length, 1);
});

test('a notice above the tab bar leaves less room for Recap', async t => {
  const {id, render, shown} = await show(t, page(view(19)));
  const notice = h('span', {}, 'Your last move is saved.');
  await render(page(view(19), {notice}));
  await act(() => measure(id('turn.actions'), 375, 100));
  assert.equal(shown().length, 1);
  await render(page(view(19)));
  await act(() => measure(id('turn.actions'), 375, 0));
  assert.equal(shown().length, 3);

  // While updates are late, an iPhone keeps the notice over the end of the page.
  await render(page(view(19), {notice, delayed: true}));
  const over = id('turn.scroll').parentElement!.parentElement!.lastElementChild!;
  assert.match(over.textContent!, /last move/);
  await act(() => measure(over, 375, 100));
  assert.equal(shown().length, 1);
  await render(page(view(19)));
  assert.equal(shown().length, 3);
});

for (const [room, left] of [[100, 1], [200, 0]]) test('a card that is being read stays and closes when Recap has room for ' + left, async t => {
  const long = view(19);
  long.turnWindow!.entries[32] = {...long.turnWindow!.entries[32], text: 'Luna played Birds', kind: 'card',
    parts: [{text: 'Luna played '}, {text: 'Birds', card: 'Birds'}]} as TurnEntry;
  const {id, get, render, tap, shown} = await show(t, page(long));
  await tap(get('[data-id="recap.panel"] [aria-label^="Birds"]'));
  recapLayout.room -= room;
  await act(() => measure(id('recap.area'), 375, recapLayout.room));

  // The game can be read again meanwhile.
  await render(page({...long, game: {...long.game, temperature: -12, spaces: []}}));
  assert.equal(shown().length, 3);
  assert.ok(id('reader.face'));
  await tap(get('aside [aria-label="Done"]'));
  assert.ok(!id('reader.face'));
  assert.equal(shown().length, left);
});

test('Cancel of a picked action shows as many actions as before at once', async t => {
  const pick = {...menu, options: [question, menu.options[1]]};
  const {id, tap, shown} = await show(t, page(view(19, {waitingFor: pick})));
  await tap('option.0');
  await act(() => measure(id('turn.actions'), 375, 60));

  // The buttons are gone before the phone says so.
  recapLayout.footer = 0;
  await tap('choice.change');
  assert.equal(shown().length, 3);
});

test('the actions that are still to be measured are out of reach', async t => {
  const {id} = await show(t, page(view(19)), {room: -216, action: 50});
  const list = id('recap.action').parentElement!;
  assert.equal(list.getAttribute('aria-hidden'), 'true');
  assert.equal(Reflect.get(native(list), 'pointerEvents'), 'none');
});

test('hiding a Recap without any line lasts only for that wait', async t => {
  let saved: string | undefined;
  const recapPreference = (_: string, value?: string) => saved = value ?? saved;
  const at = (generation: number, waitingFor: object | null = null) => {
    const empty = view(0, {waitingFor});
    return page({...empty, game: {...empty.game, generation}, turnWindow: {scope: 'history', incomplete: true, actions: {}, entries: []}}, {recapPreference});
  };
  const warned = /Some earlier actions are missing/;
  const {render, tap, text} = await show(t, at(2));
  assert.match(text(), warned);
  await tap('recap.toggle');
  await render(at(2));
  assert.doesNotMatch(text(), warned);
  await render(at(2, menu));
  await render(at(2));
  assert.match(text(), warned);
  await tap('recap.toggle');
  await render(null);
  await render(at(3));
  assert.match(text(), warned);
});

test('a press that was on its way to a card opens nothing once the card is out of sight', async t => {
  const long = view(19);
  long.turnWindow!.entries[0] = {...long.turnWindow!.entries[0], text: 'Luna played Birds', kind: 'card',
    parts: [{text: 'Luna played '}, {text: 'Birds', card: 'Birds'}]} as TurnEntry;
  const {id, get, tap} = await show(t, page(long));
  await tap('recap.toggle');
  const card = get('[data-id="recap.panel"] [aria-label^="Birds"]');
  assert.ok(!card.closest('[hidden]'));
  await tap('recap.toggle');
  assert.ok(card.closest('[hidden]'));
  await tap(card);
  assert.ok(!id('reader.face'));
  await tap('recap.toggle');
  await tap(card);
  assert.ok(id('reader.face'));
});

// The first turn of a game has no boundary yet, and an old save can have none for longer.
for (const scope of ['start', 'history'] as const) {
  test('without a boundary the same Recap keeps the choice and another one starts anew, scope ' + scope, async t => {
    let saved: string | undefined;
    const recapPreference = (_: string, value?: string) => saved = value ?? saved;
    const at = (count: number, own?: number) => {
      const next = view(count, {requestId: count + ':' + own});
      const window = next.turnWindow!;
      Object.assign(window, {scope, boundary: undefined});
      if (own !== undefined) window.entries.splice(own, 0, {timestamp: 1, generation: 2, private: false, actor: 'red', ordinal: 0, text: 'Sol passed', kind: 'pass'} as TurnEntry);
      return page(next, {recapPreference});
    };
    const {tap, render, expanded} = await show(t, at(19));
    await tap('recap.toggle');
    await render(at(21));
    assert.ok(expanded());
    await render(null);
    await render(at(21));
    assert.ok(expanded());
    if (scope === 'start') return;
    await render(at(40, 42));
    assert.ok(!expanded());
    await render(null);
    await render(at(40, 42));
    assert.ok(!expanded());
  });
}
