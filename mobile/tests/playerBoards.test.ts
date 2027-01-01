import {openBoard} from './openBoard.ts';
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {act, createElement as h} from 'react';
import {draw, measure, native, screen} from './draw.ts';
import type {PlayerView, PublicPlayer} from '../src/game.ts';

const {BoardSummary, Seats} = await import('../src/Players.tsx');
const {AllPlayers, PlayerSwitcher} = await import('../src/PlayerComparison.tsx');

function game(): PlayerView {
  const players: PublicPlayer[] = ['red', 'blue', 'green', 'black', 'yellow'].map((color, i) => ({
    color, name: ['Den', 'Luna', 'Sol', 'Nova', 'Kai'][i], terraformRating: [32, 29, 26, 35, 30][i],
    cardsInHandNbr: 3, actionsTakenThisRound: 0, isActive: i === 1, cardCost: 3,
    tableau: [{name: 'Inventrix'}, {name: 'Allied Bank'}, {name: 'Donation'}, {name: 'Mine'}],
    tags: {science: i, wild: 1, event: 4 - i},
    megacredits: 38, steel: [7, 2, 4, 4, 10][i], titanium: 2, plants: 11, energy: 4, heat: 5,
    megacreditProduction: [6, 6, 3, 1, -1][i], steelProduction: [2, 2, 0, 11, 5][i],
    titaniumProduction: 1, plantProduction: 2, energyProduction: 3, heatProduction: 0,
    steelValue: 2, titaniumValue: 3,
    victoryPointsBreakdown: {total: 40 + i, terraformRating: 30, city: 0, greenery: 0, milestones: 0,
      awards: 0, victoryPoints: 10 + i},
  }));
  return {players, thisPlayer: players[0], color: 'red', game: {phase: 'action', passedPlayers: ['black'],
    gameOptions: {showVP: 'yours'}}} as PlayerView;
}

const label = (el: Element) => el.getAttribute('aria-label')!;
const order = (main: Element) => Array.from(main.querySelectorAll('[data-id^="comparison.row."]'),
  el => el.getAttribute('data-id')!.split('.')[2]);

test('All compares public counts, sorts numeric values with stable ties, and visits exact seats', async t => {
  screen.width = 320;
  const view = game();
  let picked: PublicPlayer | undefined;
  const {main, id, tap, text} = await draw(t, h(AllPlayers, {view, select: p => {picked = p;}}));
  const seats = view.players.map(p => p.color);
  assert.deepEqual(order(main), [...seats, ...seats]);
  assert.match(label(id('comparison.row.blue')), /Luna.*Active.*Cards in hand 3.*Projects played 1/);
  assert.ok(id('comparison.row.black').querySelector('[data-id="seat.check"]'));
  assert.doesNotMatch(text(id('comparison.row.black')), /Passed/);
  assert.match(label(id('comparison.row.black')), /Nova.*Passed/);
  await tap('comparison.sort.tr');
  assert.equal(order(main)[0], 'black');
  await tap('comparison.reset');
  assert.deepEqual(order(main), [...seats, ...seats]);
  await tap('comparison.resources');
  assert.ok(!id('comparison.stock') && !id('comparison.production'));
  assert.equal(text(id('comparison.yellow.steel')), '10+5');
  const checked = (basis: string) => Reflect.get(native(id('comparison.by.' + basis)), 'accessibilityState').checked;
  assert.ok(!checked('stock') && !checked('production'));
  await tap('comparison.by.production');
  assert.ok(checked('production'));
  assert.equal(order(main)[0], 'red');
  assert.match(text(), /Sorted by M€ production/);
  await tap('comparison.by.stock');
  await tap('comparison.sort.steel');
  assert.ok(checked('stock'));
  const steel = ['yellow', 'red', 'green', 'black', 'blue'];
  assert.deepEqual(order(main), [...steel, ...steel]);
  for (const button of main.querySelectorAll('[data-id^="comparison.sort."]')) {
    assert.ok(native(button).style.minWidth >= 44 && native(button).style.minHeight >= 44);
  }
  await tap('comparison.row.yellow');
  assert.equal(picked, view.players[4]);
  await tap('comparison.by.production');
  assert.equal(order(main)[0], 'black');
  assert.equal(text(id('comparison.yellow.steel')), '10+5');
  await tap('comparison.by.stock');
  assert.deepEqual(order(main), [...steel, ...steel]);
  await tap('comparison.by.production');
  assert.equal(order(main)[0], 'black');
  assert.match(text(), /M€ production excludes TR/);
  assert.match(label(id('comparison.row.yellow')), /Megacredits, stock 38, production -1.*Steel, stock 10, production \+5/);
  await tap('comparison.sort.steel');
  assert.deepEqual(order(main), [...seats, ...seats]);
  assert.ok(!checked('stock') && !checked('production'));
  assert.deepEqual(view.players.map(p => p.color), seats);
});

