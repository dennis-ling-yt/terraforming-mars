import assert from 'node:assert/strict';
import {test} from 'node:test';
import {act, createElement as h} from 'react';
import {draw, native, screen} from './draw.ts';
import type {PlayerView, TurnEntry, TurnWindow} from '../src/game.ts';

const {default: PlaySession} = await import('../src/PlaySession.tsx');
const cards = (...names: string[]) => names.map(name => ({name}));
const tile = {id: '34', event: 'city'};
const first = {actor: 'green', turn: 'one', action: 'first'};
const second = {...first, action: 'second'};
function row(text: string, extra: Partial<TurnEntry> = {}): TurnEntry {
  return {text, timestamp: 1, generation: 2, ordinal: 0, private: false, ...extra};
}
const plays = [
  row('Luna played Hired Raiders', {actor: 'green', kind: 'card', history: {...first, cost: 1},
    parts: [{text: 'Luna played '}, {text: 'Hired Raiders', card: 'Hired Raiders'}]}),
  row('Luna stole 2 steel from Sol', {actor: 'green', kind: 'change', change: {unit: 'steel', amount: 2, from: 'red'}}),
  row('Luna used City standard project', {actor: 'green', kind: 'standard', history: second}),
  row('Luna gained 4 M€ because of Terraforming Deal', {actor: 'green', kind: 'change', history: second,
    change: {unit: 'megacredits', amount: 4}, parts: [{text: 'Luna gained 4 M€ because of '},
      {text: 'Terraforming Deal', card: 'Terraforming Deal'}]}),
];
const many = [
  ...plays,
  row('Private draw', {private: true}),
  row('Luna gained 2 M€ because of Terraforming Deal', {actor: 'green', kind: 'change',
    history: {...second, turn: 'split'}, change: {unit: 'megacredits', amount: 2},
    parts: [{text: 'Luna gained 2 M€ because of '}, {text: 'Terraforming Deal', card: 'Terraforming Deal'}]}),
  row('Luna passed', {actor: 'green', kind: 'pass'}),
  row('Generation 3', {generation: 3}),
  ...Array.from({length: 52}, (_, i) => row('Event ' + i + '.', {generation: 3})),
];

function game(rows: TurnEntry[] = [], waiting = false) {
  const player = {name: 'Sol', color: 'red', tableau: cards('Helion', 'Supply Drop', 'Mohole', 'Great Aquifer', 'Fish'),
    tags: {}, steel: 2, steelValue: 2, megacredits: 25, terraformRating: 20, isActive: !waiting,
    victoryPointsBreakdown: {total: 20, terraformRating: 20, milestones: 0, awards: 0, greenery: 0, city: 0, victoryPoints: 0}};
  const other = {...player, color: 'green', name: 'Luna', tableau: cards('CrediCor'), isActive: waiting};
  const turnWindow: TurnWindow = {scope: 'turn', boundary: 'cut', actions: rows.includes(plays[0]) ? {green: 2} : {},
    entries: rows.map((entry, i) => ({...entry, ordinal: i + 1}))};
  return {thisPlayer: player, players: [other, player], color: 'red', marker: 'one', requestId: waiting ? undefined : 'play',
    game: {generation: rows.at(-1)?.generation ?? 2, phase: 'action', gameOptions: {boardName: 'Tharsis'},
      temperature: -14, oxygenLevel: 4, oceans: 6, passedPlayers: [], milestones: [], awards: [],
      spaces: [{id: '34', a9: 'E8', color: 'green', tileType: 2, spaceType: 'land', bonus: [], placement: tile},
        {id: '35', color: 'red', spaceType: 'land', bonus: [], tileType: 0}, {id: '36', color: 'red', spaceType: 'land', bonus: []}]},
    cardsInHand: cards('Mine'), preludeCardsInHand: cards('UNMI Contractor'), draftedCards: [], dealtProjectCards: [],
    waitingFor: waiting ? undefined : {type: 'or', title: 'Take your next action', buttonLabel: 'Choose',
      options: [{type: 'projectCard', title: 'Play project card', buttonLabel: 'Play', cards: cards('Mine')}]},
    turnWindow, recap: {sinceMove: true, entries: [row('Legacy preview')]},
  } as unknown as PlayerView;
}

