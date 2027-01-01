import {openBoard} from './openBoard.ts';
import assert from 'node:assert/strict';
import {test} from 'node:test';
import React, {act, createElement as h} from 'react';
import {draw, measure, native, screen} from './draw.ts';
import type {PlayerView, Prompt} from '../src/game.ts';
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
  test('City fits every cutoff without shifting the next action at ' + width, async t => {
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
    const changes = id('move.changes');
    assert.equal(Reflect.get(native(line), 'pointerEvents'), 'none');
    assert.equal(line.getAttribute('aria-hidden'), 'true');
    assert.equal(native(line).style.position, 'absolute');
    assert.equal(native(line).style.height, 28);
    assert.equal(native(line).style.top, -6);
    await act(() => {
      measure(line, width - 32, 28);
      measure(changes, 0, 0);
    });
    assert.equal(text(line), '');
    const resize = (w: number, h: number) => act(() => measure(line, w, h));
    await act(() => measure(changes, 200, 20));
    assert.equal(text(line), '-25+1C1');
    assert.deepEqual(Array.from(changes.querySelectorAll('[data-art],[data-icon]'), node => node.getAttribute('data-art') ?? node.getAttribute('data-icon')),
      ['megacredits', 'arrow-forward', 'production box', 'megacredits', 'city']);
    assert.equal(native(changes.querySelector('span')!).style.fontSize, 15);
    for (const [w, height, scale] of [[200, 20, undefined], [160, 20, 0.8], [149, 20, undefined], [200, 19, undefined]] as const) {
      await resize(w, height);
      assert.equal(!changes.hidden, height === 20 && w >= 150, w + ' x ' + height);
      if (scale) assert.deepEqual(native(changes).style.transform, [{scale}]);
      assert.equal(native(changes).style.transformOrigin, 'left center');
    }
    await resize(width - 32, 28);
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
    const stale = native(changes).onLayout;
    screen.fontScale = 2;
    await render(play(city));
    await act(() => {
      measure(id('move.line'), width - 32, 28);
      measure(id('move.changes'), 288, 36);
      stale({nativeEvent: {layout: {width: 144, height: 20}}});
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
    measure(id('move.line'), 343, 28);
    measure(id('move.changes'), 700, 20);
  });
  assert.equal(text(id('move.line')), '');
  assert.equal(id('move.changes').textContent, '-2'.repeat(6) + '+3'.repeat(6) + 'C1');
  assert.equal(id('move.changes').querySelectorAll('[data-art="production box"]').length, 6);
  await render(play({...city, resources: {}}));
  await act(() => {
    measure(id('move.line'), 343, 28);
    measure(id('move.changes'), 35, 18);
  });
  assert.equal(text(id('move.line')), 'C1');
  assert.ok(!id('move.changes').querySelector('[data-icon="arrow-forward"]'));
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

test('the line leaves the card search and the open resource table alone', async t => {
  const project = {type: 'projectCard', title: 'Play project card', buttonLabel: 'Play', cards: [{name: 'Mine'}, {name: 'Asteroid'}]};
  const {id, tap, text} = await draw(t, play(city, {view: {...view, cardsInHand: project.cards, waitingFor: project}}));
  const size = () => act(() => {
    measure(id('move.line'), 343, 28);
    measure(id('move.changes'), 200, 20);
  });
  await size();
  assert.match(text(id('move.line')), /C1/);
  await tap('game.stock');
  assert.equal(text(id('move.line')), '');
  await tap('stock.dismiss');
  assert.match(text(id('move.line')), /C1/);
  await tap('filters.search');
  assert.ok(!id('move.line'));
  await tap('filters.done');
  await size();
  assert.match(text(id('move.line')), /C1/);
});

test('a line that shrinks to its width may be higher than its space, but never after the space got smaller', async t => {
  const pay = {type: 'payment', title: 'Pay the fee', buttonLabel: 'Pay', amount: 5, paymentOptions: {steel: true}};
  const {id, text} = await draw(t, play(city, {view: {...view, waitingFor: pay}}));
  const size = (width: number, height: number) => act(() => measure(id('move.changes'), width, height));
  await act(() => measure(id('game.stockLines'), 343, 46));
  const room = native(id('move.line')).style.height;
  await act(() => measure(id('move.line'), 343, room));
  await size(420, room / 0.82);
  assert.match(text(id('move.line')), /C1/);
  await size(100, room);
  assert.match(text(id('move.line')), /C1/);
  await act(() => measure(id('game.stockLines'), 343, 47));
  assert.ok(native(id('move.line')).style.height < room);
  assert.equal(text(id('move.line')), '');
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
      measure(line(), width - 32, gap);
      measure(id('move.changes'), 200, 20);
    });
    const stale = native(line()).onLayout;
    await size(28);
    assert.match(text(line()), /C1/);
    await tap('select.Mine');
    assert.ok(id('payment.scroll'));
    assert.equal(native(line()).style.height, 12);
    assert.equal(native(line()).style.top + native(line()).style.height, 6);
    assert.equal(text(line()), '');
    await size(12);
    await act(() => stale({nativeEvent: {layout: {width: width - 32, height: 28}}}));
    assert.equal(text(line()), '');
    const money = get('[aria-label^="Megacredits, stock"]');
    assert.match(money.getAttribute('aria-label')!, /stock −25, production \+1/);
    assert.ok(highlighted(money));
    await tap(get('[aria-label="Back to projects"]'));
    assert.equal(native(line()).style.height, 28);
    assert.equal(text(line()), '');
    await size(28);
    assert.match(text(line()), /C1/);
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

test('a pinned choice gives the result its own empty part as well', async t => {
  Object.assign(screen, {width: 440, height: 850});
  const fee = {type: 'payment', title: 'Pay the fee', buttonLabel: 'Pay', amount: 5, paymentOptions: {steel: true}};
  const waitingFor = {type: 'or', title: 'Choose an effect', buttonLabel: 'Choose',
    options: [fee, {type: 'option', title: 'Skip', buttonLabel: 'Skip'}]};
  const {id, tap} = await draw(t, play(city, {view: {...view, waitingFor}}));
  await tap('option.0');
  assert.ok(id('choice.change') && id('payment.scroll'));
  assert.equal(native(id('move.line')).style.height, 6 + 38);
});

const choices: Array<[string, Prompt, number]> = [
  ['an award', {type: 'or', title: 'Fund an award', buttonLabel: 'Fund', options: [{type: 'option', title: 'Miner', buttonLabel: 'Fund'}]}, 38],
  ['a placement', {type: 'space', title: 'Select space for greenery tile', buttonLabel: 'Place', spaces: ['12']}, 31],
];
for (const [name, option, room] of choices) {
  for (const height of [667, 956]) {
    test('the result stands midway above ' + name + ' at height ' + height, async t => {
      Object.assign(screen, {width: height === 667 ? 375 : 440, height});
      const waitingFor = {type: 'or', title: 'Take your next action', buttonLabel: 'Take action',
        options: [option, {type: 'option', title: 'Pass for this generation', buttonLabel: 'Pass'}]};
      const {id, tap} = await draw(t, play(city, {view: {...view, waitingFor}}));
      assert.equal(native(id('move.line')).style.height, 28);
      await tap('option.0');
      assert.ok(id('choice.change'));
      assert.equal(native(id('move.line')).style.height, 6 + room);
    });
  }
}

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
  test('waiting keeps the same room for the result without moving controls or clipping larger text at ' + width, async t => {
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
      measure(line(), width - 32, 28);
      measure(id('move.changes'), 200, height);
    });
    assert.equal(native(line()).style.top, -6);
    assert.equal(native(line()).style.height, 28);
    await size(28);
    assert.match(text(line()), /C1/);
    await size(29);
    assert.equal(text(line()), '');
    assert.deepEqual(controls(), before);
    const list = get('[data-icon="time-outline"]').parentElement!.parentElement!.parentElement!;
    const {paddingTop} = Object.assign({}, ...[Reflect.get(native(list), 'contentContainerStyle')].flat());
    assert.equal(paddingTop, 28 - 6, 'the first panel starts below the line');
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

for (const [width, height, place] of [[375, 667, 'in the list'], [440, 956, 'above the list']] as const) {
  test('the result of a move stays above the letters of a placement title that fills its row ' + place, async t => {
    Object.assign(screen, {width, height, fontScale: 1});
    const placing = {type: 'space', title: {message: 'Convert ${0} plants into greenery', data: [{type: 1, value: '8'}]}, buttonLabel: 'Place greenery',
      spaces: ['14']} as Prompt;
    const menu = {type: 'or', title: 'Take your next action', buttonLabel: 'Continue', options: [placing, {type: 'option', title: 'Gain heat', buttonLabel: 'Gain'}]};
    const {id, tap} = await draw(t, play(city, {view: {...view, waitingFor: menu} as PlayerView}));
    await tap('option.0');
    const title = native(id('choice.change').querySelector('span')!) as object;
    assert.equal(id('turn.scroll').contains(id('choice.change')), place === 'in the list');
    const room = () => native(id('move.line')).style.height;
    const usual = room();
    for (const [y, less] of [[11, 0], [9, 0], [5, 4], [0, 9], [9, 0]]) {
      await act(() => Reflect.get(title, 'onLayout')({nativeEvent: {layout: {y}}}));
      assert.equal(room(), usual - less);
    }
  });
}
