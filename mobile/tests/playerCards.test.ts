import assert from 'node:assert/strict';
import {test} from 'node:test';
import React, {act, createElement as h} from 'react';
import {draw, measure, native, screen} from './draw.ts';
import type {PlayerView, PublicPlayer} from '../src/game.ts';

const {default: PlaySession} = await import('../src/PlaySession.tsx');
const {AccessibilityInfo} = await import('react-native');

function game() {
  const players: PublicPlayer[] = ['blue', 'red', 'yellow', 'green', 'black'].map((color, i) => ({
    color, name: ['Sol', 'lunar_cartographer', 'lunar_cartography', 'Iris', 'Nova'][i],
    megacredits: 25 + i, steel: 2, titanium: 3, plants: 1, energy: 4, heat: 0,
    steelValue: 2 + i, titaniumValue: 3 + i, megacreditProduction: -2 + i, steelProduction: 0,
    titaniumProduction: 1, plantProduction: 0, energyProduction: 11, heatProduction: 1,
    terraformRating: 20 + i, cardsInHandNbr: 1 + i, cardCost: 3, isActive: i === 1, actionsTakenThisRound: 0,
    tags: {science: 1}, tableau: [{name: ['Mine', 'Fish', 'Birds', 'Research', 'Sponsors'][i]}],
    victoryPointsBreakdown: {total: 32 + i, terraformRating: 20 + i, milestones: 0, awards: 0, greenery: 0,
      city: 0, victoryPoints: 12, detailsCards: [{cardName: 'source ' + color, victoryPoint: 12}]},
  }));
  return {color: 'blue', thisPlayer: players[0], players, cardsInHand: [{name: 'AI Central'}],
    preludeCardsInHand: [], draftedCards: [], dealtProjectCards: [],
    game: {phase: 'action', generation: 3, gameOptions: {showVP: 'yours', boardName: 'Tharsis'},
      temperature: 6, oxygenLevel: 13, oceans: 8, spaces: [], awards: [], milestones: [], passedPlayers: []},
  } as unknown as PlayerView;
}

function play(view: PlayerView, props: Partial<React.ComponentProps<typeof PlaySession>> = {}) {
  return h(PlaySession, {view, service: 'local', account: 'sol', table: 'one', title: 'Test game',
    busy: false, covered: false, save() {}, onActivity() {}, onBack() {}, onRematch() {}, clearPlacement() {},
    async onRefresh() {}, onPreviewFailure: () => assert.fail(), onPreview: () => assert.fail(),
    onSubmit: () => assert.fail('Browsing submitted a move'), ...props});
}

function props(element: Element) {
  return native(element) as ReturnType<typeof native> & {
    accessibilityState: {selected: boolean; disabled: boolean};
    onContentSizeChange: (width: number, height: number) => void;
    onFocus: (event: {currentTarget: Element}) => void;
    onChangeText: (value: string) => void;
    onScroll: (event: {nativeEvent: {contentOffset: {y: number}}}) => void;
    focusable: boolean;
  };
}
const label = (node: Element) => node.getAttribute('aria-label')!;

