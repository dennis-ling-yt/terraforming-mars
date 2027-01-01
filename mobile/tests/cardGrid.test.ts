import assert from 'node:assert/strict';
import {test} from 'node:test';
import React, {act, createElement as h} from 'react';
import {draw, measure, native, screen} from './draw.ts';
import type {PlayerView, Prompt} from '../src/game.ts';
import {defaults, filterCards} from '../src/filterCards.ts';

const {CardList, CardRows} = await import('../src/CardList.tsx');
const {default: Play} = await import('../src/Play.tsx');
const {cardInfo} = await import('../src/cards.ts');
const beam = 'Beam From A Thorium Asteroid';
const consortium = 'Great Escarpment Consortium';
const dozen = [beam, 'Mine', 'Research', consortium, 'Sponsors', 'Media Archives', 'Io Mining Industries',
  'AI Central', 'Fish', 'Birds', 'Giant Ice Asteroid', 'Technology Demonstration'];
const mixed = ['Fish', 'Flooding', 'Mine', 'AI Central', 'Research'];
const cards = (names: string[]) => names.map(name => ({name}));

function game(names = mixed, requestId = 'first') {
  const hand = cards(names).map(card => ({...card, calculatedCost: cardInfo(card.name).cost,
    playCheck: {playable: ['Mine', 'Research'].includes(card.name), requirements: []}}));
  const player = {name: 'Sol', color: 'blue', megacredits: 20, tags: {}, tableau: [], isActive: true};
  const picker: Prompt = {type: 'projectCard', title: 'Play project card', buttonLabel: 'Play',
    cards: hand.map(({playCheck, ...card}) => ({...card, isDisabled: !playCheck.playable}))};
  return {
    color: player.color, thisPlayer: player, players: [player], requestId,
    cardsInHand: hand, preludeCardsInHand: [], draftedCards: [], dealtProjectCards: [],
    game: {generation: 3, phase: 'action', gameOptions: {boardName: 'Tharsis'}, passedPlayers: [], spaces: [],
      temperature: 6, oxygenLevel: 13, oceans: 9},
    waitingFor: {type: 'or', title: 'Take your next action', buttonLabel: 'Choose', options: [picker]},
  } as unknown as PlayerView;
}

function play(view: PlayerView): React.ComponentProps<typeof Play> {
  return {view, title: 'Test', busy: false, covered: false, save() {}, onBack() {}, onRematch() {}, onActivity() {},
    clearPlacement() {}, async onRefresh() {}, onPreviewFailure: () => assert.fail(), onPreview: () => assert.fail(),
    onSubmit: () => assert.fail('Browsing submitted a move')};
}

function order(parent: Element) {
  return Array.from(parent.querySelectorAll<HTMLElement>('[data-id^="details."]'), e => e.dataset.id!.slice(8));
}

function face(button: HTMLElement) {
  return button.parentElement!.parentElement!;
}

function props(element: Element) {
  return native(element) as ReturnType<typeof native> & {
    nativeID: string;
    experimental_accessibilityOrder: string[];
    accessibilityState: {checked: boolean; selected: boolean; disabled: boolean};
    onChangeText: (value: string) => void;
    onScroll: (event: {nativeEvent: {contentOffset: {y: number}}}) => void;
  };
}

async function layout(parent: Element, heights: number[]) {
  const cells = Array.from(parent.querySelectorAll<HTMLElement>('[data-id^="details."]'), e => face(e).parentElement!);
  await act(() => cells.forEach((cell, i) => measure(cell, native(cell).style.width, heights[i])));
  const list = cells[0].parentElement!;
  assert.deepEqual(props(list).experimental_accessibilityOrder, cells.map(cell => props(cell).nativeID));
  assert.equal(new Set(cells.map(cell => props(cell).nativeID)).size, cells.length);
  return cells.map(cell => native(cell).style);
}

