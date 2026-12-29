import assert from 'node:assert/strict';
import {test} from 'node:test';
import {act, createElement as h} from 'react';
import {draw, measure, native, screen} from './draw.ts';
import type {PlayerView} from '../src/game.ts';

const {Platform, View} = await import('react-native');
const {default: PlaySession} = await import('../src/PlaySession.tsx');

function fixture(count: number) {
  const players = ['red', 'blue', 'yellow', 'green', 'black'].slice(0, count).map((color, i) => ({
    color, name: i ? 'Northern_Observatory_' + i : 'Sol', terraformRating: 20, megacredits: 42 + i,
    megacreditProduction: i - 2, steel: 2, steelProduction: 0, steelValue: 3, titanium: 5, titaniumProduction: 1,
    titaniumValue: 4, plants: 0, plantProduction: 2, energy: 4, energyProduction: 0, heat: 6, heatProduction: 3,
    cardsInHandNbr: 0, tags: {}, tableau: [], victoryPointsBreakdown: {total: 82 + i},
  }));
  return {players, color: 'red', thisPlayer: players[0], cardsInHand: [], preludeCardsInHand: [], draftedCards: [],
    dealtProjectCards: [], requestId: 'same', game: {generation: 3, phase: 'action', gameOptions: {boardName: 'Tharsis', showVP: 'yours'},
      temperature: -14, oxygenLevel: 0, oceans: 2, spaces: [], milestones: [], awards: [], passedPlayers: []}} as unknown as PlayerView;
}

function play(view: PlayerView, options: Partial<React.ComponentProps<typeof PlaySession>> = {}) {
  const unexpected = () => assert.fail('Inspecting stock must not navigate, preview or submit');
  return h(PlaySession, {view, service: 'local', account: 'sol', table: 'one', title: 'Test', busy: false,
    save() {}, onBack: unexpected, onRematch: unexpected, async onRefresh() {}, onSubmit: unexpected, onPreview: unexpected,
    history: ({visible}) => h(View, {testID: 'history'}, visible && 'Past turns'),
    onPreviewFailure: unexpected, ...options});
}

for (const [tab, lines, bottom, expected] of [
  ['Turn', 48, 155, 8],
  ['Players', 61, 109, 0],
] as const) {
  test('the first row under the header line has the space of every other row on ' + tab, async t => {
    Object.assign(screen, {width: 440, fontScale: 1});
    const {id, tap} = await draw(t, play(fixture(3)));
    if (tab === 'Players') await tap('tab.4');
    await act(() => {
      measure(id('game.header'), 440, bottom);
      measure(id('game.stockLines'), 408, lines);
    });
    await tap('game.stock');
    const list = id('stock.table').lastElementChild!;
    const top = (color: string) => native(id('stock.row.' + color)).style.paddingTop;
    const spare = top('yellow') - top('blue') - native(list).style.marginTop;
    assert.ok(Math.abs(spare - expected) < 1, String(spare));
    assert.equal(native(id('stock.table')).style.top, bottom);
  });
}

for (const count of [2, 3, 4, 5]) {
  test('stock stays mounted and scores open public resources for ' + count + ' players', async t => {
    Object.assign(screen, {width: count % 2 ? 375 : 440, fontScale: count > 3 ? 1.6 : 1});
    const view = fixture(count);
    Object.assign(view.players[1], {heat: undefined, heatProduction: undefined});
    const {id, tap, text, get, render} = await draw(t, play(view));
    const stock = id('game.stock');
    assert.ok(!id('game.underline'));
    assert.match(stock.getAttribute('aria-label')!, /Open resource table/);
    await tap('seat.blue');
    const table = id('stock.table');
    assert.equal(native(table).style.position, 'absolute');
    assert.equal(table.querySelectorAll('[data-id^="stock.row."]').length, count - 1);
    assert.ok(!id('stock.row.red'));
    assert.equal(stock, id('game.stock'));
    assert.match(stock.getAttribute('aria-label')!, /Close resource table/);
    assert.match(text(table), /Northern_Observatory_1/);
    assert.doesNotMatch(text(table), /83|VP|undefined|NaN/);
    assert.match(id('stock.row.blue').getAttribute('aria-label')!, /stock 43, production -1.*Heat, stock unavailable, production unavailable/);
    await tap('stock.dismiss');
    assert.ok(!id('stock.table'));
    await tap(stock);
    await tap(get('[aria-label="Back to games"]'));
    assert.ok(!id('stock.table'));
    await tap(stock);
    await tap('tab.2');
    assert.ok(!id('stock.table'));
    await tap('seat.red');
    assert.ok(id('stock.table'));
    await tap(stock);
    assert.ok(!id('stock.table'));
    await tap(stock);
    await render(play({...view, players: view.players.slice(1)}));
    assert.ok(!id('stock.table') && !id('game.stock'));
  });
}

test('inspecting a draft score keeps the pick and the same scroll view through refresh', async t => {
  const view = fixture(5);
  view.game.phase = 'drafting';
  view.waitingFor = {type: 'card', title: {message: 'Select a card to keep and pass the rest to ${0}', data: [{type: 2, value: 'blue'}]},
    buttonLabel: 'Select', cards: [{name: 'Birds'}, {name: 'Mine'}], min: 1, max: 1};
  const {id, tap, render} = await draw(t, play(view));
  await tap('select.Birds');
  const scroll = id('turn.scroll');
  await tap('seat.blue');
  assert.ok(id('stock.table'));
  await render(play(structuredClone(view)));
  await tap('game.stock');
  assert.equal(id('turn.scroll'), scroll);
  assert.ok(Reflect.get(native(id('select.Birds')), 'accessibilityState').checked);
});