for (const width of [375, 440]) {
  test('five seats fit in turn order at ' + width + ' pt with distinct marks and full names', async t => {
    screen.width = width;
    const view = game();
    const {main, id, tap, text} = await draw(t, play(view));
    await tap('tab.2');
    const names = Array.from(main.querySelectorAll('[data-id^="seat."]'));
    assert.deepEqual(names.map(e => e.getAttribute('data-id')), view.players.map(p => 'seat.' + p.color));
    for (const [i, node] of names.entries()) {
      assert.ok(label(node).includes(view.players[i].name));
      assert.match(label(node), /Seat [1-5]/);
      assert.equal(props(node).accessibilityState.selected, i === 0);
      assert.ok(native(node).style.minHeight >= 44);
      assert.ok(native(node).style.width >= 44 && native(node).style.width * 5 <= width - 32);
    }
    assert.match(label(names[1]), /Active/);
    assert.match(text(), /Hand · 1Board · 1/);
    assert.ok(id('details.AI Central'));
    await tap('cards.side.board');
    assert.match(text(), /My board.*Compare.*20 TR.*1 in hand.*32 VP/);
    await tap('score.summary');
    await tap('score.victoryPoints');
    assert.match(text(), /source blue/);
    await tap('seat.red');
    assert.ok(!id('cards.side.hand') && !id('cards.side.board'));
    assert.doesNotMatch(text(), /AI CENTRAL|source blue|source red|33 VP|My board/);
    assert.ok(props(id('tab.4')).accessibilityState.selected);
    assert.match(text(), /lunar_cartographer.*21 TR.*2 in hand/);
    assert.ok(!id('board.red').querySelector('[data-id="score.summary"]'));
    assert.ok(id('details.Fish'));
    assert.equal(text(id('game.tr')), '20' + (width === 440 ? ' TR' : ''));
    assert.equal(text(id('game.vp')), '32 VP');
    assert.match(label(id('game.tr')), /your terraform rating 20/i);
    assert.match(label(id('game.vp')), /your.*32 victory points/i);
    await tap('tab.2');
    assert.ok(props(id('cards.side.board')).accessibilityState.selected);
    assert.match(text(), /source blue/);
  });
}

test('own stock stays pinned and public balances update separately and clear on a lost seat', async t => {
  const view = game();
  const {main, id, tap, render, text} = await draw(t, play(view));
  const stock = () => text(id('game.stock'));
  const own = /25-2×22\+0×33\+1/;
  await tap('tab.2');
  assert.match(stock(), own);
  await tap('seat.red');
  const balances = () => id('board.stock.red');
  assert.match(text(id('players.menu')), /lunar_cartographer/);
  assert.match(text(balances()), /26-1×32\+0×43\+1/);
  assert.equal(main.querySelectorAll('[aria-label*=", stock "]').length, 12);
  assert.ok(balances().querySelector('[aria-label*="Steel, stock 2, production +0"]'));
  const fresh = structuredClone(view);
  fresh.players[1].steelValue = 4;
  fresh.players[1].megacredits = 104;
  fresh.players[1].heatProduction = -5;
  await render(play(fresh));
  assert.match(text(balances()), /104-1×4.*0-5/);
  assert.match(stock(), own);
  const partial = structuredClone(fresh);
  Reflect.deleteProperty(partial.players[1], 'steelValue');
  Reflect.deleteProperty(partial.players[1], 'steelProduction');
  Reflect.deleteProperty(partial.players[1], 'megacredits');
  await render(play(partial));
  assert.doesNotMatch(text(balances()), /25|×2|undefined|NaN/);
  assert.ok(balances().querySelector('[aria-label*="Steel, stock 2, production unavailable"]'));
  await tap('players.menu');
  await tap('players.switch.yellow');
  assert.match(text(id('players.menu')), /lunar_cartography/);
  assert.match(text(id('board.stock.yellow')), /27\+0/);
  const changed = structuredClone(view);
  changed.players[2].name = 'Another';
  await render(play(changed));
  assert.ok(props(id('players.all')).accessibilityState.selected);
  assert.match(stock(), own);
  await render(play(view));
  assert.ok(props(id('players.all')).accessibilityState.selected);
  await tap('comparison.row.red');
  await render(play({...view, players: view.players.filter(p => p.color !== 'red')}));
  assert.match(stock(), own);
  assert.ok(!id('details.Fish') && !balances());
});

test('Cards opens even on an empty deal from the tab and waiting shortcut, then shows draft and Preludes', async t => {
  const view = game();
  view.game.phase = 'research';
  view.game.generation = 1;
  view.cardsInHand = [];
  view.thisPlayer.tableau = [];
  const {id, tap, text, get, render} = await draw(t, play(view));
  await tap(get('[aria-label="Cards"][data-role="button"]'));
  assert.match(text(), /No cards yet.*opening/);
  await tap('cards.return');
  await tap('tab.2');
  assert.match(text(), /Hand · 0Board · 0/);
  await tap('seat.red');
  assert.ok(id('details.Fish'));
  await tap('tab.2');
  await render(play({...view, preludeCardsInHand: [{name: 'Donation'}], draftedCards: [{name: 'Flooding'}]}));
  assert.match(text(), /Preludes.*Drafted/);
  assert.doesNotMatch(text(), /No cards yet/);
});

