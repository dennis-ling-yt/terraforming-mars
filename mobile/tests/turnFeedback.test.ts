import {openBoard} from './openBoard.ts';
import assert from 'node:assert/strict';
import {test} from 'node:test';
import React, {act, createElement as h} from 'react';
import {draw, measure, native, screen} from './draw.ts';
import type {PlayerView} from '../src/game.ts';
import type {TimedFeedback} from '../src/moveFeedback.ts';

const {pressGuard} = await import('../src/turnDraft.ts');
const {default: Play} = await import('../src/Play.tsx');
const owner = {name: 'Sol', color: 'blue', terraformRating: 20, tableau: [], tags: {}, isActive: true,
  megacredits: 8, megacreditProduction: 1, steel: 8, steelValue: 2, steelProduction: 0,
  titanium: 3, titaniumProduction: 0, titaniumValue: 3, plants: 3, plantProduction: 0,
  energy: 0, energyProduction: 0, heat: 3, heatProduction: 6};
function highlighted(cell: Element) {
  const layer = cell.querySelector('[data-id="stock.highlight"]');
  return layer && native(layer).style.backgroundColor;
}

const placement = {id: '14', event: '1:8:14'};
const view = {color: owner.color, thisPlayer: owner, players: [owner, {...owner, name: 'Luna', color: 'red'}],
  cardsInHand: [], preludeCardsInHand: [], requestId: 'next', waitingFor: {type: 'option', title: 'Take your next action', buttonLabel: 'Continue'},
  game: {phase: 'action', generation: 1, gameOptions: {boardName: 'Tharsis', showVP: 'none', expansions: {}},
    passedPlayers: [], milestones: [], awards: [], temperature: -30, oxygenLevel: 0, oceans: 1,
    spaces: [{id: '14', a9: 'C1', tileType: 2, placement, bonus: []}]}} as unknown as PlayerView;
const city = {resources: {megacredits: {stock: -25, production: 1}}, placements: [placement], expiresAt: Date.now() + 60000};
function play(feedback?: TimedFeedback, props: Partial<React.ComponentProps<typeof Play>> = {}) {
  return h(Play, {view, feedback, title: 'Test', busy: false, covered: false, save() {}, ...props} as React.ComponentProps<typeof Play>);
}