for (const decision of ['Draft', 'payment', 'tile']) {
  test('stock and the Mars shortcut preserve the pending ' + decision, async t => {
    const view = fixture(2);
    if (decision === 'payment') {
      view.waitingFor = {type: 'projectCard', title: 'Standard projects', buttonLabel: 'Play',
        cards: [{name: 'City', calculatedCost: 25, stage: true}]};
    } else if (decision === 'tile') {
      view.game.spaces = [{id: '25', a9: 'D5', spaceType: 'land', bonus: []}, {id: '26', a9: 'D6', spaceType: 'land', bonus: []}];
      view.waitingFor = {type: 'space', title: 'Choose a space', buttonLabel: 'Place greenery', spaces: ['25', '26']};
    } else {
      view.game.phase = 'drafting';
      view.waitingFor = {type: 'card', title: 'Select a card to keep and pass the rest', buttonLabel: 'Select',
        cards: [{name: 'Birds'}, {name: 'Mine'}], min: 1, max: 1};
    }
    const {id, tap, get} = await draw(t, play(view));
    const pick = decision === 'tile' ? 'map.26' : decision === 'payment' ? 'select.City' : 'select.Birds';
    if (decision === 'tile') await act(() => measure(id('map.board'), screen.width - 32, 400));
    await tap(pick);
    function kept() {
      if (decision === 'payment') return assert.ok(id('payment.scroll'));
      const state = Reflect.get(native(id(pick)), 'accessibilityState');
      assert.ok(decision === 'tile' ? state.selected : state.checked);
    }
    kept();
    await tap('game.stock');
    assert.ok(id('stock.table'));
    if (decision === 'payment') await tap(get('[aria-label^="Back to "]'));
    else await tap('stock.dismiss');
    assert.ok(!id('stock.table'));
    kept();
    assert.equal(native(id('game.stats').parentElement!).style.gap, 8);
    assert.ok(native(id('game.globals')).style.minHeight >= 44);
    await tap('game.scales');
    assert.ok(id('tracks') && Reflect.get(native(id('tab.1')), 'accessibilityState').selected);
    const scrollTo = t.mock.fn();
    Object.assign(id('mars.scroll'), {scrollTo});
    await tap('game.scales');
    assert.equal(scrollTo.mock.calls.at(-1)?.arguments[0].y, 0);
    await tap('tab.0');
    kept();
  });
}

test('three whole balances at enlarged text start at the gutter and have a clean Heat stop', async t => {
  Object.assign(screen, {width: 375, height: 667, fontScale: 1.8});
  const {id} = await draw(t, play(fixture(2)));
  const cells = Array.from(id('game.stock').querySelectorAll<HTMLElement>('[data-id^="stock."]'));
  const widths = [94, 78, 78, 72, 72, 72];
  const row = cells[0].parentElement!;
  await act(() => {
    measure(row.parentElement!, 343, 66);
    cells.forEach((cell, i) => measure(cell, widths[i], 49));
  });
  assert.equal(cells.length, 6);
  let x = 0;
  const gap = Reflect.get(native(row), 'contentContainerStyle').gap;
  const left = cells.map((cell, i) => {
    const style = native(cell).style;
    const start = x + (style.marginLeft ?? 0);
    x = start + widths[i] + gap + (style.marginRight ?? 0);
    return start;
  });
  assert.equal(left[0], 0);
  assert.ok(left[2] + widths[2] <= 327 && left[3] >= 327);
  assert.ok(left[5] + widths[5] <= left[3] + 327);
});

test('the spoken stock button includes a recent change only on the owner row', async t => {
  const {GameHeader} = await import('../src/GameHeader.tsx');
  const view = fixture(2);
  const header = (expiresAt: number) => h(GameHeader, {view, player: view.thisPlayer, title: 'Test', busy: false,
    changes: {resources: {heat: {stock: 3, production: -1}}, expiresAt}, onBack() {}});
  const {id, render} = await draw(t, header(Date.now() + 5000));
  const spoken = () => Reflect.get(native(id('game.stock')), 'accessibilityValue').text;
  assert.match(spoken(), /Heat, stock 6, production \+3, change in stock \+3, production −1/);
  await render(header(0));
  assert.doesNotMatch(spoken(), /change in/);
});

test('the Players disclosure takes taps above the switcher and the open table', async t => {
  const {id, tap} = await draw(t, play(fixture(5)));
  await tap('tab.4');
  for (const open of [true, false]) {
    assert.equal(native(id('game.header')).style.zIndex, 1);
    const disclosure = id('game.disclosure');
    assert.equal(Reflect.get(native(disclosure), 'pointerEvents'), 'box-none');
    await tap(disclosure.querySelector<HTMLElement>('[data-icon]')!);
    assert.equal(!!id('stock.table'), open);
  }
  await tap('tab.0');
  assert.equal(native(id('game.header')).style.zIndex, 1);
  assert.equal(Reflect.get(native(id('game.disclosure')), 'pointerEvents'), 'none');
});