test('one sort orders both tag sections, using the raw counts and keeping wild and events separate', async t => {
  const view = game();
  let picked: PublicPlayer | undefined;
  const {main, id, tap} = await draw(t, h(AllPlayers, {view, select: p => {picked = p;}}));
  await tap('comparison.tags');
  await tap('comparison.sort.science');
  const descending = view.players.map(p => p.color).reverse();
  assert.deepEqual(order(main), [...descending, ...descending]);
  assert.match(label(id('comparison.row.yellow')), /Science 4.*Plant 0/);
  assert.match(label(id('comparison.row.yellow.1')), /Wild 1.*Events played 0/);
  await tap('comparison.sort.event');
  const seats = [...descending].reverse();
  assert.deepEqual(order(main), [...seats, ...seats]);
  await tap('comparison.row.red.1');
  assert.equal(picked, view.thisPlayer);
});

test('private scores are absent from headers, player labels, and sort order after a refresh', async t => {
  const view = game();
  const page = (showVP: string, phase = 'action') => h(AllPlayers, {
    select() {}, view: {...view, game: {...view.game, phase, gameOptions: {...view.game.gameOptions, showVP}}},
  });
  const {main, tap, render, id} = await draw(t, page('all'));
  await tap('comparison.sort.vp');
  assert.equal(order(main)[0], 'yellow');
  assert.match(label(id('comparison.row.yellow')), /Victory points 44/);
  await render(page('yours'));
  assert.deepEqual(order(main), view.players.map(p => p.color));
  assert.match(label(id('comparison.row.red')), /Victory points 40/);
  assert.match(label(id('comparison.row.yellow')), /Victory points Hidden/);
  assert.doesNotMatch(main.innerHTML, /Victory points 4[1-4]|44 VP/);
  await tap('comparison.sort.vp');
  assert.deepEqual(order(main), view.players.map(p => p.color));
  await render(page('yours', 'end'));
  assert.ok(id('comparison.sort.vp'));
  assert.match(label(id('comparison.row.yellow')), /Victory points 44/);
});

test('a rival named You stays distinct from the owner in All and in the switcher', async t => {
  const view = game();
  view.players[1].name = 'You';
  const {id, text, render, tap} = await draw(t, h(AllPlayers, {view, select() {}}));
  assert.match(text(id('comparison.row.blue')), /^2 You/);
  assert.match(label(id('comparison.row.blue')), /Player “You”/);
  await render(h(PlayerSwitcher, {view, select() {}}));
  await tap('players.menu');
  assert.match(text(id('players.switch.blue')), /Player “You”/);
});

test('the pinned player bar opens short names directly and distinguishes long names in a sheet', async t => {
  screen.width = 375;
  const view = game();
  const visits: Array<string | undefined> = [];
  const select = (p?: PublicPlayer) => visits.push(p?.color);
  const bar = () => h(PlayerSwitcher, {view, player: view.players[1], select});
  const {id, tap, render, text, get} = await draw(t, bar());
  assert.equal(text(), 'All1You2Luna3SolNova5Kai');
  await tap('players.switch.yellow');
  await tap('players.all');
  assert.deepEqual(visits, ['yellow', undefined]);
  view.players[1].name = 'MoonWalker_27';
  view.players[2].name = 'MoonWalker_29';
  await render(bar());
  await tap('players.menu');
  assert.match(text(get('aside')), /MoonWalker_27.*29 TR.*MoonWalker_29.*26 TR/);
  assert.equal(native(id('players.switch.blue')).style.borderBottomWidth, undefined);
  assert.ok(id('players.switch.blue').querySelector('[data-icon="checkmark"]'));
  await tap('players.switch.green');
  assert.equal(visits.at(-1), 'green');
  assert.ok(!get('aside'));
});

test('Cards keeps the shared ratings under names and the Players summary includes the right inventory and score', async t => {
  const view = game(), player = view.players[1];
  const props = {view, player, select() {}};
  const {render, text, id, tap} = await draw(t, h(Seats, props));
  assert.equal(text(id('seat.blue')), '2Luna29 TR');
  await render(h(BoardSummary, {...props, roster: true}));
  assert.doesNotMatch(text(), /Luna|Resources/);
  assert.match(text(), /29 TR.*3 in hand/);
  assert.doesNotMatch(text(), /Active/);
  assert.equal(label(id('stock.steel')), 'Luna, Steel, stock 2, production +2, worth 2 megacredits each');
  assert.ok(id('board.counts').querySelector('[aria-label="Science ×1"]'));
  assert.doesNotMatch(text(), /Compare|VP|Score breakdown/);
  assert.equal(text(id('stock.steel')), '×22+2');
  view.game.gameOptions.showVP = 'all';
  await render(h(BoardSummary, {...props, roster: true}));
  assert.match(text(), /41 VP/);
  await tap('score.summary');
  assert.match(text(), /Score breakdown/);
});

const {default: PlaySession} = await import('../src/PlaySession.tsx');

