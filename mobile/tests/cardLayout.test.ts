import {openBoard} from './openBoard.ts';
import assert from 'node:assert/strict';
import {beforeEach, test} from 'node:test';
import {act, createElement as h, Profiler} from 'react';
import {draw, measure, native, parked, screen} from './draw.ts';
import {bundledArt} from './bundledArt.ts';
import type {GridAnchor, GridScroll} from '../src/Mosaic.tsx';
import {emptyPayment, type PlayerView, type Prompt} from '../src/game.ts';

const {default: PlaySession} = await import('../src/PlaySession.tsx');
const {CardList, CardRows} = await import('../src/CardList.tsx');
const {loadedArt} = await import('../src/GameIcon.tsx');
const {pressGuard} = await import('../src/turnDraft.ts');
beforeEach(() => loadedArt.clear());
const names = ['Titanium Mine', 'Viral Enhancers', 'Asteroid', 'Hired Raiders', 'Release of Inert Gases'];
const cards = names.map((name, i) => ({name, calculatedCost: [7, 9, 14, 1, 14][i], isDisabled: i === 2}));
const prompt: Prompt = {type: 'projectCard', title: 'Play project card', buttonLabel: 'Play', cards};
function game() {
  const player = {name: 'Sol', color: 'blue', isActive: true, megacredits: 38, tags: {}, tableau: []};
  return {
    color: player.color, thisPlayer: player, players: [player, {...player, color: 'red', name: 'Luna', tableau: [{name: 'Birds'}]}],
    cardsInHand: cards, draftedCards: [], preludeCardsInHand: [], dealtProjectCards: [], requestId: 'one',
    game: {phase: 'action', generation: 2, gameOptions: {boardName: 'Tharsis'}, passedPlayers: [], spaces: [],
      temperature: -14, oxygenLevel: 0, oceans: 9},
    waitingFor: {type: 'or', title: 'Take your next action', buttonLabel: 'Choose', options: [prompt]},
  } as unknown as PlayerView;
}

function play(view = game(), onSubmit: React.ComponentProps<typeof PlaySession>['onSubmit'] = () => assert.fail('Unexpected move')) {
  return h(PlaySession, {view, service: 'local', table: 'one', account: 'sol', title: 'Test', busy: false,
    onBack() {}, onRematch() {}, save() {}, async onRefresh() {}, onPreview: () => assert.fail(),
    onPreviewFailure: () => assert.fail(), onSubmit});
}

function props(node: Element) {
  return native(node) as ReturnType<typeof native> & {
    nativeID: string; experimental_accessibilityOrder: string[]; pointerEvents: string;
    onLoadEnd?: () => void; onChangeText: (text: string) => void;
    onScroll: (event: {nativeEvent: {contentOffset: {y: number}}}) => void;
    accessibilityState: {selected: boolean; checked: boolean; disabled: boolean};
  };
}

function lenses(root: Element) {
  return Array.from(root.querySelectorAll<HTMLElement>('[data-id^="details."]'));
}

function order(root: Element) {
  return lenses(root).map(lens => lens.dataset.id!.slice(8));
}

function grid(root: Element) {
  const cells = lenses(root).map(lens => lens.parentElement!.parentElement!.parentElement!);
  const list = cells[0].parentElement!;
  const art = Array.from(list.querySelectorAll('[data-art]'));
  const layout = (i: number, height: number) => measure(cells[i], native(cells[i]).style.width, height);
  const positions = () => cells.map(cell => {
    const {left, top} = native(cell).style;
    return [left, top];
  });
  const finish = (heights: number[]) => act(() => {
    heights.forEach((height, i) => layout(i, height));
    art.forEach(image => props(image).onLoadEnd?.());
  });
  return {list, cells, art, layout, positions, finish};
}

function waiting(list: HTMLElement) {
  assert.ok(list.hidden, 'do not show a temporary row layout or an incomplete face');
  assert.equal(props(list).pointerEvents, 'none');
  assert.equal(list.getAttribute('aria-hidden'), 'true');
}