for (const count of [4, 5]) {
  test(`the picker keeps all ${count} players clear of the resource arrow at 320 pt`, async t => {
    Object.assign(screen, {width: 320, fontScale: 1});
    const view = fixture(count);
    for (const [i, player] of view.players.entries()) player.name = 'P' + i;
    const {id, tap} = await draw(t, play(view));
    await tap('tab.4');
    assert.equal(native(id('game.stockLines')).style.marginBottom, 0);
    assert.ok(native(id('players.menu')).style.minHeight >= 44);
    await tap('players.menu');
    for (const player of view.players) assert.ok(id('players.switch.' + player.color));
  });

  test(`each of ${count} player buttons keeps 44 pt clear beside the disclosure at 375 pt`, async t => {
    Object.assign(screen, {width: 375, fontScale: 1});
    const view = fixture(count);
    for (const [i, player] of view.players.entries()) player.name = 'P' + i;
    const {id, tap} = await draw(t, play(view));
    await tap('tab.4');
    assert.ok(!id('players.menu'));
    const rail = native(id('players.switcher')).style;
    const all = native(id('players.all')).style.maxWidth;
    const disclosure = native(id('game.disclosure'));
    assert.equal(Reflect.get(disclosure, 'pointerEvents'), 'box-none');
    const iconSize = Reflect.get(disclosure, 'children').props.size;
    const iconLeft = (screen.width - iconSize) / 2;
    const iconRight = iconLeft + iconSize;

    // Phone scales the 1 pt gap on narrower screens.
    for (const gap of [1, rail.gap]) {
      const width = (screen.width - 2 * rail.marginHorizontal - all - count * gap) / count;
      for (const [i, player] of view.players.entries()) {
        assert.ok(id('players.switch.' + player.color));
        const left = rail.marginHorizontal + all + gap + i * (width + gap);
        const right = left + width;
        const clear = Math.max(Math.min(right, iconLeft) - left, right - Math.max(left, iconRight));
        assert.ok(clear >= 44, player.color + ' has ' + clear + ' pt clear');
      }
    }
  });
}

test('the stock focus ring sits outside the resource icons', async t => {
  const {id} = await draw(t, play(fixture(2)));
  const stock = id('game.stock');
  await act(() => Reflect.get(native(stock), 'onFocus')());
  assert.equal(native(stock).style.outlineWidth, 2);
  assert.equal(native(stock).style.outlineOffset, 0);
});

test('the disclosure sits on the divider away from Heat and the horizontal overflow cue', async t => {
  Object.assign(screen, {width: 375, height: 667, fontScale: 1.8});
  const {id, tap} = await draw(t, play(fixture(5)));
  for (const direction of ['down', 'up']) {
    const indicator = id('game.disclosure');
    assert.ok(indicator.querySelector('[data-icon="chevron-' + direction + '"]'));
    const style = native(indicator).style;
    assert.equal(style.position, 'absolute');
    assert.equal(style.left, '50%');
    assert.equal(style.marginLeft, -style.width / 2);
    assert.equal(style.bottom, -style.height / 2);
    assert.equal(Reflect.get(native(indicator), 'pointerEvents'), 'none');
    const cut = native(indicator.previousElementSibling as HTMLElement).style;
    assert.ok(cut.backgroundColor && !style.backgroundColor && cut.width === style.width && cut.bottom === -cut.height / 2);
    await tap('game.stock');
  }
});

for (const width of [375, 440]) {
  test('wide rival amounts and production stay beside their resource at ' + width, async t => {
    Object.assign(screen, {width, fontScale: 1});
    const view = fixture(width === 375 ? 5 : 2);
    Object.assign(view.players[1], {megacredits: 128, megacreditProduction: -3, steelProduction: 12, steelValue: 4, titaniumValue: 5});
    const {id, tap, text} = await draw(t, play(view));
    const cells = Array.from(id('game.stock').querySelectorAll<HTMLElement>('[data-id^="stock."]'));
    await act(() => {
      measure(cells[0].parentElement!.parentElement!, width - 32, 35);
      cells.forEach((cell, i) => {
        measure(cell, i ? 49 : 58, 35);
        measure(cell.lastElementChild!, i ? 17 : 18, 20);
      });
    });
    await tap('game.stock');
    const row = id('stock.row.blue');
    assert.deepEqual(Array.from(row.querySelectorAll('[data-art]'), node => node.getAttribute('data-art')),
      ['megacredits', 'steel', 'titanium', 'plants', 'energy', 'heat']);
    assert.match(text(row), /×42\+12×55\+1/);
    const pairs = Array.from(row.lastElementChild!.querySelectorAll<HTMLElement>(':scope > * > :last-child'));
    assert.equal(pairs.length, 6);
    assert.equal(text(pairs[0]), '128-3');
    assert.equal(text(pairs[1]), '2+12');
    for (const [i, pair] of pairs.entries()) {
      const container = native(pair).style;
      assert.ok(container.width <= (i ? 63 : 73));
      assert.equal(native(pair.firstElementChild!).style.textAlign, 'right');
      const amount = native(pair.firstElementChild!).style;
      const start = amount.marginLeft + amount.width + container.gap;
      assert.ok(start + Math.ceil((i === 1 ? 28 : 19.5) * width / 440) <= container.width + 0.01);
      assert.equal(native(pair.lastElementChild!).style.textAlign, 'left');
    }
    assert.ok(native(id('stock.dismiss')).style.backgroundColor);
    assert.ok(Reflect.get(native(id('stock.table').lastElementChild!), 'contentContainerStyle').paddingBottom >= 8);
    await act(() => measure(cells[0].parentElement!.parentElement!, 220, 35));
    assert.ok(row.lastElementChild!.firstElementChild!.children.length > 1);
    assert.equal(id('game.stock').querySelector('[data-id="stock.megacredits"]'), cells[0]);
  });
}