function table() {
  const view = game();
  Object.assign(view, {requestId: 'initial', cardsInHand: [{name: 'AI Central'}], draftedCards: [],
    preludeCardsInHand: [], dealtProjectCards: []});
  Object.assign(view.game, {generation: 3, temperature: 0, oxygenLevel: 8, oceans: 4, spaces: [], awards: [], milestones: []});
  view.players[1].tableau = [{name: 'Fish'}, {name: 'Mine'}];
  view.players[2].tableau = [{name: 'Birds'}];
  return view;
}

function session(view: PlayerView) {
  return h(PlaySession, {view, service: 'local', account: 'den', table: 'one', title: 'Review',
    busy: false, covered: false, save() {}, onBack() {}, onRematch() {}, async onRefresh() {},
    onPreviewFailure: () => assert.fail(), onPreview: () => assert.fail(),
    onSubmit: () => assert.fail('Inspecting a board must never submit a move')});
}

test('a renewed decision preserves All, and hidden comparison controls cannot change boards or sorting', async t => {
  const view = table();
  const {tap, id, main, render} = await draw(t, session(view));
  await tap('tab.4');
  await tap('players.all');
  await tap('comparison.resources');
  await tap('comparison.sort.steel');
  const comparison = id('comparison');
  await render(session({...view, requestId: 'next'}));
  assert.ok(id('comparison') === comparison);
  assert.equal(order(main)[0], 'yellow');
  const retained = ['comparison.row.green', 'comparison.tags'].map(key => Reflect.get(native(id(key)), 'onPress'));
  await tap('comparison.row.blue');
  const {pressGuard} = await import('../src/turnDraft.ts');
  const time = Date.now() + 10000;
  pressGuard.record(time - 1000);
  await act(() => retained.forEach(press => press({nativeEvent: {timestamp: time}})));
  assert.equal(pressGuard.recent(time), false);
  await tap('comparison.row.green');
  await tap('comparison.tags');
  assert.ok(!id('board.green'));
  await tap('players.all');
  assert.equal(order(main)[0], 'yellow');
});

test('Back to Players restores the comparison after a stock visit and a new decision', async t => {
  const view = table();
  const {tap, id, get, main, render} = await draw(t, session(view));
  await tap('tab.4');
  await tap('comparison.resources');
  await tap('comparison.sort.steel');
  await tap('game.stock');
  await tap('stock.row.blue');
  await render(session({...view, requestId: 'next'}));
  await tap(get('[aria-label="Back to Players"]'));
  assert.ok(Reflect.get(native(id('players.all')), 'accessibilityState').selected);
  assert.ok(Reflect.get(native(id('comparison.resources')), 'accessibilityState').selected);
  assert.ok(Reflect.get(native(id('comparison.sort.steel')), 'accessibilityState').selected);
  assert.equal(order(main)[0], 'yellow');
  await tap('tab.2');
  await tap('tab.4');
  assert.ok(Reflect.get(native(id('comparison.overview')), 'accessibilityState').selected);
  assert.deepEqual(order(main), view.players.map(player => player.color));
});

test('Players always opens from another tab with All on Overview, also after a board visit', async t => {
  const {tap, id, main} = await draw(t, session(table()));
  for (const leave of ['comparison.tags', 'comparison.row.blue', 'tab.2']) {
    await tap('tab.4');
    assert.ok(Reflect.get(native(id('players.all')), 'accessibilityState').selected);
    assert.ok(Reflect.get(native(id('comparison.overview')), 'accessibilityState').selected);
    assert.equal(main.querySelectorAll('[data-id="comparison"]').length, 1);
    await tap(leave);
    await tap('tab.2');
  }
});

test('Players keeps personal stock and restores each search through a turn change', async t => {
  const view = table();
  const {tap, id, text, render} = await draw(t, session(view));
  await tap('tab.4');
  await tap('comparison.row.blue');
  assert.ok(id('details.Fish') && id('details.Mine'));
  assert.doesNotMatch(text(id('game.stock')), /Luna/);
  assert.match(text(id('game.stock')), /38/);
  const board = (seat: string, key: string) => id('board.' + seat).querySelector<HTMLElement>('[data-id="' + key + '"]')!;
  const luna = (key: string) => board('blue', key);
  await tap(luna('filters.search'));
  await act(() => (native(luna('filters.query')) as unknown as {onChangeText: (s: string) => void}).onChangeText('fish'));
  await act(() => Reflect.get(native(luna('filters.query')), 'onSubmitEditing')());
  assert.ok(luna('details.Fish') && !luna('details.Mine'));
  await tap('players.switch.green');
  assert.ok(board('green', 'details.Birds') && !board('green', 'filters.remove.query'));
  assert.match(text(), /Sol.*26 TR/);
  await tap('players.switch.blue');
  assert.ok(luna('filters.remove.query') && !luna('details.Mine'));
  await tap('tab.2');
  assert.ok(id('details.AI Central'));
  await tap('tab.4');
  await tap('comparison.row.blue');
  await render(session({...view, requestId: 'next', players: [...view.players].reverse()}));
  assert.ok(luna('filters.remove.query') && luna('details.Fish') && !luna('details.Mine'));
  assert.match(text(), /Luna.*29 TR/);
  await tap('players.all');
  assert.equal(Reflect.get(native(id('comparison.sort.vp')), 'disabled'), true);
  await tap('comparison.row.green');
  assert.ok(id('details.Birds'));
});