function play(view: PlayerView, props: Partial<React.ComponentProps<typeof PlaySession>> = {}) {
  return h(PlaySession, {view, service: 'local', table: 'one', account: 'sol', title: 'Test', busy: false,
    onBack() {}, onRematch() {}, save() {}, async onRefresh() {}, onPreview: () => assert.fail(),
    onPreviewFailure: () => assert.fail(), onSubmit: () => assert.fail(), ...props});
}
const state = (node: Element) => Reflect.get(native(node), 'accessibilityState');

test('Recap guards against a repeat on exposed controls after reflow or navigation', async t => {
  const {id, main} = await draw(t, play(game(many)));
  const capture = Reflect.get(native(main.firstElementChild!), 'onStartShouldSetResponderCapture');
  const touch = (timestamp: number) => ({nativeEvent: {pageX: 170, pageY: 300, timestamp}});
  let clock = 0;
  assert.equal(native(id('recap.expand')).style.paddingHorizontal ?? 0, 0);
  for (const name of ['recap.expand', 'recap.expand', 'recap.toggle', 'recap.toggle', 'recap.all']) {
    clock += 600;
    await act(() => Reflect.get(native(id(name)), 'onPress')(touch(clock)));
    assert.equal(capture(touch(clock + 100)), true);
    assert.equal(capture(touch(clock + 420)), false);
  }
});

test('long links in Recap keep their inset, reader dismissal and pending project independent', async t => {
  Object.assign(screen, {width: 375, height: 667, fontScale: 1.6});
  const card = 'Beam From A Thorium Asteroid';
  const view = game([row(card, {parts: [{text: card, card}]})]);

  // A card choice keeps Recap visible. The project payment picker hides it.
  view.waitingFor!.options = [{type: 'card', title: 'Choose a project', buttonLabel: 'Choose', min: 1, max: 1, cards: cards('Mine')}];
  const {get, tap, id} = await draw(t, play(view));
  await tap('option.0');
  const project = id('select.Mine');
  assert.ok(project);
  assert.ok(!id('recap.panel').hidden);
  for (const name of ['Helion', 'Supply Drop', card]) {
    const link = get('[aria-label="' + name + '"]');
    if (name === card) {
      assert.ok(native(link).style.paddingVertical >= 6);
      assert.ok(native(link).style.paddingHorizontal >= 12);
    } else {
      assert.ok(native(link).style.minHeight >= 44);
    }
    await tap(link);
    assert.ok(id('reader.face'));
    await tap(get('[aria-label="Close details"]'));
  }
  await tap('recap.toggle');
  assert.equal(id('select.Mine'), project);
  assert.ok(id('details.Mine'));
});

for (const waiting of [false, true]) {
  test((waiting ? 'Waiting' : 'Turn') + ' shows my played cards, counts and the complete short sequence', async t => {
    Object.assign(screen, {width: 375, height: 667, fontScale: waiting ? 2 : 1});
    const view = game(plays, waiting);
    const {id, text, tap, get, render} = await draw(t, play(view));
    const panel = id('recap.panel');
    assert.ok(panel);
    const contents = text(panel).replace(/\s+/g, ' ');
    assert.match(contents, /CorpHELION.*PreludeSUPPLY DROP.*PreludeMOHOLE.*PreludeGREAT AQUIFER.*2 in hand · 5 on board · 1 tile/);
    assert.doesNotMatch(contents, /UNMI Contractor|CrediCor|Legacy preview|Show all/i);
    assert.match(contents, /Luna · 2 actions.*Hired Raiders.*stole 2 steel.*City standard project.*gained 4 M€.*Terraforming Deal/i);
    for (const name of ['Helion', 'Supply Drop', 'Mohole', 'Great Aquifer', 'Hired Raiders, 1 megacredit', 'Terraforming Deal']) {
      const link = panel.querySelector<HTMLElement>('[aria-label="' + name + '"]')!;
      assert.ok(native(link).style.minHeight >= 44);
      await tap(link);
      assert.ok(id('reader.face') && !id('card.start'));
      await render(play(structuredClone(view)));
      assert.ok(get('aside'));
      await tap(get('[aria-label="Close details"]'));
    }
    await tap('recap.toggle');
    assert.match(text(panel), /Helion.*Great Aquifer.*5 on board/);
    assert.doesNotMatch(text(panel), /Hired Raiders/);
    await tap('recap.toggle');
    await tap(waiting ? get('[aria-label="Recent activity"]') : 'recap.all');
    assert.ok(state(id('tab.3')).selected);
    await tap('tab.0');
    assert.equal(id('recap.panel'), panel);
  });
}

