import assert from 'node:assert/strict';
import {test} from 'node:test';
import {act, createElement as h} from 'react';
import {draw, native, recapLayout, screen} from './draw.ts';
import {newestFirst} from '../src/activityGroups.ts';
import {playerColors} from '../src/design.ts';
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
  ...Array.from({length: 52}, (_, i) => row('Event ' + i + '.', {generation: 3, actor: 'green', kind: 'action'})),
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
  recapLayout.room = 0;
  const {id, main} = await draw(t, play(game(many)));
  const capture = Reflect.get(native(main.firstElementChild!), 'onStartShouldSetResponderCapture');
  const touch = (timestamp: number) => ({nativeEvent: {pageX: 170, pageY: 300, timestamp}});
  let clock = 0;
  for (const name of ['recap.toggle', 'recap.toggle']) {
    clock += 600;
    await act(() => Reflect.get(native(id(name)), 'onPress')(touch(clock)));
    assert.equal(capture(touch(clock + 100)), true);
    assert.equal(capture(touch(clock + 420)), false);
  }
});

test('long links in Recap keep their inset, reader dismissal and pending project independent', async t => {
  Object.assign(screen, {width: 375, height: 667, fontScale: 1.6});
  const card = 'Beam From A Thorium Asteroid';
  const view = game([row(card, {actor: 'green', parts: [{text: card, card}]})]);

  // A choice that opens by itself folds Recap. One picked from the menu hides it.
  view.waitingFor = {type: 'card', title: 'Choose a project', buttonLabel: 'Choose', min: 1, max: 1, cards: cards('Mine')};
  const {get, tap, id} = await draw(t, play(view));
  assert.equal(state(id('recap.toggle')).expanded, false);
  await tap('recap.toggle');
  const project = id('select.Mine');
  assert.ok(project);
  assert.ok(!id('recap.panel').hidden);
  const link = get('[aria-label="' + card + '"]');
  assert.ok(native(link).style.paddingVertical >= 6);
  assert.ok(native(link).style.paddingHorizontal >= 12);
  await tap(link);
  assert.ok(id('reader.face'));
  await tap(get('[aria-label="Close details"]'));
  await tap('recap.toggle');
  assert.equal(id('select.Mine'), project);
  assert.ok(id('details.Mine'));
});

for (const waiting of [false, true]) {
  test((waiting ? 'Waiting' : 'Turn') + ' shows the complete short sequence without my board', async t => {
    Object.assign(screen, {width: 375, height: 667, fontScale: waiting ? 2 : 1});
    recapLayout.room = 0;
    const view = game(plays, waiting);
    const {id, text, tap, get, render} = await draw(t, play(view));
    if (!waiting) await tap('recap.toggle');
    const panel = id('recap.panel');
    assert.ok(panel);
    const contents = text(panel).replace(/\s+/g, ' ');
    assert.doesNotMatch(contents, /HELION|SUPPLY DROP|MOHOLE|Great Aquifer|on board|UNMI Contractor|CrediCor|Legacy preview|Show all/i);
    assert.match(contents, /Luna.*Built City\+4.*Played Hired Raiders.*Stole from you\+2/i);
    const link = panel.querySelector<HTMLElement>('[aria-label="Hired Raiders, 1 megacredit"]')!;
    assert.ok(native(link).style.minHeight >= 44);
    await tap(link);
    assert.ok(id('reader.face') && !id('card.start'));
    await render(play(structuredClone(view)));
    assert.ok(get('aside'));
    await tap(get('[aria-label="Close details"]'));
    await tap('recap.toggle');
    assert.match(text(panel), /2 actions.*Show/);
    assert.doesNotMatch(text(panel), /Hired Raiders/);
    await tap('recap.toggle');
    await tap('tab.3');
    assert.ok(state(id('tab.3')).selected);
    await tap('tab.0');
    assert.equal(id('recap.panel'), panel);
  });
}

test('waiting refreshes, then a new prompt retains disclosure and freezes its snapshot through payment', async t => {
  const {text, get, id, tap, render} = await draw(t, play(game([], true)));
  assert.ok(!id('recap.panel') && !id('recap.toggle'));
  const view = game(many, true);
  await render(play(view));
  assert.match(text(), /Event 51.*Built City.*Hired Raiders/);
  assert.doesNotMatch(text(id('recap.panel')), /Private draw|passed/);
  const lines = id('recap.panel').querySelectorAll<HTMLElement>('[data-id="recap.entry"]');
  assert.equal(lines.length, 55);
  assert.deepEqual(Array.from(lines).slice(0, 52).map(node => text(node)), many.slice(-52).reverse().map((e, i) => i ? e.text : 'Luna' + e.text));
  const firstLine = native(id('recap.entry'));
  await render(play(structuredClone(view)));
  assert.ok(native(id('recap.entry')) === firstLine);
  await render(play(game([...many, row('Fresh choice', {generation: 3, actor: 'green'})])));
  assert.match(text(), /Fresh choice.*Event 51/);
  const list = id('turn.scroll');
  const next = game([...many, row('Later', {generation: 3, actor: 'green'})]);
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
  assert.ok(id('recap.entry'));
});

test('only current, public placements open Mars, even during a frozen decision', async t => {
  const entry = row('Luna placed city tile at 34', {actor: 'green', history: {...first, tile}});
  const view = game([entry, {...entry, private: true, text: 'Private note'}, row('Luna passed', {kind: 'pass', actor: 'green'})]);
  const {id, get, tap, text, render, main} = await draw(t, play(view));
  const link = '[aria-label="Show city on Mars"]';
  assert.equal(main.querySelectorAll(link).length, 1);
  assert.equal(text(id('recap.entry')), 'LunaPlacedE8');
  assert.ok(get(link).querySelector('[data-art="city"]'));
  assert.doesNotMatch(text(id('recap.panel')), /Private note|passed/);
  await tap(get(link));
  assert.ok(state(id('tab.1')).selected);
  assert.ok(get('[aria-label="Clear highlight"]'));
  await tap('tab.0');
  const replaced = structuredClone(view);
  replaced.game.spaces[0].placement = {event: 'other'};
  await render(play(replaced));
  assert.ok(!get(link));
  assert.match(text(), /LunaPlaced city tile at E8/);
});