test('a half-ranked pack survives browsing long-name seats and comparing all players', async t => {
  const view = table();
  view.players[1].name = 'MoonWalker_27';
  view.players[2].name = 'MoonWalker_29';
  view.game.phase = 'drafting';
  view.waitingFor = {type: 'rankPack', title: 'Rank your top pick first', buttonLabel: 'Lock pack',
    generation: 3, index: 0, total: 4, cards: ['Mine', 'AI Central', 'Giant Ice Asteroid', 'Media Archives'].map(name => ({name}))};
  const {id, tap, text} = await draw(t, session(view));
  await tap('rank.Media Archives');
  await tap('rank.Mine');
  await tap('tab.4');
  await tap('players.menu');
  await tap('players.switch.green');
  assert.ok(id('details.Birds'));
  await tap('players.all');
  await tap('comparison.resources');
  await tap('comparison.sort.steel');
  await tap('tab.0');
  assert.match(text(), /2 of 4 ranked/);
  const order = Array.from(id('ranking.grid').querySelectorAll('[data-id^="rank."]'), e => e.getAttribute('data-id'));
  assert.deepEqual(order, ['rank.Media Archives', 'rank.Mine', 'rank.AI Central', 'rank.Giant Ice Asteroid']);
});

test('finished game routes View players to All and opens a score breakdown directly from a row', async t => {
  const view = table();
  view.game.phase = 'end';
  const {id, get, tap, text} = await draw(t, session(view));
  await tap(get('[aria-label="View players"]'));
  assert.ok(id('comparison.sort.vp'));
  await tap('comparison.row.blue');
  assert.match(text(), /Luna.*Score breakdown/);
  await tap('tab.0');
  await tap('player.green');
  assert.match(text(), /Sol.*Score breakdown/);
});

test('opening cards start expanded, stay separate when sorted and collapse per player', async t => {
  const view = table();
  view.players[1].tableau = [{name: 'Mine'}, {name: 'Inventrix'}, {name: 'Donation'}, {name: 'Supply Drop'}];
  view.players[2].tableau = [{name: 'Birds'}, {name: 'CrediCor'}];
  const {tap, id, text, render} = await draw(t, session(view));
  await tap('tab.4');
  await tap('comparison.row.blue');
  const element = (color: string, key: string) =>
    id('board.' + color).querySelector<HTMLElement>('[data-id="' + key + '"]')!;
  const luna = (key: string) => element('blue', key);
  assert.equal(text(id('players.switch.blue')), '2Luna');
  assert.doesNotMatch(text(id('board.blue')), /Luna/);
  assert.equal(text(luna('board.opening')), 'Inventrix · 2 PreludesHide cards');
  const opening = ['Inventrix', 'Donation', 'Supply Drop'];
  function checkOrder() {
    const played = luna('filters.tagRow');
    assert.match(text(played), /Played · 1/);
    for (const name of opening) {
      assert.ok(luna('details.' + name).compareDocumentPosition(played) & window.Node.DOCUMENT_POSITION_FOLLOWING);
    }
    assert.ok(played.compareDocumentPosition(luna('details.Mine')) & window.Node.DOCUMENT_POSITION_FOLLOWING);
  }
  checkOrder();
  await tap(luna('filters.sort'));
  await tap('filters.order.name');
  checkOrder();
  await tap(luna('board.opening'));
  for (const name of opening) assert.ok(!luna('details.' + name));
  assert.ok(luna('details.Mine'));
  await tap('players.switch.green');
  assert.equal(text(element('green', 'board.opening')), 'CrediCorHide cards');
  assert.ok(element('green', 'details.CrediCor'));
  await tap('players.switch.blue');
  await render(session({...view, requestId: 'next', players: [...view.players].reverse()}));
  assert.equal(text(luna('board.opening')), 'Inventrix · 2 PreludesShow cards');
  await tap(luna('filters.search'));
  await act(() => Reflect.get(native(luna('filters.query')), 'onChangeText')('donation'));
  await act(() => Reflect.get(native(luna('filters.query')), 'onSubmitEditing')());
  assert.ok(luna('details.Donation') && !luna('details.Mine') && !luna('details.Inventrix'));
  assert.match(text(id('board.blue')), /Inventrix · 2 Preludes/);
  await tap(luna('filters.remove.query'));
  assert.ok(!luna('details.Donation') && luna('details.Mine'));
  await tap(luna('board.opening'));
  checkOrder();
});