for (const width of [375, 440]) {
  for (const count of [2, 3]) {
    test('a restored one-row Draft exposes the pick before submission at ' + width + ' for ' + count, async t => {
      Object.assign(screen, {width, height: width === 375 ? 667 : 956, fontScale: 1});
      const view = game();
      view.game.phase = 'drafting';
      pressGuard.record(-Infinity);
      t.after(() => pressGuard.record(-Infinity));
      const pack = ['Birds', 'Mine', 'Windmills'].slice(0, count);
      view.waitingFor = {type: 'card', min: 1, max: 1, title: 'Select a card', buttonLabel: 'Select', cards: pack.map(name => ({name}))};
      const {id, render, tap} = await draw(t, null);
      const moves: unknown[] = [];
      let enabled = 0;
      const onRender = () => {
        const button = id('turn.submit');
        if (!button || button.closest('[aria-hidden="true"]') || Reflect.get(native(button), 'disabled')) return;
        enabled++;
        for (const name of pack) {
          const card = id('select.' + name);
          assert.ok(card && !card.closest('[hidden], [aria-hidden="true"]'));
          assert.equal(props(card).accessibilityState.checked, name === 'Birds');
        }
      };
      const page = play(view, action => moves.push(action));
      await render(h(Profiler, {id: 'small', onRender},
        h(PlaySession, {...page.props, initial: {step: 0, draft: {cards: ['Birds']}}})));
      await grid(id('cards.picker')).finish(pack.map(() => 140));
      assert.ok(enabled);
      assert.deepEqual(moves, []);
      await tap('turn.submit');
      assert.equal(moves.length, 1);
    });
  }

  test('every enabled restored Draft commit exposes its marked pack at ' + width, async t => {
    Object.assign(screen, {width, height: width === 375 ? 667 : 956, fontScale: 1});
    const view = game();
    view.game.phase = 'drafting';
    const pack = ['Birds', 'Mine', 'Windmills', 'Designed Microorganisms'];
    view.waitingFor = {type: 'card', min: 1, max: 1, title: 'Select a card', buttonLabel: 'Select', cards: pack.map(name => ({name}))};
    const {main, render, id, tap} = await draw(t, null);
    const frames: string[][] = [];
    const moves: unknown[] = [];
    let tried = false;
    const onRender = () => {
      const submit = id('turn.submit');
      if (!submit || submit.closest('[aria-hidden="true"]')) return;
      if (!tried && id('select.Birds')?.closest('[hidden]')) {
        tried = true;
        Reflect.get(native(submit), 'onPress')({nativeEvent: {timestamp: Date.now() + 500}});
      }
      if (Reflect.get(native(submit), 'disabled')) return;
      frames.push(pack.map(name => {
        const card = id('select.' + name);
        if (!card || card.closest('[hidden]') || card.closest('[aria-hidden="true"]')) return 'hidden';
        return props(card).accessibilityState.checked ? 'picked' : 'visible';
      }));
    };
    const page = play(view, action => moves.push(action));
    const mount = () => render(h(Profiler, {id: 'draft', onRender},
      h(PlaySession, {...page.props, initial: {step: 0, draft: {cards: ['Birds']}}})));
    const blocked = (control: string) => {
      const layer = id(control).closest<HTMLElement>('[aria-hidden="true"]');
      assert.ok(layer && layer.hidden);
      assert.equal(props(layer).pointerEvents, 'none');
    };
    await mount();
    const {list, cells, layout, art} = grid(id('cards.picker'));
    waiting(list);
    await act(() => cells.forEach((_, i) => layout(i, 140)));
    waiting(list);
    assert.ok(tried);
    assert.deepEqual(moves, []);
    assert.deepEqual(frames, []);
    await act(() => art.forEach(image => props(image).onLoadEnd?.()));
    assert.ok(frames.length && main.contains(list));
    blocked('cards.scroll');
    await tap('tab.2');
    blocked('turn.submit');
    await tap('tab.0');
    assert.ok(!id('turn.submit').closest('[hidden]'));
    screen.fontScale = 1.5;
    await mount();
    await act(() => cells.forEach((_, i) => layout(i, 190)));
    await act(() => measure(list, width - 56, 420));
    await act(() => cells.forEach((_, i) => layout(i, 210)));
    await act(() => {
      measure(list, width - 32, 420);
      measure(list, width - 56, 420);
    });
    assert.ok(!list.hidden);
    assert.equal(Reflect.get(native(id('turn.submit')), 'disabled'), false);
    assert.deepEqual(moves, []);
    for (const frame of frames) assert.deepEqual(frame, ['picked', 'visible', 'visible', 'visible']);
  });

  test('the private Hand can finish layout before first display and scrolls its controls at ' + width, async t => {
    screen.width = width;
    const {id, get, tap} = await draw(t, play());
    const list = id('cards.scroll');
    assert.ok(list && list.closest('[aria-hidden="true"]'));
    assert.equal(Reflect.get(native(list.closest('[aria-hidden="true"]')!), 'pointerEvents'), 'none');
    assert.ok(list.contains(id('cards.side.board')) && !list.contains(id('cards.seats')));
    const {art, layout} = grid(id('cards.hand'));
    await act(() => {
      names.forEach((_, i) => layout(i, 140 + i));
      for (const image of art) props(image).onLoadEnd?.();
    });
    await tap('tab.2');
    assert.equal(list.closest('[aria-hidden="true"]'), null);
    assert.ok(!get('[data-id="cards.hand"] [aria-hidden="true"] [data-id="details.Viral Enhancers"]'));
    assert.equal(id('cards.scroll'), list);
    await tap('cards.side.board');
    assert.ok(!id('cards.seats').closest('[hidden]'));
    assert.ok(list.closest('[hidden]'));
    await tap('cards.side.hand');
    assert.equal(id('cards.scroll'), list);
    assert.ok(!list.contains(id('cards.seats')));
    assert.ok(list.contains(id('cards.side.board')));
  });

  test('a short overflowing Hand can scroll the side controls clear of the grid at ' + width, async t => {
    screen.width = width;
    const {id, tap} = await draw(t, play());
    await tap('tab.2');
    const list = id('cards.scroll');
    const inset = () => Reflect.get(native(list), 'contentContainerStyle').paddingBottom;
    const clearance = inset();
    const height = width === 375 ? 496 : 743;
    const layout = (body: number) => act(() => {
      measure(list, width, height);
      const layout = {y: 64, width, height: body};
      native(id('cards.body')).onLayout({nativeEvent: {layout}});
    });
    await layout(380);
    assert.equal(inset(), width === 375 ? height - 380 : clearance);
    await layout(774);
    assert.equal(inset(), clearance);
    await layout(150);
    assert.equal(inset(), clearance);
  });

  test('cold Hand reveals complete faces down columns and keeps the visible card at ' + width, async t => {
    screen.width = width;
    const {id, tap, render} = await draw(t, play());
    await tap('tab.2');
    const hand = id('cards.hand');
    const {list, cells, art, layout, positions} = grid(hand);
    const lens = id('details.Viral Enhancers');
    const scroll = id('cards.scroll');
    const offsets: number[] = [];
    Object.assign(scroll, {getInnerViewRef: () => scroll, scrollTo: ({y}: {y: number}) => offsets.push(y)});
    Object.assign(list, {measureLayout: (_: Element, done: (x: number, y: number) => void) => done(0, 50)});
    assert.deepEqual(order(hand), names);
    waiting(list);
    const symbols = cells[4].querySelectorAll('[data-art="tr"]');
    assert.equal(symbols.length, 2);
    assert.ok(cells[4].querySelector('[data-art="tag-event"]'));
    await act(() => {
      [100, 140, 170, 150].forEach((height, i) => layout(i, height));
      layout(4, 0);
      for (const image of art) if (image !== symbols[1]) props(image).onLoadEnd?.();
    });
    waiting(list);
    await tap('tab.0');
    await act(() => layout(4, 110));
    await tap('tab.2');
    waiting(list);
    await act(() => props(symbols[1]).onLoadEnd?.());
    assert.ok(!list.hidden && props(list).pointerEvents !== 'none');
    const stride = (width - 44) / 3 + 6;
    assert.deepEqual(positions(), [[0, 0], [0, 106], [stride, 0], [stride, 176], [2 * stride, 0]]);
    assert.deepEqual(props(list).experimental_accessibilityOrder, cells.map(cell => props(cell).nativeID));
    props(scroll).onScroll({nativeEvent: {contentOffset: {y: 180}}});
    await act(() => layout(0, 137));
    assert.deepEqual(offsets, [217]);
    assert.deepEqual(positions()[1], [0, 143]);
    await openBoard(tap, 'red');
    assert.ok(id('players.switcher'));
    await tap('tab.2');
    await tap('tab.0');
    await tap('tab.2');
    assert.equal(id('cards.scroll'), scroll);
    assert.equal(id('details.Viral Enhancers'), lens);
    assert.deepEqual(offsets, [217]);
    screen.fontScale = 1.6;
    await render(play());
    waiting(list);
    await act(() => [170, 160, 200, 180, 130].forEach((height, i) => layout(i, height)));
    const half = (width - 40) / 2;
    assert.deepEqual(positions(), [[0, 0], [0, 178], [0, 346], [half + 8, 0], [half + 8, 188]]);
    assert.ok(!list.hidden);
    assert.equal(id('details.Viral Enhancers'), lens);
    assert.equal(offsets.at(-1), 252);
  });

  test('Turn starts in Hand columns even when the offer puts playable cards first at ' + width, async t => {
    screen.width = width;
    const view = game();
    const hand = ['AI Central', 'Giant Ice Asteroid', 'Media Archives', 'Mine', 'Beam From A Thorium Asteroid', 'Research'];
    view.cardsInHand = hand.map(name => ({name}));
    const offer = [1, 2, 3, 5, 0, 4].map(i => ({name: hand[i], calculatedCost: i + 1, isDisabled: i === 0 || i === 4}));
    view.waitingFor!.options = [{type: 'option', title: 'Pass', buttonLabel: 'Pass'}, {...prompt, cards: offer}];
    const moves: unknown[] = [];
    const {tap, id, get, text} = await draw(t, play(view, action => moves.push(action)));
    await tap('option.1');
    const picker = id('cards.picker');
    const expected = ['Media Archives', 'Mine', 'Beam From A Thorium Asteroid', 'Research', 'AI Central', 'Giant Ice Asteroid'];
    assert.deepEqual(order(picker), expected);
    assert.equal(props(id('filters.sort')).accessibilityState.selected, false);
    for (const [i, count] of [6, 4, 6].entries()) {
      if (i) await tap('filters.ready');
      const cells = grid(picker);
      await cells.finish(Array(count).fill(125));
      assert.deepEqual(order(picker), count === 4 ? [expected[0], expected[1], expected[3], expected[5]] : expected);
      assert.deepEqual(cells.positions()[1], [0, count === 4 ? 133 : 131]);
    }
    await tap('details.Mine');
    await tap(get('aside [aria-label="Select card"]'));
    assert.match(text(), /Pay 4 M€/);
    await tap('payment.change');
    assert.deepEqual(order(picker), expected);
    await tap('filters.sort');
    await tap('filters.order.original');
    assert.deepEqual(order(picker), offer.map(card => card.name));
    assert.equal(props(id('filters.sort')).accessibilityState.selected, true);
    await tap('tab.2');
    assert.deepEqual(order(id('cards.hand')), expected);
    await tap('tab.0');
    assert.deepEqual(order(picker), offer.map(card => card.name));
    await tap('filters.sort');
    await tap('filters.order.type');
    await grid(picker).finish(Array(6).fill(125));
    await tap('select.Mine');
    assert.deepEqual(moves, []);
    await act(() => Reflect.get(native(id('turn.submit')), 'onPress')({nativeEvent: {timestamp: Date.now() + 500}}));
    assert.deepEqual(moves, [{type: 'or', index: 1, response: {type: 'projectCard', card: 'Mine',
      payment: {...emptyPayment(), megacredits: 4}}}]);
  });

  test('a distinct Turn offer keeps its original order at ' + width, async t => {
    screen.width = width;
    const view = game();
    const offer = [cards[3], cards[1], cards[0]];
    view.waitingFor!.options = [{...prompt, cards: offer}];
    const {tap, id} = await draw(t, play(view));
    await tap('option.0');
    assert.deepEqual(order(id('cards.picker')), offer.map(card => card.name));
    assert.match(id('filters.sort').getAttribute('aria-label')!, /Offer order/);
  });

  test('a manual Hand sort leaves new Turn pickers in offer order at ' + width, async t => {
    screen.width = width;
    const view = game();
    const offer = [...cards].reverse();
    view.waitingFor!.options = [{...prompt, cards: offer}];
    const {tap, id} = await draw(t, play(view));
    await tap('tab.2');
    await tap('filters.sort');
    await tap('filters.order.cost');
    await tap('tab.0');
    await tap('option.0');
    assert.deepEqual(order(id('cards.picker')), offer.map(card => card.name));
    await tap('tab.2');
    assert.deepEqual(order(id('cards.hand')), [names[3], names[0], names[1], names[2], names[4]]);
  });

  test('sorting Hand leaves an open project list as it is at ' + width, async t => {
    screen.width = width;
    const {tap, id, get} = await draw(t, play());
    await tap('option.0');
    const list = id('cards.picker');
    await tap(get('[data-id="cards.picker"] [data-id="filters.ready"]'));
    const shown = order(list);
    await tap('tab.2');
    await tap(get('[data-id="cards.hand"] [data-id="filters.sort"]'));
    await tap('filters.order.cost');
    await tap('tab.0');
    assert.ok(id('cards.picker') === list);
    assert.deepEqual(order(list), shown);
  });

  test('Turn project tools keep filter state and payment separate from Hand at ' + width, async t => {
    screen.width = width;
    const {id, tap, get, text} = await draw(t, play());
    await tap('option.0');
    const picker = id('cards.picker');
    const tool = (name: string) => get('[data-id="cards.picker"] [data-id="filters.' + name + '"]');
    for (const name of ['tag.building', 'ready', 'search', 'sort']) {
      const button = tool(name);
      assert.ok(button.querySelector(name === 'tag.building' ? '[data-art="tag-building"]' : '[data-icon]'), name);
      if (name === 'ready') assert.equal(text(button), 'Playable4');
      else assert.doesNotMatch(text(button), /[a-z]/i);
      assert.ok(button.getAttribute('aria-label'));
      assert.ok(native(button).style.minHeight >= 44 && (name === 'tag.building' || native(button).style.minWidth >= 44));
    }
    assert.match(tool('ready').getAttribute('aria-label')!, /Playable 4/);
    assert.deepEqual(order(picker), names);
    assert.equal(id('select.Asteroid').dataset.role, 'button');
    await tap(tool('ready'));
    assert.equal(props(tool('ready')).accessibilityState.selected, true);
    assert.equal(text(tool('count')), '4 of 5 projects');
    assert.ok(!id('select.Asteroid'));
    await tap(tool('search'));
    await act(() => props(tool('query')).onChangeText('mine'));
    await act(() => Reflect.get(native(tool('query')), 'onSubmitEditing')());
    assert.deepEqual(order(picker), ['Titanium Mine']);
    await tap(tool('tag.building'));
    await tap('tab.2');
    assert.deepEqual(order(id('cards.hand')), names);
    await tap('tab.0');
    assert.equal(text(tool('count')), '1 of 5 projects');
    await tap(tool('clear'));
    await tap(tool('sort'));
    await tap(tool('order.cost'));
    assert.deepEqual(order(picker), [names[3], names[0], names[1], names[2], names[4]]);
    const target = id('select.Titanium Mine');
    await tap(target);
    assert.match(text(), /Pay 7 M€/);
    await tap(get('[aria-label="Back to projects"]'));
    assert.equal(id('select.Titanium Mine'), target);
    assert.ok(!props(target).accessibilityState.checked);
    await tap(tool('sort'));
    await tap(tool('order.type'));
    const current = grid(picker);
    await current.finish([120, 140, 160, 150, 110]);
    assert.equal(current.positions()[1][1], 126);
    assert.deepEqual(order(picker), names);
    await tap(tool('sort'));
    await tap('tab.2');
    assert.ok(!get('aside'));
    await tap('tab.0');
    assert.equal(id('select.Titanium Mine'), target);
  });
}

