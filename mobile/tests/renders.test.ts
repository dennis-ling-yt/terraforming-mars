import assert from 'node:assert/strict';
import {test} from 'node:test';
import {act, createElement as h} from 'react';
import {draw, native, renders} from './draw.ts';
import {bundledArt} from './bundledArt.ts';
import {before} from './nextGameApp.ts';
import type {PlayerView} from '../src/game.ts';

const {default: PlaySession} = await import('../src/PlaySession.tsx');
const {offstage} = await import('../src/StockTable.tsx');

const names = ['Mine', 'Birds', 'Research', 'Comet'];
const game = () => {
  const cards = names.map(name => ({name, calculatedCost: 4}));
  const thisPlayer = {...before.thisPlayer, tableau: [{name: 'Helion'}, {name: 'Algae'}]};
  return {...structuredClone(before), thisPlayer, cardsInHand: cards, waitingFor: {type: 'or', title: 'Take your next action', buttonLabel: 'Choose',
    options: [{type: 'projectCard', title: 'Play project card', buttonLabel: 'Play', cards},
      {type: 'option', title: 'Pass for this generation', buttonLabel: 'Pass'}]}} as unknown as PlayerView;
};
const unexpected = () => assert.fail();
const handlers = {service: 'local', table: 'one', account: 'sol', title: 'Test', busy: false, onSubmit: unexpected, save() {},
  onBack: unexpected, onRematch: unexpected, async onRefresh() {}, onPreview: unexpected, onPreviewFailure: unexpected};

// The header, the table and the wrappers that hide the screen behind it.
const around = ['GameHeader', 'Tool', 'Seats', 'SeatMark', 'Inventory', 'StockIcon', 'BoardIcon', 'BoardImage',
  'UnderStock', 'WhileStock', 'StockTable', 'Covered', 'Control', 'View', 'Text'];

// Only the elements outside `game.header`, `stock.table` and the closed table's own dismissal count as tab contents.
function contents(id: (name: string) => HTMLElement) {
  const own = [id('game.header'), id('stock.table'), id('stock.closed')].filter(Boolean);
  return renders.filter(({name, within}) => !around.includes(name) || (['Control', 'Text', 'Covered'].includes(name) && within?.isConnected &&
    !own.some(item => item.contains(within)))).map(item => item.name);
}

for (let tab = 0; tab < 5; tab++) {
  test('opening and closing the resource table renders no contents of tab ' + tab, async t => {
    t.mock.timers.enable({apis: ['setTimeout']});
    const {id, tap} = await draw(t, h(PlaySession, {...handlers, view: game()}));
    for (const other of [0, 1, 2, 3, 4, tab]) await tap('tab.' + other);

    // Cards without a height wait 400 ms for one and then draw again, which on a slow machine fell between the taps.
    await act(() => t.mock.timers.tick(400));
    for (const open of [true, false]) {
      renders.length = 0;
      await tap('game.stock');
      assert.equal(!!id('stock.table'), open);
      assert.ok(renders.length && !renders.some(({name}) => name === 'StockRows'));
      assert.deepEqual(contents(id), tab === 1 ? ['ProjectsLink', 'Control', 'Text'] : []);
    }
  });
}

for (const control of ['game.stock', 'seat.green']) {
  test('ten quick taps on ' + control + ' each toggle the resource table', async t => {
    const view = game();
    view.players.push({...view.thisPlayer, name: 'Luna', color: 'green'});
    const {id, main} = await draw(t, h(PlaySession, {...handlers, view}));
    for (let i = 0; i < 10; i++) {
      const event = {nativeEvent: {pageX: 120, pageY: 130, timestamp: Date.now() + 1000 + i * 60}};
      assert.ok(!Reflect.get(native(main.firstElementChild!), 'onStartShouldSetResponderCapture')(event));
      await act(() => Reflect.get(native(id(control)), 'onPress')(event));
      assert.equal(!!id('stock.table'), i % 2 === 0, 'tap ' + (i + 1));
    }
  });
}