for (const width of [375, 440]) {
  test('City fits both cutoffs without shifting the next action at ' + width, async t => {
    screen.width = width;
    const submit = t.mock.fn();
    const {main, id, get, render, text} = await draw(t, play());
    const money = get('[aria-label^="Megacredits, stock"]');
    const layout = () => ['game.stock', 'game.stats', 'turn.scroll', 'turn.actions', 'turn.submit'].map(name => native(id(name)).style);
    const before = layout();
    const row = money.parentElement!;
    const scroll = t.mock.fn();
    Object.assign(row, {scrollTo: scroll});
    await render(play(city, {onSubmit: submit}));
    assert.match(money.getAttribute('aria-label')!, /stock 8, production \+1.*stock −25, production \+1/);
    assert.ok(highlighted(money));
    assert.equal(main.querySelectorAll('[aria-label*="change"]').length, 1);
    const line = id('move.line');
    const totals = id('move.resources');
    const tile = id('move.tiles');
    assert.equal(Reflect.get(native(line), 'pointerEvents'), 'none');
    assert.equal(line.getAttribute('aria-hidden'), 'true');
    assert.equal(native(line).style.position, 'absolute');
    assert.equal(native(line).style.height, 22);
    assert.equal(native(line).style.top, -6);
    await act(() => {
      measure(line, width - 48, 22);
      measure(totals, 0, 0);
      measure(tile, 80, 18);
    });
    assert.equal(text(line), '');
    const resize = (w: number, h: number) => act(() => measure(line, w, h));
    await act(() => {
      measure(totals, 144, 16);
      measure(tile, 80, 18);
      measure(line, width - 48, 22);
    });
    assert.match(text(line), /−25 M€.*\+1City at C1/);
    assert.ok(id('move.resources').querySelector('[data-art="production box"]'));
    assert.ok(id('move.resources').querySelector('[data-art="megacredits"]'));
    assert.equal(native(totals.querySelector('span')!).style.fontSize, 14);
    assert.ok(tile.querySelector('[data-art="city"]'));
    const full = 144 + 8 + 80;
    await resize(full, 18);
    assert.ok(!tile.hidden && !totals.hidden);
    for (const [w, height] of [[full - 1, 18], [full, 17], [144, 16]]) {
      await resize(w, height);
      assert.ok(tile.hidden && !totals.hidden);
    }
    for (const [w, height] of [[143, 16], [144, 15]]) {
      await resize(w, height);
      assert.equal(text(line), '');
    }
    await resize(full, 18);
    assert.deepEqual(layout(), before);
    assert.equal(scroll.mock.callCount(), 0);
    const prior = width === 375 ? 1000 : 2000;
    pressGuard.record(prior, undefined, 'action');
    const press = (timestamp: number) => act(() => {
      Reflect.get(native(id('turn.submit')), 'onPress')({nativeEvent: {timestamp}});
    });
    await press(prior + 349);
    assert.equal(submit.mock.callCount(), 0);
    await press(prior + 350);
    assert.equal(submit.mock.callCount(), 1);
    const stale = native(totals).onLayout;
    screen.fontScale = 2;
    await render(play(city));
    await act(() => {
      measure(id('move.line'), width - 48, 22);
      measure(id('move.resources'), 288, 32);
      measure(id('move.tiles'), 160, 36);
      stale({nativeEvent: {layout: {width: 144, height: 16}}});
    });
    assert.equal(text(id('move.line')), '');
    assert.ok(highlighted(money));
    assert.match(money.getAttribute('aria-label')!, /stock −25/);
    await render(play());
    assert.ok(!highlighted(money));
    assert.ok(!id('move.line'));
    assert.equal(money.parentElement, row);
  });
}

test('dense losses keep every signed accessible detail and metal value even when nothing fits', async t => {
  const resources = Object.fromEntries(['megacredits', 'steel', 'titanium', 'plants', 'energy', 'heat']
    .map(key => [key, {stock: 3, production: -2}]));
  const {main, id, text, render} = await draw(t, play({...city, resources}));
  const cells = main.querySelectorAll('[aria-label*="stock +3, production −2"]');
  assert.equal(cells.length, 6);
  assert.match(cells[1].getAttribute('aria-label')!, /worth 2 megacredits each/);
  await act(() => {
    measure(id('move.line'), 327, 22);
    measure(id('move.resources'), 1080, 17);
    measure(id('move.tiles'), 80, 18);
  });
  assert.equal(text(id('move.line')), '');
  assert.match(id('move.resources').textContent!, /−2/);
  assert.ok(id('move.resources').querySelector('[data-art="production box"]'));
  assert.ok(id('move.resources').querySelector('[data-art="heat"]'));
  await render(play({...city, resources: {}}));
  assert.ok(!id('move.resources'));
  await act(() => {
    measure(id('move.line'), 327, 22);
    measure(id('move.tiles'), 80, 18);
  });
  assert.equal(text(id('move.line')), 'City at C1');
  await render(play({resources: {}, expiresAt: city.expiresAt}));
  assert.ok(!id('move.line'));
});

