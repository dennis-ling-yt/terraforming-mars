import {targets} from './printedTargets.ts';
import assert from 'node:assert/strict';
import {assertProtectedRow} from './protectedRow.ts';
import {test} from 'node:test';
import {act, Fragment, createElement as h, useState} from 'react';
import {draw, native, screen} from './draw.ts';
import {layout} from '../src/design.ts';
import type {Draft} from '../src/decisions.ts';
import type {PlayerView, Prompt} from '../src/game.ts';

const {default: PlaySession} = await import('../src/PlaySession.tsx');
const {default: PlayForm, CashSummary} = await import('../src/PlayForm.tsx');
const {CardList} = await import('../src/CardList.tsx');
const names = ['Mine', 'Research', 'Asteroid', 'Space Elevator', 'Fish'];
const cards = names.map(name => ({name, isDisabled: name === 'Asteroid'}));
const offer: Prompt = {type: 'projectCard', title: 'Play project card', buttonLabel: 'Play', cards};
const player = {name: 'Sol', color: 'blue', isActive: true, megacredits: 36, steel: 2, steelValue: 2, tags: {}, tableau: []};
const view = {
  color: player.color, thisPlayer: player, players: [player], requestId: 'one',
  cardsInHand: cards, draftedCards: [], preludeCardsInHand: [], dealtProjectCards: [],
  game: {phase: 'action', generation: 2, gameOptions: {}, passedPlayers: [], spaces: [],
    temperature: -14, oxygenLevel: 4, oceans: 6},
  waitingFor: {type: 'or', title: 'Take your next action', buttonLabel: 'Choose', options: [offer]},
} as unknown as PlayerView;

function play(game = view) {
  return h(PlaySession, {view: game, service: 'local', table: 'one', account: 'sol', title: 'Test', busy: false,
    onBack() {}, onRematch() {}, save() {}, async onRefresh() {}, onPreview: () => assert.fail(),
    onPreviewFailure: () => assert.fail(), onSubmit: () => assert.fail('Unexpected submission')});
}

const state = (node: Element) => Reflect.get(native(node), 'accessibilityState');
const order = (list: Element) => Array.from(list.querySelectorAll<HTMLElement>('[data-id^="details."]'), e => e.dataset.id!.slice(8));

test('Play project relies on the same top inset as Hand and Board throughout search', async t => {
  const {id, tap} = await draw(t, play());
  await tap('option.0');
  assert.ok(id('choice.change'));
  const inset = () => {
    const content = Object.assign({}, ...Reflect.get(native(id('turn.scroll')), 'contentContainerStyle'));
    return content.paddingTop ?? content.padding;
  };
  const original = inset();
  await tap('filters.search');
  assert.equal(inset(), 0);
  assert.ok(!id('choice.change'));
  await act(() => Reflect.get(native(id('filters.query')), 'onChangeText')('Mine'));
  assert.equal(inset(), 0);
  assert.ok(!id('choice.change'));
  await tap('filters.done');
  assert.equal(inset(), original);
  assert.ok(id('choice.change'));
});