test('an empty rival keeps their rating and inventory, and one Prelude needs no corporation', async t => {
  const view = table();
  const player = view.players[1];
  player.tableau = [];
  player.tags = {};
  const {tap, id, text, render} = await draw(t, session(view));
  await tap('tab.4');
  await tap('comparison.row.blue');
  assert.match(text(id('board.blue')), /29 TR.*No cards played yet/);
  assert.ok(id('board.blue').querySelector('[data-id="stock.steel"]'));
  assert.ok(!id('board.opening'));
  const fresh = structuredClone(view);
  fresh.players[1].tableau = [{name: 'Donation'}];
  await render(session(fresh));
  assert.equal(text(id('board.opening')), '1 PreludeHide cards');
  assert.ok(id('details.Donation'));
  assert.match(text(id('board.blue')), /Played · 0/);
});

test('a long name needs a menu among five players and shortens among four or fewer', async t => {
  screen.width = 375;
  const view = game();
  view.players[1].name = 'Alexander';
  const bar = () => h(PlayerSwitcher, {view, player: view.players[1], select() {}});
  const {id, render, text} = await draw(t, bar());
  assert.match(text(id('players.menu')), /Alexander/);
  assert.equal(native(id('players.all')).style.flexGrow, 0, 'the list keeps the space beside All');
  view.players = view.players.slice(0, 4);
  await render(bar());
  assert.ok(!id('players.menu'));
  assert.equal(text(id('players.switch.blue')), '2Alexa…');
  assert.match(label(id('players.switch.blue')), /^Alexander, Position 2 of 4/);
  assert.equal(text(id('players.switch.green')), '3Sol');

  // Each takes the width of its name, so the gaps between them are even.
  // A phone gives every button the same width as soon as `flex` is set.
  for (const key of ['all', 'switch.blue', 'switch.green']) {
    const {flex, flexGrow, flexBasis = 'auto', maxWidth} = native(id('players.' + key)).style;
    assert.deepEqual({flex, flexGrow, flexBasis, maxWidth}, {flex: undefined, flexGrow: 1, flexBasis: 'auto', maxWidth: undefined});
  }

  // The minimum width of All takes no more of the row than the word itself, about 18 points.
  const {minWidth, marginLeft, marginRight, paddingLeft, paddingRight} = native(id('players.all')).style;
  assert.equal(minWidth, 44);
  assert.ok(minWidth + marginLeft + marginRight <= 18);
  assert.deepEqual([paddingLeft, paddingRight], [-marginLeft, -marginRight]);
  view.players[1].name = 'martian_researcher_1';
  view.players[2].name = 'martian_researcher_2';
  await render(bar());
  assert.match(text(id('players.switch.blue')), /…_1$/);
  assert.match(text(id('players.switch.green')), /…_2$/);
});

test('four long names return to the menu when enlarged text leaves too few letters', async t => {
  Object.assign(screen, {width: 375, fontScale: 1.8});
  const view = game();
  view.players = view.players.slice(0, 4);
  view.players[1].name = 'Alexander';
  const {id, text} = await draw(t, h(PlayerSwitcher, {view, player: view.players[1], select() {}}));
  assert.match(text(id('players.menu')), /Alexander/);
});

for (const width of [375, 440]) {
  test('Cards and History share a single line for long player names at ' + width, async t => {
    screen.width = width;
    const view = game();
    view.players[1].name = 'alexandramontgomery';
    const row = (interactive: boolean) => h(Seats, {view, player: view.thisPlayer,
      select: interactive ? () => {} : undefined});
    const {id, render} = await draw(t, row(false));
    const seats = () => view.players.map(p => {
      const cell = id('seat.' + p.color);
      const name = Array.from(cell.querySelectorAll('*')).find(e => !e.children.length && e.textContent?.startsWith('alex') && e.textContent.endsWith('…'));
      if (p.color === 'blue') {
        assert.ok(name);
        assert.equal(Reflect.get(native(name), 'numberOfLines'), 1);
        assert.match(label(cell), /^alexandramontgomery, Position 2 of 5/);
      }
      return native(cell).style.width;
    });
    const history = seats();
    await render(row(true));
    assert.deepEqual(seats(), history);
  });
}

test('matching rival names keep distinct endings, labels and board targets', async t => {
  const view = game();
  view.players[1].name = 'martian_researcher_1';
  view.players[2].name = 'martian_researcher_2';
  const visits: string[] = [];
  screen.width = 375;
  const {id, tap, text} = await draw(t, h(Seats, {view, player: view.thisPlayer, select: p => visits.push(p.color)}));
  const blue = id('seat.blue');
  const green = id('seat.green');
  assert.match(label(blue), /^martian_researcher_1, Position 2 of 5/);
  assert.match(label(green), /^martian_researcher_2, Position 3 of 5/);
  assert.match(text(blue), /^2ma.*…_1/);
  assert.match(text(green), /^3ma.*…_2/);
  assert.notEqual(text(blue).split('…')[1][1], text(green).split('…')[1][1]);
  assert.ok(view.players.every(p => native(id('seat.' + p.color)).style.width >= 44));
  await tap('seat.blue');
  await tap('seat.green');
  await tap('seat.red');
  assert.deepEqual(visits, ['blue', 'green', 'red']);
});

