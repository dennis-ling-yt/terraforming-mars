import {openBoard} from './openBoard.ts';
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createRequire} from 'node:module';
import {c, display, size} from '../src/design.ts';
import {seatNumber} from '../src/game.ts';
import React, {act, createElement as h} from 'react';
import {draw, measure, native, screen} from './draw.ts';
import type {PlayerView, PublicPlayer} from '../src/game.ts';

const {nameWidths} = createRequire(import.meta.url)('../scripts/face.cjs');
const {GameHeader} = await import('../src/GameHeader.tsx');
const {AllPlayers} = await import('../src/PlayerComparison.tsx');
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

test('one header roster opens resources from every tab with an owner', async t => {
  const view = game();
  const {id, main, tap, render, text} = await draw(t, play(view));
  const check = () => {
    const row = id('cards.seats');
    assert.equal(main.querySelectorAll('[data-id^="seat."]').length, 5);
    assert.ok(row.parentElement!.nextElementSibling === id('game.stock'));
    assert.ok(!row.closest('[aria-hidden="true"]') && !id('cards.scroll').contains(row));
    for (const seat of view.players) {
      const node = id('seat.' + seat.color);
      assert.equal(node.dataset.role, 'button');
      assert.equal(typeof Reflect.get(native(node), 'onPress'), 'function');
      assert.equal(Reflect.get(native(node), 'accessibilityState').expanded, false);
      assert.ok(!id('game.underline'));
      assert.ok(native(node).style.width >= 44);
      assert.doesNotMatch(label(node), /Showing resources/);
      assert.match(label(node), new RegExp('Seat ' + seatNumber(seat.color) + '.*' + seat.terraformRating + ' TR'));
      assert.equal(native(node).style.minHeight, 44);
    }
  };
  check();
  await tap('tab.2');
  check();
  const stale = Reflect.get(native(id('seat.green')), 'onPress');
  const hand = id('cards.scroll');
  await tap('seat.red');
  assert.ok(id('stock.table') && id('stock.row.red'));
  assert.ok(id('cards.scroll') === hand && props(id('tab.2')).accessibilityState.selected);
  await tap('game.stock');
  await openBoard(tap, 'red');
  assert.ok(!id('cards.seats') && id('players.switcher'));
  await render(play(view, {covered: true}));
  assert.ok(id('players.switcher').closest('[aria-hidden="true"]'));
  await act(() => {stale();});
  assert.match(text(id('players.menu')), /lunar_cartographer/);
  assert.match(text(id('game.stock')), /^25-2/);
  await render(play(view));
  await tap('tab.2');
  check();
  for (const tab of [1, 3, 0]) {
    await tap('tab.' + tab);
    check();
    assert.match(text(id('game.stock')), /^25-2/);
  }
});

test('only the owner score follows inspection, public scores disappear again after end or undo', async t => {
  const view = game();
  view.players = view.players.slice(0, 2);
  view.thisPlayer = structuredClone(view.thisPlayer);
  view.thisPlayer.victoryPointsBreakdown.total = 0;
  view.players[0].victoryPointsBreakdown.total = 712;
  view.players[1].victoryPointsBreakdown.total = 813;
  const {id, tap, text, render} = await draw(t, play(view));
  await tap('tab.2');
  await openBoard(tap, 'red');
  assert.doesNotMatch(text(), /712|813/);
  await tap('tab.2');
  const row = () => text(id('cards.seats'));
  const spoken = () => ['blue', 'red'].map(color => label(id('seat.' + color))).join();
  assert.match(row(), /You20 TR/);
  assert.match(spoken(), /Sol \(you\)/);
  assert.doesNotMatch(spoken(), /victory points/);
  assert.equal(label(id('game.ownScore')), 'Your score, 0 victory points');
  assert.doesNotMatch(row() + spoken(), /712|813/);
  assert.ok(!id('game.tr') && !id('game.vp'));
  const next = structuredClone(view);
  next.game.gameOptions.showVP = 'all';
  await render(play(structuredClone(next)));
  assert.equal(text(id('game.scoreKey')), 'TR / VP');
  assert.match(row(), /20 \/ 0.*21 \/ 813/);
  assert.doesNotMatch(row() + spoken(), /712/);
  next.game.gameOptions.showVP = 'none';
  await render(play(structuredClone(next)));
  assert.ok(!id('game.scoreKey'));
  assert.doesNotMatch(row() + spoken(), /VP|victory|\/|712|813/);
  next.game.phase = 'end';
  await render(play(structuredClone(next)));
  assert.match(row(), /20 \/ 712.*21 \/ 813/);
  assert.deepEqual(spoken().match(/\d+ (?:victory points|VP)/g), ['712 victory points', '813 victory points']);
  await render(play(view));
  assert.doesNotMatch(row() + spoken(), /712|813/);
});

