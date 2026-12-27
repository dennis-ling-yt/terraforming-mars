import assert from 'node:assert/strict';
import {test} from 'node:test';
import {act, createElement as h} from 'react';
import {draw, measure, native, screen} from './draw.ts';
import type {PlayerView, Prompt} from '../src/game.ts';

const {default: PlaySession} = await import('../src/PlaySession.tsx');
const cards = (...names: string[]) => names.map(name => ({name}));
const label = (node: Element) => node.getAttribute('aria-label')!;
const tool = (root: Element, name: string) => root.querySelector<HTMLElement>('[data-id="filters.' + name + '"]')!;
const names = (root: Element) => Array.from(root.querySelectorAll<HTMLElement>('[data-id^="details."]'),
  node => node.dataset.id!.slice(8));
const cell = (node: Element) => node.parentElement!.parentElement!.parentElement!;

function game() {
  const me = {name: 'Northern_Observatory', color: 'red', isActive: true, megacredits: 72, steel: 2, titanium: 0,
    steelValue: 2, titaniumValue: 3, titaniumProduction: 0, cardCost: 3, terraformRating: 22, cardsInHandNbr: 2,
    tags: {earth: 1, science: 1, city: 1, building: 1}, victoryPointsBreakdown: {total: 24, terraformRating: 22, victoryPoints: 2},
    tableau: [...cards('CrediCor', 'Donation', 'Supply Drop'),
      {name: 'Earth Catapult', comparison: 20, savings: [{name: 'Earth Catapult', amount: 2}, {name: 'Research Outpost', amount: 1}]},
      {name: 'Research Outpost', comparison: 15}]};
  const rival = {...me, name: 'Northern_Observatory_2', color: 'green', isActive: false, megacredits: 20,
    tags: {space: 1, microbe: 1, power: 1}, cardsInHandNbr: 1, titanium: 10, titaniumValue: 4, energyProduction: 4,
    victoryPointsBreakdown: {total: 39}, tableau: cards('Biofuels', 'Mine', 'PhoboLog', 'Power Generation', 'Fish')};
  return {color: me.color, thisPlayer: me, players: [me, rival], requestId: 'one',
    cardsInHand: [{name: 'AI Central', calculatedCost: 18, rebates: [{name: 'CrediCor', amount: 4}]}, {name: 'Asteroid'}],
    preludeCardsInHand: cards('Loan'), draftedCards: cards('Flooding', 'Sponsors'), dealtProjectCards: [],
    game: {phase: 'action', generation: 2, gameOptions: {boardName: 'Tharsis', showVP: 'yours'},
      temperature: -30, oxygenLevel: 0, oceans: 2, spaces: [], passedPlayers: []},
  } as unknown as PlayerView;
}

function actions() {
  const view = game();
  view.thisPlayer.tableau = cards('Robinson Industries', 'Donation', 'Supply Drop', 'Fish', 'Birds');
  view.thisPlayer.actionsThisGeneration = ['Birds'];
  const options: Prompt[] = [
    {type: 'option', title: 'Pass for this generation', buttonLabel: 'Pass'},
    {type: 'projectCard', title: 'Play project card', buttonLabel: 'Play', cards: [{name: 'AI Central', calculatedCost: 18}]},
    {type: 'card', title: 'Perform an action from a played card', buttonLabel: 'Use', selectBlueCardAction: true,
      cards: [...cards('Robinson Industries', 'Fish'), {name: 'Birds', isDisabled: true}]},
  ];
  view.waitingFor = {type: 'or', title: 'Take your next action', buttonLabel: 'Choose', options};
  return view;
}

function play(view: PlayerView, props: Partial<React.ComponentProps<typeof PlaySession>> = {}) {
  return h(PlaySession, {view, service: 'local', account: 'one', table: 'game', title: 'Test', busy: false,
    save() {}, onBack() {}, onRematch() {}, async onRefresh() {}, onPreview: () => assert.fail(),
    onPreviewFailure: () => assert.fail(), onSubmit: () => assert.fail('Browsing submitted a move'), ...props});
}