for (const mode of ['hand', 'picker']) {
  test(mode + ' toggles Event from the card and the toolbar, retains it on refresh and guards a second tap', async t => {
    const {tap, id, get, main, render} = await draw(t, play());
    await tap(mode === 'hand' ? 'tab.2' : 'option.0');
    const list = id('cards.' + mode);
    assert.ok(!id('filters.tags'));
    const event = id('filters.tag.event');
    assert.equal(event.dataset.role, 'button');
    assert.equal(event.getAttribute('aria-label'), 'Event, 1 card');
    assert.equal(state(event).selected, false);
    assert.ok(native(event).style.minWidth >= layout.tap && native(event).style.minHeight >= layout.tap);
    assert.equal(id('filters.tag.space').getAttribute('aria-label'), 'Space, 2 cards');
    assert.equal(id('filters.tag.science').getAttribute('aria-label'), 'Science, 1 card');
    const face = id('details.Asteroid').parentElement!;
    assert.equal(face.querySelectorAll('[data-art="tag-event"]').length, 1);
    const [, printed] = await targets(list, 'Asteroid');
    await tap(printed.parentElement!);
    assert.equal(order(list).length, names.length);
    const touch = (timestamp: number, pageX = 250) => ({nativeEvent: {timestamp, pageX, pageY: 302}});
    await act(() => Reflect.get(native(printed), 'onPress')(touch(1000)));
    assert.deepEqual(order(list), ['Asteroid']);
    const capture = Reflect.get(native(main.firstElementChild!), 'onStartShouldSetResponderCapture');
    assert.equal(capture(touch(1040, 254)), true);
    assert.equal(capture(touch(1050, 143)), false);
    assert.equal(capture(touch(1400)), false);
    assert.ok(!get('aside') && !id('payment.details'));
    await render(play(structuredClone(view)));
    assert.equal(state(id('filters.tag.event')).selected, true);
    assert.deepEqual(order(list), ['Asteroid']);
    if (mode === 'picker') assert.equal(id('select.Asteroid').dataset.role, 'button');
    await act(() => Reflect.get(native(id('filters.tag.space')), 'onPress')(touch(1500, 50)));
    assert.equal(capture(touch(1540, 51)), true);
    assert.deepEqual(order(list), ['Space Elevator', 'Asteroid']);
    await tap('filters.tag.event');
    await tap('filters.tag.space');
    assert.equal(order(list).length, names.length);
    const [first] = await targets(list, 'Research');
    await tap(first);
    assert.deepEqual(order(list), ['Research']);
    const [, second] = await targets(list, 'Research', 63, 31);
    await tap(second);
    assert.equal(order(list).length, names.length);
    await tap('details.Mine');
    assert.ok(get('aside'));
    await tap(get('[aria-label="Close details"]'));
    if (mode === 'picker') {
      await tap('select.Mine');
      assert.ok(id('payment.details'));
    }
  });
}

test('crowded inactive Hand scrolls independently and a zero-count tag stays removable', async t => {
  screen.fontScale = 2.2;
  const waiting = {...view, waitingFor: undefined, thisPlayer: {...view.thisPlayer, isActive: false},
    cardsInHand: [...cards, {name: 'Sponsors'}, {name: 'Ganymede Colony'}, {name: 'Algae'}]};
  const {tap, id, text, render} = await draw(t, play(waiting));
  await tap('tab.2');
  const row = id('filters.tagRow');
  assert.ok(Reflect.get(native(row), 'horizontal'));
  assert.ok(row.querySelectorAll('button').length >= 8);
  assert.ok(!row.contains(id('filters.sort')));
  assertProtectedRow(row);
  assert.ok(state(id('filters.ready')).disabled);
  await tap('filters.sort');
  await tap('filters.order.name');
  await tap('filters.tag.event');
  await tap('filters.search');
  await act(() => Reflect.get(native(id('filters.query')), 'onChangeText')('mine'));
  await act(() => Reflect.get(native(id('filters.query')), 'onSubmitEditing')());
  assert.match(text(), /No projects match/);
  const event = id('filters.tag.event');
  assert.equal(event.getAttribute('aria-label'), 'Event, 0 cards');
  assert.ok(state(event).selected && !state(event).disabled);
  await tap(event);
  assert.deepEqual(order(id('cards.hand')), ['Mine']);
  await tap(event);
  await tap('filters.clear');
  assert.deepEqual(order(id('cards.hand')), waiting.cardsInHand.map(c => c.name).sort());
  await tap('filters.tag.event');
  await render(play({...waiting, requestId: 'two'}));
  assert.deepEqual(order(id('cards.hand')), ['Asteroid']);
});

test('a restricted project offer stays independent from Hand and respects the playable group', async t => {
  const game = {...view, waitingFor: {...view.waitingFor!, options: [{...offer, cards: [cards[2], cards[0]]}]}};
  const {tap, id, get, text} = await draw(t, play(game));
  await tap('tab.2');
  await tap('filters.tag.science');
  await tap('tab.0');
  await tap('option.0');
  const list = id('cards.picker');
  const tool = (name: string) => get('[data-id="cards.picker"] [data-id="filters.' + name + '"]');
  assert.deepEqual(order(list), ['Asteroid', 'Mine']);
  assert.ok(!tool('tag.science'));
  await tap(tool('ready'));
  await tap(tool('tag.event'));
  assert.equal(tool('tag.event').getAttribute('aria-label'), 'Event, 0 cards');
  assert.match(text(list), /Include blocked cards/);
  await tap(tool('ready'));
  assert.deepEqual(order(list), ['Asteroid']);
  await tap('select.Asteroid');
  assert.ok(get('aside') && !id('payment.details'));
  await tap(get('[aria-label="Close details"]'));
  await tap('tab.2');
  assert.deepEqual(order(id('cards.hand')), ['Research']);
});