test('four seats keep the owner in turn order with a reachable last rival', async t => {
  screen.width = 320;
  const view = game();
  view.players = [view.players[1], view.players[2], view.players[0], view.players[3]];
  const visits: string[] = [];
  const {id, tap, text} = await draw(t, h(Seats, {view, player: view.thisPlayer, select: p => visits.push(p.color)}));
  assert.equal(text(id('seat.red')), '3You32 TR');
  assert.deepEqual(Array.from(id('cards.seats').querySelectorAll('button'), e => e.dataset.id),
    ['seat.blue', 'seat.green', 'seat.red', 'seat.black']);
  await tap('seat.black');
  assert.deepEqual(visits, ['black']);
});

test('accessibility text keeps full labels and a focusable scrolling row', async t => {
  screen.width = 375;
  screen.fontScale = 2;
  const view = game();
  view.players[1].name = 'martian_researcher_1';
  const {id} = await draw(t, h(Seats, {view, player: view.thisPlayer, select() {}}));
  assert.ok(id('cards.overflow'));
  assert.match(label(id('seat.blue')), /^martian_researcher_1, Position 2 of 5/);
  assert.equal(Reflect.get(native(id('cards.seats')), 'snapToInterval'), native(id('seat.blue')).style.width + 2);
});

test('comparison reserves the player column after sizing every numeric header and matching cell', async t => {
  const view = game();
  view.players[1].name = 'martian_researcher_1';
  view.players[2].name = 'martian_researcher_2';
  const page = () => h(AllPlayers, {view, select() {}});
  const {id, render, tap} = await draw(t, page());
  for (const [width, fontScale, across] of [[320, 1, 3], [375, 1, 6], [393, 1, 6], [440, 1, 6], [393, 1.5, 3], [393, 2, 2]]) {
    Object.assign(screen, {width, fontScale});
    await render(page());
    for (const mode of ['overview', 'resources', 'tags']) {
      await tap('comparison.' + mode);
      const count = mode === 'overview' ? 5 : mode === 'tags' ? 12 : 6;
      const groupSize = Math.min(count, across);
      const groups = Math.ceil(count / groupSize);
      for (let i = 0; i < groups; i++) {
        const suffix = i ? '.' + i : '';
        const reset = id('comparison.reset' + suffix);
        const header = Array.from(reset.parentElement!.children);
        const row = Array.from(id('comparison.row.blue' + suffix).children);
        assert.equal(header.length, Math.min(groupSize, count - i * groupSize) + 1);
        assert.equal(row.length, header.length);
        assert.equal(native(reset).style.flex, 1);
        assert.equal(native(row[0]).style.flex, 1);
        let remaining = width - 32;
        for (let j = 1; j < header.length; j++) {
          const style = native(header[j]).style;
          assert.ok(style.width >= 44 && style.minHeight >= 44);
          assert.equal(native(row[j]).style.width, style.width);
          assert.equal(style.flex, undefined);
          remaining -= style.width;
        }
        assert.ok(remaining >= 72, mode + ' leaves too little room for the name');
        if (width === 393 && fontScale === 1 && mode === 'tags') assert.equal(remaining, 97);
        assert.notEqual(id('comparison.blue.name' + suffix).textContent, id('comparison.green.name' + suffix).textContent);
      }
      assert.ok(!id('comparison.reset.' + groups));
    }
  }
});

for (const width of [375, 440]) {
  test('Cards and Players share a single hand and board per seat at ' + width, async t => {
    screen.width = width;
    const view = table();
    const {tap, id, main, render} = await draw(t, session(view));
    await tap('tab.2');
    await tap('cards.side.board');
    const board = id('board.red');
    for (let visit = 0; visit < 2; visit++) {
      await openBoard(tap, 'blue');
      await tap('players.all');
      await tap('comparison.resources');
      await tap('comparison.sort.steel');
      await tap('comparison.row.red');
      assert.equal(id('board.red'), board);
      assert.ok(!id('board.stock.red') && !id('cards.side.board'));
      await tap('players.all');
      assert.equal(order(main)[0], 'yellow');
      await tap('tab.2');
      assert.equal(id('board.red'), board);
      assert.ok(Reflect.get(native(id('cards.side.board')), 'accessibilityState').selected);
      for (const name of ['board.red', 'board.blue', 'cards.scroll', 'comparison', 'game.stock']) {
        assert.equal(main.querySelectorAll('[data-id="' + name + '"]').length, 1, name);
      }
    }
    await openBoard(tap, 'blue');
    await render(session({...view, players: view.players.filter(p => p.color !== 'blue')}));
    assert.ok(!id('board.blue') && !id('board.stock.blue'));
    assert.ok(Reflect.get(native(id('players.all')), 'accessibilityState').selected);
  });
}