function dimmed(root: Element, selector = '[data-art^="tag-"]') {
  let node = root.querySelector(selector);
  assert.ok(node, selector);
  while (node !== root) {
    if (native(node).style.opacity < 1) return true;
    node = node.parentElement!;
  }
  return false;
}

test('Turn dims only the blocked face and Playable keeps the bright project even above cash', async t => {
  const view = game();
  view.thisPlayer.megacredits = 2;
  const offer = [
    {name: 'Titanium Mine', calculatedCost: 7, warnings: ['deckTooSmall']},
    {name: 'Asteroid', calculatedCost: 1, isDisabled: true},
  ];
  view.cardsInHand = offer.map(({name, calculatedCost}) => ({name, calculatedCost}));
  view.waitingFor!.options = [{...prompt, cards: offer}];
  const page = play(view);
  const {id, get, tap, render} = await draw(t, page);
  await tap('option.0');
  const picker = id('cards.picker');
  await grid(picker).finish([120, 140]);
  assert.deepEqual(order(picker), ['Titanium Mine', 'Asteroid']);
  const blocked = id('select.Asteroid');
  const row = blocked.parentElement!;
  assert.ok(dimmed(row));
  assert.ok(!dimmed(id('select.Titanium Mine').parentElement!));
  assert.ok(!dimmed(row, '[data-id="card.picker"]'));
  assert.ok(!dimmed(row, '[data-id="details.Asteroid"]'));
  assert.match(blocked.getAttribute('aria-label')!, /Cannot select/);
  assert.equal(native(blocked).accessibilityHint, 'Open card details');
  for (const target of [blocked, id('details.Asteroid')]) {
    await tap(target);
    assert.ok(!dimmed(id('reader.face')));
    assert.ok(!get('aside [aria-label="Select card"]'));
    await tap(get('[aria-label="Close details"]'));
  }
  for (const stale of [{delayed: true}, {confirmMove() {}}]) {
    await render(h(PlaySession, {...page.props, ...stale}));
    assert.ok(!dimmed(id('select.Asteroid').parentElement!));
  }
  await render(page);
  assert.ok(dimmed(id('select.Asteroid').parentElement!));
  assert.match(id('filters.ready').getAttribute('aria-label')!, /Playable 1/);
  await tap('filters.ready');
  assert.deepEqual(order(picker), ['Titanium Mine']);
  await tap('select.Titanium Mine');
  assert.ok(props(id('select.Titanium Mine')).accessibilityState.checked);
  await tap('tab.2');
  assert.ok(!dimmed(id('cards.hand').querySelector('[data-id="details.Asteroid"]')!.parentElement!));
});