test('narrow seats distinguish wide matching prefixes and a rival named you', async t => {
  screen.width = 375;
  const view = game();
  view.game.gameOptions.showVP = 'all';
  view.players[1].name = 'wwest_outpost';
  view.players[2].name = 'wwind_farm';
  view.players[3].name = 'you';
  const {id, tap, text} = await draw(t, play(view));
  assert.notEqual(text(id('order.ring.red').nextElementSibling as HTMLElement), text(id('order.ring.yellow').nextElementSibling as HTMLElement));
  await tap('tab.2');
  await openBoard(tap, 'green');
  assert.ok(id('board.green'));
  await tap('tab.2');
  assert.match(text(id('seat.blue')), /^1You20/);
  assert.match(text(id('seat.green')), /^42 you23/);
  assert.match(label(id('seat.green')), /^you, Seat 2, /);
  assert.match(label(id('seat.red')), /^wwest_outpost, Seat 1/);
});

test('a shortened rival name cannot resemble You', async t => {
  const view = game();
  view.game.gameOptions.showVP = 'all';
  view.players[3].name = 'Youssef';
  const {id, text} = await draw(t, play(view));
  assert.doesNotMatch(id('order.ring.green').nextElementSibling!.textContent!, /^You(?:…|\d)/i);
  assert.match(label(id('seat.green')), /^Youssef, Seat 2/);
});

test('a header with an obsolete owner cannot show that player’s private data', async t => {
  const view = game();
  const owner = view.thisPlayer;
  view.players = [{...owner, name: 'Borealis'}];
  const {id, text} = await draw(t, h(GameHeader, {view, player: owner, title: 'Test', busy: false, onBack() {}}));
  assert.ok(!id('game.stock'));
  assert.equal(text(id('seat.blue')), 'Borealis20 TR');
  assert.doesNotMatch(label(id('seat.blue')), /you|victory|resources/i);
});

test('same-color replacements never receive private scores, resources or ownership', async t => {
  const view = game();
  view.thisPlayer = structuredClone(view.thisPlayer);
  view.thisPlayer.victoryPointsBreakdown.total = 915;
  view.thisPlayer.megacredits = 919;
  view.players[0].name = 'Replacement';
  view.players[0].victoryPointsBreakdown.total = 817;
  const {id, tap, render, text, main} = await draw(t, play(view));
  await tap('tab.2');
  for (const mode of ['yours', 'all', 'end'] as const) {
    if (mode === 'end') {
      view.game.phase = 'end';
      view.game.gameOptions.showVP = 'none';
    } else view.game.gameOptions.showVP = mode;
    await render(play(structuredClone(view)));
    const seat = id('seat.blue');
    assert.equal(seat.dataset.role, 'text');
    assert.equal(props(seat).accessibilityState, undefined);
    assert.ok(!id('game.underline'));
    assert.ok(!id('game.stock') && !id('game.ownScore'));
    assert.ok(!main.querySelector('[data-id^="seat."][data-role="tab"]'));
    assert.match(label(seat), /Replacement, Seat 4/);
    const output = text(id('cards.seats')) + label(seat) + text(id('game.stats'));
    assert.doesNotMatch(output, /915|919|you|showing resources/i);
    if (mode === 'yours') assert.doesNotMatch(output, /817|VP|victory/);
    else {
      assert.match(text(seat), /20 \/ 817/);
      assert.match(label(seat), /817 victory points/);
    }
    assert.match(text(), /Hand unavailable/);
    assert.ok(!id('cards.hand') && !id('details.AI Central'));
    await tap('cards.side.board');
    assert.ok(id('board.red') && !id('card.start'));
    assert.ok(!id('score.summary') && !text().includes('915'));
    assert.ok(!id('board.compare'));
    await tap('tab.4');
    assert.doesNotMatch(label(id('comparison.row.blue')), /915|\(you\)/);
    assert.ok(props(id('comparison.row.blue')).accessibilityState.disabled);
    await tap('tab.2');
  }
  await tap('cards.return');
  assert.doesNotMatch(text(), /You finished|You tied|\(you\)|915/);
  assert.match(label(id('player.blue')), /Replacement.*817 VP/);
  await render(play({...game(), players: []}));
  assert.ok(!id('game.stock') && !id('cards.seats'));
});

test('Compare never labels a replacement as the owner or sorts by the former private score', async t => {
  const view = game();
  view.thisPlayer = structuredClone(view.thisPlayer);
  view.thisPlayer.victoryPointsBreakdown.total = 915;
  view.players[0].name = 'Replacement';
  view.players[0].victoryPointsBreakdown.total = 8;
  view.game.gameOptions.showVP = 'all';
  const {id, tap, text, render, main} = await draw(t, h(AllPlayers, {view, select: () => assert.fail()}));
  const first = id('comparison.row.blue');
  assert.doesNotMatch(text() + label(first), /915|\(you\)/);
  await tap('comparison.sort.vp');
  const rows = Array.from(main.querySelectorAll('[data-id^="comparison.row."]'));
  assert.ok(rows.at(-1) === first);
  assert.match(label(first), /Victory points 8$/);
  view.players[0].name = 'New name';
  await render(h(AllPlayers, {view, select: () => assert.fail()}));
  assert.ok(!first.isConnected, 'a pending press must not transfer to a replacement');
});

