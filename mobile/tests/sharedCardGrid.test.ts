import assert from 'node:assert/strict';
import {test} from 'node:test';
import {act, createElement as h} from 'react';
import {draw, measure, native, screen} from './draw.ts';
import type {PlayerView, Prompt} from '../src/game.ts';

const {CardList, CardRows} = await import('../src/CardList.tsx');
const {CardRow} = await import('../src/CardRow.tsx');
const {Tableau} = await import('../src/Tableau.tsx');
const {default: PlayForm} = await import('../src/PlayForm.tsx');
const {default: PlaySession} = await import('../src/PlaySession.tsx');
const {cardInfo} = await import('../src/cards.ts');
const dozen = ['Beam From A Thorium Asteroid', 'Mine', 'Research', 'Great Escarpment Consortium',
  'Sponsors', 'Media Archives', 'Io Mining Industries', 'AI Central', 'Fish', 'Birds',
  'Giant Ice Asteroid', 'Technology Demonstration'];
const cards = (names: string[]) => names.map(name => ({name}));
const rows = (names: string[]) => h(CardRows, {rows: cards(names).map(card => ({card}))});

function game() {
  const player = {color: 'red', name: 'Sol', isActive: true, cardCost: 3, megacredits: 40, tags: {}, tableau: []};
  return {
    thisPlayer: player, players: [player], color: player.color, requestId: 'one',
    cardsInHand: [], preludeCardsInHand: [], draftedCards: [], dealtProjectCards: [],
    game: {generation: 2, phase: 'action', gameOptions: {boardName: 'Tharsis'}, spaces: [], passedPlayers: [],
      temperature: -14, oxygenLevel: 0, oceans: 3},
  } as unknown as PlayerView;
}

function play(view: PlayerView) {
  return h(PlaySession, {view, service: 'local', account: 'one', table: 'mars', title: 'Test', busy: false,
    save() {}, onBack() {}, onRematch() {}, async onRefresh() {}, onPreview: () => assert.fail(),
    onPreviewFailure: () => assert.fail(), onSubmit: () => assert.fail('Unexpected move')});
}

function face(lens: Element) {
  return lens.parentElement!.parentElement!;
}

function faces(root: Element) {
  return Array.from(root.querySelectorAll<HTMLElement>('[data-id^="details."]'), lens => {
    const {width, height, alignSelf} = native(face(lens)).style;
    assert.equal(height, undefined);
    assert.equal(alignSelf, 'flex-start');
    return [lens.dataset.id!.slice(8), width];
  });
}

async function place(root: Element, heights: number[]) {
  const cells = Array.from(root.querySelectorAll('[data-id^="details."]'), lens => face(lens).parentElement!);
  const list = cells[0].parentElement!;
  await act(() => cells.forEach((cell, i) => measure(cell, native(cell).style.width, heights[i])));
  const order = (native(list) as {experimental_accessibilityOrder?: string[]}).experimental_accessibilityOrder;
  assert.deepEqual(order, cells.map(cell => (native(cell) as {nativeID?: string}).nativeID));
  assert.equal(new Set(order).size, cells.length);
  return cells.map(cell => native(cell).style);
}