test('a filter or a move by someone else draws no card again', async t => {
  const view = game();

  // Two or four cards are wider than any other number.
  view.cardsInHand = [...names, 'Mangrove', 'Trees', 'Insects'].map(name => ({name, calculatedCost: 4, isDisabled: name === 'Birds'}));
  view.waitingFor!.options![0].cards = view.cardsInHand;
  const page = (next: PlayerView) => h(PlaySession, {...handlers, view: next});
  const cards = () => renders.filter(({name}) => name === 'CardRow').length;
  renders.length = 0;
  const {id, tap, render} = await draw(t, page(view));
  await tap('tab.2');
  assert.ok(cards());
  const moved = structuredClone(view);
  moved.players[1].megacredits++;
  for (const change of [() => tap('filters.ready'), () => tap('filters.ready'), () => render(page(moved))]) {
    renders.length = 0;
    await change();
    assert.ok(id('cards.hand') && renders.length);
    assert.equal(cards(), 0);
  }
});

test('the first visit to Mars finds the map already drawn', async t => {
  const view = game();
  view.game.spaces = [{id: '14', a9: 'C1', spaceType: 'land', bonus: []}];
  const {id, tap} = await draw(t, h(PlaySession, {...handlers, view}));
  assert.ok(id('map.board').closest('[aria-hidden="true"]'));
  renders.length = 0;
  await tap('tab.1');
  assert.ok(!id('map.board').closest('[aria-hidden="true"]'));
  assert.ok(!renders.some(({name}) => ['PlayMap', 'MapCell', 'GlobalTracks'].includes(name)));
});

test('search opens and closes without drawing the header rows, the tags or another tab again', async t => {
  const {id, tap} = await draw(t, h(PlaySession, {...handlers, view: game()}));
  await tap('tab.2');
  const hand = id('cards.scroll');
  const part = (name: string) => hand.querySelector<HTMLElement>('[data-id="' + name + '"]')!;
  const tags = part('filters.tagRow');
  for (const [button, open] of [['filters.search', true], ['filters.done', false]] as const) {
    renders.length = 0;
    await tap(part(button));
    assert.equal(!!part('filters.query'), open);
    assert.equal(!!id('game.stats'), !open);
    assert.ok(part('filters.tagRow') === tags);
    for (const name of ['Seats', 'Inventory', 'TagRow', 'CardRow', 'Turn']) {
      assert.ok(!renders.some(item => item.name === name), name + ', ' + button);
    }
  }
});

test('choosing to play a card draws no card again, and leaving the list drops its filter', async t => {
  const view = game();
  view.waitingFor!.options![0].cards = names.map(name => ({name, calculatedCost: 4, isDisabled: name === 'Birds'}));
  const {main, tap} = await draw(t, h(PlaySession, {...handlers, view}));
  const shown = () => main.querySelectorAll('[data-id^="select."]').length;
  assert.equal(shown(), 0);
  renders.length = 0;
  await tap('option.0');
  assert.equal(renders.filter(({name}) => name === 'CardRow').length, 0);
  assert.equal(shown(), 4);
  await tap('filters.ready');
  assert.equal(shown(), 3);
  await tap('choice.change');
  assert.equal(shown(), 0);
  await tap('option.0');
  assert.equal(shown(), 4);
});

test('the closed table and the prepared project list are out of sight and out of reach', async t => {
  const {id} = await draw(t, h(PlaySession, {...handlers, view: game()}));
  const closed = id('stock.closed');
  assert.deepEqual(native(closed).style.transform, Reflect.get(offstage, 'transform'));
  assert.equal(Reflect.get(native(closed), 'pointerEvents'), 'none');
  assert.equal(native(id('choice.ready')).style.display, 'none');
  for (const part of [closed, id('choice.ready')]) assert.equal(part.getAttribute('aria-hidden'), 'true');
});