test('a quick second score tap closes the table and presses nothing behind it', async t => {
  screen.fontScale = 1.6;
  const view = game();
  view.game.gameOptions.showVP = 'all';
  const {id, tap, main} = await draw(t, play(view));
  await tap('tab.2');
  assert.ok(id('cards.overflow'));
  const event = (pageX: number, ms: number) => ({nativeEvent: {pageX, pageY: 103, timestamp: 8900 + ms}});
  await act(() => Reflect.get(native(id('seat.yellow')), 'onPress')(event(283, 0)));
  assert.ok(id('stock.row.yellow') && props(id('tab.2')).accessibilityState.selected);
  const blocked = Reflect.get(native(main.firstElementChild!), 'onStartShouldSetResponderCapture');
  assert.ok(!blocked(event(283, 105)));
  await act(() => Reflect.get(native(id('seat.yellow')), 'onPress')(event(283, 105)));
  assert.ok(!id('stock.row.yellow') && props(id('tab.2')).accessibilityState.selected);
});

test('a stock refresh leaves a manually scrolled seat row alone', async t => {
  screen.fontScale = 1.6;
  const view = game();
  view.game.gameOptions.showVP = 'all';
  const {id, tap, render} = await draw(t, play(view));
  await tap('tab.2');
  assert.ok(id('cards.overflow'));
  Object.assign(id('cards.seats'), {scrollTo: () => assert.fail('Moved the seat row during refresh')});
  const next = structuredClone(view);
  next.players[4].steel++;
  await render(play(next));
});

test('a renamed rival or a change of row role cannot inherit keyboard focus', async t => {
  screen.fontScale = 1.6;
  const view = game();
  view.game.gameOptions.showVP = 'all';
  const {id, tap, render} = await draw(t, play(view));
  await tap('tab.2');
  let x = 0;
  Object.assign(id('cards.seats'), {scrollTo: (position: {x: number}) => {x = position.x;}});
  const focus = () => props(id('seat.black')).onFocus({currentTarget: id('seat.black')});
  focus();
  assert.ok(x > 0);
  const next = structuredClone(view);
  next.players[4].name = 'New rival';
  await render(play(next));
  assert.equal(x, 0);
  focus();
  assert.ok(x > 0);
  await tap('tab.0');
  assert.equal(x, 0);
});

for (const width of [375, 440]) {
  test('all five public scores fit with the key and intact numbers at ' + width, async t => {
    screen.width = width;
    const view = game();
    view.game.gameOptions.showVP = 'all';
    view.players[2].victoryPointsBreakdown.total = 107;
    view.players[4].victoryPointsBreakdown.total = 0;
    const {id, tap, text, render} = await draw(t, play(view));
    await tap('tab.2');
    assert.ok(!id('cards.overflow') && !id('game.ownScore'));
    const key = id('game.scoreKey');
    assert.equal(text(key), 'TR / VP');
    let used = native(key).style.width;
    for (const seat of view.players) {
      const node = id('seat.' + seat.color);
      const width = native(node).style.width;
      used += width + 2;
      assert.ok(width >= 44);
      const score = node.lastElementChild!;
      assert.equal(score.textContent, seat.terraformRating + ' / ' + seat.victoryPointsBreakdown.total);
      assert.equal(native(score).style.fontFamily, display.fontFamily);
      assert.equal(Reflect.get(native(score), 'numberOfLines'), undefined);
      assert.notEqual(Reflect.get(native(score), 'allowFontScaling'), false);
      const advance = nameWidths(score.textContent).reduce((a: number, b: number) => a + b) + 0.6;
      assert.ok(Math.ceil(advance * native(score).style.fontSize) <= width);
    }
    assert.ok(used - 2 <= width - 32 + 0.01);
    assert.match(text(id('seat.red')), /^2lu.*…er/);
    assert.match(text(id('seat.yellow')), /^3lu.*…hy/);
    const next = structuredClone(view);
    next.players.reverse();
    next.players[0].terraformRating = NaN;
    next.players[0].victoryPointsBreakdown.total = Infinity;
    await render(play(next));
    assert.match(text(id('seat.black')), /\? \/ \?/);
    assert.match(label(id('seat.black')), /TR unavailable.*victory points unavailable/);
    assert.deepEqual(Array.from(id('cards.seats').children, n => n.getAttribute('data-id')), next.players.map(p => 'seat.' + p.color));
  });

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
      assert.equal(label(node).includes('(you)'), i === 0);
      assert.ok(native(node).style.minHeight >= 44);
      assert.ok(native(node).style.width >= 44);
    }
    assert.ok(names.reduce((sum, node) => sum + native(node).style.width, 8) <= width - 32);
    assert.match(label(names[1]), /Active/);
    assert.match(text(), /Hand · 1Board · 1/);
    assert.ok(id('details.AI Central'));
    await tap('cards.side.board');
    assert.match(text(), /My board.*20 TR.*1 in hand.*32 VP/);
    await tap('score.summary');
    await tap('score.victoryPoints');
    assert.match(text(), /source blue/);
    await openBoard(tap, 'red');
    assert.ok(!id('cards.side.hand') && !id('cards.side.board'));
    assert.doesNotMatch(text(), /AI CENTRAL|source blue|source red|33 VP|My board/);
    assert.match(text(), /lunar_cartographer.*21 TR.*2 in hand/);
    assert.ok(id('details.Fish') && !id('board.red').querySelector('[data-id="score.summary"]'));
    assert.ok(props(id('tab.4')).accessibilityState.selected);
    assert.equal(id('game.ownScore').textContent, '32 VP');
    await tap('tab.2');
    assert.equal(text(id('seat.blue')), '1You20 TR');
    assert.match(label(id('seat.blue')), /Sol \(you\).*20 TR/);
    assert.equal(label(id('game.ownScore')), 'Your score, 32 victory points');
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
  await openBoard(tap, 'red');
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
  await openBoard(tap, 'red');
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
  await openBoard(tap, 'red');
  assert.match(text(), /Earth Catapult −2 M€/);
  assert.match(label(id('details.Mine')), /Current comparison 2/);
  assert.doesNotMatch(label(id('details.Fish')), /Action ready/);
  await tap('details.Fish');
  assert.doesNotMatch(text(get('aside')), /Use action|Review action/);
  await tap(get('[aria-label="Close details"]'));
  await tap(get('[data-id="board.red"] [data-id="filters.search"]'));
  await act(() => props(id('filters.query')).onChangeText('fish'));
  await act(() => Reflect.get(native(id('filters.query')), 'onSubmitEditing')());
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
  assert.ok(!id('board.compare'));
  await tap('tab.4');
  assert.ok(props(id('comparison.sort.vp')).accessibilityState.disabled);
  await tap('comparison.sort.megacredits');
  const order = () => Array.from(id('comparison').querySelectorAll('[data-id^="comparison.row."]'), label);
  assert.match(order()[0], /Nova.*29/);
  assert.doesNotMatch(order().join(), /Victory points 33|source red/);
  await tap('comparison.reset');
  assert.match(order()[0], /Sol/);
  await tap('comparison.row.green');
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
  await openBoard(tap, 'red');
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
    assert.match(label(id('seat.blue')), /Sol \(you\)/);
    await openBoard(tap, 'red');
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
    assert.match(label(id('seat.blue')), /Sol \(you\)/);
    await openBoard(tap, 'red');
  }
});