test('short lowercase names fit the five-seat Mars header at enlarged text', async t => {
  Object.assign(screen, {width: 375, height: 667, fontScale: 1.353});
  const view = fixture(5);
  view.players[1].name = 'terra';
  view.players[2].name = 'atlas';
  const {id, tap, text} = await draw(t, play(view));
  await tap('game.scales');
  assert.match(text(id('seat.blue')), /terra/);
  assert.match(text(id('seat.yellow')), /atlas/);
});

for (const width of [375, 440]) {
  test('two-digit Heat and production stay inside the gutter and clear of Energy at ' + width, async t => {
    Object.assign(screen, {width, fontScale: 1});
    const view = fixture(5);
    Object.assign(view.thisPlayer, {heat: 1, heatProduction: 1});
    Object.assign(view.players[1], {energy: 14, energyProduction: 12, heat: 14, heatProduction: 12});
    const {id, tap, text} = await draw(t, play(view));
    const cells = Array.from(id('game.stock').querySelectorAll<HTMLElement>('[data-id^="stock."]'));
    const widths = width === 375 ? [55, 46, 47, 46, 46, 36] : [65, 55, 56, 55, 55, 42];
    await act(() => {
      measure(cells[0].parentElement!.parentElement!, width - 32, 35);
      cells.forEach((cell, i) => {
        measure(cell, widths[i], 35);
        measure(cell.lastElementChild!, i === 5 ? 13 : 18, 20);
      });
    });
    await tap('game.stock');
    const row = id('stock.row.blue').lastElementChild!;
    const heat = row.lastElementChild!.lastElementChild!;
    const energy = row.lastElementChild!.previousElementSibling!.lastElementChild!;
    const rateStart = (cell: Element) => {
      const amount = native(cell.firstElementChild!).style;
      return (amount.marginLeft ?? 0) + amount.width + native(cell).style.gap;
    };
    assert.equal(heat.textContent, '14+12');
    const reserved = width === 375 ? 24 : 28;
    assert.ok(rateStart(heat) + reserved <= native(heat).style.width + 0.01);
    const used = Array.from(row.children).reduce((sum, cell) => sum + native(cell).style.width, 0);
    assert.ok((width - 32 - used) / 5 >= 7.99);
    assert.ok(rateStart(energy) + reserved <= native(energy).style.width + 0.01);
    assert.equal(id('game.stock').querySelector('[data-id="stock.heat"]'), cells[5]);
  });
}

test('wide rival totals cannot push the first column off the left of a compact heading', async t => {
  Object.assign(screen, {width: 375, fontScale: 1});
  const view = fixture(2);
  Object.assign(view.players[1], {megacredits: 1234, megacreditProduction: 15,
    steel: 123, steelProduction: 15, titanium: 123, titaniumProduction: 15, plants: 123, plantProduction: 15,
    energy: 123, energyProduction: 15, heat: 123, heatProduction: 15});
  const {id, tap} = await draw(t, play(view));
  const cells = Array.from(id('game.stock').querySelectorAll<HTMLElement>('[data-id^="stock."]'));
  await act(() => {
    measure(cells[0].parentElement!.parentElement!, 343, 35);
    cells.forEach(cell => {
      measure(cell, 46, 35);
      measure(cell.lastElementChild!, 17, 20);
    });
  });
  await tap('game.stock');
  const first = id('stock.row.blue').lastElementChild!.firstElementChild!;
  assert.ok((native(first.firstElementChild!).style.marginLeft ?? 0) >= 0);
});

test('an overflowing native strip handles touches inside the scroller and only a tap opens the table', async t => {
  Object.assign(screen, {width: 375, height: 667, fontScale: 1.353});
  const {id} = await draw(t, play(fixture(5)));
  const cells = Array.from(id('game.stock').querySelectorAll<HTMLElement>('[data-id^="stock."]'));
  const row = cells[0].parentElement!;
  await act(() => {
    measure(row.parentElement!, 343, 48);
    cells.forEach(cell => measure(cell, 74, 38));
  });
  const surface = id('game.stockTouch');
  assert.equal(surface?.parentElement === row, true);
  const event = {nativeEvent: {timestamp: 101, pageX: 218, pageY: 119}};
  const call = (node: Element, name: string) => Reflect.get(native(node), name)(event);
  assert.ok(call(surface, 'onStartShouldSetResponder'));
  await act(() => {
    call(surface, 'onResponderGrant');
    call(row, 'onScrollBeginDrag');
    call(surface, 'onResponderRelease');
  });
  assert.ok(!id('stock.table'));
  await act(() => {
    call(surface, 'onResponderGrant');
    call(surface, 'onResponderRelease');
  });
  assert.ok(id('stock.table'));
  assert.equal(row, cells[0].parentElement);
  await act(() => measure(row.parentElement!, 500, 48));
  assert.ok(!id('game.stockTouch'));
});