test('a wrapped header can hide and retrieve a selected project without changing its steel payment', async t => {
  const prompt = {...offer, cards: [...cards, {name: 'AI Central'}]};
  function Form() {
    const [draft, onChange] = useState<Draft>({});
    return h(Fragment, {}, h(PlayForm, {view, prompt, draft, onChange}),
      draft.cards?.length ? h(CashSummary, {view, prompt, draft}) : null);
  }
  const {tap, id, get, text, main} = await draw(t, h(Form));
  await tap('select.Mine');
  await tap('payment.split.1');
  await tap('payment.custom');
  await tap(get('[aria-label^="Increase Steel"]'));
  const list = id('cards.picker');
  const [science] = await targets(list, 'AI Central', 56, 32);
  await tap(science);
  assert.match(text(), /Selected outside these filters/);
  assert.ok(state(id('select.Mine')).checked);
  assert.equal(main.querySelectorAll('[data-id="payment.details"]').length, 1);
  assert.match(text(), /2 M€ from steel.*Pay 2 M€/);
  const [building] = await targets(list, 'Mine');
  await tap(building);
  assert.doesNotMatch(text(), /Selected outside these filters/);
  assert.match(text(), /2 M€ from steel.*Pay 2 M€/);
  await tap('filters.tag.building');
  await tap('select.Mine');
  assert.ok(!id('payment.details') && !id('details.Mine'));
});

test('Board filters directly from printed Space and Event tags and a discard offer keeps plain cards', async t => {
  const {id, tap, render, get} = await draw(t, h(CardList, {
    mode: 'played', view, player: {...view.thisPlayer, tableau: cards}, cards, draft: {},
  }));
  assert.ok(!id('filters.tags') && id('filters.tagRow'));
  const face = native(id('details.Research'));
  assert.deepEqual(Reflect.get(face, 'accessibilityActions'), [{name: 'science', label: 'Toggle science filter'}]);
  await act(() => Reflect.get(face, 'onAccessibilityAction')({nativeEvent: {actionName: 'science'}}));
  assert.deepEqual(order(id('cards.played')), ['Research']);
  await tap('filters.tag.science');
  const [space, event] = await targets(id('cards.played'), 'Asteroid');
  await tap(event);
  assert.deepEqual(order(id('cards.played')), ['Asteroid']);
  assert.ok(!get('aside'));
  await tap('filters.tag.event');
  await tap(space);
  assert.deepEqual(order(id('cards.played')), ['Asteroid', 'Space Elevator']);
  const prompt = {...offer, type: 'card', title: 'Discard a card'};
  await render(h(PlayForm, {view, prompt, draft: {}, onChange: () => assert.fail()}));
  assert.ok(!id('filters.tagRow') && !id('filters.tags'));
  const tags = get('[data-art="tag-event"]').parentElement!;
  assert.equal(native(tags).onLayout, undefined);
  await tap('details.Asteroid');
  assert.ok(get('aside'));
});

test('a Web width change remounts the measured tag strip even when the icons stay the same size', async t => {
  const {Platform} = await import('react-native');
  t.mock.property(Platform, 'OS', 'web');
  const {CardRow} = await import('../src/CardRow.tsx');
  const card = (width: number) => h(CardRow, {width, card: {name: 'Research'}, onTag() {}});
  const {get, render} = await draw(t, card(160));
  const strip = () => get('[data-art="tag-science"]').parentElement!;
  const first = strip();
  assert.ok(native(first).onLayout);
  await render(card(180));
  assert.notEqual(strip(), first);
});

test('a tag tap cannot reach the card during the first layout or after resizing', async t => {
  const {tap, id, render} = await draw(t, play());
  await tap('tab.2');
  const row = () => id('details.Asteroid').parentElement!;
  for (const width of [375, 440]) {
    screen.width = width;
    await render(play(structuredClone(view)));
    assert.equal(Reflect.get(native(row()), 'onStartShouldSetResponderCapture')(), true);
    assert.ok(!row().querySelector('[data-id="card.tagStrip"]'));
    await targets(id('cards.hand'), 'Asteroid');
    assert.equal(Reflect.get(native(row()), 'onStartShouldSetResponderCapture'), undefined);
  }
});