test('large seat names scroll to the selected and keyboard focused seats', async t => {
  screen.fontScale = 2;
  const positions: number[] = [];
  const prototype = window.HTMLElement.prototype;
  const previous = prototype.scrollTo;
  Object.assign(prototype, {scrollTo: ({x}: {x: number}) => positions.push(x)});
  t.after(() => {prototype.scrollTo = previous;});
  const view = game();
  view.game.gameOptions.showVP = 'all';
  view.players[4].victoryPointsBreakdown.total = 123456;
  const {id, tap, render, text} = await draw(t, play(view));
  await tap('tab.2');
  assert.ok(id('cards.overflow'));
  assert.match(text(id('seat.black')), /24 \/ 123456/);
  assert.ok(native(id('seat.black')).style.width >= 150);
  props(id('seat.black')).onFocus({currentTarget: id('seat.black')});
  assert.ok(positions.at(-1)! > 0);
  const first = id('seat.blue');
  props(first).onFocus({currentTarget: first});
  assert.equal(positions.at(-1), 0);
  screen.width = 440;
  await render(play(view));
  assert.equal(positions.at(-1), 0);
  await render(play({...view, players: view.players.slice().reverse()}));
  assert.ok(positions.at(-1)! > 0);
  assert.match(label(id('seat.blue')), /Sol \(you\)/);
  props(id('seat.green')).onFocus({currentTarget: id('seat.green')});
  const stride = native(id('seat.green')).style.width + 2;
  assert.equal(positions.at(-1), stride);
  await openBoard(tap, 'green');
  assert.match(text(id('players.menu')), /Iris/);
});