for (const change of ['account', 'table', 'seat', 'boundary', 'rollback']) {
  test(change + ' change closes readers and resets expansion', async t => {
    recapLayout.room = 0;
    const {render, tap, get, id, text} = await draw(t, play(game(many)));
    await tap('recap.toggle');
    await tap(get('[data-id="recap.panel"] [aria-label="Hired Raiders, 1 megacredit"]'));
    assert.ok(get('aside'));
    const next = game(many.filter(e => !e.private));
    if (change === 'seat') {
      next.thisPlayer = next.players[0];
      next.color = next.thisPlayer.color;
    }
    if (change === 'boundary') next.turnWindow!.boundary = 'fresh';
    if (change === 'rollback') next.game.generation = 1;
    await render(play(next, {account: change === 'account' ? 'new' : 'sol', table: change === 'table' ? 'two' : 'one'}));
    assert.ok(!get('aside'));
    if (change === 'seat') assert.ok(!id('recap.toggle'));
    else assert.equal(state(id('recap.toggle')).expanded, false);
    assert.ok(!id('recap.entry'));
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
  assert.match(text(), /Event 51.*Event 50.*Event 49.*Event 48.*Event 1\./);
  assert.equal(text(id('recap.toggle').parentElement!).match(/Luna/g)?.length, 1);
  assert.doesNotMatch(text(), /Helion|60 entries/i);
  assert.ok(id('select.Birds'));
  await render(play(game(many)));
  assert.match(text(), /Event 51.*Hired Raiders/);
});

test('labels uncertain windows and recent previews, excludes ambiguous entries and skips setup and Results', async t => {
  const view = game([row('Luna played something'), row('You chose a card', {private: true})], true);
  view.turnWindow!.scope = 'start';
  delete view.turnWindow!.boundary;
  const {text, render, id} = await draw(t, play(view));
  assert.ok(!id('recap.panel') && !id('recap.toggle'));
  assert.doesNotMatch(text(), /Luna played something|You chose a card/);
  assert.doesNotMatch(text(), /Luna · .*action/);
  await render(play({...view, turnWindow: {...view.turnWindow!, scope: 'history', incomplete: true}}));
  assert.match(text(), /Some earlier actions are missing from History/);
  assert.doesNotMatch(text(), /Visible history/);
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

test('own stock, production, private and ambiguous rows stay out even when reopened', async t => {
  const rows = [
    row('Sol lost 3 energy production', {actor: 'red', kind: 'change', change: {unit: 'energy', amount: -3, production: true}}),
    row('Sol gained 2 energy', {actor: 'red', kind: 'change', change: {unit: 'energy', amount: 2}}),
    row('Sol gained 99 energy'),
    row('Luna played something'),
    row('Secret', {private: true}),
  ];
  const view = game(rows, true);
  const {id, text, tap, render} = await draw(t, play(view));
  assert.ok(!id('recap.panel'));
  rows.push(row('Public action', {actor: 'green'}));
  await render(play(game(rows, true)));
  const check = () => assert.doesNotMatch(text(id('recap.panel')), /energy|Secret|Luna played|99/);
  check();
  await tap('recap.toggle');
  await render(play(game([...rows, row('Generation 3', {generation: 3})], true)));
  await tap('recap.toggle');
  check();
  assert.equal(text(id('recap.entry')), 'LunaPublic action');
});

test('Recap addresses the viewer beside their marker when a player steals from them', async t => {
  const theft = row('Luna stole 2 steel from Sol', {actor: 'green', kind: 'change', history: second, change: {unit: 'steel', amount: 2, from: 'red'},
    parts: [{text: 'Luna stole 2 '}, {text: 'steel', icon: 'steel'}, {text: ' from '}, {text: 'Sol', player: 'red'}]});
  const {id, text} = await draw(t, play(game([theft])));
  assert.match(text(id('recap.entry')), /^LunaStole from\s+you\+2$/);
});

test('the first other player of a Recap line stands as far from the amounts as the next one', async t => {
  const stock = (player: string, amount: number) => ({kind: 'stock' as const, player, unit: 'plants' as const, amount});
  const view = game([row('Luna used City standard project', {actor: 'green', kind: 'standard', history: {...second, role: 'action',
    effects: [stock('green', 2), stock('red', -1)]}})]);
  const {id} = await draw(t, play(view));
  const line = (node: Element): Element => native(node)?.style?.columnGap === 10 ? node : line(node.parentElement!);
  const others = native(line(id('recap.entry').querySelector('[aria-label="You -1 plants"]')!)).style;
  assert.equal(others.marginLeft + 6, others.columnGap);
});

test('a line under a rival called You does not say their name again', async t => {
  const view = game([row('You added 1 Microbe to Tardigrades from Viral Enhancers', {actor: 'green', parts: [{text: 'You added 1 Microbe to '},
    {text: 'Tardigrades', card: 'Tardigrades'}, {text: ' from '}, {text: 'Viral Enhancers', card: 'Viral Enhancers'}]})]);
  view.players.find(p => p.color === 'green')!.name = 'You';
  const {id, text} = await draw(t, play(view));
  assert.match(text(id('recap.entry')), /^Player “You”Added 1 Microbe to/);
});

test('the short Recap of a draft names a rival called You like the full one', async t => {
  const view = game([], true);
  view.game.phase = 'drafting';
  view.waitingFor = {type: 'card', title: 'Choose', buttonLabel: 'Draft', cards: cards('Birds', 'Fish'), min: 1, max: 1} as never;
  view.turnWindow = undefined;
  view.recap!.entries = [row('You gained 2 plants', {actor: 'green', history: {actor: 'green'}})];
  view.players.find(p => p.color === 'green')!.name = 'You';
  const {id, tap, text} = await draw(t, play(view));
  await tap('recap.toggle');
  assert.match(text(id('recap.toggle').parentElement!.parentElement!), /Player “You”Received plants/);
});

test('a placement that only its line assigns to a player shows their color', async t => {
  const view = game([row('Luna played Noctis City', {actor: 'green', history: {tile}})]);
  const {id} = await draw(t, play(view));
  const dots = Array.from(id('recap.entry').querySelectorAll<HTMLElement>('*'), node => native(node)?.style?.backgroundColor).filter(Boolean);
  assert.deepEqual(new Set(dots), new Set([playerColors.green]));
});

test('Recap shortens a resource added to a card', async t => {
  const added = row('Luna added 2 Animal to Fish', {actor: 'green', history: second,
    parts: [{text: 'Luna added 2 '}, {text: 'Animal', icon: 'res-animal'}, {text: ' to '}, {text: 'Fish', card: 'Fish'}]});
  const {id, text} = await draw(t, play(game([added])));
  assert.equal(text(id('recap.entry')).replace(/\s+/g, ' '), 'LunaAdded to Fish+2');
  assert.ok(id('recap.entry').querySelector('[aria-label="+2 animal"]'));
});

test('leaving an open summary card closes the reader, and returning to the game fetches a fresh decision snapshot', async t => {
  const {get, tap, render, text, id} = await draw(t, play(game(many)));
  await tap(get('[aria-label="Hired Raiders, 1 megacredit"]'));
  assert.ok(get('aside'));
  await render(play(game(many), {covered: true}));
  assert.ok(!get('aside'));
  await render(null);
  await render(play(game([row('Just returned', {actor: 'green'})])));
  assert.match(text(), /Just returned/);
  assert.ok(!id('recap.expand'));
  await render(play(game([], false), {table: 'empty'}));
  assert.ok(!id('recap.panel') && !id('recap.toggle'));
});

test('summary links require matching visible parts and never infer an actor from a player name in plain text', async t => {
  const rows = [
    row('Luna gained 2 steel', {actor: 'green', kind: 'change', change: {amount: 2, unit: 'steel'},
      parts: [{card: 'Birds', text: 'Birds'}]}),
    row('Luna played Research'),
    row('Hidden', {private: true}),
    row('Luna passed', {actor: 'green', kind: 'pass'}),
    row('New choice'),
  ];
  recapLayout.room = 0;
  const {text, tap, get} = await draw(t, play(game(rows)));
  assert.doesNotMatch(text(), /Birds|Hidden|Research|Luna ·/);
  await tap('recap.toggle');
  assert.match(text(), /Luna gained 2 steel/);
  assert.doesNotMatch(text(), /Hidden|Luna played Research|Luna passed|New choice/);
  assert.ok(!get('[aria-label="Birds"]'));
});

test('Recap announces the action count, addresses the viewer and folds to one line', async t => {
  recapLayout.room = 0;
  const {id, text, tap} = await draw(t, play(game(plays)));
  await tap('recap.toggle');
  const toggle = id('recap.toggle');
  assert.equal(toggle.getAttribute('aria-label'), 'Hide Recap, 2 actions');
  assert.match(text(id('recap.panel')), /Stole from\s+you\+2/);
  assert.ok(id('recap.panel').querySelector('[aria-label="+2 steel"]'));
  assert.match(text(id('recap.panel')), /Played Hired Raiders/);
  await tap(toggle);
  assert.match(text(id('recap.panel')), /^Recap · 2 actionsShow$/);
  await tap(toggle);
  assert.match(text(id('recap.panel')), /Hired Raiders/);
});

test('Recap drops the link of a tile that its placement no longer names, on the same board', async t => {
  const played = row('Luna played Noctis City', {actor: 'green', kind: 'card',
    history: {...first, role: 'action', effects: [{kind: 'tile', player: 'green', tileType: 2, space: '34'}]},
    parts: [{text: 'Luna played '}, {text: 'Noctis City', card: 'Noctis City'}]});
  const placed = (event: string) => row('Luna placed city tile at 34', {actor: 'green', kind: 'change', history: {...first, tile: {...tile, event}}});
  const view = game([played, placed('city')], true);
  const {get, render} = await draw(t, play(view));
  assert.ok(get('[aria-label="Show city on Mars"]'));
  const {entries} = game([played, placed('later')]).turnWindow!;
  await render(play({...view, turnWindow: {...view.turnWindow!, entries}}));
  assert.ok(!get('[aria-label="Show city on Mars"]'));
});

test('Recap leaves out the names of drawn cards only when the line of the play counts them', async t => {
  const draw1 = {kind: 'draw' as const, player: 'green', amount: 1};
  const names = (...list: string[]) => row('Luna drew ' + list.join(', '), {actor: 'green', history: first,
    parts: [{text: 'Luna drew '}, ...list.flatMap((card, i) => [...i ? [{text: ', '}] : [], {text: card, card}])]});
  const root = (effects?: typeof draw1[]) => ({...plays[0], history: {...first, role: 'action' as const, effects}});
  for (const {rows, shown} of [
    {rows: [root([draw1]), names('Hackers')], shown: false},
    {rows: [root([{...draw1, amount: 2}]), names('Hackers'), names('Pets')], shown: false},
    {rows: [root([draw1]), names('Hackers', 'Pets')], shown: true},
    {rows: [root([{...draw1, player: 'red'}]), names('Hackers')], shown: true},
    {rows: [root([]), names('Hackers')], shown: true},
    {rows: [root(), names('Hackers')], shown: true},
    {rows: [root(), names('Hackers'), row('Luna bought 1 card(s)', {actor: 'green', history: first})], shown: true},
  ]) {
    const {id, text, close} = await draw(t, play(game(rows)));
    assert.match(text(id('recap.panel')), /Hired Raiders/);
    assert.equal(/Hackers/.test(text(id('recap.panel'))), shown, JSON.stringify(rows));
    for (const link of id('recap.panel').querySelectorAll('[aria-label="Hackers"], [aria-label="Pets"]')) {
      assert.ok(native(link).style.minHeight >= 44);
    }
    await close();
  }
});

test('Recap keeps its lines during a choice until an update of the service tells them differently', async t => {
  const at = (version: string | undefined, entries: TurnEntry[]) => play({...game(entries), version});
  const {id, text, render} = await draw(t, at(undefined, plays));
  const fewer = plays.slice(0, 1);
  await render(at(undefined, fewer));
  assert.match(text(id('recap.panel')), /Built City/);
  await render(at('aaaaaaaa1', fewer));
  assert.doesNotMatch(text(id('recap.panel')), /Built City/);
  await render(at('aaaaaaaa2', plays));
  assert.doesNotMatch(text(id('recap.panel')), /Built City/);
  await render(at('bbbbbbbb2', plays));
  assert.match(text(id('recap.panel')), /Built City/);
});

test('a short linked gain keeps its visible amount, sign and source together', async t => {
  const gain = {...plays[3], parts: [{text: 'Luna gained 4 '}, {text: 'M€', icon: 'megacredits'},
    {text: ' because of '}, {text: 'Terraforming Deal', card: 'Terraforming Deal'}]};
  const {id, text} = await draw(t, play(game([plays[0], gain])));
  assert.match(text(id('recap.panel')).replace(/\s+/g, ' '), /From Terraforming Deal\+4/);
});

test('an Asteroid standard project stays distinct from the Asteroid card', async t => {
  const project = row('Luna used Asteroid:SP standard project', {actor: 'green', kind: 'standard', history: second,
    parts: [{text: 'Luna used '}, {text: 'Asteroid:SP', card: 'Asteroid:SP'}, {text: ' standard project'}]});
  const {id, text} = await draw(t, play(game([plays[0], project])));
  assert.match(text(id('recap.panel')), /Built Asteroid/);
  assert.ok(id('recap.panel').querySelector('[aria-label="Asteroid, Standard project"]'));
});

test('History is named and the summary adds generation context only beyond this generation', async t => {
  const same = game([...plays, row('Afterwards')]);
  const {id, text, render} = await draw(t, play(same));
  assert.equal(text(id('tab.3')).slice(-7), 'History');
  assert.doesNotMatch(text(id('recap.panel')), /Generation 2/);
  await render(play(game(many, true)));
  assert.match(text(id('recap.panel')), /Generation 2 to Generation 3/);
});

test('a card action starts a new group after the preceding result', async t => {
  const action = row('Luna used Fish', {actor: 'green', kind: 'action', history: second});
  const {id} = await draw(t, play(game([plays[0], plays[1], action])));
  const lines = id('recap.panel').querySelectorAll<HTMLElement>('[data-id="recap.entry"]');
  assert.ok(native(lines[1]).style.marginTop > 0);
  assert.equal(native(lines[2]).style.marginTop, native(lines[1]).style.marginTop);
});

test('History has its visible name and a prior generation stays identifiable', async t => {
  const past = game([...plays, row('Afterwards')]);
  past.game.generation = 3;
  const {id, text} = await draw(t, play(past));
  assert.match(text(id('recap.panel')), /Generation 2/);
  assert.match(text(id('tab.3')), /History/);
});

test('a missing generation does not mask the next Recap rollback', async t => {
  const view = game(many);
  view.game.generation = 3;
  recapLayout.room = 0;
  const {id, tap, render} = await draw(t, play(view));
  await tap('recap.toggle');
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
  recapLayout.room = 0;
  const {id, tap, render} = await draw(t, update(NaN));
  await tap('recap.toggle');
  await render(update(NaN));
  await render(update(3));
  await render(update(NaN));
  await render(update(NaN));
  assert.ok(id('recap.entry'));
  await render(update(NaN, 'two'));
  assert.ok(!id('recap.entry'));
  await tap('recap.toggle');
  await render(update(2, 'two'));
  assert.ok(!id('recap.entry'));
});

test('a scoped Recap summary shows its total once and still announces it on the toggle', async t => {
  const view = game(many.slice(-20));
  view.turnWindow!.scope = 'start';
  recapLayout.room = 0;
  const {id, text, tap} = await draw(t, play(view));
  await tap('recap.toggle');
  const heading = () => text(id('recap.toggle'));
  assert.equal(heading(), 'RecapHide');
  assert.equal(id('recap.toggle').getAttribute('aria-label'), 'Hide Recap, 20 actions');
  assert.equal(id('recap.panel').querySelectorAll('[data-id="recap.entry"]').length, 20);
  await tap('recap.toggle');
  assert.equal(heading(), 'Recap · 20 actionsShow');
  await tap('recap.toggle');
  assert.equal(heading(), 'RecapHide');
});

test('a long visible history keeps its warning and action counts', async t => {
  const view = game(many, true);
  const history = {...view.turnWindow!, scope: 'history' as const, incomplete: true};
  const {id, text, render} = await draw(t, play({...view, turnWindow: history}));
  assert.match(text(id('recap.panel')), /Some earlier actions are missing from History.*Luna/);
  await render(play({...view, turnWindow: {...history, actions: {}}}));
  assert.match(id('recap.toggle').getAttribute('aria-label')!, /52 actions/);
  assert.match(text(id('recap.panel')), /Some earlier actions are missing from History.*Event 51/);
});

test('Recap links keep focus, costs and the scroll anchor and stop responding when hidden', async t => {
  const {AccessibilityInfo} = await import('react-native');
  const focus = t.mock.method(AccessibilityInfo, 'sendAccessibilityEvent');
  t.mock.timers.enable({apis: ['setTimeout']});
  const placement = row('Luna placed city tile at 34', {actor: 'green', history: {...first, tile}});
  const {get, id, tap, main, text} = await draw(t, play(game([plays[0], {...placement, history: {...second, tile}}])));
  const list = id('turn.scroll');
  list.scrollTop = 92;
  const links = ['Hired Raiders, 1 megacredit', 'Show city on Mars']
    .map(label => get('[data-id="recap.panel"] [aria-label="' + label + '"]'));
  for (const link of links) {
    assert.equal(link.dataset.role, 'link');
    const style = native(link).style;
    assert.ok(style.minHeight >= 44 && style.minWidth >= 44);
    assert.equal(style.backgroundColor, undefined);
    assert.equal(style.borderWidth, undefined);
    if (link === links[1]) assert.equal(text(link), 'E8');
    else assert.ok(Array.from(link.querySelectorAll('span')).every(text => !Object.is(native(text).style.textDecorationLine, 'underline')));
    await act(() => Reflect.get(native(link), 'onFocus')({}));
    assert.ok(native(link).style.outlineWidth > 0);
    await act(() => Reflect.get(native(link), 'onBlur')({}));
    assert.equal(native(link).style.outlineWidth, undefined);
  }
  assert.ok(links[0].closest('[data-id="recap.entry"]')!.querySelector('[data-art="megacredits"]'));
  for (const link of links.slice(0, 1)) {
    await tap(link);
    assert.ok(id('reader.face'));
    await tap(get('[aria-label="Close details"]'));
    await act(() => t.mock.timers.tick(600));
    assert.equal(focus.mock.calls.at(-1)?.arguments[0], link);
  }
  const root = native(main.firstElementChild!);
  for (const link of links) {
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
  await tap(links[1]);
  assert.ok(state(id('map.34')).selected);
  await tap('tab.2');
  for (const link of links) {
    assert.ok(link.closest('[aria-hidden="true"]'));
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
    recapLayout.room = 0;
    const {id, tap, text, render} = await draw(t, play(view));
    const expanded = () => state(id('recap.toggle')).expanded;
    assert.ok(id('recap.toggle').compareDocumentPosition(id('option.0')) & 4);
    assert.ok(!expanded() && !id('recap.entry'));
    await tap('recap.toggle');
    await tap('tab.1');
    await tap('tab.0');
    await render(play(structuredClone(view)));
    assert.equal(expanded(), true);
    assert.match(text(id('recap.panel')), /Hired Raiders/);
    const next = game(plays);
    await render(play(next));
    assert.ok(!expanded());
    assert.ok(id('recap.toggle').compareDocumentPosition(id('option.0')) & 4);
  });
}

test('expanded Recap excludes own cards and ambiguous actors', async t => {
  const mine = row('Sol played Mine', {kind: 'card', actor: 'red', history: {...first, actor: 'red'},
    parts: [{text: 'Sol played '}, {text: 'Mine', card: 'Mine'}]});
  recapLayout.room = 0;
  const {id, text, tap} = await draw(t, play(game([...plays, mine, row('Sol played Fish')])));
  await tap('recap.toggle');
  const panel = id('recap.panel');
  assert.doesNotMatch(text(panel), /You played Mine|Sol played Fish/);
  assert.ok(!panel.querySelector('[aria-label="Mine"]'));
  await tap('recap.toggle');
  assert.match(text(panel), /2 actions/);
});

test('a second action and tab changes keep Recap open without revealing the opening cards', async t => {
  recapLayout.room = 0;
  const {id, tap, render, text} = await draw(t, play(game(many)));
  await tap('recap.toggle');
  assert.doesNotMatch(text(id('recap.panel')), /Helion|Supply Drop|CrediCor|UNMI Contractor/i);
  await render(play({...game(many), requestId: 'second-action'}));
  await tap('tab.1');
  await tap('tab.0');
  assert.ok(id('recap.entry') && !id('recap.print'));
  await tap('recap.toggle');
  assert.ok(!id('recap.entry') && !id('recap.print'));
});

test('a new phone or a table without a reliable cutoff shows Recap', async t => {
  const old = game(plays, true);
  old.turnWindow!.scope = 'history';
  delete old.turnWindow!.boundary;
  const {id, render} = await draw(t, play(old));
  assert.ok(state(id('recap.toggle')).expanded);
  const turn = game();
  turn.turnWindow = old.turnWindow;
  recapLayout.room = 0;
  await render(play(turn));
  assert.ok(!state(id('recap.toggle')).expanded);
});

test('on a short large-text screen Hide and Show keep 44 point targets', async t => {
  Object.assign(screen, {width: 375, height: 667, fontScale: 1.35});
  recapLayout.room = 0;
  const {id, tap} = await draw(t, play(game(plays)));
  for (const expanded of [false, true]) {
    assert.ok(native(id('recap.toggle')).style.minHeight >= 44);
    assert.equal(state(id('recap.toggle')).expanded, expanded);
    await tap('recap.toggle');
  }
});

test('a refresh gaining a turn boundary for the first time does not prove continuous presence', async t => {
  const legacy = game();
  delete legacy.turnWindow;
  const {id, render} = await draw(t, play(legacy));
  recapLayout.room = 0;
  await render(play(game(plays)));
  assert.ok(!state(id('recap.toggle')).expanded);
});

test('Recap and player tables keep distinct computer names without changing saved seats', async t => {
  const view = game([row('Vega · Normal CPU used Fish', {actor: 'green', kind: 'action'})]);
  view.players[0].name = 'Vega · Normal CPU';
  view.players[0].computer = 'normal';
  view.players.push({...view.players[0], color: 'blue', name: 'Atlas · Hard CPU', computer: 'hard'});
  view.turnWindow!.actions = {green: 1};
  const {text, tap, id} = await draw(t, play(view));
  assert.match(text(), /VegaUsed Fish/);
  assert.doesNotMatch(text(), /CPU/);
  await tap('tab.4');
  assert.equal(text(id('comparison.green.name')), 'Vega');
  assert.equal(text(id('comparison.blue.name')), 'Atlas');
  assert.equal(view.players[0].name, 'Vega · Normal CPU');
});

test('compact Recap shows every opponent action, with separate payments, changes and live targets', async t => {
  const name = 'Beam From A Thorium Asteroid';
  const action = row('Luna played ' + name, {kind: 'card', actor: 'green',
    parts: [{text: 'Luna played '}, {text: name, card: name}],
    history: {...first, role: 'action', effects: [
      {kind: 'payment', player: 'green', unit: 'megacredits', amount: -20},
      {kind: 'payment', player: 'green', unit: 'titanium', amount: -4},
      {kind: 'production', player: 'green', unit: 'energy', amount: 3},
      {kind: 'stock', player: 'red', unit: 'plants', amount: -2},
    ]}});
  const view = game([row('Sol played Mine', {actor: 'red', kind: 'card'}), row('Secret', {private: true, actor: 'green'}),
    ...Array.from({length: 25}, (_, i) => ({...action, history: {...action.history, action: String(i)}})),
    row('Luna passed', {kind: 'pass', actor: 'green'})]);
  recapLayout.room = 0;
  const {id, get, tap, text} = await draw(t, play(view));
  await tap('recap.toggle');
  const panel = id('recap.panel');
  assert.equal(panel.querySelectorAll('[data-id="recap.entry"]').length, 25);
  assert.doesNotMatch(text(panel), /Secret|passed|Sol played|Helion|Supply Drop|Since your last|\/gen/);
  assert.match(text(panel), /Hide.*Luna.*Beam From A Thorium Asteroid.*-20.*-4.*\+3.*You.*-2/);
  assert.ok(panel.querySelector('[data-art="production box"]'));
  await tap(get('[aria-label="' + name + '"]'));
  assert.ok(id('reader.face'));
  await tap(get('[aria-label="Close details"]'));
  await tap('recap.toggle');
  assert.match(text(panel), /25 actions.*Show/);
  assert.ok(!id('recap.entry'));
});

test('Show follows this seat and turn across tabs and reopening, never another account or new turn', async t => {
  const store = new Map<string, string>();
  const recapPreference = (key: string, value?: string) => {
    if (value !== undefined) store.set(key, value);
    return store.get(key);
  };
  const view = game(plays);
  const node = (account = 'sol') => play(view, {recapPreference, account});
  recapLayout.room = 0;
  const {id, tap, render} = await draw(t, node());
  const expanded = () => state(id('recap.toggle')).expanded;
  await tap('recap.toggle');
  await tap('tab.2');
  await tap('tab.0');
  assert.equal(expanded(), true);
  await render(null);
  await render(node());
  assert.equal(expanded(), true);
  await render(node('other'));
  assert.equal(expanded(), false);
  await render(node());
  assert.equal(expanded(), true);
  view.turnWindow!.boundary = 'next';
  await render(node());
  assert.equal(expanded(), false);
  await tap('recap.toggle');
  await tap('recap.toggle');
  await render(null);
  await render(node());
  assert.equal(expanded(), false);
});

test('Show persists on a first turn and ends with new opponent activity on returning from Waiting', async t => {
  let saved: string | undefined;
  const recapPreference = (_: string, value?: string) => saved = value ?? saved;
  const initial = game(plays);
  initial.turnWindow!.scope = 'start';
  delete initial.turnWindow!.boundary;
  recapLayout.room = 0;
  const {id, tap, render} = await draw(t, play(initial, {recapPreference}));
  await tap('recap.toggle');
  await render(null);
  await render(play(initial, {recapPreference}));
  assert.ok(id('recap.entry'));
  const waiting = game(plays, true);
  await render(play(waiting, {recapPreference}));
  await tap('recap.toggle');
  await tap('recap.toggle');
  const fresh = game([...plays, row('Luna used Fish', {actor: 'green', kind: 'action'})]);
  await render(play(fresh, {recapPreference}));
  assert.ok(!id('recap.entry'));
});

test('Hide expires when a pending opponent play gains public effects, including after reopening', async t => {
  let saved: string | undefined;
  const recapPreference = (_: string, value?: string) => saved = value ?? saved;
  const pending = row('Luna played Asteroid', {actor: 'green', kind: 'card'});
  const waiting = play(game([pending], true), {recapPreference});
  const {id, tap, render, text} = await draw(t, waiting);
  await tap('recap.toggle');
  await render(null);
  await render(waiting);
  assert.ok(!id('recap.entry'));
  const resolved = play(game([{...pending, history: {...first, role: 'action',
    effects: [{kind: 'stock', unit: 'plants', player: 'red', amount: -2}]}}]), {recapPreference});
  await render(resolved);
  assert.match(text(id('recap.entry')), /You.*-2/);
  await render(null);
  await render(resolved);
  assert.match(text(id('recap.entry')), /You.*-2/);
  recapLayout.room = 0;
  await render(null);
  await render(resolved);
  assert.ok(!id('recap.entry'));
  await tap('recap.toggle');
  await render(null);
  await render(resolved);
  assert.ok(id('recap.entry'));
});

test('Recap shows the Research draw once and keeps a named draw', async t => {
  const view = game([
    row('Luna played Research', {actor: 'green', kind: 'card', history: {...first, role: 'action',
      effects: [{kind: 'draw', player: 'green', amount: 2}]}}),
    row('Luna drew 2 card(s)', {actor: 'green', history: {...first, counted: true}}),
    row('Luna drew Mine', {actor: 'green', history: first}),
  ]);
  const {id, text, get} = await draw(t, play(view));
  assert.ok(get('[aria-label="Recap, 1 action"]'));
  assert.match(text(id('recap.panel')), /Research.*\+2.*Drew Mine/);
  assert.doesNotMatch(text(id('recap.panel')), /2 card\(s\)/);
});

test('an older bracketed payment keeps its units beside a single named action without inventing a gain', async t => {
  const old = row('Luna played Domed Crater [ -3 steel -16 M€ -2 heat ]', {actor: 'green', kind: 'card',
    history: {...first, role: 'action', paid: {steel: 3, megacredits: 16, heat: 2}, tile},
    parts: [{text: 'Luna played '}, {text: 'Domed Crater', card: 'Domed Crater'}, {text: ' [ -3 steel -16 M€ -2 heat ]'}]});
  const {id, get, text, tap} = await draw(t, play(game([old])));
  const panel = text(id('recap.panel'));
  assert.match(panel, /LunaPlayed Domed Crater.*-3.*-16.*-2/);
  for (const unit of ['steel', 'megacredits', 'heat']) assert.ok(id('recap.panel').querySelector('[data-art="' + unit + '"]'));
  assert.doesNotMatch(panel, /LunaLuna|\[|\]|\+3/);
  assert.equal(native(get('[aria-label="Show city on Mars"]')).style.justifyContent, 'flex-end');
  await tap(get('[aria-label="Show city on Mars"]'));
  assert.ok(state(id('tab.1')).selected);
});

test('an old play never takes the place or identity of a replacement tile', async t => {
  const card = row('Luna played Domed Crater', {actor: 'green', kind: 'card', history: {...first, role: 'action', tile},
    parts: [{text: 'Luna played '}, {text: 'Domed Crater', card: 'Domed Crater'}]});
  const view = game([card]);
  view.game.spaces[0].placement = {event: 'other'};
  const {id, get, text} = await draw(t, play(view));
  assert.match(text(id('recap.panel')), /Played Domed Crater/);
  assert.doesNotMatch(text(id('recap.panel')), /E8/);
  assert.ok(!get('[aria-label="Show city on Mars"]'));
});

test('an empty or filtered Recap leaves the menu clear unless earlier actions are missing', async t => {
  const {id, render, text} = await draw(t, play(game()));
  assert.ok(!id('recap.panel') && !id('recap.toggle') && id('option.0'));
  const quiet = game([
    row('Sol played Mine', {actor: 'red', kind: 'card'}),
    row('Luna passed', {actor: 'green', kind: 'pass'}),
    row('Luna ended turn', {actor: 'green', kind: 'end'}),
    row('Secret', {private: true, actor: 'green'}),
  ], true);
  await render(play(quiet));
  assert.ok(!id('recap.panel') && !id('recap.toggle'));
  await render(play({...quiet, turnWindow: {...quiet.turnWindow!, incomplete: true}}));
  assert.match(text(id('recap.panel')), /Some earlier actions are missing from History/);
  assert.doesNotMatch(text(), /Secret|Luna passed|Sol played Mine/);
});

test('the older preview also disappears when only passes remain', async t => {
  const old = game();
  delete old.turnWindow;
  old.recap!.entries = [row('Luna passed')];
  const {id} = await draw(t, play(old));
  assert.ok(!id('recap.toggle') && !id('recap.all') && id('option.0'));
});

test('the older preview counts distinct actions and uses entries for ungrouped lines', async t => {
  const view = game();
  delete view.turnWindow;
  view.recap!.entries = [plays[2], plays[3]];
  const {id, render} = await draw(t, play(view));
  assert.equal(id('recap.toggle').getAttribute('aria-label'), 'Hide Recap, 1 action');
  await render(null);
  view.recap!.entries = [plays[1], plays[2]];
  await render(play(view));
  assert.equal(id('recap.toggle').getAttribute('aria-label'), 'Hide Recap, 2 entries');
});

test('older solar follow-ups add no actions and count as entries on their own', async t => {
  const followUps = [
    row('Luna placed ocean tile at 34', {actor: 'green', history: {actor: 'green', tile}}),
    row('Luna acted as World Government and placed an ocean', {actor: 'green'}),
  ];
  const activation = row('Luna used World Government Advisor action', {actor: 'green', kind: 'action',
    history: {...first, role: 'action'}});
  const {id, render} = await draw(t, play(game([activation, ...followUps], true)));
  assert.equal(id('recap.toggle').getAttribute('aria-label'), 'Hide Recap, 1 action');
  await render(play(game(followUps, true)));
  assert.equal(id('recap.toggle').getAttribute('aria-label'), 'Hide Recap, 2 entries');
});

test('World Government Advisor counts once and links its ocean once', async t => {
  const view = game([
    row('Luna used World Government Advisor action', {actor: 'green', kind: 'action', history: {...first, role: 'action',
      effects: [{kind: 'global', unit: 'oceans', amount: 1}, {kind: 'tile', player: 'green', tileType: 1, space: tile.id}]}}),
    row('Luna placed ocean tile at 34', {actor: 'green', history: {...first, tile}}),
    row('Luna acted as World Government and placed an ocean', {actor: 'green', history: first}),
  ]);
  view.game.spaces[0].tileType = 1;
  const {id, text, tap, get} = await draw(t, play(view));
  assert.ok(get('[aria-label="Recap, 1 action"]'));
  assert.equal(text(id('recap.panel')).split('E8').length, 2);
  assert.equal(id('recap.panel').querySelectorAll('[aria-label="Show ocean E8 on Mars"]').length, 1);
  await tap(get('[aria-label="Show ocean E8 on Mars"]'));
  assert.ok(state(id('tab.1')).selected);
  assert.ok(get('[aria-label="Clear highlight"]'));
});

test('one conversion shows the verified greenery once and retains the map link', async t => {
  const view = game([
    row('Luna used Convert Plants standard action', {actor: 'green', kind: 'action', history: {...first,
      effects: [{kind: 'tile', player: 'green', tileType: 0, space: tile.id}]}}),
    row('Luna placed greenery at E8', {actor: 'green', history: {...first, tile}}),
  ]);
  view.game.spaces[0].tileType = 0;
  const {id, text, tap, get} = await draw(t, play(view));
  assert.equal(id('recap.panel').querySelectorAll('[data-id="recap.entry"]').length, 1);
  assert.equal(text(id('recap.panel')).split('E8').length, 2);
  await tap(get('[aria-label="Show greenery on Mars"]'));
  assert.ok(state(id('tab.1')).selected);
});

for (const split of [false, true]) test('two oceans have different spoken coordinates with private boundary ' + split, async t => {
  const view = game([
    row('Luna played Ice Asteroid', {actor: 'green', kind: 'card', history: {...first, role: 'action', effects: [
      {kind: 'tile', player: 'green', tileType: 1, space: '34'}, {kind: 'tile', player: 'green', tileType: 1, space: '35'},
    ]}}),
    ...['34', '35'].map(id => row('Luna placed ocean', {actor: 'green',
      history: {...first, turn: split && id === '35' ? 'split' : first.turn, tile: {event: id, id}, role: split ? undefined : 'result'}})),
  ]);
  for (const [i, space] of view.game.spaces.slice(0, 2).entries()) {
    Object.assign(space, {tileType: 1, a9: i ? 'E9' : 'E8', placement: {event: space.id}});
  }
  const {get, id, tap} = await draw(t, play(view));
  assert.equal(id('recap.panel').querySelectorAll('[data-id="recap.entry"]').length, 1);
  assert.equal(id('recap.panel').querySelectorAll('[aria-label^="Show ocean "]').length, 2);
  for (const [i, place] of ['E8', 'E9'].entries()) {
    const link = get('[aria-label="Show ocean ' + place + ' on Mars"]');
    assert.ok(link);
    await tap(link);
    assert.ok(state(id('map.' + view.game.spaces[i].id)).selected);
    await tap('tab.0');
  }
});

function savedPlay(cost = 9, name = 'Import of Advanced GHG') {
  const paid = row('Luna played ' + name + ' [ -' + cost + ' M€ ]', {actor: 'green', kind: 'card',
    history: {...first, role: 'action', cost},
    parts: [{text: 'Luna played '}, {text: name, card: name}, {text: ' [ -' + cost + ' M€ ]'}]});
  const production = row('Luna gained 2 heat production', {actor: 'green', kind: 'change', history: first,
    change: {amount: 2, unit: 'heat', production: true}});
  return {name, paid, production};
}

test('a saved cash play keeps its public production on the same line but leaves other sources alone', async t => {
  const {name, paid, production} = savedPlay();
  const other = {...production, history: second, text: 'Luna gained 3 heat production', change: {unit: 'heat' as const, production: true, amount: 3}};
  const {id, text, tap, get} = await draw(t, play(game([paid, production, other])));
  const entries = id('recap.panel').querySelectorAll<HTMLElement>('[data-id="recap.entry"]');
  assert.equal(entries.length, 2);
  assert.match(text(entries[0]), /Production\+3/);
  assert.match(text(entries[1]), /Played Import of Advanced GHG.*-9.*\+2/);
  assert.ok(entries[1].querySelector('[data-art="production box"]'));
  assert.doesNotMatch(text(entries[1]), /\[|\+3/);
  const link = get('[aria-label="' + name + '"]');
  assert.equal(native(link.parentElement!).style.rowGap, 2);
  assert.equal(native(link.parentElement!).style.gap, undefined);
  assert.equal(native(link.parentElement!).style.paddingVertical, -native(link).style.marginVertical);
  assert.ok(native(link).style.minHeight >= 44);
  await tap(link);
  assert.ok(id('reader.face'));
});

test('a saved cash play folds consecutive production losses and gains in order', async t => {
  const {paid} = savedPlay(10, 'Nuclear Power');
  const loss = row('Luna lost 2 M€ production', {actor: 'green', kind: 'change', history: first,
    change: {amount: -2, unit: 'megacredits', production: true}});
  const gain = row('Luna gained 3 energy production', {actor: 'green', kind: 'change', history: first,
    change: {amount: 3, unit: 'energy', production: true}});
  const {id, text} = await draw(t, play(game([paid, loss, gain])));
  assert.match(text(id('recap.entry')), /Played Nuclear Power.*-10.*-2.*\+3/);
  assert.equal(id('recap.panel').querySelectorAll('[data-id="recap.entry"]').length, 1);
});

test('a card drawn by a placement comes before its tile', async t => {
  const {paid} = savedPlay(10, 'Arctic Algae');
  paid.history!.effects = [
    {kind: 'tile', player: 'green', tileType: 0, space: '34'},
    {kind: 'draw', player: 'green', amount: 1},
  ];
  const {id, text} = await draw(t, play(game([paid])));
  assert.match(text(id('recap.entry')), /\+1E8$/);
});

test('a saved cash play folds every gain of the same action', async t => {
  const {name, paid} = savedPlay(9, 'Viral Enhancers');
  const gain = (card: string) => row('Luna gained 1 plants because of ' + card, {actor: 'green', kind: 'change',
    history: first, change: {amount: 1, unit: 'plants'},
    parts: [{text: 'Luna gained 1 plants because of '}, {text: card, card}]});
  const {id, text} = await draw(t, play(game([paid, gain(name), gain('Decomposers')])));
  assert.match(text(id('recap.entry')), /Played Viral Enhancers.*-9.*\+2$/);
  assert.equal(id('recap.panel').querySelectorAll('[data-id="recap.entry"]').length, 1);
});

test('a saved cash play keeps price and production when its colony tile is replaced', async t => {
  const {paid} = savedPlay(25, 'Phobos Space Haven');
  const colony = {id: 'c02', event: 'phobos'};
  paid.history!.tile = colony;
  const gain = row('Luna gained 1 titanium production', {actor: 'green', kind: 'change', history: first,
    change: {amount: 1, unit: 'titanium', production: true}});
  const view = game([paid, gain]);
  view.game.spaces.push({id: colony.id, spaceType: 'colony', bonus: [], color: 'green', tileType: 2, placement: colony});
  const {id, text, render} = await draw(t, play(view));
  const link = '[aria-label="Show city on Mars"]';
  assert.match(text(id('recap.entry')), /Played Phobos Space Haven.*-25.*\+1.*Phobos/);
  const target = id('recap.entry').querySelector<HTMLElement>(link);
  assert.ok(target);
  assert.ok(native(target).style.minHeight >= 44);
  assert.equal(native(target).style.minHeight + 2 * native(target).style.marginVertical, 26);
  const spaces = view.game.spaces.map(s => s.id === colony.id ? {...s, placement: {event: 'other'}} : s);
  await render(play({...view, game: {...view.game, spaces}}));
  assert.match(text(id('recap.entry')), /Played Phobos Space Haven.*-25.*\+1/);
  assert.ok(!id('recap.entry').querySelector(link));
});

test('a saved gain joins its action across a private entry, but not after a change of seat', async t => {
  const {paid, production: change} = savedPlay();
  const view = game([paid, change]);
  const {id, render, text} = await draw(t, play(view));
  const entries = () => id('recap.panel').querySelectorAll('[data-id="recap.entry"]');
  assert.equal(entries().length, 1);
  await render(play({...view, players: [...view.players, view.players[0]]}));
  assert.equal(entries().length, 2);
  assert.match(text(id('recap.panel')), /gained 2 heat production/);
  await render(play(game([paid, row('Private draw', {private: true}), change]), {table: 'two'}));
  assert.equal(entries().length, 1);
  assert.doesNotMatch(text(id('recap.panel')), /Private draw/);
});

test('a saved zero price stays on the card link', async t => {
  const {paid} = savedPlay(0);
  const {get} = await draw(t, play(game([paid])));
  assert.ok(get('[aria-label="Import of Advanced GHG, 0 megacredits"]'));
});

test('loose production, ocean and draw rows stay separate without repeating the player', async t => {
  const view = game([
    row('Luna played Mine', {actor: 'green', kind: 'card', history: {...first, role: 'action', paid: {steel: 2}},
      parts: [{text: 'Luna played '}, {text: 'Mine', card: 'Mine'}]}),
    row('Luna gained 1 steel production', {actor: 'green', kind: 'change', history: second,
      change: {amount: 1, unit: 'steel', production: true}, parts: [{text: 'Luna gained 1 '}, {text: 'steel production', icon: 'steel'}]}),
    row('Luna placed ocean tile at 34', {actor: 'green', history: {...second, tile}}),
    row('Luna drew 2 card(s)', {actor: 'green', history: second}),
    row('Luna placed an ocean', {actor: 'green'}),
  ]);
  view.game.spaces[0].tileType = 1;
  const {id, get, text, tap} = await draw(t, play(view));
  const lines = id('recap.panel').querySelectorAll<HTMLElement>('[data-id="recap.entry"]');
  assert.equal(lines.length, 5);
  assert.equal(text(lines[0]), 'LunaPlaced an ocean');
  assert.equal(text(lines[1]), 'Production+1');
  assert.equal(native(lines[1].lastElementChild!).style.justifyContent, 'flex-end');
  assert.ok(lines[1].querySelector('[data-art="production box"]'));
  assert.equal(text(lines[2]), 'PlacedE8');
  assert.ok(lines[2].querySelector('[data-art="oceans"]'));
  assert.equal(text(lines[3]), 'Drew+2');
  assert.equal(text(lines[4]), 'Played Mine-2');
  const ocean = get('[aria-label="Show ocean E8 on Mars"]');
  assert.ok(native(ocean).style.minHeight >= 44);
  assert.equal(native(ocean).style.minHeight + 2 * native(ocean).style.marginVertical, 26);
  await tap(ocean);
  assert.ok(state(id('tab.1')).selected);
});

test('a mixed payment keeps its own production and an Aquifer keeps only its verified ocean', async t => {
  const mine = row('Luna played Mine', {actor: 'green', kind: 'card', history: {...first, role: 'action', paid: {steel: 2}},
    parts: [{text: 'Luna played '}, {text: 'Mine', card: 'Mine'}]});
  const gain = row('Luna gained 1 steel production', {actor: 'green', kind: 'change', history: first,
    change: {amount: 1, unit: 'steel', production: true}});
  const aquifer = row('Luna used Aquifer standard project', {actor: 'green', kind: 'standard',
    history: {...second, role: 'action', cost: 18},
    parts: [{text: 'Luna used '}, {text: 'Aquifer', card: 'Aquifer'}, {text: ' standard project'}]});
  const ocean = row('Luna placed ocean tile at 34', {actor: 'green', history: {...second, tile, role: 'result'}});
  const view = game([mine, gain, aquifer, ocean]);
  view.game.spaces[0].tileType = 1;
  const {id, text, render, get} = await draw(t, play(view));
  const entries = () => id('recap.panel').querySelectorAll<HTMLElement>('[data-id="recap.entry"]');
  assert.equal(entries().length, 2);
  assert.equal(text(entries()[0]), 'LunaBuilt Aquifer-18E8');
  assert.equal(text(entries()[1]), 'Played Mine-2+1');
  assert.ok(get('[aria-label="Show ocean E8 on Mars"]'));
  const price = get('[aria-label="paid -18 megacredits"]');
  assert.equal(native(price).style.minHeight, 44);
  assert.equal(native(price.parentElement!).style.minHeight, 44);
  assert.equal(native(price.parentElement!).style.marginVertical, -9);
  assert.equal(native(price.parentElement!).style.alignContent, 'center');
  const split = game([mine, {...gain, history: {...first, turn: 'split'}}, aquifer, {...ocean, history: {...second, tile}}]);
  split.game.spaces[0].tileType = 1;
  await render(play(split, {table: 'two'}));
  assert.equal(entries().length, 2);
  assert.equal(text(entries()[0]), 'LunaBuilt Aquifer-18E8');
  assert.equal(text(entries()[1]), 'Played Mine-2+1');
  const nested = {...aquifer, history: {...aquifer.history, action: first.action}};
  await render(play(game([nested, mine, gain]), {table: 'three'}));
  assert.equal(entries().length, 2);
  assert.equal(text(entries()[0]), 'LunaPlayed Mine-2+1');
});

test('Recap reads newest players and actions first and keeps each action before its results', async t => {
  const entry = (actor: string, action: string, title: string, result = false) => row(title, {
    actor, kind: result ? 'change' : 'action', history: {actor, turn: 't', action, role: result ? 'result' : 'action'},
  });
  const view = game([
    entry('green', 'one', 'First'), entry('green', 'one', 'First outcome', true),
    entry('blue', 'two', 'Second'), entry('green', 'three', 'Last'),
    entry('green', 'three', 'Cost', true), entry('green', 'three', 'Gain', true),
  ]);
  view.players.push({...view.players[0], name: 'Mars', color: 'blue'});
  recapLayout.room = 0;
  const {id, tap, text} = await draw(t, play(view));
  await tap('recap.toggle');
  const sequence = () => Array.from(id('recap.panel').querySelectorAll<HTMLElement>('[data-id="recap.entry"]'), text);
  const expected = ['LunaLast', 'Cost', 'Gain', 'First', 'First outcome', 'MarsSecond'];
  assert.deepEqual(sequence(), expected);
  assert.equal(id('recap.toggle').getAttribute('aria-label'), 'Hide Recap, 3 actions');
  await tap('recap.toggle');
  assert.equal(id('recap.toggle').getAttribute('aria-label'), 'Show Recap, 3 actions');
  assert.deepEqual(sequence(), []);
  await tap('recap.toggle');
  assert.deepEqual(sequence(), expected);
});

test('a passive Tharsis Republic gain leaves the rival who played Research Outpost first', async t => {
  const view = game([
    row('Luna played Mine', {actor: 'green', kind: 'card', history: {...first, role: 'action'}}),
    row('Mars played Research Outpost', {actor: 'blue', kind: 'card', history: {...second, actor: 'blue', role: 'action'}}),
    row('Luna gained 1 M€ production', {actor: 'green', kind: 'change', history: {actor: 'green'},
      change: {unit: 'megacredits', amount: 1, production: true}}),
  ]);
  view.players.push({...view.players[0], name: 'Mars', color: 'blue'});
  const {id, text} = await draw(t, play(view));
  const entries = id('recap.panel').querySelectorAll<HTMLElement>('[data-id="recap.entry"]');
  assert.deepEqual(Array.from(entries, text), ['MarsPlayed Research Outpost', 'LunaProduction rose+1', 'Played Mine']);
});

test('an Arctic Algae gain without a kind or history leaves the rival who used Aquifer first', async t => {
  const view = game([
    row('Luna played Mine', {actor: 'green', kind: 'card', history: {...first, role: 'action'}}),
    row('Mars used Aquifer standard project', {actor: 'blue', kind: 'standard', history: {...second, actor: 'blue', role: 'action'}}),
    row('Luna gained 2 plants from Arctic Algae', {actor: 'green'}),
  ]);
  view.players.push({...view.players[0], name: 'Mars', color: 'blue'});
  const {id, text} = await draw(t, play(view));
  const entries = id('recap.panel').querySelectorAll<HTMLElement>('[data-id="recap.entry"]');
  assert.equal(text(entries[0]), 'MarsBuilt Aquifer');
  assert.match(text(entries[1]), /LunaFrom Arctic Algae\+2$/);
  assert.equal(text(entries[2]), 'Played Mine');
});

test('a raw preview row without a kind or actor keeps its place', () => {
  const play = {text: 'Mars played Mine', timestamp: 1, private: false, history: {...second, actor: 'blue', role: 'action' as const}};
  const gain = {text: 'Luna gained 2 plants from Arctic Algae', timestamp: 2, private: false};
  assert.deepEqual(newestFirst([play, gain]), [gain, play]);
});

test('Recap keeps results in log order after their play across a turn split', async t => {
  const view = game([
    row('Luna played Nuclear Power', {actor: 'green', kind: 'card', history: {...first, role: 'action'}}),
    row('Luna lost 2 M€ production', {actor: 'green', kind: 'change', history: {...first, role: 'result'}}),
    row('Luna gained 3 energy production', {actor: 'green', kind: 'change', history: {...first, turn: 'split', role: 'result'}}),
    row('Luna played Mine', {actor: 'green', kind: 'card', history: {...second, role: 'action'}}),
  ]);
  const {id, text} = await draw(t, play(view));
  const entries = id('recap.panel').querySelectorAll<HTMLElement>('[data-id="recap.entry"]');
  assert.deepEqual(Array.from(entries, text), ['LunaPlayed Mine', 'Played Nuclear Power', 'Production-2', 'Production+3']);
});

test('Recap finishes the acting seat’s formula before naming other players once per group', async t => {
  const view = game([row('Luna played Noctis City', {kind: 'card', actor: 'green',
    parts: [{text: 'Luna played '}, {text: 'Noctis City', card: 'Noctis City'}],
    history: {...first, role: 'action', tile, effects: [
      {kind: 'production', player: 'red', unit: 'megacredits', amount: 1},
      {kind: 'payment', player: 'green', unit: 'megacredits', amount: -16},
      {kind: 'stock', player: 'green', unit: 'plants', amount: 2},
      {kind: 'stock', player: 'blue', unit: 'megacredits', amount: 2},
      {kind: 'stock', player: 'red', unit: 'steel', amount: 3},
      {kind: 'tile', player: 'green', tileType: 2, space: '34'},
    ]}})]);
  view.players.push({...view.players[0], name: 'Orion', color: 'blue'});
  const {get, id, text} = await draw(t, play(view));
  assert.match(text(id('recap.entry')), /Noctis City-16\+2E8You\+1\+3Orion\+2/);
  const speech = [...id('recap.entry').querySelectorAll('[aria-label]')].map(el => el.getAttribute('aria-label'));
  assert.deepEqual(speech.filter(s => s?.includes('Mars') || /[+-]\d/.test(s ?? '')), [
    'paid -16 megacredits', '+2 plants', 'Show city on Mars', 'You +1 megacredits production', 'You +3 steel', 'Orion +2 megacredits',
  ]);
  const group = get('[aria-label="You +1 megacredits production"]').parentElement!;
  assert.equal(text(group), 'You+1+3');
  assert.equal(native(group).style.flexWrap, 'wrap');
  assert.equal(text(group.parentElement!), 'You+1+3Orion+2');
  assert.equal(native(group.parentElement!).style.justifyContent, 'flex-end');
});

test('a tile owned by a different player names its owner when spoken', async t => {
  const view = game([row('Luna played Noctis City', {kind: 'card', actor: 'green',
    parts: [{text: 'Luna played '}, {text: 'Noctis City', card: 'Noctis City'}],
    history: {...first, role: 'action', tile, effects: [
      {kind: 'stock', player: 'red', unit: 'plants', amount: 2},
      {kind: 'tile', player: 'red', tileType: 2, space: '34'},
    ]}})]);
  const {get} = await draw(t, play(view));
  assert.ok(get('[aria-label="You, Show city on Mars"]'));
});

test('a Recap title is centered in the same line with or without gains', async t => {
  const {id, get} = await draw(t, play(game([
    row('Luna used Convert Heat standard action', {actor: 'green', ordinal: 1}),
    row('Luna gained 2 heat', {actor: 'green', ordinal: 2}),
  ])));
  const rows = id('recap.panel').querySelectorAll('[data-id="recap.entry"]');
  assert.equal(rows.length, 2);
  for (const entry of rows) {
    const style = native(entry.lastElementChild!).style;
    assert.equal(style.minHeight, 44);
    assert.equal(style.alignContent, 'center');
  }
  const number = get('[aria-label="+2 heat"]').firstElementChild!;
  const name = rows[1].lastElementChild!.firstElementChild!;
  assert.equal(native(number).style.lineHeight, native(name).style.lineHeight);
});

test('a long Recap title, costs with the arrow, and gains wrap independently', async t => {
  const name = 'Domed Crater';
  const view = game([row('Luna played ' + name, {kind: 'card', actor: 'green',
    parts: [{text: 'Luna played '}, {text: name, card: name}],
    history: {...first, role: 'action', effects: [
      {kind: 'payment', player: 'green', unit: 'steel', amount: -2},
      {kind: 'production', player: 'green', unit: 'energy', amount: -1},
      {kind: 'tile', player: 'green', tileType: 2, space: '34'},
    ]}}), row('Luna placed city tile at 34', {actor: 'green', history: {...first, tile}})]);
  const {get} = await draw(t, play(view));
  const nameLink = get('[aria-label="Domed Crater"]');
  const costs = get('[aria-label="paid -2 steel"]').parentElement!;
  const gains = get('[aria-label="-1 energy production"]').parentElement!;
  assert.ok(costs.previousElementSibling === nameLink);
  assert.ok(gains.previousElementSibling === costs);
  assert.ok(costs.querySelector('[data-icon="arrow-forward"]'));
  assert.equal(native(costs).style.columnGap, native(gains).style.columnGap);
  assert.ok(native(costs).style.columnGap > 2 * native(costs.firstElementChild!).style.gap);
  assert.equal(native(costs.parentElement!).style.justifyContent, 'flex-end');
  assert.equal(native(nameLink).style.marginRight, 'auto');
  const target = native(get('[aria-label="Show city on Mars"]')).style;
  assert.ok(target.minHeight >= 44);
  assert.equal(target.minHeight + 2 * target.marginVertical, native(gains).style.minHeight);
});

test('without a payment Recap can start the first gain beside the name', async t => {
  const name = 'Orbital Construction Yard';
  const view = game([row('Luna played ' + name, {kind: 'card', actor: 'green',
    parts: [{text: 'Luna played '}, {text: name, card: name}],
    history: {...first, role: 'action', effects: [
      {kind: 'stock', player: 'green', unit: 'titanium', amount: 4},
      {kind: 'production', player: 'green', unit: 'titanium', amount: 1},
    ]}})]);
  const {get} = await draw(t, play(view));
  const gain = get('[aria-label="+4 titanium"]');
  assert.ok(gain.previousElementSibling === get('[aria-label="Orbital Construction Yard"]'));
  assert.ok(gain.nextElementSibling === get('[aria-label="+1 titanium production"]'));
  assert.equal(native(gain).style.minHeight, 26);
});

test('another player’s trigger cannot put an outcome above its own action', async t => {
  const view = game([
    row('First', {actor: 'green', kind: 'action', history: {...first, role: 'action'}}),
    row('Triggered', {actor: 'blue', kind: 'change'}),
    row('Outcome', {actor: 'green', kind: 'change', history: first}),
  ]);
  view.players.push({...view.players[0], name: 'Mars', color: 'blue'});
  const {id, text} = await draw(t, play(view));
  assert.match(text(id('recap.panel')), /LunaFirstOutcomeMarsTriggered/);
});

test('a wrapped card and city reserve independent tap areas', async t => {
  const name = 'Self-Sufficient Settlement';
  const view = game([row('Luna played ' + name, {actor: 'green', kind: 'card',
    parts: [{text: 'Luna played '}, {text: name, card: name}],
    history: {...first, role: 'action', tile, effects: [{kind: 'tile', player: 'green', tileType: 2, space: '34'}]}})]);
  const {get} = await draw(t, play(view));
  const card = native(get('[aria-label="' + name + '"]')).style;
  const city = get('[aria-label="Show city on Mars"]');
  assert.ok(native(city.parentElement!).style.minHeight >= 44);
  assert.ok(card.minHeight >= 44);

  const title = get('[aria-label="' + name + '"]');
  const measure = (node: Element, x: number, y: number, width: number) => {
    const layout = {x, y, width, height: 44};
    native(node).onLayout({nativeEvent: {layout}});
  };
  await act(() => {
    measure(title, 0, 0, 310);
    measure(city.parentElement!, 293, 28, 50);
  });
  const height = (link: Element) => native(link).style.minHeight;
  assert.ok(height(title) <= 28 + native(city.parentElement!).style.minHeight - height(city));
  assert.equal(height(title) + native(title).style.marginTop, 26);
  assert.equal(height(city) + native(city).style.marginBottom, 26);

  // A phone counts the uneven margins of the title only when it is not centered in its row, which wraps.
  assert.equal(native(title).style.alignSelf, 'flex-end');

  // The row of the tile does not wrap, so there the margins already count.
  assert.equal(native(city).style.alignSelf, undefined);
  await act(() => measure(title, 0, 0, 205));
  assert.equal(height(title), 44);
  assert.equal(height(city), 44);
});

test('a saved play stays open when a refresh revokes its placement result', async t => {
  const {paid} = savedPlay(16, 'Domed Crater');
  const placed = row('Luna placed city tile at 34', {actor: 'green', history: {...first, tile, role: 'result'}});
  const view = game([paid, placed]);
  const {get, id, tap, render} = await draw(t, play(view));
  assert.ok(get('[aria-label="Show city on Mars"]'));
  await tap(get('[aria-label="Domed Crater"]'));
  assert.ok(id('reader.face'));
  const spaces = view.game.spaces.map(space => ({...space, placement: undefined}));
  await render(play({...view, game: {...view.game, spaces}}));
  assert.ok(id('reader.face'));
  await tap(get('[aria-label="Close details"]'));
  assert.ok(!id('recap.panel').querySelector('[aria-label="Show city on Mars"]'));
});

test('a new action keeps the approved two point gap outside its tap area', async t => {
  const {paid} = savedPlay();
  const newer = {...paid, history: {...paid.history, action: 'next'}};
  const {id, get} = await draw(t, play(game([paid, newer])));
  const next = id('recap.panel').querySelectorAll('[data-id="recap.entry"]')[1];
  const layout = native(get('[aria-label="Import of Advanced GHG, 9 megacredits"]').parentElement!).style;
  assert.equal(native(next).style.marginTop, layout.rowGap);
});

test('Recap reserves 28 points per wrapped line with or without a tile and 44 point links', async t => {
  const name = 'Domed Crater';
  const view = game([row('Luna played ' + name, {actor: 'green', kind: 'card',
    parts: [{text: 'Luna played '}, {text: name, card: name}],
    history: {...first, role: 'action', tile, effects: [
      {kind: 'payment', player: 'green', unit: 'steel', amount: -2},
      {kind: 'production', player: 'green', unit: 'energy', amount: -1},
      {kind: 'tile', player: 'green', tileType: 2, space: '34'},
    ]}})]);
  const {get} = await draw(t, play(view));
  const card = get('[aria-label="Domed Crater"]');
  const city = get('[aria-label="Show city on Mars"]');
  const gap = native(card.parentElement!).style.rowGap;
  const costs = get('[aria-label="paid -2 steel"]').parentElement!;
  assert.equal(Reflect.get(native(costs), 'pointerEvents'), 'none');
  for (const item of [card, city, city.parentElement!, get('[aria-label="paid -2 steel"]'), get('[aria-label="-1 energy production"]')]) {
    const style = native(item).style;
    assert.equal(style.minHeight + 2 * (style.marginVertical ?? 0) + gap, 28);
  }
  for (const link of [card, city]) {
    assert.ok(native(link).style.minHeight >= 44);
    assert.ok(native(link).style.minWidth >= 44);
  }
});

test('a missing turn boundary starts after the last play, never a later passive gain', async t => {
  const before = row('Luna used Convert Heat standard action', {actor: 'green'});
  const mine = row('Sol used Convert Plants standard action', {actor: 'red'});
  const buy = row('Luna bought 1 card(s)', {actor: 'green'});
  const passive = row('Sol gained 2 plants because of Arctic Algae', {actor: 'red', kind: 'change'});
  const view = game([before, mine, buy, passive, row('Sol passed', {actor: 'red', kind: 'pass', private: true})]);
  view.turnWindow = {...view.turnWindow!, scope: 'history', boundary: undefined};
  recapLayout.room = 0;
  const {id, text, tap} = await draw(t, play(view));
  await tap('recap.toggle');
  const panel = id('recap.panel');
  assert.doesNotMatch(text(panel), /Visible history|Generation|Convert|heat|Sol|card\(s\)/i);
  assert.match(text(panel), /LunaBought/);
  assert.equal(id('recap.toggle').getAttribute('aria-label'), 'Hide Recap, 1 action');
  await tap('recap.toggle');
  assert.match(text(panel), /1 action.*Show/);
});

test('an action picked from the menu shows neither the menu title nor Recap', async t => {
  const view = game(plays);
  view.waitingFor!.options!.push({type: 'card', title: 'Sell patents', buttonLabel: 'Sell', min: 0, max: 1, cards: cards('Mine')});
  const {id, tap, text} = await draw(t, play(view));
  await tap('option.1');
  assert.doesNotMatch(text(id('turn.scroll')), /Take your next action/);
  assert.equal(native(id('recap.panel')).style.display, 'none');
  await tap('choice.change');
  assert.match(text(id('turn.scroll')), /Take your next action.*Hired Raiders/);
});

test('without any viewer play only the current generation appears, with matching conversion gains', async t => {
  const view = game([row('Luna passed', {actor: 'green', kind: 'pass', generation: 1}),
    row('Luna played Fish', {actor: 'green', generation: 1, kind: 'card'}),
    row('Luna used Convert Plants standard action', {actor: 'green', history: first}),
    row('Luna placed city tile at 34', {actor: 'green', history: {...first, tile}}),
    row('Luna gained 2 M€ from 1 ocean(s)', {actor: 'green', history: first}),
    row('Luna used Regolith Eaters action', {actor: 'green', kind: 'action', history: {...second, role: 'action'},
      parts: [{text: 'Luna used '}, {text: 'Regolith Eaters', card: 'Regolith Eaters'}, {text: ' action'}]}),
    row('Luna added 1 Microbe to Regolith Eaters', {actor: 'green', history: second,
      parts: [{text: 'Luna added 1 Microbe to '}, {text: 'Regolith Eaters', card: 'Regolith Eaters'}]})]);
  view.turnWindow = {...view.turnWindow!, scope: 'history', boundary: undefined};
  const {id, text} = await draw(t, play(view));
  const lines = id('recap.panel').querySelectorAll<HTMLElement>('[data-id="recap.entry"]');
  assert.deepEqual(Array.from(lines, text), ['LunaUsed Regolith Eaters+1', 'Converted plants+2E8']);
  assert.ok(lines[0].querySelector('[data-art="res-microbe"]'));
  assert.ok(lines[1].querySelector('[aria-label="Show city on Mars"]'));
});

test('a final placement and an ocean bonus after counted rows each appear only once', async t => {
  const city = row('Luna placed city tile at 34', {actor: 'green', history: {...first, tile,
    effects: [{kind: 'tile', player: 'green', tileType: 2, space: tile.id}]}});
  const paid = row('Luna played Noctis City', {actor: 'green', kind: 'card',
    parts: [{text: 'Luna played '}, {card: 'Noctis City', text: 'Noctis City'}],
    history: {...second, role: 'action', effects: [{kind: 'stock', player: 'green', unit: 'megacredits', amount: 2}]}});
  const {id} = await draw(t, play(game([city, paid, row('Luna gained 1 steel', {actor: 'green', history: {...second, counted: true}}),
    row('Luna gained 2 M€ from 1 ocean(s)', {actor: 'green', history: second})])));
  for (const label of ['Show city on Mars', '+2 megacredits']) {
    assert.equal(id('recap.panel').querySelectorAll('[aria-label="' + label + '"]').length, 1);
  }
});

test('the three-entry preview also shows purchases and card resources as icons', async t => {
  const view = game();
  delete view.turnWindow;
  view.recap = {sinceMove: true, entries: [
    row('Luna bought 1 card(s)'),
    row('Luna added 1 Animal to Pets', {parts: [{text: 'Luna added 1 Animal to '}, {card: 'Pets', text: 'Pets'}]}),
  ]};
  const {get, text, id} = await draw(t, play(view));
  assert.ok(get('[aria-label="+1 card"]') && get('[aria-label="+1 animal"]'));
  assert.doesNotMatch(text(id('turn.scroll')), /card\(s\)|added 1 Animal/);
});

test('the owner and reason remain visible and spoken on card references', async t => {
  const view = game([
    row("Luna removed 1 Animal from Vega · Hard CPU's Fish", {actor: 'green',
      parts: [{text: "Luna removed 1 Animal from Vega · Hard CPU's "}, {text: 'Fish', card: 'Fish'}]}),
    row('Luna revealed and discarded Mine', {actor: 'green',
      parts: [{text: 'Luna revealed and discarded '}, {text: 'Mine', card: 'Mine'}]}),
  ]);
  view.players.push({...view.players[0], name: 'Vega · Hard CPU', color: 'blue'});
  const {id, get, text} = await draw(t, play(view));
  assert.ok(get('[aria-label="Removed from Vega’s Fish"]') && get('[aria-label="Revealed and discarded Mine"]'));
  assert.match(text(id('recap.panel')), /Vega’s Fish-1/);
  assert.doesNotMatch(text(id('recap.panel')), /Hard CPU/);
});

test('bought cards show the recorded price before the cards, and no price when none was recorded', async t => {
  const rows = [
    row('Luna bought 2 card(s)', {actor: 'green', history: {actor: 'green', paid: {megacredits: 10}}}),
    row('Luna bought 1 card(s)', {actor: 'green', history: {actor: 'green', paid: {megacredits: 1, heat: 2}}}),
    row('Luna bought 3 card(s)', {actor: 'green'}),
  ];
  const results = (line: Element) => Array.from(line.querySelectorAll('[aria-label]'))
    .filter(node => /^paid|^[+]/.test(node.getAttribute('aria-label')!) && node.getAttribute('aria-label')!.includes(node.textContent || '?'))
    .map(node => node.getAttribute('aria-label')!);
  const expected = [['+3 cards'], ['paid -1 megacredits', 'paid -2 heat', '+1 card'], ['paid -10 megacredits', '+2 cards']];
  const {id} = await draw(t, play(game(rows)));
  assert.deepEqual(Array.from(id('recap.panel').querySelectorAll('[data-id="recap.entry"]'), results), expected);
});

test('a choice that opens by itself starts with Recap folded even after Show on the one before', async t => {
  const ask = (requestId: string): PlayerView => ({...game(many), requestId,
    waitingFor: {type: 'card', title: 'Select a card to keep', buttonLabel: 'Keep', cards: cards('Birds', 'Fish'), min: 1, max: 1}});
  const {id, tap, render} = await draw(t, play(ask('one')));
  await tap('recap.toggle');
  assert.equal(state(id('recap.toggle')).expanded, true);
  await render(play({...ask('one'), marker: 'two'}));
  assert.equal(state(id('recap.toggle')).expanded, true);
  await render(play(ask('two')));
  assert.equal(state(id('recap.toggle')).expanded, false);
});