test('maximum text keeps VP by generation and keeps whole progress pages beside Games', async t => {
  Object.assign(screen, {width: 375, height: 667, fontScale: 3.571});
  const {GameHeader} = await import('../src/GameHeader.tsx');
  const view = fixture(2);
  const props = {title: 'Test', player: view.thisPlayer, view, busy: false, onBack() {}};
  const {id, get, render} = await draw(t, h(GameHeader, {...props, actionMenu: true}));
  const gap = () => native(id('game.globals')).style.gap;
  assert.ok(gap() >= 12);
  assert.match(id('game.ownScore').textContent!, / VP$/);
  assert.match(id('seat.' + view.color).textContent!, /You/);
  await render(h(GameHeader, {...props, stepBack: {label: 'Back to projects', back() {}}}));
  const games = native(get('[aria-label="Back to games"]')).style;
  const viewport = 291 - 8 - games.maxWidth;
  assert.ok(viewport - 22 >= 153);
  await act(() => {
    measure(id('game.stats').parentElement!, viewport, 94);
    ['phase', 'ownScore', 'temperature', 'oxygen', 'oceans'].forEach((key, i) =>
      measure(id('game.' + key), [36, 109.5, 142.5, 153, 77][i], 94));
  });
  assert.ok(id('game.overflow'));
  assert.ok(Reflect.get(native(id('game.stats')), 'snapToOffsets')?.length > 1);
  assert.equal(36 + gap() + 109.5 + native(id('game.ownScore')).style.marginRight + gap(), viewport - 22);
});

for (const choice of ['Draft', 'City', 'tile']) {
  test('opening a resource row and going Back keeps the pending ' + choice, async t => {
    const view = fixture(2);
    view.players[1].name = 'Luna';
    if (choice === 'Draft') {
      view.game.phase = 'drafting';
      view.waitingFor = {type: 'card', title: 'Select a card to keep and pass the rest', buttonLabel: 'Select',
        cards: [{name: 'Birds'}, {name: 'Mine'}], min: 1, max: 1};
    } else if (choice === 'City') {
      view.waitingFor = {type: 'projectCard', title: 'Standard projects', buttonLabel: 'Play',
        cards: [{name: 'City', calculatedCost: 25, stage: true}]};
    } else {
      view.game.spaces = [{id: '25', a9: 'D5', spaceType: 'land', bonus: []}, {id: '26', a9: 'D6', spaceType: 'land', bonus: []}];
      view.waitingFor = {type: 'space', title: 'Choose a space', buttonLabel: 'Place greenery', spaces: ['25', '26']};
    }
    const {id, tap, get, render} = await draw(t, play(view));
    const pick = choice === 'Draft' ? 'select.Birds' : choice === 'City' ? 'select.City' : 'map.26';
    if (choice === 'tile') await act(() => measure(id('map.board'), screen.width - 32, 400));
    await tap(pick);
    await tap('game.stock');
    await tap('stock.row.blue');
    assert.ok(!id('stock.table'));
    assert.ok(Reflect.get(native(id('tab.4')), 'accessibilityState').selected);
    assert.ok(Reflect.get(native(id('players.switch.blue')), 'accessibilityState').selected);
    await render(play(structuredClone(view)));
    await tap(get('[aria-label="Back to Turn"]'));
    assert.ok(Reflect.get(native(id('tab.0')), 'accessibilityState').selected);
    if (choice === 'City') assert.ok(id('payment.scroll'));
    else assert.ok(Reflect.get(native(id(pick)), 'accessibilityState')[choice === 'tile' ? 'selected' : 'checked']);
  });
}

test('stock icons switch from inline to stacked before the heading has measurements', async t => {
  screen.width = 440;
  const view = fixture(2);
  const {id, tap, render} = await draw(t, play(view));
  await tap('game.stock');
  const icon = () => native(id('stock.row.blue').lastElementChild!.firstElementChild!.firstElementChild!).style;
  assert.ok(Number.isFinite(icon().left));
  screen.fontScale = 2;
  await render(play(view));
  assert.equal(icon().left, undefined);
  assert.ok(icon().minHeight > 0);
});

test('one Back returns to Turn after opening two rival boards from stock', async t => {
  const {id, tap, get} = await draw(t, play(fixture(3)));
  for (const color of ['blue', 'yellow']) {
    await tap('game.stock');
    await tap('stock.row.' + color);
    assert.ok(id('board.' + color));
  }
  await tap(get('[aria-label="Back to Turn"]'));
  assert.ok(Reflect.get(native(id('tab.0')), 'accessibilityState').selected);
});

for (const [tab, label] of [[2, 'Cards'], [3, 'History']] as const) {
  test('Back to ' + label + ' survives a new prompt on a rival board', async t => {
    const view = fixture(2);
    const {id, tap, get, render, text} = await draw(t, play(view));
    await tap('tab.' + tab);
    await tap('game.stock');
    await tap('stock.row.blue');
    await render(play({...view, requestId: 'next', waitingFor: {type: 'option', title: 'Pass', buttonLabel: 'Pass'}}));
    await tap(get('[aria-label="Back to ' + label + '"]'));
    assert.ok(Reflect.get(native(id('tab.' + tab)), 'accessibilityState').selected);
    if (tab === 3) assert.match(text(), /Past turns/);
    else assert.ok(id('cards.scroll'));
  });
}

test('a tab tap that only dismisses stock keeps Back to Turn', async t => {
  const {id, tap, get} = await draw(t, play(fixture(2)));
  await tap('game.stock');
  await tap('stock.row.blue');
  await tap('game.stock');
  await tap('tab.2');
  assert.ok(!id('stock.table'));
  assert.ok(Reflect.get(native(id('tab.4')), 'accessibilityState').selected);
  await tap(get('[aria-label="Back to Turn"]'));
  assert.ok(Reflect.get(native(id('tab.0')), 'accessibilityState').selected);
});