test('dimming follows the direct offer on refresh and stays neutral without current evidence', async t => {
  const view = game();
  const list = (state: PlayerView, option = prompt, rows = option.cards!) => h(CardList, {
    mode: 'picker', view: state, prompt: option, cards: rows, selected: [], onChange() {}, warnings: () => null,
  });
  const {id, render} = await draw(t, list(view));
  const shaded = () => dimmed(id('select.Asteroid').parentElement!);
  assert.ok(shaded());
  const refreshed = {...prompt, cards: cards.map(({name, calculatedCost}) => ({name, calculatedCost}))};
  await render(list({...view, waitingFor: {...view.waitingFor!, options: [refreshed]}}, refreshed));
  assert.ok(!shaded());
  for (const state of [
    {...view, cardsInHand: []},
    {...view, requestId: undefined},
    {...view, color: 'red'},
    {...view, thisPlayer: {...view.thisPlayer, isActive: false}},
    {...view, game: {...view.game, phase: 'drafting'}},
    {...view, waitingFor: prompt},
  ]) {
    await render(list(state));
    assert.ok(!shaded());
  }
  await render(list(view, {...prompt}));
  assert.ok(!shaded());
  await render(list(view, {...prompt, type: 'card', title: 'Sell patents'}));
  assert.ok(!shaded());
  await render(list(view, prompt, cards.map(card => ({...card}))));
  assert.ok(!shaded());
});