test('scroll, covered layers, rivals and expiry cannot expose a stale line', async t => {
  const {id, tap, render, get} = await draw(t, play(city));
  const changed = () => get('[aria-label*="stock −25"]');
  assert.ok(changed());
  const scroll = (y: number) => act(() => {
    Reflect.get(native(id('turn.scroll')), 'onScroll')({nativeEvent: {contentOffset: {y}}});
  });
  await scroll(30);
  assert.ok(!id('move.line'));
  await scroll(0);
  assert.ok(id('move.line'));
  for (const props of [{covered: true}, {sheet: true}]) {
    await render(play(city, props));
    assert.ok(!changed() && !id('move.line'));
  }
  await render(play(city));
  await tap('tab.2');
  assert.ok(changed() && !id('move.line'));
  await openBoard(tap, 'red');
  assert.ok(!changed());
  await tap('tab.2');
  assert.ok(changed());
  await tap('tab.0');
  assert.ok(id('move.line'));
  await render(play({...city, expiresAt: Date.now()}));
  assert.ok(!changed() && !id('move.line'));
});

test('a late timeout cannot keep changes on a remeasured total', async t => {
  t.mock.timers.enable({apis: ['Date'], now: 1000});
  const {get} = await draw(t, play({...city, expiresAt: 4000}));
  const money = get('[aria-label*="stock −25"]');
  assert.ok(money);
  t.mock.timers.tick(3000);
  await act(() => measure(money, 64, 22));
  assert.doesNotMatch(money.getAttribute('aria-label')!, /change in/);
  assert.ok(!highlighted(money));
});

test('payment and the retained project list have independent scroll positions', async t => {
  const mine = {name: 'Mine', calculatedCost: 4};
  const project = {type: 'projectCard', title: 'Play project card', buttonLabel: 'Play', cards: [mine, {name: 'Asteroid'}]};
  const {id, tap, get} = await draw(t, play(city, {view: {...view, cardsInHand: [mine], waitingFor: project}}));
  const scroll = (name: string, y: number) => act(() => {
    Reflect.get(native(id(name)), 'onScroll')({nativeEvent: {contentOffset: {y}}});
  });
  let timestamp = Date.now();
  const back = async () => {
    timestamp += 500;
    await act(() => Reflect.get(native(get('[aria-label="Back to projects"]')), 'onPress')({nativeEvent: {timestamp}}));
    assert.ok(!id('payment.scroll'));
  };
  await scroll('turn.scroll', 70);
  assert.ok(!id('move.line'));
  await tap('select.Mine');
  assert.ok(id('payment.scroll'));
  assert.ok(id('move.line'));
  await scroll('payment.scroll', 40);
  assert.ok(!id('move.line'));
  await scroll('payment.scroll', 0);
  await back();
  assert.ok(!id('move.line'));
  await scroll('turn.scroll', 0);
  await tap('select.Mine');
  await scroll('payment.scroll', 40);
  await back();
  assert.ok(id('move.line'));
});

for (const [width, height] of [[375, 667], [440, 956]]) {
  test('expanded project payment measures the smaller feedback gap before painting at ' + width, async t => {
    Object.assign(screen, {width, height});
    const mine = {name: 'Mine', calculatedCost: 4};
    const project = {type: 'projectCard', title: 'Play project card', buttonLabel: 'Play', cards: [mine, {name: 'Asteroid'}]};
    const {id, tap, get, text} = await draw(t, play(city, {view: {...view, cardsInHand: [mine], waitingFor: project}}));
    const line = () => id('move.line');
    const size = (gap: number) => act(() => {
      measure(line(), width - 48, gap);
      measure(id('move.resources'), 144, 16);
      measure(id('move.tiles'), 80, 18);
    });
    const stale = native(line()).onLayout;
    await size(22);
    assert.match(text(line()), /City at C1/);
    await tap('select.Mine');
    assert.ok(id('payment.scroll'));
    assert.equal(native(line()).style.height, 12);
    assert.equal(native(line()).style.top + native(line()).style.height, 6);
    assert.equal(text(line()), '');
    await size(12);
    await act(() => stale({nativeEvent: {layout: {width: width - 48, height: 22}}}));
    assert.equal(text(line()), '');
    const money = get('[aria-label^="Megacredits, stock"]');
    assert.match(money.getAttribute('aria-label')!, /stock −25, production \+1/);
    assert.ok(highlighted(money));
    await tap(get('[aria-label="Back to projects"]'));
    assert.equal(native(line()).style.height, 22);
    assert.equal(text(line()), '');
    await size(22);
    assert.match(text(line()), /City at C1/);
  });
}