test('a refused return to History keeps the selected rival', async t => {
  const view = fixture(2);
  view.players[1].name = 'Luna';
  const {id, tap, get, render} = await draw(t, play(view));
  await tap('tab.3');
  await tap('game.stock');
  await tap('stock.row.blue');
  await render(play(view, {busy: true, switching: true}));
  await tap(get('[aria-label="Back to History"]'));
  assert.ok(Reflect.get(native(id('players.switch.blue')), 'accessibilityState').selected);
});

test('Web stock makes the replacement prompt inert and returns to its seat trigger', async t => {
  t.mock.property(Platform, 'OS', 'web');
  const view = fixture(2);
  view.thisPlayer.isActive = true;
  view.cardsInHand = [{name: 'Mine', calculatedCost: 4}, {name: 'Acquired Company', calculatedCost: 10}];
  view.waitingFor = {type: 'or', title: 'Take your first action', buttonLabel: 'Choose', options: [
    {type: 'projectCard', title: 'Play project card', buttonLabel: 'Play', cards: view.cardsInHand},
  ]};
  const {id, tap, get} = await draw(t, play(view));
  await tap('option.0');
  await tap('select.Mine');
  await tap('tab.2');
  await tap(get('[data-id="cards.hand"] [data-id="details.Acquired Company"]'));
  await tap('card.start');
  const scroll = id('draft.replace').parentElement!;
  const prompt = scroll.parentElement!;
  assert.ok(Reflect.get(native(scroll), 'contentContainerStyle'));
  const seat = id('seat.blue');
  await tap(seat);
  assert.ok(prompt.inert);
  assert.equal(Reflect.get(native(prompt), 'pointerEvents'), 'none');
  assert.equal(prompt.getAttribute('aria-hidden'), 'true');
  assert.ok(!scroll.inert);
  await tap('stock.dismiss');
  assert.ok(!prompt.inert);
  assert.equal(document.activeElement, seat);
});

test('Web stock confines keyboard access to the table and header until Escape or selection', async t => {
  t.mock.property(Platform, 'OS', 'web');
  const view = fixture(2);
  view.players[1].name = 'Luna';
  const {id, tap, get} = await draw(t, play(view));
  await tap('tab.3');
  await tap('tab.4');
  const trigger = id('game.stock');
  trigger.focus();
  await tap(trigger);
  const table = id('stock.table');
  const covered = [id('game.tabs'), id('players.switcher').parentElement!, table.previousElementSibling as HTMLElement,
    id('history').parentElement!.parentElement!.parentElement!];
  assert.ok(covered.every(node => node.inert));
  assert.ok(!id('game.header').inert);
  assert.ok(!id('game.stats').closest('[aria-hidden="true"]'));
  assert.ok(table.contains(document.activeElement));
  assert.equal(document.activeElement, table);
  assert.equal(Reflect.get(native(table), 'role'), 'group');
  assert.equal(table.getAttribute('tabindex'), '-1');
  assert.equal(table.getAttribute('aria-label'), 'Resource table');
  assert.equal(native(table).style.outlineWidth, 0);
  await act(() => {document.activeElement?.dispatchEvent(new window.KeyboardEvent('keydown', {key: 'Escape', bubbles: true}));});
  assert.ok(!id('stock.table'));
  assert.ok(covered.every(node => !node.inert));
  assert.equal(document.activeElement, trigger);
  await tap(trigger);
  await tap('stock.row.blue');
  assert.equal(document.activeElement, id('board.blue'));
  assert.ok(get('[aria-label="Back to Players"]'));
  await tap(trigger);
  const dismiss = id('stock.dismissTabs');
  assert.equal(dismiss.tabIndex, -1);
  assert.ok(!id('game.tabs').contains(dismiss));
  await tap(dismiss);
  assert.ok(!id('stock.table') && get('[aria-label="Back to Players"]'));
  await tap('tab.4');
  assert.ok(!get('[aria-label="Back to Players"]'));
  assert.ok(Reflect.get(native(id('players.all')), 'accessibilityState').selected);
});

test('Web choosing the rival whose board is open returns the focus to that board', async t => {
  t.mock.property(Platform, 'OS', 'web');
  const {id, tap} = await draw(t, play(fixture(2)));
  for (let i = 0; i < 2; i++) {
    id('game.stock').focus();
    await tap('game.stock');
    await tap('stock.row.blue');
    assert.ok(document.activeElement === id('board.blue'));
  }
});

test('the table opens at its first column after it was scrolled sideways', async t => {
  const {id, tap} = await draw(t, play(fixture(2)));
  await tap('game.stock');
  const row = id('stock.row.blue').parentElement!.parentElement!;
  const moves: unknown[] = [];
  Object.assign(row, {scrollTo: (to: unknown) => moves.push(to)});
  await tap('game.stock');
  assert.deepEqual(moves, [{x: 0, animated: false}]);
});

test('Web header buttons announce dismissal while stock covers a rival board', async t => {
  t.mock.property(Platform, 'OS', 'web');
  const {id, tap} = await draw(t, play(fixture(2), {delayed: true}));
  await tap('game.stock');
  await tap('stock.row.blue');
  const header = id('game.header');
  const labels = () => Array.from(header.querySelectorAll('[data-role="button"][aria-label]'),
    node => node.getAttribute('aria-label'));
  const before = labels();
  for (const name of ['Back to Turn', 'Back to games', 'Updates delayed. Retry', 'Show scales on Mars']) {
    assert.ok(before.includes(name));
  }
  await tap('game.stock');
  assert.equal(labels().filter(name => name === 'Close resource table').length, 4);
  await tap('stock.dismiss');
  assert.deepEqual(labels(), before);
});