test('filtering and sorting a Hand keeps the same lens and never exposes a partial layout', async t => {
  const {id, tap} = await draw(t, play());
  await tap('tab.2');
  const hand = id('cards.hand');
  const lens = id('details.Hired Raiders');
  await grid(hand).finish([100, 130, 170, 190, 100]);
  await tap('filters.ready');
  const filtered = grid(hand);
  waiting(filtered.list);
  await filtered.finish([120, 140, 150, 130]);
  assert.deepEqual(filtered.positions(), [[0, 0], [0, 128], [175.5, 0], [175.5, 158]]);
  await tap('filters.sort');
  await tap('filters.order.cost');
  assert.deepEqual(order(hand), [names[3], names[0], names[1], names[4]]);
  await grid(hand).finish([170, 120, 140, 100]);
  await tap('filters.sort');
  await tap('filters.order.type');
  const sorted = grid(hand);
  await sorted.finish([120, 140, 150, 130]);
  assert.deepEqual(sorted.positions(), [[0, 0], [0, 128], [175.5, 0], [175.5, 158]]);
  assert.equal(id('details.Hired Raiders'), lens);
  await tap('filters.ready');
  await grid(hand).finish([100, 130, 170, 190, 100]);
  assert.equal(id('details.Hired Raiders'), lens);
  assert.deepEqual(order(hand), names);
});

test('late warning changes height without moving picks across columns or replacing controls', async t => {
  const rows = (selected: boolean) => h(CardRows, {rows: cards.map((card, i) => ({
    card, onPress() {}, selected: i === 1 && selected, warnings: i === 0 && selected ? h('em', {}, 'Warning') : undefined,
  }))});
  const {id, main, render} = await draw(t, rows(false));
  const {finish, positions, list} = grid(main);
  await finish([100, 120, 160, 120, 90]);
  const initial = positions();
  assert.deepEqual(initial.map(([x]) => x), [0, 331 / 3 + 6, 2 * (331 / 3 + 6), 0, 331 / 3 + 6]);
  const lens = id('details.Viral Enhancers');
  await render(rows(true));
  await finish([150, 120, 160, 120, 90]);
  assert.deepEqual(positions().map(([x]) => x), initial.map(([x]) => x));
  assert.equal(positions()[3][1], 156);
  assert.equal(native(list).style.height, 276);
  await render(rows(false));
  await finish([100, 120, 160, 120, 90]);
  assert.deepEqual(positions(), initial);
  assert.equal(id('details.Viral Enhancers'), lens);
});

test('native bounds supply missing layout events, and a lost image callback cannot blank the grid', async t => {
  t.mock.timers.enable({apis: ['setTimeout']});
  const view = game();
  const hand = () => h(CardList, {view, cards, mode: 'hand', draft: {}});
  const {main, render} = await draw(t, hand());
  const {list, cells, positions} = grid(main);
  waiting(list);
  cells.forEach((cell, i) => Object.assign(cell, {getBoundingClientRect: () => ({height: 100 + i})}));
  await act(() => measure(list, 280, 300));
  await render(hand());
  await act(() => t.mock.timers.tick(1000));
  assert.ok(!list.hidden);
  assert.deepEqual(positions(), [[0, 0], [0, 108], [0, 217], [144, 0], [144, 111]]);
});

test('Turn search reveals matches above the footer and releases the keyboard for payment', async t => {
  const {Keyboard} = await import('react-native');
  const prior = Keyboard.addListener;
  const listeners = new Map<string, () => void>();
  Object.assign(Keyboard, {addListener(name: string, handler: () => void) {
    listeners.set(name, handler);
    return {remove() {listeners.delete(name);}};
  }});
  t.after(() => {Keyboard.addListener = prior;});
  const {tap, id} = await draw(t, play());
  await tap('option.0');
  const scroll = id('turn.scroll');
  const offsets: number[] = [];
  Object.assign(scroll, {getInnerViewRef: () => scroll, scrollTo: ({y}: {y: number}) => offsets.push(y),
    measure: (done: (...values: number[]) => void) => done(0, 0, 343, 177)});
  await tap('filters.search');
  let focused = true;
  Object.assign(id('filters.query'), {isFocused: () => focused, blur: () => {focused = false;},
    measureLayout: (_: Element, done: (...values: number[]) => void) => done(0, 180, 240, 44)});
  await act(() => listeners.get('keyboardWillShow')?.());
  assert.ok(id('game.tabs').hidden);
  await act(() => listeners.get('keyboardDidShow')?.());
  assert.equal(offsets.at(-1), 179);
  await tap('select.Titanium Mine');
  assert.equal(focused, false);
  await act(() => listeners.get('keyboardWillHide')?.());
  assert.ok(!id('game.tabs').hidden);
});

test('an inline project payment stays with a selected card hidden by search', async t => {
  const removed: string[][] = [];
  const {id, tap, main, get, text} = await draw(t, h(CardList, {
    mode: 'picker', view: game(), prompt, cards, selected: [names[0]], onChange: next => removed.push(next),
    warnings: () => null, payment: h('p', {id: 'payment'}),
  }));
  assert.ok(!id('filters.sort'));
  await tap('filters.search');
  await act(() => props(id('filters.query')).onChangeText('raiders'));
  await act(() => Reflect.get(native(id('filters.query')), 'onSubmitEditing')());
  assert.deepEqual(order(main), [names[0], names[3]]);
  assert.match(text(), /Selected outside these filters/);
  assert.equal(get('#payment').parentElement!.previousElementSibling, id('details.Titanium Mine').parentElement!.parentElement);
  assert.equal(main.querySelectorAll('#payment').length, 1);
  await tap('select.Titanium Mine');
  assert.deepEqual(removed, [[]]);
});