for (const width of [375, 440]) {
  for (const fontScale of [1, 1.6]) {
    test('compact opening and board at ' + width + ' pt, scale ' + fontScale, async t => {
      Object.assign(screen, {width, fontScale});
      const expected = (width - 32 - 8) / 2;
      const row = (names: string[], selected = '') => h(CardRows, {
        rows: cards(names).map(card => ({card, selected: card.name === selected, onPress() {}})),
      });
      const pair = ['CrediCor', 'ThorGate'];
      const {id, render, main, tap} = await draw(t, row(pair));
      const lens = id('details.CrediCor');
      const box = face(lens);
      assert.equal(native(box).style.width, expected);
      assert.equal(native(box.parentElement!).style.justifyContent, 'center');
      assert.equal(native(box).style.alignSelf, 'flex-start');
      await render(row(pair, 'CrediCor'));
      assert.equal(lens, id('details.CrediCor'));
      assert.equal(native(box).style.width, expected);
      assert.equal(props(id('select.CrediCor')).accessibilityState.checked, true);
      await render(row(['Loan', 'Mohole']));
      const prelude = face(id('details.Loan'));
      assert.equal(native(prelude).style.width, expected);
      assert.notEqual(native(prelude.parentElement!).style.justifyContent, 'center');
      await render(row(['Mine']));
      assert.equal(native(face(id('details.Mine'))).style.width, fontScale === 1 ? (width - 32 - 12) / 3 : expected);
      const view = game();
      const tableau = cards([...pair.slice(0, 1), 'Loan', 'Mine', 'Fish']);
      view.thisPlayer.tableau = tableau;
      await render(h(CardList, {view, cards: tableau, draft: {}, mode: 'played'}));
      assert.deepEqual(order(main), tableau.map(card => card.name));
      const group = (name: string) => face(id('details.' + name)).parentElement!.parentElement!;
      const opening = group('CrediCor');
      const played = group('Mine');
      assert.notEqual(opening, played);
      for (const [list, heights] of [[opening, [170, 60]], [played, [90, 80]]] as const) {
        const cells = await layout(list, [...heights]);
        assert.deepEqual(cells.map(cell => [cell.width, cell.top]), [[expected, 0], [expected, 0]]);
        assert.equal(native(list).style.height, heights[0]);
      }
      await tap('filters.sort');
      await tap('filters.order.name');
      const sorted = await layout(main, [170, 60, 90, 80]);
      assert.ok(sorted.every(cell => cell.width === expected));
      assert.equal(sorted[2].top, 60 + 8);
    });
  }
}

test('a project payment follows its original compact row, with stable selection and lens', async t => {
  const view = game();
  const prompt = view.waitingFor!.options![0];
  const picked: string[][] = [];
  const picker = (selected: string[]) => h(CardList, {view, mode: 'picker', prompt, cards: prompt.cards!,
    onChange: names => picked.push(names), warnings: () => null, selected,
    payment: selected.length ? h('p', {id: 'payment'}) : null});
  const {main, id, tap, render, get} = await draw(t, picker([]));
  const lens = id('details.Mine');
  const width = native(face(lens)).style.width;
  assert.equal(width, (375 - 32 - 12) / 3);
  assert.deepEqual(order(main), mixed);
  assert.ok(!id('filters.sort'));
  await tap('select.Mine');
  assert.deepEqual(picked, [['Mine']]);
  await render(picker(['Mine']));
  assert.equal(lens, id('details.Mine'));
  assert.equal(native(face(lens)).style.width, width);
  const payment = get('#payment');
  assert.deepEqual(Array.from(main.querySelectorAll('[data-id^="details."], #payment')),
    [id('details.Fish'), id('details.Flooding'), lens, payment, id('details.AI Central'), id('details.Research')]);
});

test('type order is stable after filters and leaves unknown and opening types in source order at the end', () => {
  const items = cards(['Loan', 'Birds', 'Flooding', 'Unknown', 'Research', 'Fish', 'Mine', 'CrediCor', 'Ice Asteroid'])
    .map(card => ({card, info: cardInfo(card.name), ready: card.name !== 'Research'}));
  const result = filterCards(items, {...defaults, group: 'ready', order: 'type'}, true);
  assert.deepEqual(result.visible.map(item => item.card.name),
    ['Mine', 'Birds', 'Fish', 'Flooding', 'Ice Asteroid', 'Loan', 'Unknown', 'CrediCor']);
  assert.equal(result.visible[0], items[6]);
  assert.equal(items[0].card.name, 'Loan');
});