test('a short rival board fits the filters and the last public card at large type', async t => {
  Object.assign(screen, {width: 375, height: 667, fontScale: 1.35});
  const {id, tap} = await draw(t, play(game()));
  await tap('tab.2');
  await tap('seat.green');
  const content = Object.assign({}, ...Reflect.get(native(id('board.green')), 'contentContainerStyle'));
  const margin = native(id('players.switcher')).style.marginBottom ?? 0;

  // The 44 pt selector and its outer margin together replace the old 46 pt seat bar.
  const height = native(id('players.all')).style.minHeight;
  assert.ok(height >= 44);
  const available = 667 - 155 - height - margin - content.paddingBottom + (20 - 8);
  assert.ok(available >= 391);
  assert.ok(content.paddingBottom > 20 + 62);
  assert.equal(margin + (content.paddingTop ?? 0), 8);
});

for (const [width, height] of [[375, 667], [440, 956]]) {
  test('a resize behind another tab or seat cannot overwrite the last visible scroll at ' + width, async t => {
    Object.assign(screen, {width, height});
    const {id, tap} = await draw(t, play(game()));
    await tap('tab.2');
    for (const name of ['cards.scroll', 'board.red']) {
      if (name === 'board.red') await tap('cards.side.board');
      const list = id(name);
      const offsets: number[] = [];
      Object.assign(list, {scrollTo: ({y}: {y: number}) => offsets.push(y)});
      const scroll = (y: number) => Reflect.get(native(list), 'onScroll')({nativeEvent: {contentOffset: {y}}});
      scroll(152);
      await tap('seat.green');
      scroll(119);
      assert.deepEqual(offsets, []);
      await tap('tab.2');
      assert.ok(list === id(name));
      assert.deepEqual(offsets, [152]);
      scroll(170);
      await tap('tab.0');
      scroll(119);
      await tap('tab.2');
      assert.deepEqual(offsets, [152, 170]);
    }
  });

  test('private sections keep their own counts, readers and Hand filter at ' + width, async t => {
    Object.assign(screen, {width, height});
    const {tap, id, text, get} = await draw(t, play(game()));
    await tap('tab.2');
    const hand = id('cards.scroll');
    assert.match(text(), /Hand · 5Board · 5/);
    assert.deepEqual(Array.from(hand.querySelectorAll('[data-role="header"]'), node => node.textContent),
      ['Preludes · 1', 'Drafted · 2']);
    await tap(tool(hand, 'tags'));
    await tap('filters.tag.science');
    await tap('filters.apply');
    assert.deepEqual(names(hand), ['Loan', 'AI Central', 'Flooding', 'Sponsors']);
    for (const card of ['Loan', 'Flooding']) {
      await tap('details.' + card);
      assert.ok(id('reader.face') && !id('card.start'));
      await tap(get('[aria-label="Close details"]'));
    }
    await tap('details.AI Central');
    assert.match(text(get('aside')), /Play price18 M€.*CrediCor after payment/);
    await tap('seat.green');
    assert.ok(!get('aside') && !id('cards.side.hand') && hand.closest('[aria-hidden="true"]'));
    assert.doesNotMatch(text(), /Loan|Drafted|AI CENTRAL|Play price|after payment/i);
    assert.match(text(id('board.opening')), /PhoboLog · 2 Preludes/);
    assert.ok(!text().includes('Preludes · 1'));
    await tap('tab.2');
    assert.ok(id('cards.scroll') === hand && tool(hand, 'remove.science'));
    assert.deepEqual(names(hand), ['Loan', 'AI Central', 'Flooding', 'Sponsors']);
  });

  test('opening cards precede a separate played grid, with live totals at ' + width, async t => {
    Object.assign(screen, {width, height});
    const view = game();
    const {tap, id, text, render} = await draw(t, play(view));
    await tap('tab.2');
    await tap('cards.side.board');
    const board = id('board.red');
    const corp = cell(id('details.CrediCor'));
    const project = cell(id('details.Earth Catapult'));
    const start = corp.parentElement!;
    const played = project.parentElement!;
    assert.deepEqual(names(start), ['CrediCor', 'Donation', 'Supply Drop']);
    assert.deepEqual(names(played), ['Earth Catapult', 'Research Outpost']);
    assert.match(text(board), /My board.*22 TR.*2 in hand.*24 VP.*All projects.*Earth Catapult −2 M€.*Research Outpost −1 M€/);
    assert.ok(id('board.tags').querySelector('[aria-label="Science ×1"]'));
    const heading = played.previousElementSibling!;
    assert.equal(heading.getAttribute('data-role'), 'header');
    assert.equal(heading.textContent, 'Played · 2');
    assert.ok(start.compareDocumentPosition(heading) & window.Node.DOCUMENT_POSITION_FOLLOWING);
    assert.equal(native(corp).style.width, (width - 44) / 3);
    assert.equal(native(project).style.width, (width - 40) / 2);
    await tap(tool(board, 'tags'));
    await tap('filters.tag.earth');
    await tap('filters.apply');
    assert.deepEqual(names(board), ['Earth Catapult']);
    assert.equal(cell(id('details.Earth Catapult')), project);
    assert.equal(native(project).style.width, (width - 44) / 3);
    assert.match(text(board), /1 of 5 board cards.*Played · 1 of 2/);
    await tap(tool(board, 'remove.earth'));
    screen.fontScale = 2.4;
    await render(play(view));
    assert.equal(native(cell(id('details.CrediCor'))).style.width, width - 32);
    assert.equal(native(project).style.width, width - 32);
    await tap(tool(board, 'sort'));
    await tap('filters.order.name');
    assert.deepEqual(names(board), ['CrediCor', 'Donation', 'Earth Catapult', 'Research Outpost', 'Supply Drop']);
    assert.doesNotMatch(text(board), /Played · 2/);
    await tap(tool(board, 'sort'));
    await tap('filters.order.original');
    assert.deepEqual(names(board), view.thisPlayer.tableau.map(card => card.name));
  });

  test('public comparisons, reader and scroll follow the named seat through a refresh at ' + width, async t => {
    Object.assign(screen, {width, height});
    const view = game();
    const {tap, id, main, get, text, render} = await draw(t, play(view));
    await tap('tab.2');
    await tap('cards.side.board');
    await tap('board.compare');
    await tap('players.compare');
    await tap('compare.energyProduction');
    assert.match(label(get('aside [data-id^="player."]')), /Northern_Observatory_2.*Energy production 4/);
    await tap('player.green');
    const stock = () => label(id('game.stock').querySelector('[aria-label^="Titanium, stock"]')!);
    assert.equal(label(id('board.stock.green').querySelector('[aria-label*="Titanium, stock"]')!),
      'Northern_Observatory_2, Titanium, stock 10, production +0, worth 4 megacredits each');
    assert.equal(main.querySelectorAll('[data-id="game.stock"]').length, 1);
    assert.equal(stock(), 'Titanium, stock 0, production +0, worth 3 megacredits each');
    assert.match(text(), /Northern_Observatory_2.*1 in hand/);
    assert.ok(!id('board.green').querySelector('[data-id="score.summary"]'));
    assert.doesNotMatch(text(), /39 VP|AI CENTRAL|Earth Catapult|Play price|Drafted|My board/);
    const board = id('board.green');
    assert.deepEqual(names(cell(id('details.PhoboLog')).parentElement!), ['PhoboLog', 'Biofuels', 'Power Generation']);
    assert.deepEqual(names(cell(id('details.Fish')).parentElement!), ['Fish', 'Mine']);
    await tap(tool(board, 'search'));
    await act(() => Reflect.get(native(tool(board, 'query')), 'onChangeText')('fish'));
    await tap(tool(board, 'done'));
    Reflect.get(native(board), 'onScroll')({nativeEvent: {contentOffset: {y: 135}}});
    await tap('details.Fish');
    const fresh = structuredClone(view);
    fresh.requestId = 'next';
    fresh.players[1].tableau.at(-1)!.resources = 3;
    await render(play(fresh));
    assert.match(label(get('aside [data-role="header"]')), /Fish.*3 animals/);
    assert.ok(!id('card.start'));
    const scroll = id('board.green');
    const offsets: number[] = [];
    Object.assign(scroll, {getInnerViewRef: () => scroll, scrollTo: ({y}: {y: number}) => offsets.push(y)});
    const fish = cell(id('details.Fish'));
    Object.assign(fish.parentElement!, {measureLayout: (_: Element, done: (x: number, y: number) => void) => done(0, 100)});
    await act(() => measure(fish, native(fish).style.width, 220));
    assert.deepEqual(offsets, [135]);
    await tap(get('[aria-label="Close details"]'));
    await tap('tab.2');
    assert.equal(stock(), 'Titanium, stock 0, production +0, worth 3 megacredits each');
    assert.match(text(), /My board.*Played · 2/);
    await tap('seat.green');
    assert.deepEqual(names(id('board.green')), ['Fish']);
    await tap('details.Fish');
    await render(play({...fresh, players: [fresh.thisPlayer]}));
    assert.ok(!get('aside') && !id('board.green'));
    assert.equal(stock(), 'Titanium, stock 0, production +0, worth 3 megacredits each');
    await render(play(fresh));
    await tap('tab.2');
    await tap('seat.green');
    assert.ok(!get('aside') && !tool(id('board.green'), 'remove.query'));
  });
}