test('boards retain filters, discount sources and permitted scores without borrowing an action', async t => {
  const view = game();
  view.players[1].tableau.push({name: 'Mine', comparison: 2, savings: [{name: 'Earth Catapult', amount: 2}]});
  view.waitingFor = {type: 'or', title: 'Take your next action', buttonLabel: 'Choose',
    options: [{type: 'card', title: 'Use action', buttonLabel: 'Use', selectBlueCardAction: true, cards: [{name: 'Fish'}]}]};
  const {id, get, tap, render, text} = await draw(t, play(view));
  await tap('tab.2');
  await tap('seat.red');
  assert.match(text(), /Earth Catapult −2 M€/);
  assert.match(label(id('details.Mine')), /Current comparison 2/);
  assert.doesNotMatch(label(id('details.Fish')), /Action ready/);
  await tap('details.Fish');
  assert.doesNotMatch(text(get('aside')), /Use action/);
  await tap(get('[aria-label="Close details"]'));
  await tap(get('[data-id="board.red"] [data-id="filters.search"]'));
  await act(() => props(id('filters.query')).onChangeText('fish'));
  await tap('filters.done');
  await tap('players.menu');
  await tap('players.switch.yellow');
  assert.match(text(), /BIRDS/i);
  await tap('players.menu');
  await tap('players.switch.red');
  assert.match(text(), /1 of 2 board cards/);
  const all = structuredClone(view);
  all.requestId = 'next';
  all.game.gameOptions.showVP = 'all';
  await render(play(all));
  assert.match(text(), /33 VP/);
  assert.match(text(), /1 of 2 board cards/);
  await tap('score.summary');
  await tap('score.victoryPoints');
  assert.match(text(), /source red/);
  await render(play(view));
  assert.doesNotMatch(text(), /33 VP|source red/);
});

test('Compare ranks visible metrics and opens the corresponding board, Results still reaches every score', async t => {
  const view = game();
  const {id, get, render, tap, text} = await draw(t, play(view));
  await tap('tab.2');
  await tap('cards.side.board');
  await tap('board.compare');
  await tap('players.compare');
  assert.ok(!id('compare.vp'));
  await tap('compare.megacredits');
  const order = () => Array.from(get('aside').querySelectorAll('[data-id^="player."]'), label);
  assert.match(order()[0], /Nova.*29/);
  assert.doesNotMatch(order().join(), /33 VP|source red/);
  await tap('compare.reset');
  assert.match(order()[0], /Sol/);
  await tap('player.green');
  assert.ok(!get('aside'));
  assert.match(text(id('players.menu')), /Iris/);
  assert.match(text(id('game.stock')), /25-2/);
  await tap('tab.0');
  const end = structuredClone(view);
  end.game.phase = 'end';
  await render(play(end));
  await tap(get('[aria-label="View players"]'));
  assert.ok(id('comparison.sort.vp'));
  await tap('comparison.row.blue');
  assert.match(text(), /You.*32 VP.*Score breakdown/);
  await tap('players.menu');
  await tap('players.switch.green');
  assert.match(text(), /35 VP.*Score breakdown/);
  await tap('tab.0');
  await tap('player.red');
  assert.match(text(id('players.menu')), /lunar_cartographer/);
  assert.match(text(id('game.stock')), /25-2/);
});

