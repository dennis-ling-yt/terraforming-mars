import assert from 'node:assert/strict';
import {test} from 'node:test';
import {act, createElement as h} from 'react';
import {draw, measure, native, screen} from './draw.ts';
import type {PlayerView, PublicPlayer} from '../src/game.ts';

const {BoardSummary, PlayerComparison, PlayerSwitcher, Seats} = await import('../src/Players.tsx');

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
  const {main, id, tap, text} = await draw(t, h(PlayerComparison, {view, select: p => {picked = p;}}));
  const seats = view.players.map(p => p.color);
  assert.deepEqual(order(main), seats);
  assert.match(label(id('comparison.row.blue')), /Luna.*Active.*Cards in hand 3.*Projects played 1/);
  assert.match(text(id('comparison.row.black')), /NovaPassed/);
  await tap('comparison.sort.tr');
  assert.equal(order(main)[0], 'black');
  await tap('comparison.reset');
  assert.deepEqual(order(main), seats);
  await tap('comparison.stock');
  await tap('comparison.sort.steel');
  const steel = ['yellow', 'red', 'green', 'black', 'blue'];
  assert.deepEqual(order(main), [...steel, ...steel]);
  for (const button of main.querySelectorAll('[data-id^="comparison.sort."]')) {
    assert.ok(native(button).style.minWidth >= 44 && native(button).style.minHeight >= 44);
  }
  await tap('comparison.row.yellow');
  assert.equal(picked, view.players[4]);
  await tap('comparison.production');
  assert.deepEqual(order(main), [...seats, ...seats]);
  assert.match(text(), /M€ production excludes TR/);
  assert.match(label(id('comparison.row.yellow')), /M€ production -1.*Steel production \+5/);
  await tap('comparison.sort.steel');
  assert.equal(order(main)[0], 'black');
  await tap('comparison.sort.steel');
  assert.deepEqual(order(main), [...seats, ...seats]);
  assert.deepEqual(view.players.map(p => p.color), seats);
});

test('one sort orders both tag sections, using the raw counts and keeping wild and events separate', async t => {
  const view = game();
  let picked: PublicPlayer | undefined;
  const {main, id, tap} = await draw(t, h(PlayerComparison, {view, select: p => {picked = p;}}));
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
  const page = (showVP: string, phase = 'action') => h(PlayerComparison, {
    select() {}, view: {...view, game: {...view.game, phase, gameOptions: {...view.game.gameOptions, showVP}}},
  });
  const {main, tap, render, id} = await draw(t, page('all'));
  await tap('comparison.sort.vp');
  assert.equal(order(main)[0], 'yellow');
  assert.match(label(id('comparison.row.yellow')), /Victory points 44/);
  await render(page('yours'));
  assert.deepEqual(order(main), view.players.map(p => p.color));
  assert.doesNotMatch(main.innerHTML, /comparison.sort.vp|Victory points|44 VP/);
  await render(page('yours', 'end'));
  assert.ok(id('comparison.sort.vp'));
  assert.match(label(id('comparison.row.yellow')), /Victory points 44/);
});

test('the pinned player bar opens short names directly and distinguishes long names in a sheet', async t => {
  screen.width = 375;
  const view = game();
  const visits: Array<string | undefined> = [];
  const select = (p?: PublicPlayer) => visits.push(p?.color);
  const bar = () => h(PlayerSwitcher, {view, player: view.players[1], select});
  const {id, tap, render, text, get} = await draw(t, bar());
  assert.equal(text(), 'AllYouLunaSolNovaKai');
  await tap('players.switch.yellow');
  await tap('players.all');
  assert.deepEqual(visits, ['yellow', undefined]);
  view.players[1].name = 'MoonWalker_27';
  view.players[2].name = 'MoonWalker_29';
  await render(bar());
  await tap('players.menu');
  assert.match(text(get('aside')), /MoonWalker_27.*29 TR.*MoonWalker_29.*26 TR/);
  await tap('players.switch.green');
  assert.equal(visits.at(-1), 'green');
  assert.ok(!get('aside'));
});