for (const [section, name, action] of [['hand', 'AI Central', 'Review payment'], ['board', 'Fish', 'Review action']]) {
  test(section + ' permits entry only while the offered decision is current', async t => {
    const view = actions();
    const {tap, id, get, text, render} = await draw(t, play(view));
    await tap('tab.2');
    if (section === 'board') await tap('cards.side.board');
    await tap('details.' + name);
    assert.equal(text(id('card.start')), action);
    await render(play(view, {delayed: true}));
    assert.ok(get('aside') && !id('card.start'));
    await render(play(view));
    assert.equal(text(id('card.start')), action);
    await render(play({...view, waitingFor: undefined}));
    assert.ok(!id('card.start'));
  });

  test(section + ' cannot start a move when the viewer no longer has a seat', async t => {
    const view = actions();
    view.players = view.players.slice(1);
    const {tap, id} = await draw(t, play(view));
    await tap('tab.2');
    if (section === 'board') await tap('cards.side.board');
    assert.doesNotMatch(label(id('details.' + name)), /Action ready|Playable/);
    await tap('details.' + name);
    assert.ok(!id('card.start'));
  });
}

test('a multi-card action cannot be started as a single board choice', async t => {
  const view = actions();
  Object.assign(view.waitingFor!.options![2], {min: 2, max: 2});
  const {tap, id} = await draw(t, play(view));
  await tap('tab.2');
  await tap('cards.side.board');
  assert.doesNotMatch(label(id('details.Fish')), /Action ready/);
  await tap('details.Fish');
  assert.ok(!id('card.start'));
});