test('the actual Turn scroll event restores feedback after a picker resets the saved position', async t => {
  t.mock.timers.enable({apis: ['Date'], now: 1000});
  const mine = {name: 'Mine', calculatedCost: 4};
  const project = {type: 'projectCard', title: 'Play project card', buttonLabel: 'Play', cards: [mine, {name: 'Asteroid'}]};
  const menu = {type: 'or', title: 'Take your first action', buttonLabel: 'Choose',
    options: [project, {type: 'option', title: 'Pass for this generation', buttonLabel: 'Pass'}]};
  const {id, tap} = await draw(t, play({...city, expiresAt: 4000}, {view: {...view, cardsInHand: [mine], waitingFor: menu}}));
  const list = id('turn.scroll');
  const scroll = (y: number) => act(() => Reflect.get(native(list), 'onScroll')({nativeEvent: {contentOffset: {y}}}));
  const scrollTo = t.mock.fn();
  Object.assign(list, {scrollTo});
  t.mock.method(Object.getPrototypeOf(list), 'measureLayout', (_origin: Element, done: (x: number, y: number) => void) => done(0, 0));
  await scroll(90);
  assert.ok(!id('move.line'));
  await tap('option.0');
  assert.deepEqual(scrollTo.mock.calls.at(-1)?.arguments[0], {y: 0, animated: false});
  await scroll(0);
  assert.ok(id('move.line'));
  await tap('choice.change');
  await tap('tab.2');
  await scroll(60);
  await tap('tab.0');
  assert.ok(!id('move.line'));
  await scroll(0);
  assert.ok(id('move.line'));
  await tap('tab.2');
  t.mock.timers.tick(3000);
  await tap('tab.0');
  assert.ok(!id('move.line'));
});

test('a pinned choice keeps the full result gap above expanded payment', async t => {
  Object.assign(screen, {width: 440, height: 850});
  const fee = {type: 'payment', title: 'Pay the fee', buttonLabel: 'Pay', amount: 5, paymentOptions: {steel: true}};
  const waitingFor = {type: 'or', title: 'Choose an effect', buttonLabel: 'Choose',
    options: [fee, {type: 'option', title: 'Skip', buttonLabel: 'Skip'}]};
  const {id, tap} = await draw(t, play(city, {view: {...view, waitingFor}}));
  await tap('option.0');
  assert.ok(id('choice.change') && id('payment.scroll'));
  assert.equal(native(id('move.line')).style.height, 22);
});