for (const width of [375, 440]) {
  const third = (width - 44) / 3;
  const half = (width - 40) / 2;
  test('a lone face and a paired payment keep standard slot widths at ' + width, async t => {
    screen.width = width;
    const card = {name: 'Mine'};
    const {main, render} = await draw(t, h(CardRow, {card}));
    assert.deepEqual(faces(main), [['Mine', third]]);
    await render(h(CardRows, {rows: [{card, selected: true}], payment: h('p', {}, 'Pay')}));
    assert.deepEqual(faces(main), [['Mine', third]]);
    const names = dozen.slice(0, 5);
    await render(h(CardRows, {rows: cards(names).map((card, i) => ({card, selected: i === 1})),
      payment: h('p', {}, 'Pay')}));
    assert.deepEqual(faces(main), names.map(name => [name, third]));
    assert.equal(main.querySelector('p')!.parentElement!.previousElementSibling, face(main.querySelector('[data-id="details.Mine"]')!));
  });

  for (const length of [0, 1, 2, 3, 4, 5, 12]) {
    test('rows and Hand fit ' + length + ' visible cards at ' + width, async t => {
      screen.width = width;
      const names = dozen.slice(0, length);
      const paired = length === 2 || length === 4;
      const expected = names.map(name => [name, paired ? half : third]);
      const {main, render} = await draw(t, rows(names));
      assert.deepEqual(faces(main), expected);
      const view = game();
      view.cardsInHand = cards(names);
      const hand = () => h(CardList, {view, cards: view.cardsInHand, draft: {}, mode: 'hand'});
      await render(hand());
      assert.deepEqual(faces(main), expected);
      if (!length) return;
      const heights = names.map((_, i) => i === 0 || i === 3 ? 210 : 60);
      const cells = await place(main, heights);
      const perColumn = Math.ceil(length / (paired ? 2 : 3));
      const gap = paired ? 8 : 6;
      for (const [i, cell] of cells.entries()) {
        assert.equal(cell.left, Math.floor(i / perColumn) * (cell.width + gap));
        assert.equal(cell.top, i % perColumn ? cells[i - 1].top + heights[i - 1] + gap : 0);
      }
      screen.fontScale = 1.6;
      await render(hand());
      assert.deepEqual(faces(main), names.map(name => [name, half]));
    });
  }

  test('opening sections and the Standard projects sheet size their own rows at ' + width, async t => {
    screen.width = width;
    const view = game();
    view.game.phase = 'research';
    view.game.generation = 1;
    const corps = ['ThorGate', 'CrediCor'];
    const preludes = ['Donation', 'Supply Drop', 'Loan', 'Mohole'];
    const projects = dozen.slice(0, 5);
    const pick = (title: string, names: string[], min: number, max: number) =>
      ({type: 'card', title, buttonLabel: 'Choose', cards: cards(names), min, max});
    view.waitingFor = {type: 'initialCards', title: 'Opening', buttonLabel: 'Start', options: [
      pick('Corporation', corps, 1, 1), pick('Preludes', preludes, 2, 2), pick('Projects', projects, 0, 5),
    ]};
    const {id, get, tap} = await draw(t, play(view));
    const deal = id('turn.scroll');
    const expected = [...corps, ...preludes, ...projects].map((name, i) => [name, i < 6 ? half : third]);
    assert.deepEqual(faces(deal), expected);
    const lens = id('details.ThorGate');
    for (const name of ['ThorGate', 'Donation', 'Supply Drop', 'Mine']) await tap('select.' + name);
    assert.equal(id('details.ThorGate'), lens);
    assert.match(id('select.ThorGate').getAttribute('aria-label')!, /Undo selection/);
    assert.deepEqual(faces(deal), expected);
    await tap('opening.browse.2');
    const standard = ['Power Plant:SP', 'Asteroid:SP', 'Aquifer', 'Greenery', 'City', 'Sell Patents'];
    const group = face(id('details.Aquifer')).parentElement!;
    assert.deepEqual(faces(get('aside')), standard.map(name => [name, third]));
    await act(() => measure(group, 336, 320));
    assert.deepEqual(faces(group), standard.map(name => [name, 108]));
    await tap('filters.close');
    assert.deepEqual(faces(deal), expected);
    const submit = native(id('turn.submit')) as unknown as {onPress: (event: {nativeEvent: {timestamp: number}}) => void};
    await act(() => submit.onPress({nativeEvent: {timestamp: Date.now() + 500}}));
    assert.deepEqual(faces(id('review.1')), [['Donation', half], ['Supply Drop', half]]);
    const summary = face(id('details.ThorGate')).parentElement!;
    await act(() => measure(summary, 336, 180));
    assert.deepEqual(faces(summary), [['ThorGate', 108]]);
    assert.match(summary.textContent!, /45 M€ left/);
  });

  test('Preludes, filtered Hand and Drafted use separate counts at ' + width, async t => {
    screen.width = width;
    const view = game();
    view.preludeCardsInHand = cards(['Loan', 'Mohole']);
    view.cardsInHand = cards(dozen);
    view.draftedCards = cards(['Flooding']);
    const {id, tap} = await draw(t, play(view));
    await tap('tab.2');
    const lens = id('details.Io Mining Industries');
    await tap('filters.tags');
    await tap('filters.tag.space');
    await tap('filters.apply');
    await tap('filters.sort');
    await tap('filters.order.cost');
    await tap('filters.sort');
    await tap('filters.order.type');
    const space = [dozen[0], dozen[6], dozen[10], dozen[11]];
    assert.deepEqual(faces(id('cards.scroll')), [
      ['Loan', half], ['Mohole', half], ...space.map(name => [name, half]), ['Flooding', third],
    ]);
    assert.equal(id('details.Io Mining Industries'), lens);
    const cells = await place(id('cards.hand'), [192, 110, 110, 110]);
    assert.deepEqual(cells.map(p => p.top), [0, 200, 0, 118]);
    assert.deepEqual(cells.map(p => p.left), [0, 0, half + 8, half + 8]);
  });

  test('mixed public Board respects measured width, filters and unequal heights at ' + width, async t => {
    screen.width = width;
    const view = game();
    const names = ['CrediCor', 'Loan', 'Fish', 'Mine'];
    const player = {...view.thisPlayer, color: 'blue', tableau: cards(names)};
    const items = player.tableau.map(card => ({card, info: cardInfo(card.name)}));
    const board = (length: number) => h(Tableau, {player, cards: items.slice(0, length), grouped: true});
    const {id, main, render} = await draw(t, board(4));
    assert.deepEqual(faces(main), names.map(name => [name, half]));
    const lens = id('details.CrediCor');
    const list = face(lens).parentElement!.parentElement!;
    const cells = await place(main, [170, 60, 90, 80]);
    assert.deepEqual(cells.map(cell => [cell.width, cell.top]), [0, 0, 68, 166].map(y => [half, y]));
    assert.equal(native(list).style.height, 246);
    await act(() => measure(list, 300, 246));
    assert.deepEqual(faces(main), names.map(name => [name, 146]));
    await render(board(2));
    assert.deepEqual(faces(main), [['CrediCor', 146], ['Loan', 146]]);
    await act(() => measure(list, 0, 0));
    assert.equal(native(face(lens)).style.width, 146);
    await act(() => measure(list, 336, 246));
    await render(board(1));
    assert.equal(id('details.CrediCor'), lens);
    assert.deepEqual(faces(main), [['CrediCor', 108]]);
    await render(h(CardList, {view, player, cards: player.tableau, draft: {}, mode: 'played'}));
    assert.deepEqual(faces(main), names.map(name => [name, half]));
  });

  for (const phase of ['drafting', 'research']) {
    test(phase + ' keeps four offers in two columns during a pick at ' + width, async t => {
      screen.width = width;
      const view = game();
      view.game.phase = phase;
      const names = ['Birds', 'Mine', 'Windmills', 'Designed Microorganisms'];
      view.waitingFor = {type: 'card', cards: cards(names), ...(phase === 'drafting' ?
        {title: 'Select a card to keep', buttonLabel: 'Select', min: 1, max: 1} :
        {title: 'Select card(s) to buy', buttonLabel: 'Buy', min: 0, max: 4, purchaseCost: 3})};
      const {id, tap} = await draw(t, play(view));
      const list = id('cards.picker');
      const lens = id('details.Mine');
      const before = await place(list, [160, 120, 130, 150]);
      assert.deepEqual(before.map(p => p.left), [0, half + 8, half + 8, 0]);
      for (const picked of [true, false]) {
        await tap('select.Mine');
        assert.equal(id('select.Mine').getAttribute('aria-label')!.includes('Undo selection'), picked);
        assert.equal(id('details.Mine'), lens);
        assert.deepEqual(faces(list), names.map(name => [name, half]));
        assert.deepEqual(await place(list, [160, 120, 130, 150]), before);
      }
    });
  }

  test('payment stays with the selected row inside and outside filters at ' + width, async t => {
    screen.width = width;
    const view = game();
    const names = ['Mine', 'Fish', 'Birds', 'AI Central'];
    view.cardsInHand = cards(names);
    const prompt: Prompt = {type: 'projectCard', title: 'Play project card', buttonLabel: 'Play', cards: view.cardsInHand};
    view.waitingFor = {type: 'or', title: 'Take your next action', buttonLabel: 'Choose', options: [prompt]};
    const picker = (selected: string[]) => h(CardList, {view, cards: view.cardsInHand, mode: 'picker', prompt, selected,
      onChange() {}, warnings: () => null, payment: selected.length ? h('p', {id: 'payment'}) : null});
    const {id, tap, render, main, get} = await draw(t, picker([]));
    const lens = id('details.Fish');
    assert.deepEqual(faces(main), names.map(name => [name, half]));
    await render(picker(['Mine']));
    assert.equal(get('#payment').parentElement!.previousElementSibling, face(lens));
    assert.deepEqual(faces(main), names.map(name => [name, half]));
    await tap('filters.tags');
    await tap('filters.tag.animal');
    await tap('filters.apply');
    assert.equal(id('details.Fish'), lens);
    assert.deepEqual(faces(main), [['Mine', third], ['Fish', half], ['Birds', half]]);
    assert.equal(get('#payment').parentElement!.previousElementSibling, face(id('details.Mine')));
    assert.equal(main.querySelectorAll('#payment').length, 1);
  });
}