test('renewing the turn retains a rival reader and tab, leaving or changing identities restores self', async t => {
  const view = game();
  let history = 0;
  const options = {onActivity: () => history++};
  const {id, get, render, tap, text} = await draw(t, play(view, options));
  await tap('tab.2');
  await tap('seat.red');
  await tap('details.Fish');
  const reader = text(get('aside'));
  assert.match(reader, /fish/i);
  const next = {...view, requestId: 'next', waitingFor: {type: 'option', title: 'New turn', buttonLabel: 'Pass'}};
  await render(play(next, options));
  assert.equal(text(get('aside')), reader);
  assert.equal(text(id('tab.0')), 'Turn');
  assert.match(label(id('tab.0')), /your turn/i);
  assert.match(text(id('players.menu')), /lunar_cartographer/);
  assert.match(text(id('game.stock')), /25-2/);
  await tap(get('[aria-label="Close details"]'));
  for (const tab of ['tab.0', 'tab.1', 'tab.3']) {
    await tap(tab);
    assert.match(text(id('game.stock')), /25-2/);
    await tap('tab.2');
    assert.ok(props(id('seat.blue')).accessibilityState.selected);
    await tap('seat.red');
  }
  assert.equal(history, 1);
  for (const key of ['service', 'account', 'table', 'color']) {
    const other = game();
    if (key === 'color') other.color = other.thisPlayer.color = 'purple';
    await render(play(other, {...options, [key]: 'other'}));
    await tap('tab.2');
    assert.ok(props(id('cards.side.hand')).accessibilityState.selected);
    await render(play(view, options));
    await tap('tab.2');
    assert.ok(props(id('seat.blue')).accessibilityState.selected);
    await tap('seat.red');
  }
});

test('large seat names scroll to the selected and keyboard focused seats', async t => {
  screen.fontScale = 2;
  const positions: number[] = [];
  const prototype = window.HTMLElement.prototype;
  const previous = prototype.scrollTo;
  Object.assign(prototype, {scrollTo: ({x}: {x: number}) => positions.push(x)});
  t.after(() => {prototype.scrollTo = previous;});
  const {id, tap} = await draw(t, play(game()));
  await tap('tab.2');
  assert.ok(id('cards.overflow'));
  await tap('seat.black');
  assert.ok(positions.at(-1)! > 0);
  await tap('tab.2');
  const first = id('seat.blue');
  props(first).onFocus({currentTarget: first});
  assert.equal(positions.at(-1), 0);
});

test('wide stats keep their units, matching pill spacing and checks for each target independently', async t => {
  const view = game();
  Object.assign(view.game, {generation: 12, temperature: -30, oxygenLevel: 14, oceans: 9});
  view.thisPlayer.terraformRating = 105;
  view.thisPlayer.victoryPointsBreakdown.total = 128;
  const {id, text, get, render} = await draw(t, play(view));
  for (const width of [375, 440]) {
    screen.width = width;
    await render(play(view));
    assert.match(text(), /12.*105.*128 VP.*-30°14%9\/9/);
    assert.match(label(id('game.phase')), /Test game, Generation 12/);
    assert.match(label(id('game.temperature')), /-30 degrees Celsius/);
    assert.doesNotMatch(label(id('game.temperature')), /complete/i);
    assert.match(label(id('game.oxygen')), /14 percent oxygen.*complete/i);
    assert.match(label(id('game.oceans')), /9 of 9 oceans.*complete/i);
    assert.equal(id('game.globals').querySelectorAll('[data-icon="checkmark-circle"]').length, 2);
    const widths = width === 375 ? [19, 34, 39, 40, 50, 49] : [37, 56, 39, 43, 55, 54];
    await act(() => ['phase', 'tr', 'vp', 'temperature', 'oxygen', 'oceans'].forEach((key, i) =>
      measure(id('game.' + key), widths[i], 20)));
    const left = native(id('game.tr').parentElement!).style;
    const right = native(id('game.globals')).style;
    assert.ok(left.gap > native(id('game.tr')).style.gap);
    assert.equal(left.gap, right.gap);
    const used = widths.reduce((sum, value) => sum + value, 0) + 4 * left.paddingHorizontal + 5 * left.gap;
    assert.ok(used <= width - 84 && used > width - 89);
    assert.ok(left.paddingHorizontal >= 5);
    assert.equal(left.paddingHorizontal, right.paddingHorizontal);
    assert.ok(!get('[aria-label="Game activity"]'));
  }
  view.game.gameOptions.showVP = 'none';
  await render(play(view));
  assert.ok(!id('game.vp'));
  assert.doesNotMatch(text(), /128 VP/);
});