test('an updated board overrides a lingering action offer in the reader and ready count', async t => {
  const view = actions();
  const {tap, id, render} = await draw(t, play(view));
  await tap('tab.2');
  await tap('cards.side.board');
  await tap('details.Fish');
  assert.ok(id('card.start'));
  const fresh = structuredClone(view);
  fresh.thisPlayer.actionsThisGeneration!.push('Fish');
  await render(play(fresh));
  assert.match(label(id('details.Fish')), /Used this generation/);
  assert.equal(label(tool(id('board.red'), 'ready')), 'Ready 1');
  assert.ok(id('reader.face') && !id('card.start'));
});

for (const staged of [false, true]) {
  test('a spent action can only be undone or inspected in Turn, staged ' + staged, async t => {
    const view = actions();
    view.waitingFor!.options![2].cards![1].stage = staged;
    const options = {onPreview: async () => ({})};
    const {tap, id, get, render, text} = await draw(t, play(view, options));
    await tap('option.2');
    await tap('select.Fish');
    assert.equal(Reflect.get(native(id('turn.submit')), 'disabled'), false);
    if (staged) {
      await act(async () => {
        Reflect.get(native(id('turn.submit')), 'onPress')({nativeEvent: {timestamp: Date.now() + 500}});
      });
      assert.ok(id('stage.confirm'));
    }
    const spent = structuredClone(view);
    spent.thisPlayer.actionsThisGeneration!.push('Fish');
    await render(play(spent, options));
    assert.ok(!id('stage.confirm'));
    assert.equal(Reflect.get(native(id('turn.submit')), 'disabled'), true);
    assert.match(text(), /Choose an available card/);
    await tap('select.Fish');
    assert.equal(id('select.Fish').dataset.role, 'button');
    await tap('select.Fish');
    assert.ok(id('reader.face') && !get('aside [aria-label="Select card"]'));
    await tap(get('[aria-label="Done"]'));
    await tap('select.Robinson Industries');
    assert.equal(text(id('turn.submit')), 'Use Robinson Industries');
  });
}