test('cards added back by clearing filters show at once with symbols that already loaded', async t => {
  const {id, tap} = await draw(t, play());
  await tap('tab.2');
  const hand = id('cards.hand');
  await grid(hand).finish([100, 130, 170, 190, 100]);
  await tap('filters.ready');
  await grid(hand).finish([120, 140, 150, 130]);
  await tap('filters.ready');
  const {list, layout} = grid(hand);
  await act(() => [100, 130, 170, 190, 100].forEach((height, i) => layout(i, height)));
  assert.ok(!list.hidden);
  assert.equal(props(list).pointerEvents, 'auto');
});

test('symbols that never load delay the first cards once, not again when the rest join them', async t => {
  t.mock.timers.enable({apis: ['setTimeout']});
  t.mock.method(window.HTMLElement.prototype, 'getBoundingClientRect', () => ({width: 120, height: 120}));
  const view = game();
  view.cardsInHand = [...names, 'Algae', 'Birds', 'Trees', 'Insects', 'Mangrove', 'Comet', 'Farming', 'Moss', 'Bushes', 'Lichen', 'Grass']
    .map(name => ({name, calculatedCost: 4}));
  const {id, tap} = await draw(t, play(view));
  await tap('tab.2');
  const hand = id('cards.hand');
  assert.ok(grid(hand).list.hidden && lenses(hand).length < view.cardsInHand.length);
  await act(() => t.mock.timers.tick(400));
  assert.equal(lenses(hand).length, view.cardsInHand.length);
  assert.ok(!grid(hand).list.hidden);
});

for (const run of [
  {name: 'at the top', offset: 0},
  {name: 'while the card at the top edge moves', offset: 450},
  {name: 'back in the middle', offset: 1500},
  {name: 'when the list ends above the last position', offset: 5000},
  {name: 'when what is above the list closes', offset: 100, above: 800},
  {name: 'when they changed out of sight', offset: 1500, taller: 30},
]) {
  test('cards the filters hid are back in place in the first frame ' + run.name, async t => {
    let top = run.above ?? 150;
    let taller = 0;
    const names = Array.from({length: 40}, (_, i) => 'Card ' + i);
    const height = (node: HTMLElement) => {
      const i = names.indexOf(lenses(node)[0]?.dataset.id?.slice(8) ?? '');
      return 100 + 10 * (i % 7) + (i % 5 ? taller : 0);
    };
    t.mock.method(window.HTMLElement.prototype, 'getBoundingClientRect', function(this: HTMLElement) {
      return {width: 120, height: height(this)};
    });
    const prototype: object = window.HTMLElement.prototype;
    const measureLayout: unknown = Reflect.get(prototype, 'measureLayout');
    Object.assign(prototype, {measureLayout: (_: unknown, done: (x: number, y: number) => void) => done(0, top)});
    t.after(() => Object.assign(prototype, {measureLayout}));
    const node = {getInnerViewRef: () => node, scrollTo() {}};
    const anchor: GridAnchor = {offset: 0};
    const scroll = {ref: {current: node}, anchor} as unknown as GridScroll;
    const page = (shows: (i: number) => boolean) => {
      const rows = names.map((name, i) => ({card: {name}, limit: i % 5 > 0 && taller > 0}));
      return h(CardRows, {flow: 'columns', scroll, rows: rows.filter((_, i) => shows(i)), hidden: rows.filter((_, i) => !shows(i))});
    };
    const {main, render} = await draw(t, page(() => true));
    const state = () => {
      const {list, positions} = grid(main);
      const places = positions();
      return {height: native(list).style.height, hidden: list.hidden,
        cells: new Map(order(main).map((name, i) => [name, places[i]]))};
    };
    await render(page(i => i % 5 === 0));
    anchor.offset = run.offset;
    top = 150;
    taller = run.taller ?? 0;

    const settled = render(page(() => true));
    const first = state();
    await settled;
    await act(() => new Promise(done => setTimeout(done, 20)));
    const whole = state();
    assert.deepEqual([...whole.cells.keys()], names);
    assert.ok(!first.hidden);
    if (!run.above && !run.taller) assert.ok(first.cells.size < names.length, 'the rest waits');
    assert.equal(first.height, whole.height);
    const offset = Math.min(anchor.offset, top + whole.height - screen.height);
    for (const [name, place] of whole.cells) {
      const y = top + Number(place[1]) - offset;
      const drawn = first.cells.get(name);
      if (y < screen.height && y + 160 > 0) assert.ok(drawn, name + ' is on the screen');
      if (drawn) assert.deepEqual(drawn, place);
    }
  });
}

test('a scrolled list that changes never hides the cards it already shows', async t => {
  t.mock.method(window.HTMLElement.prototype, 'getBoundingClientRect', () => ({width: 120, height: 120}));
  const node = {getInnerViewRef: () => node, scrollTo() {}};
  const scroll = {ref: {current: node}, anchor: {offset: 900}} as unknown as GridScroll;
  const page = (count: number, first = 0) => h(CardRows, {flow: 'columns', scroll,
    rows: Array.from({length: count}, (_, i) => ({card: {name: 'Card ' + (i + first)}}))});
  const {main, render} = await draw(t, page(40));
  assert.equal(order(main).length, 40);
  for (const next of [page(41), page(39, 1)]) {
    const settled = render(next);
    assert.equal(order(main).length, Reflect.get(next.props, 'rows').length);
    assert.ok(!main.querySelector(parked));
    await settled;
  }
});

test('a browser puts the card at the top edge back before it paints', async t => {
  const {Platform} = await import('react-native');
  t.mock.property(Platform, 'OS', 'web');
  t.mock.method(window.HTMLElement.prototype, 'getBoundingClientRect', () => ({width: 120, height: 120, top: 0}));
  const offsets: number[] = [];
  const node = {getInnerViewRef: () => ({getBoundingClientRect: () => ({top: -50})}), scrollTo: ({y}: {y: number}) => offsets.push(y)};
  const anchor: GridAnchor = {offset: 0};
  const scroll = {ref: {current: node}, anchor} as unknown as GridScroll;
  const page = (first: number) => h(CardRows, {flow: 'columns', scroll,
    rows: Array.from({length: 40 - first}, (_, i) => ({card: {name: 'Card ' + (i + first)}}))});
  const {render} = await draw(t, page(3));
  assert.equal(anchor.top, 50);
  anchor.offset = 60;
  const settled = render(page(0));
  assert.deepEqual(offsets, [60 + 3 * (120 + 6)]);
  await settled;
});