test('Cards removes visible ratings under names and the Players summary includes the right inventory and score', async t => {
  const view = game(), player = view.players[1];
  const props = {view, player, select() {}};
  const {render, text, id, tap} = await draw(t, h(Seats, props));
  assert.equal(text(id('seat.blue')), 'Luna');
  await render(h(BoardSummary, {...props, roster: true}));
  assert.doesNotMatch(text(), /Luna|Resources/);
  assert.match(text(), /29 TR.*Active · 3 in hand/);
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

test('Players opens a rival, keeps personal stock, and restores each search through a turn change', async t => {
  const view = table();
  const {tap, id, text, render} = await draw(t, session(view));
  await tap('tab.4');
  assert.ok(id('details.Fish') && id('details.Mine'));
  assert.doesNotMatch(text(id('game.stock')), /Luna/);
  assert.match(text(id('game.stock')), /38/);
  const board = (seat: string, key: string) => id('board.' + seat).querySelector<HTMLElement>('[data-id="' + key + '"]')!;
  const luna = (key: string) => board('blue', key);
  await tap(luna('filters.search'));
  await act(() => (native(luna('filters.query')) as unknown as {onChangeText: (s: string) => void}).onChangeText('fish'));
  await tap(luna('filters.done'));
  assert.ok(luna('details.Fish') && !luna('details.Mine'));
  await tap('players.switch.green');
  assert.ok(board('green', 'details.Birds') && !board('green', 'filters.remove.query'));
  assert.match(text(), /Sol.*26 TR/);
  await tap('players.switch.blue');
  assert.ok(luna('filters.remove.query') && !luna('details.Mine'));
  await tap('tab.2');
  assert.ok(id('details.AI Central'));
  await tap('tab.4');
  await render(session({...view, requestId: 'next', players: [...view.players].reverse()}));
  assert.ok(luna('filters.remove.query') && luna('details.Fish') && !luna('details.Mine'));
  assert.match(text(), /Luna.*29 TR/);
  await tap('players.all');
  assert.ok(!id('comparison.sort.vp'));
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
  await tap('comparison.stock');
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
      assert.equal(text(id('players.switcher')), 'AllYouLunaSol');
      await tap('players.switch.' + seat);
      assert.match(text(id('board.' + seat)), /TR/);
    }
  });
}