for (const phase of ['action', 'end'] as const) {
  test('You stays in the player bar after visiting a rival, phase ' + phase, async t => {
    screen.width = 393;
    const view = table();
    view.game.phase = phase;
    view.players = view.players.slice(0, 3);
    const {id, tap, text} = await draw(t, session(view));
    await tap('tab.4');
    await tap('players.all');
    await tap('comparison.row.red');
    assert.match(text(id('board.red')), /32 TR/);
    for (const seat of ['blue', 'red', 'green', 'red']) {
      assert.equal(text(id('players.switcher')), 'All1You2Luna3Sol');
      await tap('players.switch.' + seat);
      assert.match(text(id('board.' + seat)), /TR/);
    }
  });
}

test('Cards showing the owner board when the decision changes keeps the Players opening folded', async t => {
  screen.width = 440;
  const view = table();
  const {tap, render, id, text} = await draw(t, session(view));
  await tap('tab.4');
  await tap('players.switch.red');
  await tap('board.opening');
  assert.match(text(id('board.opening')), /Show cards/);
  await tap('tab.2');
  await tap('cards.side.board');
  await render(session({...view, requestId: 'changed'}));
  await tap('tab.4');
  await tap('comparison.row.red');
  assert.match(text(id('board.opening')), /Show cards/);
});

test('All keeps player names on one line with the complete label on each row', async t => {
  screen.width = 375;
  const view = table();
  view.players[1].name = 'alexandramontgomery';
  const {tap, id} = await draw(t, h(AllPlayers, {view, select() {}}));
  await tap('comparison.resources');
  const row = id('comparison.row.blue');
  assert.match(label(row), /alexandramontgomery/);
  const name = id('comparison.blue.name');
  assert.match(name.textContent!, /^ale.*…$/);
  assert.equal(Reflect.get(native(name), 'numberOfLines'), 1);
});

for (const width of [375, 440]) {
  for (const fontScale of [1, 1.8]) {
    test('tag discounts follow centered counts and general discounts appear once at ' + width + ', scale ' + fontScale, async t => {
      Object.assign(screen, {width, fontScale});
      const view = game();
      const luna = view.players[1];
      luna.cardDiscount = 1;
      luna.tags.space = 12;
      luna.tableau = [
        {name: 'Earth Catapult', discount: [{amount: 2}]},
        {name: 'Space Station', discount: [{tag: 'space', amount: 2}]},
        {name: 'Quantum Extractor', discount: [{tag: 'space', amount: 2}]},
        {name: 'Earth Office', discount: [{tag: 'earth', amount: 3}], savings: [{name: 'Earth Catapult', amount: 2}]},
      ];
      const {tap, id, text, main} = await draw(t, h(AllPlayers, {view, select: () => assert.fail()}));
      await tap('comparison.tags');
      assert.equal(text(id('comparison.blue.space')), '12−4');
      assert.equal(text(id('comparison.blue.earth')), '0−3');
      assert.equal(text(id('comparison.blue.science')), '1');
      assert.equal(text(id('comparison.green.space')), '0');
      assert.equal(text().split('All −3 M€').length, 2);
      assert.match(label(id('comparison.row.blue')), /All cards, 3 megacredits off/);
      assert.ok(main.querySelector('[aria-label*="Space 12, 4 megacredits off"]'));
      assert.ok(!main.querySelector('[aria-label*="0 megacredits off"]'));
      await tap('comparison.sort.space');
      assert.equal(order(main)[0], 'blue');
      await tap('comparison.overview');
      assert.doesNotMatch(text(), /All −3 M€/);
    });
  }
}

test('player names with order circles and the narrow switcher show selection without underlines', async t => {
  screen.width = 440;
  const view = game();
  const bar = () => h(PlayerSwitcher, {view, player: view.players[1], select() {}});
  const {id, render} = await draw(t, bar());
  for (const key of ['players.switch.blue', 'players.switch.green', 'players.all']) {
    assert.equal(native(id(key)).style.borderBottomWidth, undefined);
  }
  assert.equal(Reflect.get(native(id('players.switch.blue')), 'accessibilityState').selected, true);
  view.players[1].name = 'long_player_name';
  await render(bar());
  assert.equal(native(id('players.menu')).style.borderBottomWidth, undefined);
});

test('Board shows TR and hand once and leaves the breakdown behind the score', async t => {
  const view = game();
  const {text, tap, render} = await draw(t, h(BoardSummary, {view, player: view.thisPlayer}));
  assert.match(text(), /32 TR.*3 in hand.*40 VP/);
  assert.doesNotMatch(text(), /Rating|Cards 10|Score breakdown/);
  await tap('score.summary');
  assert.match(text(), /Score breakdown/);
  await render(h(BoardSummary, {view, roster: true, player: view.players[3]}));
  assert.match(text(), /35 TR.*3 in hand/);
  assert.doesNotMatch(text(), /Passed|Rating|Score breakdown/);
});