test('closing a search shows the cards at the position it was opened from in the first frame', async t => {
  t.mock.method(window.HTMLElement.prototype, 'getBoundingClientRect', () => ({width: 120, height: 120}));
  const view = game();
  view.cardsInHand = Array.from({length: 90}, (_, i) => ({name: 'Card ' + i, calculatedCost: 4}));
  const {id, tap} = await draw(t, play(view));
  await tap('tab.2');
  const hand = id('cards.hand');
  const scroll = id('cards.scroll');
  const offsets: number[] = [];
  Object.assign(scroll, {getInnerViewRef: () => scroll, scrollTo: ({y}: {y: number}) => offsets.push(y)});

  // The rows above the list are gone while the search is open.
  Object.assign(grid(hand).list, {measureLayout: (_: Element, done: (x: number, y: number) => void) => done(0, id('filters.query') ? 50 : 900)});
  const move = (y: number) => act(() => props(scroll).onScroll({nativeEvent: {contentOffset: {y}}}));
  const rest = async () => {
    await grid(hand).finish([]);
    await act(() => new Promise(done => setTimeout(done, 20)));
    await grid(hand).finish([]);
    assert.equal(order(hand).length, 90);
  };
  await rest();
  const names = order(hand);
  await move(2600);
  await tap('filters.search');
  await move(60);
  await act(() => props(id('filters.query')).onChangeText('nothing'));
  const settled = tap('filters.done');
  const visible = names.slice(Math.ceil((2600 - 900) / 126), 18);
  assert.deepEqual(visible.filter(name => !order(hand).includes(name)), []);
  assert.ok(!order(hand).includes(names[0]));
  assert.equal(offsets.at(-1), 2600);
  await settled;
  await rest();
});

test('a card the filters hide cannot be seen or reached and comes back with its current state', async t => {
  const {main, id, tap, render} = await draw(t, play());
  await tap('tab.2');
  const hand = id('cards.hand');
  await grid(hand).finish([100, 130, 170, 190, 100]);
  await tap('filters.ready');
  const [hidden, ...others] = main.querySelectorAll(parked);
  assert.ok(hidden && !others.length);
  assert.equal(hidden.getAttribute('aria-hidden'), 'true');
  assert.equal(native(hidden).style.display, 'none');
  assert.ok(!order(hand).some(name => hidden.innerHTML.includes('details.' + name)));
  const [name] = names.filter(name => !order(hand).includes(name));
  const next = game();
  next.cardsInHand = next.cardsInHand.filter(card => card.name !== name);
  await render(play(next));
  assert.equal(main.querySelectorAll(parked).length, 0);
  await tap('filters.ready');
  assert.ok(!order(hand).includes(name));
});

test('a restored pick cannot submit until the grid and its art are visible', async t => {
  const view = game();
  view.game.phase = 'drafting';
  view.waitingFor = {type: 'card', min: 1, max: 1, title: 'Select a card', buttonLabel: 'Select', cards};
  const moves: unknown[] = [];
  const page = play(view, input => moves.push(input));
  const {id} = await draw(t, h(PlaySession, {...page.props, initial: {step: 0, draft: {cards: [names[0]]}}}));
  const {list, layout, art} = grid(id('cards.picker'));
  const submit = () => Reflect.get(native(id('turn.submit')), 'onPress')({nativeEvent: {timestamp: Date.now() + 500}});
  waiting(list);
  assert.ok(Reflect.get(native(id('turn.submit')), 'disabled'));
  submit();
  await act(() => names.forEach((_, i) => layout(i, 120)));
  waiting(list);
  submit();
  await act(() => art.forEach(image => props(image).onLoadEnd?.()));
  assert.ok(!list.hidden && props(id('select.' + names[0])).accessibilityState.checked);
  assert.deepEqual(moves, []);
  assert.ok(!Reflect.get(native(id('turn.submit')), 'disabled'));
  submit();
  assert.equal(moves.length, 1);
});

test('synchronously measured iOS bundle artwork has no blank first frame', async t => {
  await bundledArt(t);
  const {main, render} = await draw(t, null);
  await render(h(CardList, {view: game(), cards, mode: 'hand', draft: {}}));
  const {list, positions, cells} = grid(main);
  assert.ok(!list.hidden);
  assert.equal(cells[4].querySelectorAll('[data-art="tr"]').length, 2);
  assert.equal(positions()[1][1], 126);
  assert.equal(props(list).pointerEvents, 'auto');
});

test('a missing cell callback uses late native bounds before exposing a row', async t => {
  t.mock.timers.enable({apis: ['setTimeout']});
  const {main} = await draw(t, h(CardList, {view: game(), cards, mode: 'hand', draft: {}}));
  const {list, cells, positions, finish} = grid(main);
  await finish([100, 0, 150, 170, 130]);
  waiting(list);
  Object.assign(cells[1], {getBoundingClientRect: () => ({height: 180})});
  await act(() => t.mock.timers.tick(1000));
  assert.ok(!list.hidden);
  assert.deepEqual(positions()[1], [0, 106]);
  assert.equal(native(list).style.height, 326);
});