for (const [length, fontScale, counts] of [
  [0, 1, []], [1, 1, [1]], [2, 1, [1, 1]], [4, 1, [2, 2]], [5, 1, [2, 2, 1]],
  [12, 1, [4, 4, 4]], [4, 1.6, [2, 2]], [5, 1.6, [3, 2]],
] as const) {
  test('hand traversal for ' + length + ' cards, scale ' + fontScale, async t => {
    screen.fontScale = fontScale;
    const names = dozen.slice(0, length);
    const {main, tap, id} = await draw(t, h(Play, play(game(names))));
    await tap('tab.2');
    assert.deepEqual(order(main), names);
    if (!length) return;
    const heights = names.map((_, i) => i === 0 || i === 3 ? 210 : 60);
    const cells = await layout(id('cards.hand'), heights);
    const gap = fontScale === 1 && length !== 2 && length !== 4 ? 6 : 8;
    let i = 0;
    for (const [column, size] of counts.entries()) {
      let top = 0;
      for (let n = 0; n < size; n++, i++) {
        assert.equal(cells[i].left, column * (cells[i].width + gap));
        assert.equal(cells[i].top, top);
        top += heights[i] + gap;
      }
    }
  });
}

test('hand tools expose filters, availability and counts in independent icon targets', async t => {
  const {id, tap, text} = await draw(t, h(Play, play(game())));
  await tap('tab.2');
  for (const [tool, label] of [['tag.animal', /Animal, 1 card/], ['ready', /Playable.*2/i], ['search', /Search Hand/], ['sort', /By type/]] as const) {
    const button = id('filters.' + tool);
    assert.ok(button.querySelector(tool === 'tag.animal' ? '[data-art="tag-animal"]' : 'u'));
    assert.match(button.getAttribute('aria-label')!, label);
    const style = native(button).style;
    assert.ok((style.minHeight ?? style.height) >= 44);
    assert.ok(tool === 'tag.animal' || (style.minWidth ?? style.width) >= 44);
  }
  assert.equal(text(id('filters.count')), '5 projects');
  await tap('filters.ready');
  assert.equal(props(id('filters.ready')).accessibilityState.selected, true);
  assert.deepEqual(order(id('cards.hand')), ['Mine', 'Research']);
  assert.equal(text(id('filters.count')), '2 of 5 projects');
  await tap('filters.ready');
  await tap('filters.sort');
  assert.equal(props(id('filters.order.type')).accessibilityState.checked, true);
});

test('manual hand sorts keep sequence in the shortest columns and never reorder a picker or board', async t => {
  const view = game();
  view.thisPlayer.tableau = cards(['Birds', 'Ice Asteroid', 'Sponsors']);
  const {id, tap, get} = await draw(t, h(Play, play(view)));
  await tap('tab.2');
  const hand = id('cards.hand');
  const lens = id('details.Mine');
  const target = props(face(lens).parentElement!).nativeID;
  assert.deepEqual(order(hand), ['Mine', 'Research', 'Fish', 'AI Central', 'Flooding']);
  for (const [sort, expected] of [
    ['original', mixed],
    ['name', ['AI Central', 'Fish', 'Flooding', 'Mine', 'Research']],
    ['ready', ['Mine', 'Research', 'Fish', 'Flooding', 'AI Central']],
    ['cost', ['Mine', 'Flooding', 'Fish', 'Research', 'AI Central']],
  ] as const) {
    await tap('filters.sort');
    await tap('filters.order.' + sort);
    assert.deepEqual(order(hand), expected);
    const cells = await layout(hand, [180, 60, 120, 80, 85]);
    assert.equal(cells[3].left, cells[1].left);
    assert.equal(cells[3].top, 66);
    assert.equal(id('details.Mine'), lens);
    assert.equal(props(face(lens).parentElement!).nativeID, target);
  }
  await tap('cards.side.board');
  assert.deepEqual(order(id('cards.played')), ['Birds', 'Ice Asteroid', 'Sponsors']);
  await tap(get('[data-id="cards.played"] [data-id="filters.sort"]'));
  assert.ok(!id('filters.order.type'));
  await tap('filters.close');
  await tap('tab.0');
  await tap('option.0');
  assert.deepEqual(order(id('cards.picker')), mixed);
});

const identity = {service: 'local', account: 'sol', table: 'one'};
async function session(view: PlayerView, scope = identity) {
  const {default: PlaySession} = await import('../src/PlaySession.tsx');
  return h(PlaySession, {...play(view), ...scope});
}