test('enlarged rival hand count shares the TR row above the tags', async t => {
  Object.assign(screen, {width: 375, fontScale: 1.6});
  const view = game();
  const {id} = await draw(t, h(BoardSummary, {view, player: view.players[1], roster: true}));
  const metrics = id('board.counts').parentElement!;
  assert.match(metrics.firstElementChild!.textContent!, /29 TR3 in hand/);
  assert.equal(metrics.childElementCount, 2);
});

test('tag sections keep the same column centers when only some tags have discounts', async t => {
  const view = game();
  view.players[1].tableau.push({name: 'Space Station', discount: [{tag: 'space', amount: 2}]});
  const {tap, id, render} = await draw(t, h(AllPlayers, {view, select() {}}));
  await tap('comparison.tags');
  for (const width of [375, 440]) {
    for (const fontScale of [1, 1.6]) {
      Object.assign(screen, {width, fontScale});
      await render(h(AllPlayers, {view, select() {}}));
      const widths = (suffix: string) => Array.from(id('comparison.reset' + suffix).parentElement!.children,
        node => native(node).style.width);
      assert.deepEqual(widths(''), widths('.1'));
    }
  }
});

test('Players updates positions and Passed with turn order in tabs and the picker', async t => {
  const view = game();
  screen.width = 440;
  const bar = () => h(PlayerSwitcher, {view, player: view.players.find(p => p.color === 'black'), select() {}});
  const {id, render, tap, text} = await draw(t, bar());
  assert.equal(text(id('players.switch.black')), 'Nova');
  assert.match(label(id('players.switch.black')), /Position 4 of 5, Passed/);
  view.players = [view.players[4], ...view.players.slice(0, 4)];
  view.game.passedPlayers = [];
  await render(bar());
  assert.equal(text(id('players.switch.black')), '5Nova');
  view.game.passedPlayers = ['black'];
  view.players[2].name = 'a_very_long_name';
  await render(bar());
  assert.ok(id('players.menu').querySelector('[data-id="seat.check"]'));
  await tap('players.menu');
  assert.equal(text(id('players.switch.black')), 'Nova35 TR');
  assert.ok(id('players.switch.black').querySelector('[data-id="seat.check"]'));
  assert.match(label(id('players.switch.black')), /Position 5 of 5, Passed/);
});

test('the player menu drops down below its button and closes without changing the player', async t => {
  screen.width = 375;
  const view = game();
  view.players[1].name = 'a_very_long_name';
  const visits: Array<string | undefined> = [];
  const bar = () => h(PlayerSwitcher, {view, player: view.players[1], select: (p?: PublicPlayer) => visits.push(p?.color)});
  const {id, tap, get, render} = await draw(t, bar());
  Object.assign(id('players.menu'), {measureInWindow: (done: (...frame: number[]) => void) => done(61, 150, 298, 44)});
  await tap('players.menu');
  const list = id('dropdown');
  assert.equal(native(list.parentElement!).style.paddingTop, 194);
  assert.equal(native(list).style.marginLeft, 61);
  assert.equal(native(list).style.width, 298);
  await tap(get('[aria-label="Close player list"]'));
  assert.ok(!id('dropdown'));
  assert.deepEqual(visits, []);
  for (const next of [{fontScale: 1.3}, {width: 440}]) {
    await tap('players.menu');
    assert.ok(id('dropdown'));
    Object.assign(screen, next);
    await render(bar());
    assert.ok(!id('dropdown'));
  }
});

test('Done returns to the expanded board breakdown after search', async t => {
  const view = table();
  view.game.gameOptions.showVP = 'all';
  const {id, text, tap} = await draw(t, session(view));
  await tap('tab.4');
  await tap('comparison.row.blue');
  const board = id('board.blue');
  const tool = (name: string) => board.querySelector<HTMLElement>('[data-id="' + name + '"]')!;
  await tap(tool('score.summary'));
  assert.match(text(board), /Score breakdown/);
  await tap(tool('filters.search'));
  await tap(tool('filters.done'));
  assert.match(text(board), /Score breakdown/);
});

test('dots and passed circles keep the same name column in every player table', async t => {
  const view = game();
  const page = () => h(AllPlayers, {view, select() {}});
  const {id, render, tap} = await draw(t, page());
  for (const [width, fontScale] of [[375, 1], [440, 1.6]]) {
    Object.assign(screen, {width, fontScale});
    await render(page());
    for (const mode of ['overview', 'resources', 'tags']) {
      await tap('comparison.' + mode);
      const mark = (color: string) => id('comparison.row.' + color).firstElementChild!.firstElementChild!;
      assert.ok(mark('black').querySelector('[data-id="seat.check"]'));
      assert.ok(!mark('red').querySelector('[data-id="seat.check"]'));
      assert.equal(native(mark('black')).style.width, native(mark('red')).style.width);
    }
  }
});