test('Back stays fixed during overflow, focused stats scroll into view and delayed retry stays separate', async t => {
  screen.fontScale = 2;
  const view = game();
  view.game.generation = 12345;
  view.thisPlayer.terraformRating = 123456;
  let retries = 0;
  const {id, tap, text, get, render} = await draw(t, play(view));
  const row = id('game.stats');
  assert.ok(!row.contains(get('[aria-label="Back to games"]')));
  await act(() => props(row).onContentSizeChange(710, 54));
  assert.ok(id('game.overflow'));
  const positions: number[] = [];
  Object.assign(row, {getInnerViewRef: () => row, scrollTo: ({x}: {x: number}) => positions.push(x)});
  for (const key of ['phase', 'tr', 'vp', 'temperature', 'oxygen', 'oceans']) {
    const stat = id('game.' + key);
    assert.equal(props(stat).focusable, true);
    Object.assign(stat, {measureLayout: (_: Element, done: (x: number, y: number, w: number) => void) => done(600, 0, 78)});
    props(stat).onFocus({currentTarget: stat});
    assert.ok(positions.at(-1)! >= 390);
  }
  await render(play(view, {delayed: true, async onRefresh() { retries++; }}));
  assert.match(text(), /Updates delayed.*13%.*12345.*123456/);
  await tap(get('[aria-label="Updates delayed. Retry"]'));
  assert.equal(retries, 1);
  await render(play(view, {delayed: true, confirmMove() {}}));
  assert.ok(!get('[aria-label="Updates delayed. Retry"]'));
});

test('only observed completion announces, once across remounts and tab changes, rearmed after undo', async t => {
  const messages: string[] = [];
  const previous = AccessibilityInfo.announceForAccessibility;
  AccessibilityInfo.announceForAccessibility = message => messages.push(message);
  t.after(() => { AccessibilityInfo.announceForAccessibility = previous; });
  const view = game();
  const full = structuredClone(view);
  Object.assign(full.game, {temperature: 8, oxygenLevel: 14, oceans: 9});
  const {id, tap, render} = await draw(t, play(full));
  const count = () => messages.filter(m => m === 'Mars is terraformed!').length;
  assert.equal(count(), 0);
  await render(play(view));
  await tap('tab.2');
  await tap('seat.red');
  await render(play(full));
  assert.equal(count(), 1);
  assert.equal(id('game.globals').querySelectorAll('[data-icon="checkmark-circle"]').length, 3);
  await tap('tab.1');
  await render(play({...full, requestId: 'turn', waitingFor: {type: 'option', title: 'Pass', buttonLabel: 'Pass'}}));
  await render(play(full));
  assert.equal(count(), 1);
  const unknown = structuredClone(full);
  Reflect.deleteProperty(unknown.game, 'temperature');
  await render(play(unknown));
  assert.doesNotMatch(label(id('game.temperature')), /undefined|complete/i);
  await render(play(full));
  assert.equal(count(), 1);
  await render(play({...full, game: {...full.game, oceans: 8}}));
  await render(play(full));
  assert.equal(count(), 2);
  for (const scope of [{table: 'other'}, {account: 'other'}, {service: 'other'}]) {
    await render(play(view));
    await render(play(full, scope));
  }
  await render(null);
  await render(play(full));
  assert.equal(count(), 2);
});