test('another tab never shows the arrow of the form it replaces, even before that form renders', async t => {
  const {get, id, tap} = await draw(t, h(PlaySession, {...handlers, view: game()}));
  await tap('option.0');
  const arrow = () => get('[data-id="game.header"] [data-icon="chevron-back"]');
  assert.ok(arrow());
  Object.assign(globalThis, {IS_REACT_ACT_ENVIRONMENT: false});
  t.after(() => Object.assign(globalThis, {IS_REACT_ACT_ENVIRONMENT: true}));
  renders.length = 0;
  id('tab.2').click();
  await Promise.resolve();
  assert.ok(!id('turn.scroll') || id('turn.scroll').closest('[hidden]'));
  assert.ok(!renders.some(({name}) => name === 'Turn'));
  assert.ok(!arrow());
  await new Promise(done => setTimeout(done, 20));
});

// A press that began before the screen changed and ends after it.
const late = (node: Element) => {
  const press = Reflect.get(native(node), 'onPress');
  return () => act(() => press({nativeEvent: {timestamp: Date.now() + 99999, pageX: 150, pageY: 300}}));
};

for (const cover of ['payment', 'another tab', 'a search']) {
  test('a late press on a project behind ' + cover + ' leaves the selection alone', async t => {
    await bundledArt(t);
    const saves: unknown[] = [];
    const {id, get, tap, main} = await draw(t, h(PlaySession, {...handlers, view: game(), save: draft => saves.push(draft)}));
    await tap('option.0');
    const press = late(id('select.Birds'));
    if (cover === 'payment') await tap('select.Mine');
    if (cover === 'another tab') await tap('tab.2');
    if (cover === 'a search') {
      await tap(get('[data-id="cards.picker"] [data-id="filters.search"]'));
      await act(() => Reflect.get(native(id('filters.query')), 'onChangeText')('Mine'));
    }
    assert.ok(main.querySelector('[aria-hidden=true] [data-id="select.Birds"], [data-id="card.parked"] [data-id="select.Birds"]'));
    const count = saves.length;
    await press();
    assert.equal(saves.length, count);
  });
}

test('a late press on Back during a search stays in the game', async t => {
  const {id, get, tap} = await draw(t, h(PlaySession, {...handlers, view: game()}));
  await tap('tab.2');
  const press = late(get('[aria-label="Back to games"]'));
  await tap('filters.search');
  assert.equal(id('game.header').getAttribute('aria-hidden'), 'true');
  await press();
});

test('Search and another tab pressed together leave the header in place', async t => {
  const {id, tap} = await draw(t, h(PlaySession, {...handlers, view: game()}));
  await tap('tab.2');
  const [search, mars] = [id('filters.search'), id('tab.1')];
  await act(() => {
    search.click();
    mars.click();
  });
  assert.ok(Reflect.get(native(id('tab.1')), 'accessibilityState').selected);
  assert.notEqual(id('game.header').getAttribute('aria-hidden'), 'true');
});

test('a search on a rival board keeps its tags mounted', async t => {
  await bundledArt(t);
  const view = game();
  view.players[1].tableau = names.map(name => ({name})) as never;
  const {id, tap} = await draw(t, h(PlaySession, {...handlers, view}));
  await tap('game.stock');
  await tap('stock.row.blue');
  const part = (name: string) => id('board.blue').querySelector<HTMLElement>('[data-id="' + name + '"]')!;
  const tags = part('filters.tagRow');
  await tap(part('filters.search'));
  assert.ok(tags && part('filters.query') && part('filters.tagRow') === tags);
});

test('an offered project can be chosen when a disabled one shares its name', async t => {
  await bundledArt(t);
  const view = game();
  const option = view.waitingFor!.options![0];
  option.cards = [{...option.cards![1], isDisabled: true}, ...option.cards!];
  const saves: unknown[] = [];
  const {main, tap} = await draw(t, h(PlaySession, {...handlers, view, save: draft => saves.push(draft)}));
  await tap('option.0');
  const birds = [...main.querySelectorAll<HTMLElement>('[data-id="select.Birds"]')];
  assert.equal(birds.length, 2);
  await tap(birds.find(node => Reflect.get(native(node), 'accessibilityRole') === 'checkbox')!);
  assert.match(JSON.stringify(saves.at(-1)), /Birds/);
});