test('waiting refreshes, then a new prompt retains disclosure and freezes its snapshot through payment', async t => {
  const {text, get, id, tap, render} = await draw(t, play(game([], true)));
  assert.match(text(), /HELION.*No changes/s);
  const view = game(many, true);
  await render(play(view));
  assert.match(text().replace(/\s+/g, ' '), /Luna · 2 actions.*1 card · 1 standard project.*You lost 2 steel.*Luna gained 6 M€.*Terraforming Deal.*Luna passed.*Generation 3.*Show all 60 entries/);
  assert.ok(!id('recap.entry'));
  assert.doesNotMatch(text(), /Private draw|Event 51/);
  await tap('recap.expand');
  const lines = () => Array.from(id('recap.panel').querySelectorAll<HTMLElement>('[data-id="recap.entry"]'), node => text(node));
  const expected = many.map(entry => (entry.private ? 'Only you' : '') + entry.text);
  expected[0] += ' (1 )';
  expected[1] = 'Luna stole 2 steel from you';
  assert.deepEqual(lines().map(line => line.replaceAll(' ', ' ')), expected);
  const firstLine = native(id('recap.entry'));
  await render(play(structuredClone(view)));
  assert.equal(native(id('recap.entry')), firstLine);
  await render(play(game([...many, row('Fresh choice', {generation: 3})])));
  assert.match(text(), /Event 51.*Fresh choice/);
  const list = id('turn.scroll');
  const next = game([...many, row('Later', {generation: 3})]);
  next.marker = 'new';
  await render(play(next, {delayed: true}));
  assert.match(text(), /Fresh choice/);
  assert.doesNotMatch(text(), /Later/);
  assert.equal(id('turn.scroll'), list);
  await tap('option.0');
  await tap('select.Mine');
  await tap('payment.split.1');
  await tap('payment.custom');
  await tap(get('[aria-label^="Increase Steel"]'));
  const payment = id('payment.details');
  assert.ok(payment);
  await render(play(structuredClone(next)));
  assert.equal(id('payment.details'), payment);
  assert.match(text(), /2 M€ from steel/);
  assert.doesNotMatch(text(), /Fresh choice|Later/);
  await render(play({...next, requestId: 'second'}));
  assert.match(text(), /Later/);
  await render(play({...next, requestId: 'third', turnWindow: {...next.turnWindow!, boundary: 'new'}}));
  assert.ok(!id('recap.entry'));
});

test('only current, public placements open Mars, even during a frozen decision', async t => {
  const entry = row('Luna placed city tile at 34', {actor: 'green', history: {...first, tile}});
  const view = game([entry, {...entry, private: true, text: 'Private note'}, row('Luna passed', {kind: 'pass', actor: 'green'})]);
  const {id, get, tap, text, render, main} = await draw(t, play(view));
  const link = '[aria-label="Show city on Mars"]';
  assert.equal(main.querySelectorAll(link).length, 1);
  assert.match(text(id('recap.entry')), /Luna placed a city/);
  assert.match(text(), /Only youPrivate note.*Luna passed/);
  await tap(get(link));
  assert.ok(state(id('tab.1')).selected);
  assert.ok(get('[aria-label="Clear highlight"]'));
  await tap('tab.0');
  const replaced = structuredClone(view);
  replaced.game.spaces[0].placement = {event: 'other'};
  await render(play(replaced));
  assert.ok(!get(link));
  assert.match(text(), /Luna placed city tile at 34/);
});

for (const change of ['account', 'table', 'seat', 'boundary', 'rollback']) {
  test(change + ' change closes readers and resets expansion', async t => {
    const {render, tap, get, id, text} = await draw(t, play(game(many)));
    await tap('recap.expand');
    await tap(get('[data-id="recap.panel"] [aria-label="Helion"]'));
    assert.ok(get('aside'));
    const next = game(many.filter(e => !e.private));
    if (change === 'seat') {
      next.thisPlayer = next.players[0];
      next.color = next.thisPlayer.color;
    }
    if (change === 'boundary') next.turnWindow!.boundary = 'fresh';
    if (change === 'rollback') next.game.generation = 1;
    await render(play(next, {account: change === 'account' ? 'new' : 'sol', table: change === 'table' ? 'two' : 'one'}));
    assert.ok(!get('aside') && !id('recap.entry'));
    assert.doesNotMatch(text(), /Private draw/);
    if (change === 'seat') assert.match(text(id('recap.panel')), /CorpCREDICOR/);
    await tap('recap.expand');
    assert.doesNotMatch(text(), /Private draw/);
  });
}