test('live Hand search keeps the current sort and tag and clears in one tap', async t => {
  const {tap, id, get} = await draw(t, await session(game()));
  await tap('tab.2');
  await tap('filters.sort');
  await tap('filters.order.cost');
  await tap('filters.tag.building');
  const list = id('cards.hand');
  assert.deepEqual(order(list), ['Mine', 'AI Central']);
  await tap('filters.search');
  const type = (value: string) => act(() => props(id('filters.query')).onChangeText(value));
  await type('i');
  assert.deepEqual(order(list), ['Mine', 'AI Central']);
  await type('in');
  assert.deepEqual(order(list), ['Mine']);
  const tag = id('filters.tag.building');
  assert.ok(tag && !id('filters.query').parentElement!.contains(tag));
  assert.ok(props(tag).accessibilityState.selected);
  await tap(get('[aria-label="Clear search"]'));
  assert.ok(!get('[aria-label="Clear search"]'));
  assert.equal(Reflect.get(native(id('filters.query')), 'value'), '');
  assert.ok(props(id('filters.tag.building')).accessibilityState.selected);
  assert.deepEqual(order(list), ['Mine', 'AI Central']);
  await type('in');
  await tap('filters.done');
  assert.ok(!id('filters.query') && props(id('filters.tag.building')).accessibilityState.selected);
  assert.deepEqual(order(list), ['Mine', 'AI Central']);
  assert.match(id('filters.sort').getAttribute('aria-label')!, /Lowest cost/);
});

test('sort and remaining filters survive drawing, playing, a new decision, an empty hand and refresh', async t => {
  const {render, tap, id, text} = await draw(t, await session(game()));
  await tap('tab.2');
  await tap('filters.sort');
  await tap('filters.order.cost');
  await tap('filters.tag.animal');
  await tap('filters.tag.building');
  await tap('filters.search');
  await act(() => props(id('filters.query')).onChangeText('i'));
  await act(() => Reflect.get(native(id('filters.query')), 'onSubmitEditing')());
  const next = ['AI Central', 'Flooding', 'Mine', 'Sponsors'];
  await render(await session(game(next, 'play')));
  await tap('tab.2');
  assert.ok(!id('filters.tag.animal'));
  assert.ok(props(id('filters.tag.building')).accessibilityState.selected);
  assert.ok(id('filters.remove.query'));
  assert.deepEqual(order(id('cards.hand')), ['Mine', 'AI Central']);
  await tap('filters.clear');
  assert.deepEqual(order(id('cards.hand')), ['Mine', 'Sponsors', 'Flooding', 'AI Central']);
  await render(await session(game([], 'empty')));
  await tap('tab.2');
  assert.ok(!id('cards.hand'));
  await render(await session(game(['Research', 'Mine', 'Fish'], 'draw')));
  await tap('tab.2');
  await render(await session(game(['Research', 'Mine', 'Fish'], 'draw')));
  assert.deepEqual(order(id('cards.hand')), ['Mine', 'Fish', 'Research']);
  await tap('filters.sort');
  assert.equal(props(id('filters.order.cost')).accessibilityState.checked, true);
  assert.match(text(), /By type/);
});

test('tags lost while away from Cards or filtering the open Hand stay removed', async t => {
  const waiting = {...game(), waitingFor: undefined};
  const {render, tap, id} = await draw(t, await session(waiting));
  await tap('tab.2');
  await tap('filters.tag.animal');
  await render(await session({...waiting, cardsInHand: cards(['Mine', 'Research'])}));
  assert.ok(!id('filters.tag.animal'));
  assert.deepEqual(order(id('cards.hand')), ['Mine', 'Research']);
  await tap('filters.tag.science');
  await render(await session(game(['Mine'], 'new')));
  assert.ok(!id('filters.tag.science'));
  await render(await session(game(['Research', 'Mine'], 'another')));
  await tap('tab.2');
  assert.equal(props(id('filters.tag.science')).accessibilityState.selected, false);
  assert.deepEqual(order(id('cards.hand')), ['Research', 'Mine']);
});

test('Playable first pauses in Hand order and resumes unless the user changed it', async t => {
  const {render, tap, id, text} = await draw(t, await session(game()));
  const waiting = game();
  waiting.waitingFor = undefined;
  await tap('tab.2');
  await tap('filters.sort');
  await tap('filters.order.ready');
  for (const manual of [false, true]) {
    await render(await session(waiting));
    await tap('tab.2');
    assert.match(text(), /Playable order paused/);
    assert.deepEqual(order(id('cards.hand')), mixed);
    assert.equal(props(id('filters.ready')).accessibilityState.disabled, true);
    await tap('filters.sort');
    assert.ok(!id('filters.order.ready'));
    await tap(manual ? 'filters.order.original' : 'filters.close');
    await render(await session(game()));
    await tap('tab.2');
    assert.deepEqual(order(id('cards.hand')), manual ? mixed : ['Mine', 'Research', 'Fish', 'Flooding', 'AI Central']);
  }
});