test('the owner action shortcut keeps the original choice and a new decision clears the old draft', async t => {
  const view = game();
  view.thisPlayer.tableau = [{name: 'Fish'}];
  view.waitingFor = {type: 'or', title: 'Take your next action', buttonLabel: 'Choose',
    options: [{type: 'option', title: 'Pass for this generation', buttonLabel: 'Pass'},
      {type: 'card', title: 'Use action', buttonLabel: 'Use', selectBlueCardAction: true, cards: [{name: 'Fish'}]}]};
  const saved: number[] = [];
  const {id, get, tap, render, text} = await draw(t, play(view, {save: turn => saved.push(turn.draft.index!)}));
  await tap('tab.2');
  await tap('cards.side.board');
  await tap(get('[data-id="board.blue"] [data-id="details.Fish"]'));
  await tap('card.start');
  assert.deepEqual(saved, [1]);
  assert.ok(props(id('tab.0')).accessibilityState.selected);
  await tap('tab.2');
  await tap(get('[data-id="board.blue"] [data-id="details.Fish"]'));
  assert.match(text(), /Resume Fish/);
  await render(play({...view, requestId: 'changed'}));
  assert.ok(!id('card.start'));
  await tap(get('[data-id="board.blue"] [data-id="details.Fish"]'));
  assert.match(text(), /Review action/);
  assert.doesNotMatch(text(), /Resume Fish/);
});

test('All opens the owner board without changing the previous Hand in Cards', async t => {
  const {id, tap, text} = await draw(t, play(game()));
  await tap('tab.2');
  await tap('seat.red');
  await tap('players.all');
  await tap('comparison.row.blue');
  assert.ok(props(id('tab.4')).accessibilityState.selected);
  assert.ok(id('board.blue') && id('details.Mine') && !id('board.stock.blue'));
  assert.match(text(id('game.stock')), /25-2/);
  await tap('tab.2');
  assert.ok(props(id('cards.side.hand')).accessibilityState.selected);
});

test('a vanished public board loses its reader and filters, including on a renewed decision', async t => {
  const view = game();
  const {id, tap, get, render, text} = await draw(t, play(view));
  await tap('tab.2');
  await tap('seat.red');
  await tap(get('[data-id="board.red"] [data-id="filters.search"]'));
  await act(() => props(id('filters.query')).onChangeText('fish'));
  await tap('filters.done');
  await tap('details.Fish');
  assert.ok(get('aside'));
  await render(play({...view, requestId: 'new', players: view.players.filter(p => p.color !== 'red')}));
  assert.ok(!get('aside'));
  assert.match(text(id('game.stock')), /25-2/);
  await render(play(view));
  await tap('comparison.row.red');
  assert.ok(!get('aside'));
  assert.ok(!id('filters.remove.query'));
});

test('two public boards restore their own scroll offsets after the turn remounts', async t => {
  const view = game();
  const {id, get, tap, render} = await draw(t, play(view));
  const seats = [['red', 'Fish', 170], ['yellow', 'Birds', 125]] as const;
  await tap('tab.2');
  for (const [seat, , y] of seats) {
    if (id('players.menu')) {
      await tap('players.menu');
      await tap('players.switch.' + seat);
    } else await tap('seat.' + seat);
    props(id('board.' + seat)).onScroll({nativeEvent: {contentOffset: {y}}});
  }
  await render(play({...view, requestId: 'next'}));
  for (const [seat, name, y] of seats) {
    if (id('players.menu')) {
      await tap('players.menu');
      await tap('players.switch.' + seat);
    } else await tap('seat.' + seat);
    const offsets: number[] = [];
    const scroll = id('board.' + seat);
    Object.assign(scroll, {getInnerViewRef: () => scroll, scrollTo: ({y}: {y: number}) => offsets.push(y)});
    const cell = get('[data-id="board.' + seat + '"] [data-id="details.' + name + '"]').parentElement!.parentElement!.parentElement!;
    Object.assign(cell.parentElement!, {measureLayout: (_: Element, done: (x: number, y: number) => void) => done(0, 120)});
    await act(() => measure(cell, native(cell).style.width, 210));
    assert.deepEqual(offsets, [y]);
  }
});