test('return from a resource row restores the previous Players board and forgets a dismissed visit', async t => {
  const view = fixture(2);
  view.players[1].name = 'Luna';
  const {id, tap, get} = await draw(t, play(view));
  await tap('tab.4');
  await tap('players.switch.red');
  await tap('game.stock');
  const stale = Reflect.get(native(id('stock.row.blue')), 'onPress');
  await tap('stock.dismiss');
  await tap('game.stock');
  await act(() => stale({nativeEvent: {}}));
  assert.ok(id('stock.table'));
  await tap('stock.row.blue');
  assert.ok(Reflect.get(native(id('players.switch.blue')), 'accessibilityState').selected);
  await tap(get('[aria-label="Back to Players"]'));
  assert.ok(Reflect.get(native(id('players.switch.red')), 'accessibilityState').selected);
});

test('stacked symbols leave the same height above every amount including raised metal rates', async t => {
  Object.assign(screen, {width: 375, fontScale: 1.6});
  const {id, tap} = await draw(t, play(fixture(5)));
  await tap('game.stock');
  const row = id('stock.row.blue').lastElementChild!;
  assert.ok(native(row).style.gap >= 6);
  const heights = Array.from(row.children, col => native(col.firstElementChild!).style.minHeight);
  assert.equal(heights.length, 6);
  assert.ok(heights[0] >= 23 * 1.6 * 375 / 440);
  assert.equal(new Set(heights).size, 1);
});

for (const [width, fontScale] of [[440, 1], [375, 1], [440, 1.35], [375, 1.35]]) {
  test('every row leaves the same space above the name and below the resources at ' + width + ' and ' + fontScale, async t => {
    Object.assign(screen, {width, fontScale});
    const view = fixture(5);
    view.players.forEach(player => Object.assign(player, {megacredits: 120, megacreditProduction: 24, steel: 34, steelProduction: 11,
      titanium: 14, plants: 17, plantProduction: 10, energy: 16, energyProduction: 13, heat: 44, heatProduction: 12}));
    const {main, id, tap} = await draw(t, play(view));
    await tap('game.stock');
    const rows = Array.from(main.querySelectorAll('[data-id^="stock.row."]')).map(row => native(row).style);
    assert.equal(rows.length, 4);
    const text = 15 * (width / 440) * fontScale;
    for (const {paddingTop, paddingBottom} of rows) {
      const above = Number(paddingTop) + 0.25 * text;
      const below = Number(paddingBottom) + 0.18 * text;
      assert.ok(Math.abs(above - below) <= 1.5, above + ' above, ' + below + ' below');
      if (fontScale === 1) assert.ok(Math.abs(above - (width === 440 ? 12 : 13)) <= 1);
    }

    // Enlarged text gives way before a column leaves the screen.
    assert.equal(Reflect.get(native(id('stock.row.blue').parentElement!.parentElement!), 'scrollEnabled'), false);
  });
}

test('a linked player board insets balances like the divider and rating', async t => {
  const {tap, id} = await draw(t, play(fixture(2)));
  await tap('game.stock');
  await tap('stock.row.blue');
  const row = id('board.stock.blue');
  assert.ok(native(row).style.paddingHorizontal >= 8);
  assert.equal(native(row).style.paddingHorizontal, native(row.previousElementSibling!).style.marginHorizontal);
});

test('six inline groups fit 440 when the heading is too narrow for rival totals', async t => {
  Object.assign(screen, {width: 440, fontScale: 1});
  const view = fixture(5);
  Object.assign(view.players[1], {megacredits: 128, megacreditProduction: -3, heat: 14, heatProduction: 12});
  const {id, tap} = await draw(t, play(view));
  await tap('game.stock');
  for (const {color} of view.players.slice(1)) {
    const row = id('stock.row.' + color).lastElementChild!;
    assert.equal(row.children.length, 6);
    for (const cell of row.children) {
      assert.ok(native(cell).style.width <= 73);
      assert.equal(String(native(cell.firstElementChild!).style.position), 'absolute');
      const icon = native(cell.querySelector('[data-art]')!).style;
      assert.ok(icon.width >= 14);
      assert.ok(native(cell.lastElementChild!.firstElementChild!).style.marginLeft >= icon.width + 2);
    }
  }
  assert.equal(id('stock.row.blue').lastElementChild!.lastElementChild!.lastElementChild!.textContent, '14+12');
});

test('the table follows the whole header when switching between Players and Cards without resizing stock', async t => {
  const {id, tap} = await draw(t, play(fixture(5)));
  const stock = id('game.stock');
  for (const [tab, height] of [[4, 92], [2, 148], [4, 92]]) {
    await tap('tab.' + tab);
    assert.equal(stock, id('game.stock'));
    const header = id('game.header');
    assert.ok(header.contains(stock));
    assert.equal(!!header.querySelector('[data-id="cards.seats"]'), tab === 2);
    await act(() => measure(header, 440, height));
    await tap('game.stock');
    assert.equal(native(id('stock.table')).style.top, height);
    await tap('stock.dismiss');
  }
});