test('switching service, account, table or seat discards private choices even on return', async t => {
  const {render, tap, id, text, get} = await draw(t, await session(game()));
  for (const key of ['service', 'account', 'table', 'color', 'name', 'lost seat', 'logout']) {
    await tap('tab.2');
    await tap('filters.sort');
    await tap('filters.order.original');
    await tap('filters.ready');
    const next = game();
    if (key === 'color') next.color = next.thisPlayer.color = 'green';
    if (key === 'name') next.thisPlayer.name = 'Other';
    if (key === 'lost seat') next.players = [];
    if (key === 'logout') await render(null);
    else {
      await render(await session(next, {...identity, [key]: 'different'}));
      await tap('tab.2');
      if (key === 'lost seat') {
        assert.match(text(), /Cards unavailable/);
        assert.ok(!id('cards.hand') && !get('[aria-label*="AI Central"]'));
        await tap('cards.return');
        assert.ok(Reflect.get(native(id('tab.0')), 'accessibilityState').selected);
      } else assert.deepEqual(order(id('cards.hand')), ['Mine', 'Research', 'Fish', 'AI Central', 'Flooding']);
    }
    await render(await session(game()));
    await tap('tab.2');
    assert.deepEqual(order(id('cards.hand')), ['Mine', 'Research', 'Fish', 'AI Central', 'Flooding']);
  }
});

test('the visible card and its offset survive a taller predecessor and a decision remount', async t => {
  const {id, render, tap} = await draw(t, await session(game(dozen)));
  const offsets: number[] = [];
  async function measured(names: string[], firstHeight: number) {
    const hand = id('cards.hand');
    const scroll = id('cards.scroll');
    Object.assign(scroll, {getInnerViewRef: () => scroll, scrollTo: ({y}: {y: number}) => offsets.push(y)});
    const list = face(id('details.Mine')).parentElement!.parentElement!;
    Object.assign(list, {measureLayout: (_: Element, done: (x: number, y: number) => void) => done(0, 50)});
    await layout(hand, names.map((_, i) => i ? 120 : firstHeight));
    return scroll;
  }
  await tap('tab.2');
  const scroll = await measured(dozen, 120);
  act(() => props(scroll).onScroll({nativeEvent: {contentOffset: {y: 190}}}));
  await measured(dozen, 150);
  assert.equal(offsets.at(-1), 220);
  const next = ['Loan', ...dozen];
  await render(await session(game(next, 'more')));
  assert.ok(Reflect.get(native(id('tab.2')), 'accessibilityState').selected);
  await measured(next, 130);
  assert.equal(offsets.at(-1), 200);
  offsets.length = 0;
  await render(await session(game(next, 'again')));
  assert.ok(Reflect.get(native(id('tab.2')), 'accessibilityState').selected);
  await measured(next, 130);
  assert.deepEqual(offsets, [200]);
});

test('Board search combines tags even when the first filter hides the second card', async t => {
  const view = game();
  const tableau = cards(['Research', 'Mine', 'Birds']);
  const {id, tap} = await draw(t, h(CardList, {mode: 'played', view, cards: tableau,
    player: {...view.thisPlayer, tableau}, draft: {}}));
  await tap('filters.search');
  await tap('filters.tag.science');
  assert.deepEqual(order(id('cards.played')), ['Research']);
  await tap('filters.tag.building');
  await tap('filters.done');
  assert.ok(props(id('filters.tag.science')).accessibilityState.selected);
  assert.ok(props(id('filters.tag.building')).accessibilityState.selected);
  assert.deepEqual(order(id('cards.played')), ['Research', 'Mine']);
});

test('a board refresh drops a lost tag without losing another tag or the surviving card target', async t => {
  const view = game();
  function board(names: string[]) {
    const tableau = cards(names);
    return h(CardList, {mode: 'played', cards: tableau, draft: {},
      boardState: {anchor: {offset: 0}, filters: {...defaults, tags: ['animal', 'building']}},
      view: {...view, thisPlayer: {...view.thisPlayer, tableau}}});
  }
  const {id, render} = await draw(t, board(mixed));
  assert.ok(props(id('filters.tag.animal')).accessibilityState.selected);
  assert.ok(props(id('filters.tag.building')).accessibilityState.selected);
  const mine = id('details.Mine');
  await render(board(['Research', 'Mine']));
  assert.ok(!id('filters.tag.animal'));
  assert.ok(props(id('filters.tag.building')).accessibilityState.selected);
  assert.equal(id('details.Mine'), mine);
  assert.deepEqual(order(id('cards.played')), ['Mine']);
});