for (const width of [375, 440]) {
  test('a late grid callback cannot block a restored pick after reflow and reentry at ' + width, async t => {
    Object.assign(screen, {width, height: width === 375 ? 667 : 956, fontScale: 1});
    pressGuard.record(-Infinity);
    t.after(() => pressGuard.record(-Infinity));
    const view = game();
    view.game.phase = 'drafting';
    const pack = ['Birds', 'Mine', 'Windmills', 'Fish'];
    view.waitingFor = {type: 'card', min: 1, max: 1, title: 'Select a card', buttonLabel: 'Select', cards: pack.map(name => ({name}))};
    const moves: unknown[] = [];
    const page = play(view, input => moves.push(input));
    const restored = () => h(PlaySession, {...page.props, initial: {step: 0, draft: {cards: ['Windmills']}}});
    const {id, tap, render} = await draw(t, restored());
    const enabled = () => !Reflect.get(native(id('turn.submit')), 'disabled');
    const first = grid(id('cards.picker'));
    const delayed = native(first.list).onLayout;
    const layout = (width: number) => ({nativeEvent: {layout: {width: width - 32, height: 288}}});
    waiting(first.list);
    await first.finish(pack.map(() => 140));
    assert.ok(enabled());
    await act(() => delayed(layout(width)));
    assert.ok(enabled(), 'late measurement after initial cleanup');
    const rotated = width === 375 ? 440 : 375;
    await act(() => delayed(layout(rotated)));
    waiting(first.list);
    assert.ok(!enabled());
    const pending = native(first.list).onLayout;
    await first.finish(pack.map(() => 160));
    await act(() => pending(layout(rotated)));
    assert.ok(enabled(), 'late measurement after reflow');
    await render(null);
    screen.width = rotated;
    await render(restored());
    const again = grid(id('cards.picker'));
    await act(() => pending(layout(width)));
    waiting(again.list);
    assert.ok(!enabled());
    const reopened = native(again.list).onLayout;
    await again.finish(pack.map(() => 160));
    await act(() => reopened(layout(rotated)));
    assert.ok(enabled() && props(id('select.Windmills')).accessibilityState.checked);
    assert.deepEqual(moves, []);
    await tap('turn.submit');
    assert.deepEqual(moves, [{type: 'card', cards: ['Windmills']}]);
  });
}

test('an outgoing grid resize cannot block a fresh single-card pack', async t => {
  const view = game();
  view.game.phase = 'drafting';
  const pack = ['Birds', 'Mine', 'Windmills', 'Fish'];
  const offer = {type: 'card' as const, min: 1, max: 1, title: 'Select a card', buttonLabel: 'Select', cards: pack.map(name => ({name}))};
  const {id, tap, render} = await draw(t, play({...view, waitingFor: offer}));
  const first = grid(id('cards.picker'));
  await first.finish(pack.map(() => 140));
  assert.ok(!first.list.hidden);
  const next = play({...view, requestId: 'new', waitingFor: {...offer, cards: [{name: 'Asteroid'}]}});
  await act(() => {
    measure(first.list, 408, 288);
    return render(next);
  });
  await tap('select.Asteroid');
  assert.ok(props(id('select.Asteroid')).accessibilityState.checked);
  assert.ok(!Reflect.get(native(id('turn.submit')), 'disabled'));
});

for (const [initial, rotated] of [[408, 343], [343, 408]]) {
  test('a queued web width cannot resize a settled Draft grid from ' + initial, async t => {
    const {Platform} = await import('react-native');
    t.mock.property(Platform, 'OS', 'web');
    Object.assign(screen, {width: initial + 32, fontScale: 1});
    pressGuard.record(-Infinity);
    t.after(() => pressGuard.record(-Infinity));
    const view = game();
    view.game.phase = 'drafting';
    const pack = ['Birds', 'Mine', 'Windmills', 'Fish'];
    view.waitingFor = {type: 'card', min: 1, max: 1, title: 'Select a card', buttonLabel: 'Select', cards: pack.map(name => ({name}))};
    const moves: unknown[] = [];
    const page = play(view, input => moves.push(input));
    const {id, tap} = await draw(t, h(PlaySession, {...page.props, initial: {step: 0, draft: {cards: ['Windmills']}}}));
    const {list, cells, finish} = grid(id('cards.picker'));
    let live = initial;
    Object.assign(list, {getBoundingClientRect: () => ({width: live})});
    await finish(pack.map(() => 140));
    for (const width of [rotated, initial]) {
      const previous = live;
      const delayed = native(list).onLayout;
      live = width;
      await act(() => measure(list, width, 288));
      waiting(list);
      assert.ok(Reflect.get(native(id('turn.submit')), 'disabled'));
      await finish(pack.map(() => 160));
      await act(() => delayed({nativeEvent: {layout: {width: previous, height: 288}}}));
      assert.equal(native(cells[0]).style.width, (width - 8) / 2);
      assert.ok(!list.hidden && props(id('select.Windmills')).accessibilityState.checked);
      assert.ok(!Reflect.get(native(id('turn.submit')), 'disabled'));
    }
    assert.deepEqual(moves, []);
    await tap('turn.submit');
    assert.deepEqual(moves, [{type: 'card', cards: ['Windmills']}]);
  });
}

for (const [retained, request] of [['Mine', 'second'], ['Birds', 'second'], ['Birds', 'first']]) {
  test('a retained Draft pick cannot edit a replacement pack using ' + retained + ' on request ' + request, async t => {
    const moves: unknown[] = [];
    const save = t.mock.fn();
    pressGuard.record(-Infinity);
    t.after(() => pressGuard.record(-Infinity));
    function pack(requestId: string, names: string[]) {
      const view = game();
      view.requestId = requestId;
      view.game.phase = 'drafting';
      view.waitingFor = {type: 'card', min: 1, max: 1, title: 'Select a card', buttonLabel: 'Select', cards: names.map(name => ({name}))};
      return h(PlaySession, {...play(view, input => moves.push([requestId, input])).props, save});
    }
    const {id, render, tap} = await draw(t, pack('first', ['Birds', 'Mine']));
    const old = Reflect.get(native(id('select.' + retained)), 'onPress');
    await render(pack(request, ['Birds', 'Fish']));
    await tap('select.Birds');
    await tap('select.Fish');
    assert.ok(props(id('select.Fish')).accessibilityState.checked);
    const saves = save.mock.callCount();
    await act(() => old({nativeEvent: {timestamp: Date.now()}}));
    assert.equal(save.mock.callCount(), saves);
    assert.ok(props(id('select.Fish')).accessibilityState.checked);
    assert.ok(!props(id('select.Birds')).accessibilityState.checked);
    assert.deepEqual(moves, []);
    await act(() => Reflect.get(native(id('turn.submit')), 'onPress')({nativeEvent: {timestamp: Date.now() + 500}}));
    assert.deepEqual(moves, [[request, {type: 'card', cards: ['Fish']}]]);
  });
}