test('Draft opens with Recap folded and keeps a deliberate expansion until Turn returns with the whole window', async t => {
  const draft = game(many);
  draft.game.phase = 'drafting';
  draft.waitingFor = {type: 'card', title: 'Choose', buttonLabel: 'Draft', cards: cards('Birds', 'Fish'), min: 1, max: 1};
  draft.recap!.entries = many.slice(-3);
  const {text, id, tap, render} = await draw(t, play(draft));
  assert.equal(state(id('recap.toggle')).expanded, false);
  assert.doesNotMatch(text(), /Event 49|Event 50|Event 51/);
  assert.ok(id('select.Birds'));
  await tap('select.Birds');
  await tap('recap.toggle');
  await render(play({...draft, recap: undefined}));
  assert.equal(state(id('recap.toggle')).expanded, true);
  assert.equal(state(id('select.Birds')).checked, true);
  assert.ok(id('recap.all'));
  assert.match(text(), /Event 49.*Event 50.*Event 51/);
  assert.doesNotMatch(text(), /Event 48|Helion|60 entries/i);
  assert.ok(id('select.Birds'));
  await render(play(game(many)));
  await tap('recap.expand');
  assert.match(text(), /Hired Raiders.*Event 51/);
});

test('labels uncertain windows and recent previews, keeps ambiguous entries and skips setup and Results', async t => {
  const view = game([row('Luna played something'), row('You chose a card', {private: true})], true);
  view.turnWindow!.scope = 'start';
  delete view.turnWindow!.boundary;
  const {text, render, id} = await draw(t, play(view));
  assert.match(text(), /From the start.*2 entries.*Luna played something.*Only youYou chose a card/);
  assert.doesNotMatch(text(), /Luna · .*action/);
  await render(play({...view, turnWindow: {...view.turnWindow!, scope: 'history', incomplete: true}}));
  assert.match(text(), /Visible history.*incomplete/i);
  const legacy = game();
  delete legacy.turnWindow;
  await render(play(legacy));
  assert.match(text(), /Recent activity.*Legacy preview/);
  assert.ok(id('recap.all'));
  await render(play({...legacy, waitingFor: undefined}));
  assert.match(text(), /Legacy preview/);
  const setup = game([], true);
  setup.game.phase = 'research';
  setup.game.generation = 1;
  setup.players[0].tableau = [];
  await render(play(setup));
  assert.ok(!id('recap.toggle'));
  delete setup.turnWindow;
  await render(play(setup));
  assert.ok(!id('recap.toggle'));
  const end = game([], true);
  end.game.phase = 'end';
  await render(play(end));
  assert.ok(!id('recap.toggle'));
});

test('a summary keeps stock, production and directions separate and hides private and ambiguous rows until opened', async t => {
  const rows = [
    row('Sol lost 3 energy production', {actor: 'red', kind: 'change', change: {unit: 'energy', amount: -3, production: true}}),
    row('Sol gained 2 energy', {actor: 'red', kind: 'change', change: {unit: 'energy', amount: 2}}),
    row('Sol gained 99 energy'),
    row('Luna played something'),
    row('Secret', {private: true}),
  ];
  const view = game(rows, true);
  const {id, text, tap, render} = await draw(t, play(view));
  assert.match(text().replace(/\s+/g, ' '), /5 entries.*You lost 3 energy production.*You gained 2 energy/);
  assert.doesNotMatch(text(), /99|Secret|Luna played|action/);
  await tap('recap.expand');
  assert.match(text(), /99 energy.*Luna played something.*Only youSecret/);
  await render(play(game([...rows, row('Generation 3', {generation: 3})], true)));
  assert.match(text(), /Only youSecret.*Generation 3/);
  await tap('recap.expand');
  assert.ok(!id('recap.entry'));
});