test('wide stats keep their units, score separation and checks for each target independently', async t => {
  const view = game();
  Object.assign(view.game, {generation: 12, temperature: -30, oxygenLevel: 14, oceans: 9});
  view.thisPlayer.terraformRating = 105;
  view.thisPlayer.victoryPointsBreakdown.total = 128;
  const {id, text, get, render} = await draw(t, play(structuredClone(view)));
  for (const width of [375, 440]) {
    screen.width = width;
    await render(play(structuredClone(view)));
    assert.match(text(id('game.stats')), /12.*-30°\/8°14%\/14%9\/9/);
    assert.equal(id('game.ownScore').textContent, '128 VP');
    assert.equal(text(id('seat.blue')), '1You105 TR');
    assert.match(label(id('game.phase')), /Test game, Generation 12/);
    assert.match(label(id('game.temperature')), /-30 degrees Celsius, target 8 degrees Celsius/);
    assert.doesNotMatch(label(id('game.temperature')), /complete/i);
    assert.match(label(id('game.oxygen')), /14 percent oxygen, target 14 percent.*complete/i);
    assert.match(label(id('game.oceans')), /9 of 9 oceans.*complete/i);
    assert.equal(id('game.globals').querySelectorAll('[data-icon="checkmark-circle"]').length, 2);
    const widths = [19, 48, 68, 78, 54].map(value => value * width / 440);
    await act(() => ['phase', 'ownScore', 'temperature', 'oxygen', 'oceans'].filter(key => id('game.' + key)).forEach((key, i) =>
      measure(id('game.' + key), widths[i], 20)));
    const right = native(id('game.globals')).style;
    assert.ok(right.gap > native(id('game.oxygen')).style.gap);
    assert.equal(right.backgroundColor, undefined);
    const used = widths.reduce((sum, value) => sum + value, 0);
    const room = width - 72 - used;
    assert.equal(right.gap, width === 440 ? 25 : 19.5);
    assert.ok((widths.length - 1) * right.gap + native(id('game.globals')).style.marginLeft <= room && !id('game.overflow'));
    assert.ok(!get('[aria-label="Game activity"]'));
  }
  view.game.gameOptions.showVP = 'none';
  await render(play(structuredClone(view)));
  assert.ok(!id('game.ownScore'));
  assert.doesNotMatch(text(), /128 VP/);
});

test('each global keeps its target through zero, completion and unavailable readings', async t => {
  const view = game();
  Object.assign(view.game, {temperature: 0, oxygenLevel: 0, oceans: 0});
  const {id, text, render} = await draw(t, play(structuredClone(view)));
  for (const [key, target] of [['temperature', '/8°'], ['oxygen', '/14%'], ['oceans', '/9']]) {
    const stat = id('game.' + key);
    assert.equal(text(stat), '0' + (key === 'temperature' ? '°' : key === 'oxygen' ? '%' : '') + target);
    assert.ok(stat.querySelector('[data-art="' + key + '"]'));
    const goal = Array.from(stat.querySelectorAll('span')).find(node => node.textContent === target)!;
    assert.equal(native(goal).style.color, c.muted);
    assert.doesNotMatch(label(stat), /complete|unavailable/);
  }
  Object.assign(view.game, {temperature: 8, oxygenLevel: 13, oceans: 8});
  await render(play(structuredClone(view)));
  assert.equal(text(id('game.globals')), '8°/8°13%/14%8/9');
  assert.match(label(id('game.temperature')), /8 degrees Celsius, target 8 degrees Celsius, complete$/);
  assert.equal(id('game.globals').querySelectorAll('[data-icon="checkmark-circle"]').length, 1);
  Object.assign(view.game, {temperature: undefined, oxygenLevel: NaN, oceans: Infinity});
  await render(play(structuredClone(view)));
  assert.equal(text(id('game.globals')), '?/8°?/14%?/9');
  assert.match(label(id('game.temperature')), /temperature unavailable, target 8 degrees Celsius/i);
  assert.match(label(id('game.oxygen')), /oxygen unavailable, target 14 percent/i);
  assert.match(label(id('game.oceans')), /oceans unavailable, target 9/i);
  assert.ok(!id('game.globals').querySelector('[data-icon="checkmark-circle"]'));
});

test('generation keeps its first label when the short phone reports its width', async t => {
  const view = game();
  view.game.gameOptions.showVP = 'all';
  const {id, text} = await draw(t, play(view));
  const initial = text(id('game.phase'));
  await act(() => measure(id('game.stats').parentElement!, 291, 44));
  assert.equal(text(id('game.phase')), initial);
  assert.equal(initial, 'Gen 3');
});

test('wide phones use the extra room for scores and progress without hiding any of five seats', async t => {
  screen.width = 440;
  const view = game();
  view.game.gameOptions.showVP = 'all';
  view.players[2].victoryPointsBreakdown.total = 107;
  const {id} = await draw(t, play(view));
  await act(() => measure(id('game.stats').parentElement!, 290, 44));
  assert.equal(native(id('game.phase').firstElementChild!).style.fontSize, size.body);
  assert.equal(native(id('game.oceans').lastElementChild!).style.fontSize, size.small);
  assert.equal(native(id('seat.yellow').lastElementChild!).style.fontSize, size.body);
  assert.ok(!id('cards.overflow'));
});

test('You fits beside the circle with private VP above at fractional scales', async t => {
  const {id, render} = await draw(t, play(game()));
  for (const [width, fontScale, seats] of [[375, 1, 2], [440, 1, 2], [375, 1.6, 2], [440, 1.6, 2],
    [375, 1, 3], [375, 1, 4], [411.4286, 1, 4], [440, 1.1, 4], [440, 1.118, 4]]) {
    Object.assign(screen, {width, fontScale});
    const view = game();
    view.players = view.players.slice(0, seats);
    await render(play(view));
    const cell = id('seat.blue');
    assert.equal(id('order.ring.blue').nextElementSibling!.textContent, 'You');
    assert.equal(id('game.ownScore').textContent, '32 VP');
    assert.equal(cell.lastElementChild!.textContent, '20 TR');
    const owner = native(cell).style.width;
    const rival = native(id('seat.red')).style.width;
    assert.ok(owner >= rival && rival >= 44);
    assert.ok(Math.abs(owner + (seats - 1) * (rival + 2) - (width - 32)) < 0.01);
    assert.doesNotMatch(id('seat.red').textContent!, /VP/);
    assert.ok(!id('cards.overflow'));
  }
});