for (const width of [375, 440]) {
  for (const count of [2, 3, 5]) {
    test('resource icons stay closer to their own digits than the previous production at ' + width + ' with ' + count, async t => {
      Object.assign(screen, {width, fontScale: 1});
      const view = fixture(count);
      Object.assign(view.players[1], {megacredits: 128, megacreditProduction: -3, steel: 14, steelProduction: 12});
      const {id, tap} = await draw(t, play(view));
      await tap('game.stock');
      const starts: number[][] = [];
      for (const {color} of view.players.slice(1)) {
        const row = id('stock.row.' + color).lastElementChild!;
        const cells = Array.from(row.children);
        const used = cells.reduce((sum, cell) => sum + native(cell).style.width, 0);
        const gap = (width - 32 - used) / 5;
        starts.push(cells.map((cell, index) => {
          const icon = native(cell.querySelector('[data-art]')!).style;
          const pair = cell.lastElementChild!;
          const amount = native(pair.firstElementChild!).style;
          const after = amount.marginLeft - icon.width;
          assert.ok(after >= 2.5 && after <= 3.1);
          const rate = amount.marginLeft + amount.width + native(pair).style.gap;
          const reserve = Math.ceil((index === 1 ? 28 : 19.5) * width / 440);
          assert.ok(native(cell).style.width + gap - rate - reserve >= 7.99);
          return rate;
        }));
      }
      for (const row of starts) assert.deepEqual(row, starts[0]);
    });
  }
}

test('a held resource row stays bound to the same rival after a reorder', async t => {
  const view = fixture(3);
  const {id, tap, render} = await draw(t, play(view));
  await tap('game.stock');
  const blue = id('stock.row.blue');
  const stale = Reflect.get(native(blue), 'onPress');
  await render(play({...view, players: [view.players[0], view.players[2], view.players[1]]}));
  assert.equal(blue === id('stock.row.blue'), true);
  await act(() => stale({nativeEvent: {}}));
  assert.ok(id('stock.table'));
});

test('the stock table marks a passed rival and restores the dot in the next generation', async t => {
  const view = fixture(3);
  view.game.passedPlayers = ['blue'];
  const {id, tap, render, text} = await draw(t, play(structuredClone(view)));
  await tap('game.stock');
  const row = () => id('stock.row.blue');
  assert.ok(row().querySelector('[data-id="seat.check"]'));
  assert.doesNotMatch(text(row()), /Passed/);
  assert.match(row().getAttribute('aria-label')!, /Passed/);
  await tap('game.stock');
  view.game.generation++;
  view.game.passedPlayers = [];
  await render(play(view));
  await tap('game.stock');
  assert.ok(!row().querySelector('[data-id="seat.check"]'));
});

test('the stock table aligns names with a mix of dots and checkmarks', async t => {
  const view = fixture(3);
  view.game.passedPlayers = ['blue'];
  const {id, tap} = await draw(t, play(view));
  await tap('game.stock');
  const width = (color: string) => native(id('stock.row.' + color).firstElementChild!.firstElementChild!).style.width;
  assert.equal(width('blue'), width('yellow'));
});

for (const [width, fontScale] of [[375, 1], [440, 1], [375, 1.6], [440, 1.6]]) {
  test(`top strips share their insets across game screens at ${width} and scale ${fontScale}`, async t => {
    Object.assign(screen, {width, height: width === 375 ? 667 : 956, fontScale});
    const scale = width / 440;
    const inset = width === 375 && fontScale === 1 ? (43 - 20 * scale) / 2 : 12 * scale * fontScale;
    const state = fixture(5);
    const {id, render, tap} = await draw(t, play(state));
    function check(seats: boolean) {
      const toolbar = native(id('game.stats').parentElement!.parentElement!).style;
      const stock = native(id('game.stock')).style;
      const lines = native(id('game.stockLines')).style;
      assert.ok(stock.minHeight >= 44);
      assert.equal(toolbar.paddingTop, 4);
      assert.equal(22 - 11 * scale + toolbar.paddingBottom, inset);
      assert.equal(lines.paddingVertical, inset);
      assert.equal(!!id('order.ring.red'), seats);
      if (seats) {
        const seat = native(id('seat.red')).style;
        assert.ok(seat.minHeight >= 44);
        const inline = String(seat.flexDirection) === 'row';
        const below = seat.paddingBottom + lines.marginTop + (inline ? 0 : 2 * scale * fontScale);
        assert.ok(Math.abs(below - inset) < 0.01);
        const divider = native(id('seat.blue').firstElementChild!).style;
        assert.ok(Math.abs(divider.bottom + lines.marginTop - inset) < 0.01);
        const arrow = id('cards.overflow');
        if (arrow) assert.equal(native(arrow).style.marginBottom, divider.bottom);
      } else {
        assert.equal(lines.marginTop, 0);
      }
    }
    check(true);
    for (const tab of [1, 2, 3, 4]) {
      await tap('tab.' + tab);
      check(tab !== 4);
    }
    for (const key of ['players.all', 'comparison.overview', 'comparison.resources', 'comparison.tags']) {
      const style = native(id(key)).style;
      assert.ok(style.minHeight >= 44);
      assert.equal(style.paddingVertical, inset);
    }
    await tap('tab.0');
    const next = fixture(2);
    next.game.gameOptions.showVP = 'all';
    next.players[1].name = 'Lu';
    next.waitingFor = {type: 'projectCard', title: 'Standard projects', buttonLabel: 'Play',
      cards: [{name: 'City', calculatedCost: 25, stage: true}]};
    await render(play(next));
    check(true);
    await tap('select.City');
    check(true);
    next.game.phase = 'drafting';
    next.waitingFor = {type: 'card', title: 'Select a card to keep and pass the rest', buttonLabel: 'Select',
      cards: [{name: 'Birds'}, {name: 'Mine'}], min: 1, max: 1};
    await render(play(next));
    check(false);
  });
}