test('leaving an open summary card closes the reader, and returning to the game fetches a fresh decision snapshot', async t => {
  const {get, tap, render, text, id} = await draw(t, play(game(many)));
  await tap(get('[aria-label="Terraforming Deal"]'));
  assert.ok(get('aside'));
  await render(play(game(many), {covered: true}));
  assert.ok(!get('aside'));
  await render(null);
  await render(play(game([row('Just returned')])));
  assert.match(text(), /1 entry.*Just returned/);
  assert.ok(!id('recap.expand'));
  await render(play(game([], false), {table: 'empty'}));
  assert.match(text(), /HELION.*No changes/s);
});

test('summary links require matching visible parts and never infer an actor from a player name in plain text', async t => {
  const rows = [
    row('Sol gained 2 steel', {actor: 'red', kind: 'change', change: {amount: 2, unit: 'steel'},
      parts: [{card: 'Birds', text: 'Birds'}]}),
    row('Luna played Research'),
    row('Hidden', {private: true}),
    row('Luna passed', {actor: 'green', kind: 'pass'}),
    row('New choice'),
  ];
  const {text, tap, get} = await draw(t, play(game(rows)));
  assert.doesNotMatch(text(), /Birds|Hidden|Research|Luna ·/);
  await tap('recap.expand');
  assert.match(text(), /Sol gained 2 steel.*Luna played Research.*Only youHidden.*Luna passed.*New choice/);
  assert.ok(!get('[aria-label="Birds"]'));
});

test('Recap reads the actor count, addresses the viewer and folds to the opening names', async t => {
  const {id, text, tap} = await draw(t, play(game(plays)));
  const toggle = id('recap.toggle');
  assert.equal(toggle.getAttribute('aria-label'), 'Recap, Luna · 2 actions');
  assert.match(text(id('recap.panel')), /stole 2 steel from you/);
  assert.doesNotMatch(text(id('recap.panel')), /Played Hired Raiders/);
  await tap(toggle);
  assert.match(text(id('recap.panel')), /You · Helion · Supply Drop · Mohole · Great Aquifer/);
  await tap(toggle);
  assert.match(text(id('recap.panel')), /CorpHELION/);
});

test('a short linked gain keeps its visible amount, sign and source together', async t => {
  const gain = {...plays[3], parts: [{text: 'Luna gained 4 '}, {text: 'M€', icon: 'megacredits'},
    {text: ' because of '}, {text: 'Terraforming Deal', card: 'Terraforming Deal'}]};
  const {id, text} = await draw(t, play(game([plays[0], gain])));
  assert.match(text(id('recap.panel')).replace(/\s+/g, ' '), /\+4 M€ from Terraforming Deal/);
});

test('an Asteroid standard project stays distinct from the Asteroid card', async t => {
  const project = row('Luna used Asteroid:SP standard project', {actor: 'green', kind: 'standard', history: second,
    parts: [{text: 'Luna used '}, {text: 'Asteroid:SP', card: 'Asteroid:SP'}, {text: ' standard project'}]});
  const {id, text} = await draw(t, play(game([plays[0], project])));
  assert.match(text(id('recap.panel')), /standard project.*Asteroid/);
});

test('History is named and the summary adds generation context only beyond this generation', async t => {
  const same = game([...plays, row('Afterwards')]);
  const {id, text, render} = await draw(t, play(same));
  assert.equal(text(id('recap.all')), 'History');
  assert.doesNotMatch(text(id('recap.panel')), /Generation 2/);
  await render(play(game(many, true)));
  assert.match(text(id('recap.panel')), /Generation 2 to Generation 3/);
});

test('a card action starts a new group after the preceding result', async t => {
  const action = row('Luna used Fish', {actor: 'green', kind: 'action', history: second});
  const {id} = await draw(t, play(game([plays[0], plays[1], action])));
  const lines = id('recap.panel').querySelectorAll<HTMLElement>('[data-id="recap.entry"]');
  assert.ok(!native(lines[1]).style.marginTop);
  assert.ok(native(lines[2]).style.marginTop > 0);
});

test('History has its visible name and a prior generation stays identifiable', async t => {
  const past = game([...plays, row('Afterwards')]);
  past.game.generation = 3;
  const {id, text} = await draw(t, play(past));
  assert.match(text(id('recap.panel')), /Generation 2/);
  assert.match(id('recap.all').getAttribute('aria-label')!, /^History/);
});