test('a corporation action, a spent action and replacing a project use the offered option index', async t => {
  const view = actions();
  const saved: unknown[] = [];
  const save: React.ComponentProps<typeof PlaySession>['save'] = turn => saved.push(turn.draft);
  const {tap, id, get, text, render} = await draw(t, play(view, {save}));
  await tap('tab.2');
  await tap('details.AI Central');
  await tap('card.start');
  assert.deepEqual(saved, [{index: 1, children: {1: {cards: ['AI Central']}}}]);
  await tap('tab.2');
  await tap(get('[data-id="cards.hand"] [data-id="details.AI Central"]'));
  assert.equal(text(id('card.start')), 'Resume AI Central');
  await tap(get('[aria-label="Close details"]'));
  await tap('cards.side.board');
  const board = id('board.red');
  assert.equal(label(tool(board, 'ready')), 'Ready 2');
  assert.match(label(id('details.Robinson Industries')), /Action ready/);
  assert.match(label(id('details.Birds')), /Used this generation/);
  await tap(tool(board, 'actions'));
  assert.equal(label(id('filters.action.used')), 'Used this generation, 1');
  await tap('filters.action.used');
  assert.deepEqual(names(board), ['Birds']);
  await tap('details.Birds');
  assert.ok(!id('card.start'));
  await tap(get('[aria-label="Close details"]'));
  await tap(tool(board, 'remove.group'));
  await tap('details.Robinson Industries');
  await tap('card.start');
  assert.match(text(), /Replace AI Central/);
  await tap(get('[aria-label="Keep browsing"]'));
  assert.equal(saved.length, 1);
  await tap('details.Robinson Industries');
  await tap('card.start');
  await render(play(view, {save, confirmMove() {}}));
  assert.match(text(), /My board/);
  await render(play(view, {save}));
  assert.ok(!id('draft.replace'));
  await tap('details.Robinson Industries');
  await tap('card.start');
  await render(play(view, {save, delayed: true}));
  assert.ok(Reflect.get(native(id('draft.replace')), 'disabled'));
  const spent = structuredClone(view);
  spent.thisPlayer.actionsThisGeneration!.push('Robinson Industries');
  await render(play(spent, {save}));
  assert.ok(!id('draft.replace'));
  await render(play(view, {save}));
  assert.ok(!id('draft.replace'));
  await tap('details.Robinson Industries');
  await tap('card.start');
  await tap('draft.replace');
  assert.deepEqual(saved[1], {index: 2, children: {2: {cards: ['Robinson Industries']}}});
  assert.equal(saved.length, 2);
  await tap('tab.2');
  await tap('seat.green');
  const rival = id('board.green');
  assert.ok(!tool(rival, 'actions') && !tool(rival, 'ready'));
  await tap(rival.querySelector<HTMLElement>('[data-id="details.Fish"]')!);
  assert.ok(!id('card.start'));
  assert.doesNotMatch(get('aside').outerHTML, /Action ready|Use action|Play price|Resume/);
});