test('filtered hands rebalance by count when switching back to By type', async t => {
  const {id, tap} = await draw(t, h(Play, play(game(dozen))));
  await tap('tab.2');
  await tap('filters.tag.space');
  await tap('filters.sort');
  await tap('filters.order.cost');
  await tap('filters.sort');
  await tap('filters.order.type');
  const hand = id('cards.hand');
  assert.deepEqual(order(hand), [beam, 'Io Mining Industries', 'Giant Ice Asteroid', 'Technology Demonstration']);
  const positions = await layout(hand, [192, 110, 110, 110]);
  assert.deepEqual(positions.map(p => p.top), [0, 200, 0, 118]);
  assert.deepEqual(positions.map(p => p.left), [0, 0, 175.5, 175.5]);
});

for (const [drafted, preludes, suffix, corporation] of [
  [2, 0, ' · 2 drafted'],
  [0, 1, ' · 1 starting'],
  [0, 2, ' · 3 starting', 'Ecoline'],
  [1, 2, ' · 1 drafted · 2 starting'],
] as const) {
  test('filtered Hand accounts for its separate groups' + suffix, async t => {
    Object.assign(screen, {width: 375, height: 667, fontScale: 1.35});
    const view = game();
    view.draftedCards = cards(['Windmills', 'Asteroid'].slice(0, drafted));
    view.preludeCardsInHand = cards(['Great Aquifer', 'Donation'].slice(0, preludes));
    if (corporation) view.pickedCorporationCard = cards([corporation]);
    const {id, tap, text} = await draw(t, h(Play, play(view)));
    await tap('tab.2');
    await tap('filters.tag.animal');
    const total = 'Hand · ' + (5 + drafted + preludes + (corporation ? 1 : 0));
    assert.equal(text(id('cards.side.hand')), total);
    const count = id('filters.count');
    assert.equal(text(count), '1 of 5 projects' + suffix);
    assert.equal(count.getAttribute('aria-label'), 'Hand, 1 of 5 projects' + suffix);
    await tap('filters.search');
    await act(() => props(id('filters.query')).onChangeText('none'));
    assert.equal(text(id('filters.count')), '0 of 5 projects' + suffix);
    await act(() => Reflect.get(native(id('filters.query')), 'onSubmitEditing')());
    await tap('filters.clear');
    assert.equal(text(id('cards.side.hand')), total);
    assert.equal(text(id('filters.count')), '5 projects');
  });
}

test('a single project picker counts only the offered project across search', async t => {
  const view = game(['Mine']);
  view.draftedCards = cards(['Windmills']);
  view.preludeCardsInHand = cards(['Donation']);
  const prompt = view.waitingFor!.options![0];
  const {id, tap, text} = await draw(t, h(CardList, {view, mode: 'picker', prompt, cards: prompt.cards!,
    onChange: () => assert.fail(), warnings: () => null, selected: []}));
  assert.equal(id('filters.count').getAttribute('aria-label'), 'Play project card, 1 of 1 project');
  await tap('filters.search');
  await act(() => props(id('filters.query')).onChangeText('absent'));
  assert.equal(text(id('filters.count')), '0 of 1 project');
});

test('project search names the cards to find', async t => {
  const {id, tap} = await draw(t, h(Play, play(game())));
  await tap('option.0');
  await tap('filters.search');
  assert.equal(Reflect.get(native(id('filters.query')), 'placeholder'), 'Find a project card');
});

test('selected tag buttons keep the same highlight when focus moves', async t => {
  const view = game();
  const tableau = cards(['Research', 'Mine', 'Birds']);
  const {id, tap} = await draw(t, h(CardList, {mode: 'played', view, cards: tableau,
    player: {...view.thisPlayer, tableau}, draft: {}}));
  await tap('filters.search');
  await tap('filters.tag.science');
  await tap('filters.tag.building');
  for (const tag of ['science', 'building']) {
    const control = id('filters.tag.' + tag);
    assert.equal(native(control).style.borderBottomWidth, undefined);
    assert.ok(control.querySelector('[data-icon="checkmark"]'));
  }
  assert.ok(!id('filters.tag.animal').querySelector('[data-icon="checkmark"]'));
});