test('a missing generation does not mask the next Recap rollback', async t => {
  const view = game(many);
  view.game.generation = 3;
  const {id, tap, render} = await draw(t, play(view));
  await tap('recap.expand');
  const refresh = (generation: number) => render(play({...view, game: {...view.game, generation}}));
  await refresh(NaN);
  assert.ok(id('recap.entry'));
  await refresh(2);
  assert.ok(!id('recap.entry'));
});

test('Recap honors a changed boundary during repeated invalid generations', async t => {
  function update(generation: number, boundary = 'one') {
    const view = game(many);
    view.game.generation = generation;
    view.turnWindow!.boundary = boundary;
    return play(view);
  }
  const {id, tap, render} = await draw(t, update(NaN));
  await tap('recap.expand');
  await render(update(NaN));
  await render(update(3));
  await render(update(NaN));
  await render(update(NaN));
  assert.ok(id('recap.entry'));
  await render(update(NaN, 'two'));
  assert.ok(!id('recap.entry'));
  await tap('recap.expand');
  await render(update(2, 'two'));
  assert.ok(!id('recap.entry'));
});

test('a scoped Recap summary shows its total once and still announces it on the toggle', async t => {
  const view = game(many.slice(-20));
  view.turnWindow!.scope = 'start';
  const {id, text, tap} = await draw(t, play(view));
  const heading = () => text(id('recap.toggle'));
  assert.equal(heading(), 'RecapFrom the start');
  assert.equal(id('recap.toggle').getAttribute('aria-label'), 'Recap, From the start, 20 entries');
  assert.equal(text(id('recap.expand')), 'Show all 20 entries');
  await tap('recap.expand');
  assert.match(heading(), /From the start · 20 entries/);
  assert.equal(id('recap.panel').querySelectorAll('[data-id="recap.entry"]').length, 20);
  await tap('recap.toggle');
  assert.match(heading(), /From the start · 20 entries/);
  await tap('recap.toggle');
  assert.equal(heading(), 'RecapFrom the start');
});

test('a long visible history keeps its warning and actor counts', async t => {
  const view = game(many, true);
  const history = {...view.turnWindow!, scope: 'history' as const, incomplete: true};
  const {id, text, render} = await draw(t, play({...view, turnWindow: history}));
  assert.match(text(id('recap.toggle')), /Visible history · Luna · 2 actions/);
  await render(play({...view, turnWindow: {...history, actions: {}}}));
  assert.equal(text(id('recap.toggle')), 'RecapVisible history');
  assert.match(text(id('recap.panel')), /History is incomplete.*Show all 60 entries/);
});