test('a constrained row uses the measured inner width once and keeps the same target on resize', async t => {
  screen.width = 440;
  const names = dozen.slice(0, 3);
  const {id, main} = await draw(t, h(CardRows, {flow: 'rows', rows: cards(names).map(card => ({card}))}));
  const lens = id('details.Mine');
  const group = face(lens).parentElement!;
  for (const [available, slot] of [[343, 331 / 3], [288, 140], [408, 132]]) {
    await act(() => measure(group, available, 210));
    assert.equal(id('details.Mine'), lens);
    assert.deepEqual(faces(main), names.map(name => [name, slot]));
  }
});

test('a single Director offer uses a standard slot, falling back to one column for limited space and large type', async t => {
  const prompt = {type: 'card', title: 'Play a Prelude', buttonLabel: 'Buy', min: 0, max: 1, cards: cards(['Donation'])};
  const form = () => h(PlayForm, {prompt, view: game(), draft: {}, onChange() {}});
  const {id, main, render} = await draw(t, form());
  assert.deepEqual(faces(main), [['Donation', 331 / 3]]);
  const group = face(id('details.Donation')).parentElement!;
  await act(() => measure(group, 280, 210));
  assert.deepEqual(faces(main), [['Donation', 136]]);
  screen.fontScale = 2;
  await render(form());
  assert.deepEqual(faces(main), [['Donation', 280]]);
});