test('Players opens public boards, preserves the hand, and returns to the roster after a renewed turn', async t => {
  const view = game();
  const {id, get, render, tap, text} = await draw(t, play(view));
  assert.equal(text(id('game.tabs')), 'TurnMarsCardsPlayersHistory');
  await tap('tab.2');
  await tap(get('[data-id="cards.hand"] [data-id="filters.search"]'));
  await act(() => props(id('filters.query')).onChangeText('central'));
  await tap('filters.done');
  await tap('tab.4');
  await tap('players.menu');
  assert.match(label(id('players.switch.red')), /lunar_cartographer.*21 TR/);
  assert.doesNotMatch(text(), /33 VP/);
  await tap('players.switch.red');
  assert.ok(props(id('tab.4')).accessibilityState.selected);
  assert.match(text(id('players.menu')), /lunar_cartographer/);
  assert.match(text(id('game.stock')), /25-2/);
  assert.match(text(), /21 TR.*2 in hand/);
  assert.doesNotMatch(text(), /33 VP/);
  await tap('details.Fish');
  assert.doesNotMatch(text(get('aside')), /Use action/);
  await tap(get('[aria-label="Close details"]'));
  await render(play({...view, requestId:'next', waitingFor:{type:'option', title:'New turn', buttonLabel:'Pass'}}));
  assert.match(label(id('tab.0')), /your turn/i);
  assert.match(text(id('players.menu')), /lunar_cartographer/);
  assert.match(text(id('game.stock')), /25-2/);
  await tap('players.all');
  assert.match(text(id('game.stock')), /25-2/);
  await tap('comparison.row.blue');
  assert.match(text(), /You.*20 TR/);
  await tap('tab.2');
  assert.ok(props(id('cards.side.hand')).accessibilityState.selected);
  assert.ok(id('filters.remove.query'));
  assert.equal(text(get('[aria-label="Edit search central"]')), '“central”');
});

test('live ranking moves whole cards, keeps details independent, and submits the locked order exactly once', async t => {
  const view = game();
  view.game.phase='drafting';
  view.requestId='first';
  const cards=['Mine','AI Central','Giant Ice Asteroid','Media Archives'];
  view.waitingFor={type:'rankPack',title:'Rank your top pick first',buttonLabel:'Lock pack',index:0,total:3,
    generation:3,cards:cards.map(name=>({name}))};
  const submissions: unknown[]=[];
  const options={onSubmit:(action:unknown)=>submissions.push(action)};
  const {id,tap,text,render,get}=await draw(t,play(view,options));
  const order=()=>Array.from(id('ranking.grid').querySelectorAll('[data-id^="rank."]'), el=>el.getAttribute('data-id')!.slice(5));
  const rank=(i:number)=>tap('rank.'+cards[i]);
  await rank(3);
  await rank(1);
  assert.deepEqual(order(),[cards[3],cards[1],cards[0],cards[2]]);
  await tap('ranking.lock');
  assert.equal(submissions.length,0);
  await tap('tab.4');
  assert.ok(id('board.red') && id('players.menu'));
  await tap('tab.0');
  assert.match(text(),/2 of 4 ranked/);
  await rank(0);
  await rank(2);
  await rank(3);
  await tap('details.AI Central');
  assert.ok(get('aside'));
  await tap(get('[aria-label="Close details"]'));
  assert.match(text(),/Swap Media Archives/);
  await rank(2);
  assert.deepEqual(order(),[cards[2],cards[1],cards[0],cards[3]]);
  await tap('ranking.undo');
  const expected=[cards[3],cards[1],cards[0],cards[2]];
  assert.deepEqual(order(),expected);
  const submit=native(id('ranking.lock')) as unknown as {onPress:(e:{nativeEvent:{timestamp:number}})=>void};
  const start = Date.now() + 1000;
  await act(()=>{for(const timestamp of [start,start+10]) submit.onPress({nativeEvent:{timestamp}})});
  assert.deepEqual(submissions,[{type:'rankPack',generation:3,index:0,cards:expected}]);
  await render(play({...view,requestId:'second',waitingFor:{...view.waitingFor,index:1}},options));
  assert.match(text(),/Pack 2 of 3.*0 of 4 ranked/);
});