test('Recap links keep focus, costs and the scroll anchor and stop responding when hidden', async t => {
  const {AccessibilityInfo} = await import('react-native');
  const focus = t.mock.method(AccessibilityInfo, 'sendAccessibilityEvent');
  t.mock.timers.enable({apis: ['setTimeout']});
  const placement = row('Luna placed city tile at 34', {actor: 'green', history: {...first, tile}});
  const {get, id, tap, main} = await draw(t, play(game([plays[0], placement])));
  const list = id('turn.scroll');
  list.scrollTop = 92;
  const links = ['Helion', 'Supply Drop', 'Hired Raiders, 1 megacredit', 'Show city on Mars']
    .map(label => get('[data-id="recap.panel"] [aria-label="' + label + '"]'));
  for (const [i, link] of links.entries()) {
    assert.equal(link.dataset.role, i < 2 ? 'button' : 'link');
    const style = native(link).style;
    assert.ok(style.minHeight >= 44 && style.minWidth >= 44);
    assert.equal(style.backgroundColor, undefined);
    assert.equal(style.borderWidth, undefined);
    if (i < 2) assert.ok(link.parentElement!.querySelector('[data-id="card.face"]'));
    else assert.ok(Array.from(link.querySelectorAll('span')).some(text => Object.is(native(text).style.textDecorationLine, 'underline')));
    await act(() => Reflect.get(native(link), 'onFocus')({}));
    assert.ok(native(link).style.outlineWidth > 0);
    await act(() => Reflect.get(native(link), 'onBlur')({}));
    assert.equal(native(link).style.outlineWidth, undefined);
  }
  assert.ok(links[2].querySelector('[data-art="megacredits"]'));
  for (const link of links.slice(0, 3)) {
    await tap(link);
    assert.ok(id('reader.face'));
    await tap(get('[aria-label="Close details"]'));
    await act(() => t.mock.timers.tick(600));
    assert.equal(focus.mock.calls.at(-1)?.arguments[0], link);
  }
  const root = native(main.firstElementChild!);
  for (const link of links.slice(2)) {
    const start = {identifier: 1, timestamp: 1000, pageX: 120, pageY: 240};
    const down = {nativeEvent: {...start, touches: [start]}};
    const move = {...start, timestamp: 1050, pageY: 265};
    const up = {nativeEvent: {...move, timestamp: 1100, touches: []}};
    await act(() => {
      Reflect.get(root, 'onTouchStartCapture')(down);
      Reflect.get(root, 'onTouchStart')(down);
      Reflect.get(root, 'onTouchMoveCapture')({nativeEvent: {...move, touches: [move]}});
      Reflect.get(root, 'onTouchCancel')(up);
      Reflect.get(native(link), 'onPress')(up);
    });
    assert.ok(state(id('tab.0')).selected && !id('reader.face'));
  }
  await tap(links[3]);
  assert.ok(state(id('map.34')).selected);
  await tap('tab.2');
  for (const link of links) {
    assert.ok(state(link).disabled);
    await tap(link);
  }
  assert.ok(state(id('tab.2')).selected && !id('reader.face'));
  await tap('tab.0');
  assert.equal(id('turn.scroll'), list);
  assert.equal(list.scrollTop, 92);
  await tap('option.0');
  assert.ok(id('recap.panel').hidden && id('select.Mine'));
  for (const link of links) await tap(link);
  assert.ok(state(id('tab.0')).selected && !id('reader.face'));
});

for (const fontScale of [1, 1.5, 1.6, 3.571]) {
  test('first action has Recap above the offers and preserves the chosen expansion at ' + fontScale, async t => {
    Object.assign(screen, {width: 375, height: 667, fontScale});
    const view = game(plays);
    view.game.generation = 1;
    view.waitingFor!.title = 'Take your first action';
    view.turnWindow!.scope = 'start';
    delete view.turnWindow!.boundary;
    const {id, tap, text, render} = await draw(t, play(view));
    const expanded = () => state(id('recap.toggle')).expanded;
    assert.ok(id('recap.toggle').compareDocumentPosition(id('option.0')) & 4);
    assert.equal(expanded(), fontScale <= 1.5);
    if (fontScale > 1.5) {
      assert.match(text(id('recap.toggle')), /Recap/);
      assert.ok(!id('recap.entry'));
    }
    await tap('recap.toggle');
    await tap('tab.1');
    await tap('tab.0');
    await render(play(structuredClone(view)));
    assert.equal(expanded(), fontScale > 1.5);
    if (fontScale > 1.5) assert.match(text(id('recap.panel')), /Hired Raiders/);
    const next = game(plays);
    await render(play(next));
    assert.equal(expanded(), fontScale <= 1.5);
    assert.ok(id('recap.toggle').compareDocumentPosition(id('option.0')) & 4);
  });
}

test('expanded Recap addresses the verified actor as You and keeps card links', async t => {
  const mine = row('Sol played Mine', {kind: 'card', actor: 'red', history: {...first, actor: 'red'},
    parts: [{text: 'Sol played '}, {text: 'Mine', card: 'Mine'}]});
  const {id, text, tap} = await draw(t, play(game([...plays, mine, row('Sol played Fish')])));
  await tap('recap.expand');
  const panel = id('recap.panel');
  assert.match(text(panel), /You played Mine.*Sol played Fish/);
  assert.ok(panel.querySelector('[aria-label="Mine"]'));
});