test('opening cards start expanded, stay separate when sorted and collapse per player', async t => {
  const view = table();
  view.players[1].tableau = [{name: 'Mine'}, {name: 'Inventrix'}, {name: 'Donation'}, {name: 'Supply Drop'}];
  view.players[2].tableau = [{name: 'Birds'}, {name: 'CrediCor'}];
  const {tap, id, text, render} = await draw(t, session(view));
  await tap('tab.4');
  const element = (color: string, key: string) =>
    id('board.' + color).querySelector<HTMLElement>('[data-id="' + key + '"]')!;
  const luna = (key: string) => element('blue', key);
  assert.equal(text(id('players.switch.blue')), 'Luna');
  assert.doesNotMatch(text(id('board.blue')), /Luna/);
  assert.equal(text(luna('board.opening')), 'Inventrix · 2 PreludesHide cards');
  const opening = ['Inventrix', 'Donation', 'Supply Drop'];
  function checkOrder() {
    const played = luna('board.tags');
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
  await tap(luna('filters.done'));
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

test('the same long name can fit alone or need a menu in a crowded row', async t => {
  screen.width = 320;
  const view = game();
  view.players[1].name = 'Alexander';
  const bar = () => h(PlayerSwitcher, {view, player: view.players[1], select() {}});
  const {id, render, text} = await draw(t, bar());
  assert.match(text(id('players.menu')), /Alexander/);
  view.players = view.players.slice(0, 2);
  await render(bar());
  assert.equal(text(id('players.switch.blue')), 'Alexander');
  await act(() => measure(id('players.measure.Alexander'), 224, 16));
  assert.ok(id('players.menu'));
  await act(() => measure(id('players.measure.Alexander'), 76, 16));
  assert.ok(id('players.switch.blue') && !id('players.menu'));
});

test('Cards keeps both suffixes, then uses a grid on a narrower phone without changing seat targets', async t => {
  const view = game();
  view.players[1].name = 'martian_researcher_1';
  view.players[2].name = 'martian_researcher_2';
  const visits: string[] = [];
  const bar = () => h(Seats, {view, player: view.thisPlayer, select: p => visits.push(p.color)});
  screen.width = 393;
  const {id, tap, text, render} = await draw(t, bar());
  await act(() => {
    [24, 130, 133, 31, 19].forEach((n, i) => measure(id('cards.measure.' + i), n, 16));
    [24, 76, 80, 31, 19].forEach((n, i) => measure(id('cards.measure.wrap' + i), n, 32));
  });
  assert.ok(!id('cards.rivals') && !id('cards.overflow'));
  assert.equal(text(id('seat.blue')), 'martian_\nresearcher_1');
  assert.equal(text(id('seat.green')), 'martian_\nresearcher_2');
  const sizes = view.players.map(p => native(id('seat.' + p.color)).style.width);
  assert.ok(sizes.every(w => w >= 44));
  assert.equal(sizes.reduce((a, b) => a + b) + 4 * 2, 393 - 32);
  await tap('seat.blue');
  screen.width = 375;
  await render(bar());
  assert.ok(id('cards.rivals') && !id('cards.overflow'));
  assert.match(label(id('seat.green')), /^martian_researcher_2, Seat /);
  assert.equal(id('cards.rivals').firstElementChild!.children.length, 2);
  assert.equal(id('cards.rivals').lastElementChild!.children.length, 2);
  await tap('seat.green');
  await tap('seat.red');
  assert.deepEqual(visits, ['blue', 'green', 'red']);
  screen.width = 440;
  await render(bar());
  assert.ok(!id('cards.rivals') && !id('cards.overflow'));
});

test('a four-player grid anchors You and gives the last rival both columns in turn order', async t => {
  screen.width = 320;
  const view = game();
  view.players = [view.players[1], view.players[2], view.players[0], view.players[3]];
  view.players.forEach((p, i) => {if (p !== view.thisPlayer) p.name = 'w'.repeat(19) + i;});
  const visits: string[] = [];
  const {id, tap, text} = await draw(t, h(Seats, {view, player: view.thisPlayer, select: p => visits.push(p.color)}));
  await act(() => {
    view.players.forEach((p, i) => {
      measure(id('cards.measure.' + i), p === view.thisPlayer ? 24 : 198, 16);
      measure(id('cards.measure.wrap' + i), p === view.thisPlayer ? 24 : 100, 32);
    });
  });
  const grid = id('cards.rivals');
  assert.ok(!grid.contains(id('seat.red')));
  assert.equal(text(id('seat.red')), 'You');
  assert.deepEqual(Array.from(grid.querySelectorAll('button'), e => e.dataset.id), ['seat.blue', 'seat.green', 'seat.black']);
  assert.equal(native(id('seat.black')).style.width, 2 * native(id('seat.green')).style.width + 2);
  assert.equal(text(id('seat.black')), view.players[3].name);
  await tap('seat.black');
  assert.deepEqual(visits, ['black']);
});

test('accessibility text keeps the full name and a focusable scrolling row when two lines exceed the grid', async t => {
  screen.width = 375;
  screen.fontScale = 2;
  const view = game();
  view.players[1].name = 'martian_researcher_1';
  const {id, text} = await draw(t, h(Seats, {view, player: view.thisPlayer, select() {}}));
  await act(() => {
    view.players.forEach((_, i) => {
      measure(id('cards.measure.' + i), i === 1 ? 260 : 55, 32);
      measure(id('cards.measure.wrap' + i), i === 1 ? 152 : 55, 64);
    });
  });
  assert.ok(id('cards.overflow') && !id('cards.rivals'));
  assert.equal(text(id('seat.blue')).replace('\n', ''), view.players[1].name);
  assert.ok(native(id('seat.blue')).style.width >= 152 + 24);
  assert.equal(Reflect.get(native(id('cards.seats')), 'snapToInterval'), native(id('seat.blue')).style.width + 2);
});

test('comparison reserves the player column after sizing every numeric header and matching cell', async t => {
  const view = game();
  view.players[1].name = 'martian_researcher_1';
  view.players[2].name = 'martian_researcher_2';
  const page = () => h(PlayerComparison, {view, select() {}});
  const {id, render, tap} = await draw(t, page());
  for (const [width, fontScale, across] of [[320, 1, 3], [375, 1, 6], [393, 1, 6], [440, 1, 6], [393, 1.5, 3], [393, 2, 2]]) {
    Object.assign(screen, {width, fontScale});
    await render(page());
    for (const mode of ['overview', 'stock', 'production', 'tags']) {
      await tap('comparison.' + mode);
      const count = mode === 'overview' ? 4 : mode === 'tags' ? 12 : 6;
      const groupSize = mode === 'overview' && fontScale === 1 ? 4 : across;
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
        if (width === 393 && fontScale === 1 && groupSize === 6) assert.equal(remaining, 97);
      }
      assert.ok(!id('comparison.reset.' + groups));
    }
  }
});