for (const [width, scale, tr, vp] of [[428, 1.118, 48, 88], [428, 1.118, 55, 55], [420, 1, 48, 104], [420, 1, 55, 155], [420, 1, 55, 555]]) {
  test(`the last seat fits ${tr} TR with ${vp} VP in the toolbar at ${width} pt`, async t => {
    screen.width = width;
    screen.fontScale = scale;
    const view = game();
    view.players = [...view.players.slice(1, 4), view.thisPlayer];
    view.thisPlayer.terraformRating = tr;
    view.thisPlayer.victoryPointsBreakdown.total = vp;
    const {id} = await draw(t, play(view));
    const seat = id('seat.blue');
    const row = seat.lastElementChild!;
    const ring = id('order.ring.blue');
    const title = ring.nextElementSibling!;
    assert.equal(title.textContent, 'You');
    const points = id('game.ownScore').firstElementChild!;
    assert.equal(points.textContent, vp + ' VP');
    assert.equal(row.textContent, tr + ' TR');

    // Prototype's space advances 282 units per 1000. Round each label up to a half point.
    const used = (node: Element) => {
      const [value, unit] = nameWidths(node.textContent!);
      return Math.ceil((unit === undefined ? value : value + 0.282 + unit) * native(node).style.fontSize * scale * 2) / 2;
    };
    assert.ok(used(row) + 1 <= native(seat).style.width);
    assert.ok(used(points) + used(id('game.phase').firstElementChild!) + 4 * 4 + (68 + 78 + 54) * scale <= width - 72);
    assert.ok(used(title) + native(ring).style.width + 5 <= native(seat).style.width);
    assert.ok(!id('cards.overflow'));
  });
}

test('swiping seats leaves only the owner in cyan without an underline', async t => {
  screen.fontScale = 2;
  const {id, tap} = await draw(t, play(game()));
  await tap('tab.2');
  assert.ok(id('cards.overflow'));
  assert.equal(Reflect.get(native(id('cards.seats')), 'showsHorizontalScrollIndicator'), false);
  assert.ok(!id('game.underline'));
  assert.equal(native(id('order.ring.blue').nextElementSibling!).style.color, c.cyan);
});

test('progress uses the measured space beside Games on a 414 pt phone', async t => {
  screen.width = 414;
  const view = game();
  view.players = view.players.slice(0, 2);
  Object.assign(view.game, {generation: 15, temperature: 8, oxygenLevel: 14, oceans: 9});
  const {id} = await draw(t, play(view));
  await act(() => measure(id('game.stats').parentElement!, 264, 44));
  assert.equal(native(id('game.phase').firstElementChild!).style.fontSize, size.body * (screen.width / 440));
  assert.ok(!id('game.overflow'));
});

test('larger scores yield to the five-seat fit one text step above default', async t => {
  screen.width = 440;
  screen.fontScale = 1.118;
  const view = game();
  view.game.gameOptions.showVP = 'all';
  view.players[2].victoryPointsBreakdown.total = 107;
  const {id} = await draw(t, play(view));
  assert.ok(!id('cards.overflow'));
});

test('an oversized seat can be freely panned and its score is centered on focus', async t => {
  screen.fontScale = 3.571;
  const view = game();
  view.game.gameOptions.showVP = 'all';
  view.players[2].terraformRating = 104;
  view.players[2].victoryPointsBreakdown.total = 107;
  const {id} = await draw(t, play(view));
  const row = id('cards.seats');
  const seat = id('seat.yellow');
  const stride = native(seat).style.width + 2;
  const room = screen.width - 32 - native(id('game.scoreKey')).style.width - 16 + 2;
  assert.ok(stride > room);
  assert.equal(Reflect.get(native(row), 'snapToInterval'), undefined);
  let x = 0;
  Object.assign(row, {scrollTo: (position: {x: number}) => {x = position.x;}});
  props(seat).onFocus({currentTarget: seat});
  assert.equal(x, 2 * stride + (stride - room) / 2);
});

test('full-width progress starts by Home and ends at the right gutter', async t => {
  const view = game();
  view.game.gameOptions.showVP = 'all';
  const {id, render} = await draw(t, play(view));
  for (const width of [375, 440]) {
    screen.width = width;
    await render(play(view));
    const sizes = width === 375 ? [34, 57, 65.5, 54.5] : [39.3, 63, 72.7, 57.7];
    await act(() => {
      measure(id('game.stats').parentElement!, width - 84, 44);
      ['phase', 'temperature', 'oxygen', 'oceans'].forEach((key, i) => measure(id('game.' + key), sizes[i], 20));
    });
    const gap = native(id('game.globals')).style.gap;
    const leading = Object.assign({}, ...Reflect.get(native(id('game.stats')), 'contentContainerStyle')).paddingLeft;
    const trailing = width - 84 - sizes.reduce((a, b) => a + b) - 3 * gap - leading - native(id('game.globals')).style.marginLeft;
    assert.ok(Math.abs(leading + 19 - gap) < 2 && Math.abs(trailing) <= 2);
    assert.ok(!id('game.overflow'));
  }
});