test('a removable Board tag and the active sort button have no underline', async t => {
  const {id, tap} = await draw(t, h(CardList, {
    mode: 'played', view, player: {...view.thisPlayer, tableau: cards}, cards, draft: {},
  }));
  await tap('filters.sort');
  await tap('filters.order.name');
  assert.equal(state(id('filters.sort')).selected, true);
  assert.equal(native(id('filters.sort')).style.borderBottomWidth, undefined);
  const [space] = await targets(id('cards.played'), 'Asteroid');
  await tap(space);
  assert.equal(native(id('filters.tag.space')).style.borderBottomWidth, undefined);
  await tap('filters.tag.space');
  assert.equal(state(id('filters.tag.space')).selected, false);
});

for (const mode of ['hand', 'picker', 'played'] as const) {
  test(mode + ' keeps one checked tag row before, during and after search', async t => {
    const owner = {...view.thisPlayer, tableau: cards, tags: {science: 2, building: 2, event: 1, wild: 3}};
    const game = {...view, thisPlayer: owner, players: [owner]};
    const {main, tap, id} = await draw(t, play(game));
    await tap(mode === 'picker' ? 'option.0' : 'tab.2');
    if (mode === 'played') await tap('cards.side.board');
    const list = id('cards.' + mode);
    const tool = (name: string) => list.querySelector<HTMLElement>('[data-id="filters.' + name + '"]')!;
    function check(selected: string[]) {
      assert.equal(list.querySelectorAll('[data-id="filters.tagRow"]').length, 1);
      assert.ok(!tool('tags'));
      for (const tag of ['science', 'building', 'event']) {
        const button = tool('tag.' + tag);
        if (mode !== 'played' && tag === 'event' && tool('query') && Reflect.get(native(tool('query')), 'value')) {
          assert.ok(!button);
          continue;
        }
        assert.ok(tool('tagRow').contains(button));
        assert.equal(state(button).selected, selected.includes(tag));
        assert.equal(!!button.querySelector('[data-icon="checkmark"]'), selected.includes(tag));
      }
      if (mode === 'played') {
        assert.match(list.textContent!, tool('query') ? /Board totals/ : /Totals/);
        assert.equal(tool('tag.science').getAttribute('aria-label'), 'Science ×2');
        assert.equal(tool('tag.building').getAttribute('aria-label'), 'Building ×2');
        assert.ok(list.querySelector('[aria-label="Wild ×3"]'));
      }
    }
    check([]);
    await tap(tool('tag.science'));
    check(['science']);
    await tap(tool('search'));
    check(['science']);
    assert.ok(tool('query').compareDocumentPosition(tool('tagRow')) & window.Node.DOCUMENT_POSITION_FOLLOWING);
    await act(() => Reflect.get(native(tool('query')), 'onChangeText')('mine'));
    check(['science']);
    assert.deepEqual(order(list), []);
    await tap(tool('tag.building'));
    check(['science', 'building']);
    assert.deepEqual(order(list), ['Mine']);
    await tap(tool('tag.science'));
    await tap(tool('done'));
    check(['building']);
    assert.ok(!tool('query') && !main.querySelector('[data-id="payment.details"]'));
    assert.deepEqual(order(list).sort(), ['Mine', 'Space Elevator']);
  });
}

test('the narrow Board keeps room for filters and explains printed tags on events', async t => {
  Object.assign(screen, {width: 375, fontScale: 1.6});
  const tableau = [{name: 'Biofuels'}, {name: 'Import of Advanced GHG'}];
  const owner = {...view.thisPlayer, tableau, tags: {microbe: 1, event: 1, earth: 0, space: 0}};
  const {id, tap, text} = await draw(t, h(CardList, {
    mode: 'played', view, player: owner, cards: tableau, draft: {},
  }));
  assert.equal(id('board.tags').firstElementChild!.textContent, 'Totals');
  assert.match(text(), /Events only add to the event count/);
  await tap('filters.tag.earth');
  assert.deepEqual(order(id('cards.played')), ['Import of Advanced GHG']);
  assert.equal(id('filters.tag.earth').getAttribute('aria-label'), 'Earth ×0');
  await tap('filters.search');
  assert.match(text(), /Board totals/);
  assert.match(text(), /Events only add to the event count/);
  await tap('filters.tag.earth');
  assert.equal(order(id('cards.played')).length, 2);
});