test('Recap shows only played opening cards, with a disclosure independent of entries and the whole panel', async t => {
  const {id, get, tap, text, render} = await draw(t, play(game(many)));
  const opening = () => id('recap.panel').querySelectorAll('[data-id="card.face"]');
  assert.equal(opening().length, 4);
  assert.ok(!get('[aria-label="CrediCor"]') && !get('[aria-label="UNMI Contractor"]'));
  await tap('recap.expand');
  await tap('recap.cards');
  assert.equal(opening().length, 0);
  assert.match(text(id('recap.panel')), /You · Helion · Supply Drop · Mohole · Great Aquifer/);
  assert.ok(id('recap.entry'));
  await tap('recap.toggle');
  await tap('recap.toggle');
  assert.equal(state(id('recap.cards')).expanded, false);
  await render(play({...game(many), requestId: 'second-action'}));
  assert.equal(opening().length, 0);
  await tap('recap.cards');
  await tap('tab.1');
  await tap('tab.0');
  assert.equal(opening().length, 4);
  await tap(get('[aria-label="Supply Drop"]'));
  assert.ok(id('reader.face') && !id('card.start'));
});

test('watching a completed turn folds cards until a tap, and resets the choice on the next turn', async t => {
  const {id, tap, render} = await draw(t, play(game(plays)));
  const expanded = () => state(id('recap.cards')).expanded;
  const update = (waiting: boolean, boundary: string, table = 'one') => {
    const view = game(plays, waiting);
    view.turnWindow!.boundary = boundary;
    return render(play(view, {table}));
  };
  assert.ok(expanded());
  await update(true, 'next');
  assert.equal(expanded(), false);
  assert.ok(id('recap.entry'));
  await tap('recap.cards');
  await update(true, 'next');
  assert.ok(expanded());
  await update(false, 'next');
  assert.equal(expanded(), false);
  await tap('recap.cards');
  await update(false, 'next');
  assert.ok(expanded());
  await update(true, 'third');
  assert.ok(expanded());
  await update(false, 'third');
  assert.equal(expanded(), false);
  await update(false, 'third', 'two');
  assert.ok(expanded());
  await update(false, 'third');
  assert.ok(expanded());
  await update(false, 'fourth');
  assert.equal(expanded(), false);
  await render(null);
  await update(true, 'fourth');
  await update(false, 'fourth');
  assert.ok(expanded());
});

test('a new phone or a table without a reliable cutoff keeps cards open', async t => {
  const old = game([], true);
  old.turnWindow!.scope = 'history';
  delete old.turnWindow!.boundary;
  const {id, render} = await draw(t, play(old));
  assert.ok(state(id('recap.cards')).expanded);
  const turn = game();
  turn.turnWindow = old.turnWindow;
  await render(play(turn));
  assert.ok(state(id('recap.cards')).expanded);
});

test('on a short large-text screen Recap scales the printed row without shrinking reader targets below 44 points', async t => {
  Object.assign(screen, {width: 375, height: 667, fontScale: 1.35});
  const view = game(plays);
  view.thisPlayer.tableau = cards('Teractor', 'Donation', 'Power Generation');
  const {id, tap} = await draw(t, play(view));
  const row = id('recap.print');
  const transform = native(row).style.transform;
  assert.ok(Array.isArray(transform));
  const scale = transform[0].scale;
  assert.ok(scale < 1 && scale * 100 >= 44);
  await act(() => native(row).onLayout({nativeEvent: {layout: {width: 480, height: 154}}}));
  assert.ok(native(row.parentElement!).style.height <= 110);
  await tap('recap.card.Teractor');
  assert.ok(id('reader.face') && !id('card.start'));
});

test('a refresh gaining a turn boundary for the first time does not prove continuous presence', async t => {
  const legacy = game();
  delete legacy.turnWindow;
  const {id, render} = await draw(t, play(legacy));
  await render(play(game(plays)));
  assert.equal(state(id('recap.cards')).expanded, true);
});

test('Recap and player tables keep distinct computer names without changing saved seats', async t => {
  const view = game([row('Vega · Normal CPU passed', {actor: 'green', kind: 'pass'})]);
  view.players[0].name = 'Vega · Normal CPU';
  view.players[0].computer = 'normal';
  view.players.push({...view.players[0], color: 'blue', name: 'Atlas · Hard CPU', computer: 'hard'});
  view.turnWindow!.actions = {green: 1};
  const {text, tap, id} = await draw(t, play(view));
  assert.match(text(), /Vega passed/);
  assert.doesNotMatch(text(), /CPU/);
  await tap('tab.4');
  assert.equal(text(id('comparison.green.name')), 'Vega');
  assert.equal(text(id('comparison.blue.name')), 'Atlas');
  assert.equal(view.players[0].name, 'Vega · Normal CPU');
});