test('private VP leaves measured room for the tracks on fractional and constrained toolbars', async t => {
  const view = game();
  const {id, render} = await draw(t, play(view));
  for (const [width, viewport, fontScale] of [[439, 356, 1.01], [439, 290, 1.01], [375, 291, 1.01],
    [440, 356, 1.118], [411.4286, 327.238, 1.01], [411.4286, 326.99, 1.01], [411.4286, 326, 1.01]]) {
    Object.assign(screen, {width, fontScale});
    await render(play(view));
    await act(() => {
      measure(id('game.stats').parentElement!, viewport, 44);
      ['phase', 'ownScore', 'temperature', 'oxygen', 'oceans'].forEach((key, i) =>
        measure(id('game.' + key), [16, 36, 57, 65, 54][i] * fontScale, 20));
    });
    const globals = native(id('game.globals')).style;
    const leading = Object.assign({}, ...Reflect.get(native(id('game.stats')), 'contentContainerStyle')).paddingLeft;
    const spare = viewport - leading - globals.marginLeft - 228 * fontScale - 4 * globals.gap;
    assert.ok(spare >= -0.01 && spare < 2.5);
    assert.equal(id('game.ownScore').textContent, '32 VP');
    assert.ok(!id('game.overflow'));
  }
});

test('entering a narrower step measures compact values before spacing the first frame', async t => {
  const view = game();
  view.game.gameOptions.showVP = 'none';
  const {id} = await draw(t, play(view));
  const stats = ['phase', 'temperature', 'oxygen', 'oceans'].map(key => id('game.' + key));
  await act(() => stats.forEach((node, i) => measure(node, [42, 70, 68, 42][i], 20)));
  stats.forEach((node, i) => {
    Object.assign(node, {getBoundingClientRect: () => ({width: [17, 62, 65, 36][i]})});
  });
  await act(() => measure(id('game.stats').parentElement!, 225, 44));
  assert.equal(native(id('game.globals')).style.gap, 16);
  assert.ok(!id('game.overflow'));
});