for (const width of [375, 440]) {
  test('simultaneous balance highlights leave space after Energy +7 without shifting cells at ' + width, async t => {
    screen.width = width;
    t.mock.timers.enable({apis: ['Date'], now: 1000});
    const player = {...view.thisPlayer, energy: 6, energyProduction: 7, heat: 30, plants: 18, steel: 6, steelProduction: 4};
    const props = {view: {...view, thisPlayer: player, players: [player, view.players[1]]}};
    const {id, render, tap} = await draw(t, play(undefined, props));
    const items = () => Array.from(id('game.stock').querySelectorAll('[aria-label*=", stock "]'));
    const cells = items();
    const row = cells[0].parentElement!;
    const scroll = t.mock.fn();
    Object.assign(row, {scrollTo: scroll});
    await act(() => {
      measure(row.parentElement!, width - 32, 36);
      cells.forEach(cell => measure(cell, 72, 36));
    });
    assert.ok(Reflect.get(native(row), 'pagingEnabled'));
    const geometry = () => items().map(cell => {
      return [native(cell).style, ...Array.from(cell.querySelectorAll('i,span'), node => native(node).style)];
    });
    const before = geometry();
    const resources = Object.fromEntries(['megacredits', 'steel', 'titanium', 'plants', 'energy', 'heat'].map(key => [key, {stock: 1}]));
    const changed = play({resources, expiresAt: 4000}, props);
    await render(changed);
    assert.equal(cells[4].textContent, '6+7');
    for (const [i, cell] of items().entries()) {
      assert.equal(cell, cells[i]);
      assert.ok(highlighted(cell));
      assert.equal(native(cell).style.paddingRight ?? 0, 0);
      const layer = native(cell.querySelector('[data-id="stock.highlight"]')!);
      assert.equal(Reflect.get(layer, 'pointerEvents'), 'none');
      assert.equal(layer.style.position, 'absolute');
      assert.equal(layer.style.right, -2);
      assert.ok(Reflect.get(native(cell), 'focusable'));
      assert.match(cell.getAttribute('aria-label')!, /change in stock \+1/);
    }
    assert.deepEqual(geometry(), before);
    assert.equal(scroll.mock.callCount(), 0);
    await tap('tab.2');
    await openBoard(tap, 'red');
    assert.ok(items().every(cell => !highlighted(cell) && !cell.getAttribute('aria-label')?.includes('change in')));
    await tap('tab.2');
    assert.ok(items().every(cell => highlighted(cell)));
    const energy = items()[4];
    const restoredRow = energy.parentElement!;
    await act(() => {
      measure(restoredRow.parentElement!, width - 32, 36);
      items().forEach(cell => measure(cell, 51, 36));
    });
    const restored = geometry();
    assert.equal(Reflect.get(native(restoredRow), 'scrollEnabled'), false);
    t.mock.timers.tick(3000);
    await render(play({resources, expiresAt: 4000}, props));
    assert.ok(items().every(cell => !highlighted(cell) && !cell.getAttribute('aria-label')?.includes('change in')));
    assert.equal(items()[4], energy);
    assert.equal(Reflect.get(native(restoredRow), 'scrollEnabled'), false);
    assert.deepEqual(geometry(), restored);
  });
}

for (const [width, height] of [[375, 667], [440, 956]]) {
  test('waiting centers the result without moving controls or clipping larger text at ' + width, async t => {
    Object.assign(screen, {width, height});
    t.mock.timers.enable({apis: ['Date'], now: 1000});
    const waiting = {view: {...view, waitingFor: undefined}};
    const feedback = {...city, expiresAt: 4000};
    const {id, get, render, text} = await draw(t, play(undefined, waiting));
    const controls = () => ['game.stock', 'game.tabs'].map(key => native(id(key)).style);
    const before = controls();
    await render(play(feedback, waiting));
    const line = () => id('move.line');
    const size = (height: number) => act(() => {
      measure(line(), width - 48, 22);
      measure(id('move.resources'), 144, height);
      measure(id('move.tiles'), 80, height);
    });
    await size(18);
    assert.match(text(line()), /City at C1/);
    assert.equal(native(line()).style.top, -6);
    assert.equal(native(line()).style.height, 22);
    for (const key of ['move.resources', 'move.tiles']) {
      assert.deepEqual(native(id(key)).style.transform, [{translateY: -1}]);
    }
    await size(22);
    assert.match(text(line()), /City at C1/);
    assert.ok(!native(id('move.tiles')).style.transform);
    await size(23);
    assert.equal(text(line()), '');
    assert.deepEqual(controls(), before);
    const list = get('[data-icon="time-outline"]').parentElement!.parentElement!.parentElement!;
    const scroll = (y: number) => act(() => Reflect.get(native(list), 'onScroll')({nativeEvent: {contentOffset: {y}}}));
    await scroll(12);
    assert.ok(!line());
    await scroll(0);
    assert.ok(line());
    t.mock.timers.tick(3000);
    await render(play(feedback, waiting));
    assert.ok(!line());
    assert.deepEqual(controls(), before);
  });
}