test('the measured space between navigation controls determines spacing and overflow at both widths', async t => {
  const view = game();
  view.game.gameOptions.showVP = 'none';
  const {id, render, text} = await draw(t, play(view));
  const row = id('game.stats');
  const available = row.parentElement!;
  const stats = ['phase', 'temperature', 'oxygen', 'oceans'];
  for (const width of [375, 440]) {
    Object.assign(screen, {width, fontScale: 1});
    await render(play(view));
    const nested = width - 32 - 44 - 58 - 16;
    await act(() => {
      measure(available, nested, 44);
      stats.forEach((key, i) => measure(id('game.' + key), [21, 65, 74, 43][i], 20));
    });
    assert.equal(text(id('game.phase')), width === 375 ? 'G3' : 'Gen 3');
    assert.equal(native(id('game.globals')).style.gap, width === 375 ? 7 : 27.5);
    assert.ok(!id('game.overflow'));
    screen.fontScale = 2;
    await render(play(view));
    await act(() => {
      stats.forEach((key, i) => measure(id('game.' + key), [42, 116, 138, 80][i], 40));
      props(row).onContentSizeChange(388, 44);
    });
    assert.ok(id('game.overflow'));
    assert.equal(text(id('game.globals')), '6°/8°13%/14%8/9');
    const positions: number[] = [];
    Object.assign(row, {getInnerViewRef: () => row, scrollTo: ({x}: {x: number}) => positions.push(x)});
    const ocean = id('game.oceans');
    Object.assign(ocean, {measureLayout: (_: Element, done: (x: number, y: number, w: number) => void) => done(308, 0, 80)});
    props(ocean).onFocus({currentTarget: ocean});
    assert.equal(positions.at(-1), 308 - (nested - 22 - 80) / 2);
    await act(() => measure(available, nested - 40, 44));
    assert.equal(positions.at(-1), 308 - (nested - 40 - 22 - 80) / 2);
    Reflect.get(native(ocean), 'onBlur')();
    const count = positions.length;
    await act(() => measure(available, 400, 44));
    assert.equal(positions.length, count);
    assert.ok(!id('game.overflow'));
  }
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
  for (const key of ['phase', 'ownScore', 'temperature', 'oxygen', 'oceans']) {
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
  await openBoard(tap, 'red');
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
  view.requestId = 'fish';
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
  await openBoard(tap, 'red');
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
  await openBoard(tap, 'red');
  await tap(get('[data-id="board.red"] [data-id="filters.search"]'));
  await act(() => props(id('filters.query')).onChangeText('fish'));
  await act(() => Reflect.get(native(id('filters.query')), 'onSubmitEditing')());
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
    } else await openBoard(tap, seat);
    props(id('board.' + seat)).onScroll({nativeEvent: {contentOffset: {y}}});
  }
  await render(play({...view, requestId: 'next'}));
  for (const [seat, name, y] of seats) {
    if (id('players.menu')) {
      await tap('players.menu');
      await tap('players.switch.' + seat);
    } else await openBoard(tap, seat);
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
  await act(() => Reflect.get(native(id('filters.query')), 'onSubmitEditing')());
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
  assert.doesNotMatch(text(get('aside')), /Use action|Review action/);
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

for (const width of [375, 440]) {
  test('private VP shares measured progress on each tab at ' + width, async t => {
    const view = game();
    view.thisPlayer.victoryPointsBreakdown.total = 55;
    Object.assign(screen, {width, fontScale: 1.35});
    const {id, main, tap, render, text} = await draw(t, play(structuredClone(view)));
    const rule = () => id('game.scoreRule');
    const stats = ['phase', 'ownScore', 'temperature', 'oxygen', 'oceans'];
    const sizeStats = (sizes: number[], height: number) => act(() => {
      sizes.forEach((size, i) => measure(id('game.' + stats[i]), size, height));
    });
    await sizeStats([16, 50, 70, 78], 37);
    assert.ok(!rule());
    await sizeStats([16, 50, 70, 78, width - 72 - 214 - 28], 37);
    for (const tab of [0, 2, 1, 3]) {
      await tap('tab.' + tab);
      assert.equal(native(id('game.globals')).style.gap, 7);
      assert.equal(main.querySelectorAll('[data-id="game.scoreRule"]').length, 0);
      assert.equal(id('game.ownScore').textContent, '55 VP');
      assert.match(text(id('seat.blue')), /You20 TR/);
    }
    await sizeStats([16, 50, 70, 78, width - 72 - 214 - 32], 37);
    assert.equal(native(id('game.globals')).style.gap, 8);
    assert.ok(!rule());
    screen.fontScale = 1;
    await render(play(structuredClone(view)));
    assert.ok(!rule());
    assert.equal(text(id('game.ownScore')), '55 VP');
    assert.match(text(id('seat.blue')), /You20 TR/);
    screen.fontScale = 1.01;
    await render(play(structuredClone(view)));
    await sizeStats([16, 36, 57, 65, 54], 31);
    assert.equal(native(id('game.globals')).style.gap, width === 440 ? 32.5 : 19.5);
    assert.ok(!rule());
    await act(() => measure(id('game.stats').parentElement!, 244, 44));
    assert.equal(native(id('game.globals')).style.gap, 4);
    assert.ok(!rule());
    await act(() => measure(id('game.stats').parentElement!, 225, 44));
    assert.equal(native(id('game.globals')).style.gap, 12);
    assert.ok(id('game.overflow'));
    assert.ok(!rule());
    for (const showVP of ['all', 'none'] as const) {
      view.game.gameOptions.showVP = showVP;
      await render(play(structuredClone(view)));
      assert.ok(!rule() && !id('game.ownScore'));
    }
  });
}

test('opening, picking and paying keep private points beside generation', async t => {
  screen.fontScale = 1.01;
  const view = game();
  view.game.phase = 'research';
  view.game.generation = 1;
  view.waitingFor = {type: 'initialCards', title: 'Opening', buttonLabel: 'Start', options: [
    {type: 'card', title: 'Corporation', buttonLabel: 'Choose', cards: [{name: 'ThorGate'}], min: 1, max: 1},
    {type: 'card', title: 'Projects', buttonLabel: 'Choose', cards: [{name: 'Mine'}], min: 0, max: 1},
  ]};
  const {id, tap, render, text} = await draw(t, play(view));
  async function check(viewport: number) {
    for (const gap of [4, 7]) {
      await act(() => {
        measure(id('game.stats').parentElement!, viewport, 44);
        const sizes = [16, 36, 50, 56, viewport - 158 - 4 * gap];
        ['phase', 'ownScore', 'temperature', 'oxygen', 'oceans'].forEach((key, i) => measure(id('game.' + key), sizes[i], 31));
      });
      assert.equal(native(id('game.globals')).style.gap, gap);
      assert.ok(!id('game.scoreRule'));
      assert.equal(text(id('game.ownScore')), '32 VP');
      assert.match(text(id('seat.blue')), /You20 TR/);
    }
  }
  assert.ok(id('opening.panel'));
  await check(291);
  for (const [name, cost] of [['Mine', 4], ['City', 25]] as const) {
    const card = {name, calculatedCost: cost, stage: true};
    await render(play({...view, requestId: name, game: {...view.game, phase: 'action'}, waitingFor: {
      type: 'projectCard', title: name === 'Mine' ? 'Play project card' : 'Standard projects', buttonLabel: 'Play', cards: [card],
    }}));
    await check(291);
    await tap('select.' + name);
    assert.ok(id('payment.scroll'));
    await check(225);
    assert.match(text(id('turn.actions')), /Continue/);
    await tap('payment.change');
    assert.ok(!id('payment.scroll'));
  }
});
