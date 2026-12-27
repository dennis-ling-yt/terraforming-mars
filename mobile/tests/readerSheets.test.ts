import {openBoard} from './openBoard.ts';
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {act, createElement as h, Fragment} from 'react';
import {draw, measure, native, screen} from './draw.ts';
import {c, layout} from '../src/design.ts';
import type {ActivityEntry, PlayerView, Prompt} from '../src/game.ts';

const {AccessibilityInfo, Keyboard} = await import('react-native');
const {default: PlaySession} = await import('../src/PlaySession.tsx');
const {default: ActivityLine} = await import('../src/ActivityLine.tsx');
const {CardRow} = await import('../src/CardRow.tsx');
const {default: PlayMap} = await import('../src/PlayMap.tsx');

const pick: Prompt = {type: 'card', title: 'Choose a card', buttonLabel: 'Select',
  cards: [{name: 'Fish'}, {name: 'Birds', isDisabled: true}]};
const project: Prompt = {type: 'projectCard', title: 'Play project card', buttonLabel: 'Play',
  cards: [{name: 'Mine', calculatedCost: 3, stage: true}]};
function game(waitingFor: Prompt = pick) {
  const player = {name: 'Sol', color: 'blue', isActive: true, tableau: [{name: 'Fish'}], tags: {},
    megacredits: 30, cardCost: 3, terraformRating: 20};
  return {
    thisPlayer: player, players: [player, {...player, color: 'red', name: 'Luna', isActive: false}],
    color: player.color, requestId: 'first', waitingFor,
    cardsInHand: [{name: 'Mine', calculatedCost: 3}, {name: 'AI Central'}], draftedCards: [],
    preludeCardsInHand: [], dealtProjectCards: [],
    game: {generation: 2, phase: 'action', passedPlayers: [], gameOptions: {boardName: 'Tharsis'},
      temperature: -14, oxygenLevel: 4, oceans: 6, spaces: [], milestones: [], awards: []},
  } as unknown as PlayerView;
}

function play(view: PlayerView, options: Partial<React.ComponentProps<typeof PlaySession>> = {}) {
  return h(PlaySession, {view, service: 'local', table: 'one', account: 'sol', title: 'Test', busy: false,
    save() {}, onBack() {}, onRematch() {}, async onRefresh() {}, onPreview: () => assert.fail(),
    onPreviewFailure: () => assert.fail(), onSubmit: () => assert.fail('Unexpected submission'), ...options});
}

function panel(modal: Element) {
  assert.equal(Reflect.get(native(modal), 'animationType') ?? 'none', 'none');
  const shade = modal.firstElementChild!;
  assert.ok(Reflect.get(native(shade), 'accessibilityViewIsModal'));
  assert.ok(native(shade).style.paddingTop >= 20);
  const sheet = shade.lastElementChild!;
  assert.equal(native(sheet).style.maxHeight, '100%');
  assert.ok(native(sheet).style.paddingBottom >= 20);
  assert.equal(native(sheet).style.backgroundColor, c.panel);
  assert.equal(native(sheet).style.borderWidth ?? 0, 0);
  assert.equal(native(shade).style.backgroundColor, c.shade);
  return sheet;
}

let time = Date.now();
const press = (element: Element, delay = 500) =>
  Reflect.get(native(element), 'onPress')({nativeEvent: {timestamp: time += delay}});
const escapeSheet = (modal: Element) => Reflect.get(native(modal.firstElementChild!), 'onAccessibilityEscape')();

for (const [width, height, fontScale] of [[375, 667, 1], [440, 956, 1], [375, 667, 2.4], [440, 956, 2.4]]) {
  test('opening reference and reader dismiss independently at ' + width + ' scale ' + fontScale, async t => {
    Object.assign(screen, {width, height, fontScale});
    const view = game({type: 'initialCards', title: 'Opening', buttonLabel: 'Start', options: [
      {...pick, title: 'Corporation', cards: [{name: 'ThorGate'}, {name: 'CrediCor'}]},
      {...pick, title: 'Projects', min: 0, max: 2},
    ]});
    const {tap, get, id, text} = await draw(t, play(view));
    await tap('select.ThorGate');
    id('turn.scroll').scrollTop = 123;
    await tap('opening.browse.2');
    const reference = get('aside');
    const close = id('filters.close');
    assert.ok(close.querySelector('[data-icon="close"]'));
    assert.equal(close.getAttribute('aria-label'), 'Close Standard projects');
    assert.equal(native(close).style.backgroundColor, undefined);
    assert.equal(native(close).style.borderWidth, undefined);
    assert.equal(native(close).style.height, layout.tap);
    assert.equal(native(close).style.width, layout.tap);
    const base = panel(reference);
    await tap('details.Power Plant:SP');
    const reader = get('aside aside');
    const sheet = panel(reader);
    assert.match(text(reader), /ThorGate preview8 M€/);
    assert.doesNotMatch(text(reader), /Select card|Undo|Pay 8/);
    assert.ok(base.contains(sheet));
    await act(() => {
      escapeSheet(reference);
      Reflect.get(native(reference), 'onRequestClose')();
      close.click();
    });
    assert.ok(reader.isConnected);
    await act(() => escapeSheet(reader));
    assert.ok(!reader.isConnected && reference.isConnected);
    await act(() => escapeSheet(reference));
    assert.ok(!get('aside'));
    assert.equal(id('turn.scroll').scrollTop, 123);
    assert.match(text(), /48 M€ left/);
  });
}

test('long rules scroll independently and only a downward header swipe dismisses', async t => {
  screen.fontScale = 2.4;
  const dismiss = t.mock.method(Keyboard, 'dismiss');
  const {tap, id, get} = await draw(t, h(CardRow, {card: {name: 'AI Central'}}));
  await tap('details.AI Central');
  assert.equal(dismiss.mock.callCount(), 1);
  const scroll = id('reader.scroll');
  const header = get('[aria-label="Close details"]').parentElement!;
  await act(() => {
    measure(id('reader.face'), 206, 880);
    measure(id('reader.summary'), 320, 450);
  });
  assert.ok(scroll.contains(id('reader.summary')) && !scroll.contains(header));
  assert.ok(!scroll.contains(get('[aria-label="Done"]')));
  assert.equal(Reflect.get(native(scroll), 'onResponderRelease'), undefined);
  assert.equal(Reflect.get(native(scroll), 'keyboardShouldPersistTaps'), 'handled');
  const drag = (pageX: number, pageY: number) => act(() => {
    Reflect.get(native(header), 'onResponderGrant')({nativeEvent: {pageX: 20, pageY: 120}});
    Reflect.get(native(header), 'onResponderRelease')({nativeEvent: {pageX, pageY}});
  });
  await drag(22, 40);
  await drag(150, 180);
  assert.ok(scroll.isConnected);
  await drag(22, 180);
  assert.ok(!get('aside'));
});

test('reader picks and undo run once and the tap beneath cannot submit', async t => {
  const saved: Array<string[] | undefined> = [];
  const {tap, id, get, text} = await draw(t, play(game(), {save: turn => saved.push(turn.draft.cards)}));
  for (const label of ['Select card', 'Undo selection']) {
    await tap('details.Fish');
    const action = get('aside [aria-label="' + label + '"]');
    await act(() => { press(action); press(action, 10); });
    await act(() => press(id('turn.submit'), 10));
    assert.ok(!get('aside'));
  }
  assert.deepEqual(saved, [['Fish'], []]);
  await tap('details.Birds');
  assert.ok(id('reader.face'));
  assert.doesNotMatch(text(get('aside')), /Select card|Undo selection/);
});

for (const [entry, target] of [
  ['details.Fish', '[aria-label="Close details"]'],
  ['filters.sort', '[data-id="filters.order.name"]'],
  ['filters.tags', '[data-id="filters.apply"]'],
  ['filters.actions', '[data-id="filters.action.actions"]'],
  ['board.compare', '[data-id="player.red"]'],
]) {
  test('a second touch on ' + entry + ' cannot press the exposed control', async t => {
    const {main, id, tap, get} = await draw(t, play(game()));
    if (entry !== 'details.Fish') await tap('tab.2');
    if (entry === 'filters.tags' || entry === 'filters.actions' || entry === 'board.compare') await tap('cards.side.board');
    await tap(entry);
    const event = (pageX: number, timestamp: number) => ({nativeEvent: {pageX, pageY: 430, timestamp}});
    time += 500;
    await act(() => Reflect.get(native(get('aside ' + target)), 'onPress')(event(310, time)));
    assert.ok(!get('aside') && id('select.Birds'));
    const capture = Reflect.get(native(main.firstElementChild!), 'onStartShouldSetResponderCapture');
    assert.equal(capture(event(306, time + 35)), true);
    assert.equal(capture(event(120, time + 70)), false);
    assert.equal(capture(event(310, time + 420)), false);
  });
}

for (const closing of [false, true]) {
  test('filtered Hand returns focus after losing the card ' + (closing ? 'during dismissal' : 'while reading'), async t => {
    const focus = t.mock.method(AccessibilityInfo, 'sendAccessibilityEvent');
    t.mock.timers.enable({apis: ['setTimeout']});
    const view = game();
    const {id, get, render, tap} = await draw(t, play(view));
    await tap('tab.2');
    await tap('filters.search');
    await act(() => Reflect.get(native(id('filters.query')), 'onChangeText')('mine'));
    await tap('filters.done');
    await tap('details.Mine');
    await tap(get('[aria-label="Close details"]'));
    await act(() => t.mock.timers.tick(650));
    assert.equal(focus.mock.calls.at(-1)?.arguments[0], id('details.Mine'));
    await tap('details.Mine');
    if (closing) await tap(get('[aria-label="Close details"]'));
    await render(play({...view, cardsInHand: view.cardsInHand.slice(1)}));
    assert.ok(!get('aside'));
    await act(() => t.mock.timers.tick(650));
    assert.ok(Object.is(focus.mock.calls.at(-1)?.arguments[0], id('filters.search')));
  });
}

test('a Hand shortcut only opens payment once and staged selection still needs Continue', async t => {
  const view = game({type: 'or', title: 'Take your next action', buttonLabel: 'Choose', options: [project]});
  const save = t.mock.fn();
  const preview = t.mock.fn(async () => ({prompt: pick}));
  const {id, get, tap, text} = await draw(t, play(view, {save, onPreview: preview}));
  await tap('tab.2');
  await tap(get('[data-id="cards.hand"] [data-id="details.Mine"]'));
  const start = id('card.start');
  await act(() => { press(start); press(start, 10); });
  assert.equal(save.mock.callCount(), 1);
  await tap('payment.details');
  assert.equal(text(id('reader.summary')), 'Printed price4 M€Play price3 M€');
  assert.ok(get('aside [aria-label="Done"]') && !id('card.start'));
  await act(() => press(get('[aria-label="Done"]')));
  await act(() => press(id('turn.submit'), 10));
  assert.equal(preview.mock.callCount(), 0);
  await act(async () => { press(id('turn.submit')); });
  await tap(get('[data-id="stage.screen"] [data-id="details.Fish"]'));
  await act(() => press(get('aside [aria-label="Select card"]')));
  await act(() => press(id('stage.next'), 10));
  assert.equal(preview.mock.callCount(), 1);
  assert.equal(text(id('stage.next')), 'Continue');
});

test('own Board can start an action but a matching public card is read only', async t => {
  const view = game({type: 'or', title: 'Take your next action', buttonLabel: 'Choose',
    options: [{...pick, title: 'Use action', selectBlueCardAction: true}]});
  const {tap, id, get, text} = await draw(t, play(view));
  await tap('tab.2');
  await tap('cards.side.board');
  await tap(get('[data-id="board.blue"] [data-id="details.Fish"]'));
  assert.equal(text(id('card.start')), 'Review action');
  await tap(get('[aria-label="Close details"]'));
  await openBoard(tap, 'red');
  await tap(get('[data-id="board.red"] [data-id="details.Fish"]'));
  assert.ok(id('reader.face') && !id('card.start'));
  assert.doesNotMatch(text(get('aside')), /Mine|Play price|Use action/);
});

test('Recap and History inspect only verified public names without a live quote', async t => {
  const entry: ActivityEntry = {text: 'Played Mine', timestamp: 1, private: false,
    parts: [{text: 'Played '}, {text: 'Mine', card: 'Mine'}]};
  const view = game();
  view.recap = {sinceMove: true, entries: [entry, {...entry, private: true, text: 'Drew a card'}]};
  const {tap, get, id, text, render, main} = await draw(t, play(view));
  assert.match(text(), /Only you.*Drew a card/);
  for (const [page, expected] of [
    [play(view), ['Mine', 'View all activity']],
    [h(ActivityLine, {entry, visible: true}), ['Mine']],
  ] as const) {
    await render(page);
    const links = main.querySelectorAll('[data-role="link"]');
    assert.deepEqual(Array.from(links, link => link.getAttribute('aria-label')), expected);
    await tap(get('[data-role="link"][aria-label="Mine"]'));
    assert.match(text(id('reader.face')), /MINE/);
    assert.equal(text(id('reader.summary')), '');
    assert.ok(!id('card.start'));
    await act(() => escapeSheet(get('aside')));
  }
});

test('a tile keeps its sheet when the inspected placement source changes', async t => {
  const view = game();
  const map = (source: string) => h(PlayMap, {view: {...view, game: {...view.game, spaces: [{
    id: '1', spaceType: 'land', bonus: [], tileType: 2, placement: {event: 'one', source},
  }]}}});
  const {tap, get, id, text, render} = await draw(t, map('City'));
  await act(() => measure(id('map.board'), 343, 400));
  await tap('map.1');
  const tile = get('aside');
  const source = Array.from(tile.querySelectorAll('button')).find(node => text(node).includes('Placed by'))!;
  await tap(source);
  assert.match(text(id('reader.face')), /Place a city tile/);
  assert.equal(text(id('reader.summary')), '');
  await render(map('Mine'));
  assert.ok(!get('aside aside') && tile.isConnected);
  panel(tile);
  await tap(source);
  await tap(get('[aria-label="Done"]'));
  assert.ok(tile.isConnected);
  await tap(get('[aria-label="Back to Mars"]'));
  assert.ok(!get('aside'));
});

function contact(element: Element) {
  const event = (pageX: number, delay: number) => ({nativeEvent: {pageX, pageY: 340, timestamp: time + delay}});
  time += 500;
  return {
    press: () => act(() => Reflect.get(native(element), 'onPress')(event(112, 0))),
    check(surface: Element) {
      const capture = Reflect.get(native(surface), 'onStartShouldSetResponderCapture');
      assert.equal(capture(event(115, 110)), true);
      assert.equal(capture(event(212, 120)), false);
      assert.equal(capture(event(112, 400)), false);
    },
  };
}

for (const name of ['details.Fish', 'details.Mine', 'filters.tags', 'filters.sort', 'filters.actions',
  'board.compare', 'payment.details', 'opening.browse.2']) {
  test(name + ' protects the open sheet from the second contact', async t => {
    const prompt: Prompt = name === 'payment.details' ? project : name === 'opening.browse.2'
      ? {type: 'initialCards', title: 'Opening', buttonLabel: 'Start', options: [
        {...pick, title: 'Corporation', cards: [{name: 'ThorGate'}, {name: 'CrediCor'}]},
        {...pick, title: 'Projects', min: 0, max: 2},
      ]} : pick;
    const {id, tap, get} = await draw(t, play(game(prompt)));
    if (name === 'details.Mine' || name.startsWith('filters.') || name === 'board.compare') await tap('tab.2');
    if (name === 'filters.tags' || name === 'filters.actions' || name === 'board.compare') await tap('cards.side.board');
    if (name === 'payment.details') await tap('select.Mine');
    const touch = contact(id(name));
    await touch.press();
    touch.check(get('aside').firstElementChild!);
  });
}

for (const zoom of [false, true]) {
  test('repeating the ' + (zoom ? 'zoomed map' : 'map') + ' touch cannot dismiss a tile or its source', async t => {
    const view = game();
    const {id, get, tap, text} = await draw(t, h(PlayMap, {view: {...view, game: {...view.game, spaces: [{
      id: '1', spaceType: 'land', bonus: [], tileType: 2, placement: {event: 'one', source: 'City'},
    }]}}}));
    await act(() => measure(id('map.board'), 343, 400));
    if (zoom) await tap(get('[aria-label="Zoom"]'));
    const touch = contact(id('map.1'));
    await touch.press();
    touch.check(get('aside').firstElementChild!);
    const source = contact(Array.from(get('aside').querySelectorAll('button')).find(node => text(node).includes('Placed by'))!);
    await source.press();
    source.check(get('aside aside').firstElementChild!);
  });
}

test('a second tap on a History link cannot close the card reader', async t => {
  const entry: ActivityEntry = {text: 'Played Mine', timestamp: 1, private: false,
    parts: [{text: 'Played '}, {text: 'Mine', card: 'Mine'}]};
  const {get} = await draw(t, h(ActivityLine, {entry, visible: true}));
  const touch = contact(get('[data-role="link"]'));
  await touch.press();
  touch.check(get('aside').firstElementChild!);
});

for (const staged of [true, false]) {
  test('the ' + (staged ? 'preview' : 'move') + ' recovery touch cannot activate the restored choice', async t => {
    const view = game(staged ? project : pick);
    const refresh = t.mock.fn(async () => {});
    const {main, render, id, tap} = await draw(t, play(view, staged ? {
      async onPreview() {throw new Error('Changed');}, onPreviewFailure: () => 'refresh', onRefresh: refresh,
    } : {confirmMove: refresh}));
    if (staged) {
      await tap('select.Mine');
      await act(async () => press(id('turn.submit')));
    }
    const touch = contact(id(staged ? 'stage.refresh' : 'turn.refresh'));
    await touch.press();
    assert.equal(refresh.mock.callCount(), 1);
    await render(play({...view, requestId: staged ? 'new' : view.requestId}));
    assert.ok(id(staged ? 'select.Mine' : 'select.Fish'));
    touch.check(main.firstElementChild!);
  });
}

function armPull(list: Element) {
  return act(() => {
    Reflect.get(native(list), 'onScrollBeginDrag')();
    Reflect.get(native(list), 'onScroll')({nativeEvent: {contentOffset: {y: -105}}});
  });
}

for (const staged of [false, true]) {
  test('a disappearing status list releases ' + (staged ? 'Confirm' : 'Select') + ' without a drag end', async t => {
    const view = game(staged ? project : pick);
    const current = play(view, {onPreview: async () => ({boundary: 'draw'})});
    const {tap, id, render} = await draw(t, current);
    await tap(staged ? 'select.Mine' : 'select.Fish');
    if (staged) await act(async () => press(id('turn.submit')));
    const action = staged ? 'stage.confirm' : 'turn.submit';
    assert.equal(Reflect.get(native(id(action)), 'disabled'), false);
    await render(play(view, {confirmMove() {}}));
    await armPull(id('unconfirmed.scroll'));
    assert.equal(Reflect.get(native(id('unconfirmed.scroll')), 'refreshControl').props.ready, true);
    // The native scroll mock exposes refreshControl as a prop without mounting it.
    const indicator = Reflect.get(native(id('unconfirmed.scroll')), 'refreshControl');
    await render(h(Fragment, null, play(view, {confirmMove() {}}), indicator));
    await render(current);
    assert.ok(!id('unconfirmed.scroll'));
    assert.equal(Reflect.get(native(id(action)), 'disabled'), false);
  });
}

test('a pull during submission keeps the busy indicator and accessibility state', async t => {
  const {id} = await draw(t, play(game(), {busy: true}));
  await armPull(id('turn.scroll'));
  assert.equal(Reflect.get(native(id('turn.submit')), 'accessibilityState')?.busy, true);
  assert.ok(id('turn.submit').querySelector('b'));
});

for (const label of ['Cards', 'Mars', 'Recent activity', 'View all activity', 'Show city on Mars']) {
  test('a repeating shortcut touch cannot press the destination below ' + label, async t => {
    const view = game();
    const entry = {text: 'Placed a city', timestamp: 1, private: false};
    if (label === 'View all activity') view.recap = {sinceMove: true, entries: [entry]};
    else if (label !== 'Show city on Mars') delete view.waitingFor;
    const {get, main} = await draw(t, play(view, {history: () => h(ActivityLine, {entry, visible: true,
      placement: {tile: 2, open() {}}})}));
    const selector = '[aria-label="' + label + '"]';
    if (label === 'Show city on Mars') await act(() => get('[data-id="tab.3"]').click());
    const touch = contact(get(selector));
    await touch.press();
    touch.check(main.firstElementChild!);
  });
}

test('Keep browsing protects the underlying board after a replacement prompt', async t => {
  const view = game({type: 'or', title: 'Take your next action', buttonLabel: 'Choose',
    options: [project, {...pick, title: 'Use action', selectBlueCardAction: true}]});
  const {tap, get, main} = await draw(t, play(view));
  await tap('tab.2');
  await tap(get('[data-id="cards.hand"] [data-id="details.Mine"]'));
  await tap('card.start');
  await tap('tab.2');
  await tap('cards.side.board');
  await tap(get('[data-id="board.blue"] [data-id="details.Fish"]'));
  await tap('card.start');
  const touch = contact(get('[aria-label="Keep browsing"]'));
  await touch.press();
  assert.ok(!get('[aria-label="Keep browsing"]'));
  touch.check(main.firstElementChild!);
});

for (const tab of [1, 2]) {
  test('a status response preserves the held pull on tab ' + tab, async t => {
    const view = game();
    const {id, tap, render} = await draw(t, play(view, {confirmMove() {}}));
    await tap('tab.' + tab);
    const list = id(tab === 1 ? 'mars.scroll' : 'cards.scroll');
    await armPull(list);
    await render(play(view));
    assert.ok(list.isConnected);
    assert.equal(Reflect.get(native(list), 'refreshControl').props.ready, true);
  });
}

for (const target of ['player.red', 'View players']) {
  test('a second touch on the final ' + target + ' control cannot press the next screen', async t => {
    const view = game();
    delete view.waitingFor;
    view.game.phase = 'end';
    view.players.forEach((player, i) => Object.assign(player, {victoryPointsBreakdown: {total: 25 + i}}));
    const {id, get, main} = await draw(t, play(view));
    const touch = contact(id(target) || get('[aria-label="' + target + '"]'));
    await touch.press();
    touch.check(main.firstElementChild!);
  });
}

function checkTarget(button: Element, padding: number) {
  const style = native(button).style;
  assert.ok(style.minHeight >= layout.tap && style.minWidth >= layout.tap);
  if (padding) assert.ok(style.paddingVertical >= padding);
  else assert.equal(style.paddingVertical ?? 0, 0);
  assert.equal(style.backgroundColor, undefined);
  assert.equal(style.borderWidth, undefined);
  assert.ok(!button.querySelector(':scope > div'));
}

test('History keeps independent inline targets and blocks both links behind a covered screen', async t => {
  const entry = {text: 'Played Mine', timestamp: 1, private: false, parts: [{text: 'Played '}, {text: 'Mine', card: 'Mine'}]};
  const locate = t.mock.fn();
  const history = () => h(ActivityLine, {entry, visible: true, history: true, placement: {tile: 2, open: locate}});
  const {id, main, tap} = await draw(t, play(game(), {history}));
  await tap('tab.3');
  const links = main.querySelectorAll<HTMLElement>('[data-role="link"]');
  assert.equal(links.length, 2);
  for (const button of links) {
    checkTarget(button, 0);
    assert.equal(native(button).style.paddingHorizontal ?? 0, 0);
  }
  await tap(links[0]);
  assert.ok(id('reader.face'));
  await tap('tab.0');
  assert.ok(!id('reader.face'));
  for (const button of links) await tap(button);
  assert.ok(!id('reader.face'));
  assert.equal(locate.mock.callCount(), 0);
  await tap('tab.3');
  assert.ok(!id('reader.face'));
  await tap(links[1]);
  assert.equal(locate.mock.callCount(), 1);
});

test('the seat mark has equal side padding and stacked Board controls have room between them', async t => {
  const view = game();
  view.players[1].name = 'lunar_cartographer';
  view.game.gameOptions.showVP = 'yours';
  Object.assign(view.thisPlayer, {victoryPointsBreakdown: {total: 22}});
  const {id, tap} = await draw(t, play(view));
  await tap('tab.2');
  await tap('cards.side.board');
  assert.ok(native(id('seat.red')).style.paddingHorizontal >= 5);
  assert.match(id('seat.red').getAttribute('aria-label')!, /lunar_cartographer/);
  checkTarget(id('board.compare'), 3);
  checkTarget(id('score.summary'), 3);
});

test('a wrapped Mars tool aligns with the right edge and keeps its full touch height', async t => {
  const {get} = await draw(t, h(PlayMap, {view: game(), highlight: '36'}));
  const zoom = get('[aria-label="Zoom"]');
  assert.equal(native(zoom.parentElement!).style.justifyContent, 'flex-end');
  for (const label of ['Clear highlight', 'Zoom']) checkTarget(get('[aria-label="' + label + '"]'), 3);
});

test('clearing a Mars highlight keeps Zoom mounted with its full target', async t => {
  const view = game();
  const map = (highlight?: string) => h(PlayMap, {view, highlight});
  const {get, render} = await draw(t, map('36'));
  const zoom = get('[aria-label="Zoom"]');
  await render(map());
  assert.equal(get('[aria-label="Zoom"]'), zoom);
  assert.ok(!get('[aria-label="Clear highlight"]'));
  await render(map('36'));
  checkTarget(zoom, 3);
  assert.equal(native(zoom).style.opacity ?? 1, 1);
});

test('an underlined History card keeps its touch area when its name wraps', async t => {
  const card = 'Beam From A Thorium Asteroid';
  const entry = {text: card, timestamp: 1, private: false, parts: [{text: card, card}]};
  const {get} = await draw(t, h(ActivityLine, {entry, visible: true, history: true}));
  const link = get('[data-role="link"]');
  checkTarget(link, 0);
  assert.equal(native(link.querySelector('span span')!).style.textDecorationLine, 'underline');
  assert.equal(native(link).style.paddingHorizontal ?? 0, 0);
});

test('bare Cards tools keep independent targets and return to the same search, sort and Compare controls', async t => {
  const focus = t.mock.method(AccessibilityInfo, 'sendAccessibilityEvent');
  t.mock.timers.enable({apis: ['setTimeout']});
  const {get, id, tap} = await draw(t, play(game()));
  await tap('tab.2');
  const hand = id('cards.scroll');
  const tool = (key: string) => hand.querySelector<HTMLElement>('[data-id="filters.' + key + '"]')!;
  const bare = (node: HTMLElement) => {
    const style = native(node).style;
    assert.ok(style.minHeight >= 44 && style.minWidth >= 44);
    assert.equal(style.borderWidth, undefined);
    assert.equal(style.backgroundColor, undefined);
    assert.equal(style.borderRadius, undefined);
  };
  const search = tool('search');
  const sort = tool('sort');
  for (const target of [search, sort, id('cards.side.hand'), id('cards.side.board')]) bare(target);
  await tap(search);
  const input = tool('query');
  assert.equal(tool('done'), search);
  assert.equal(tool('sort'), sort);
  await act(() => Reflect.get(native(input), 'onChangeText')('Mine'));
  const clear = get('[data-id="cards.scroll"] [aria-label="Clear search"]');
  bare(clear);
  await tap(clear);
  assert.equal(Reflect.get(native(input), 'value'), '');
  await act(() => Reflect.get(native(input), 'onSubmitEditing')());
  await act(() => t.mock.timers.tick(600));
  assert.equal(focus.mock.calls.at(-1)?.arguments[0], search);
  assert.equal(tool('search'), search);
  async function sheet(trigger: HTMLElement) {
    bare(trigger);
    await tap(trigger);
    bare(id('filters.close'));
    await tap('filters.close');
    await act(() => t.mock.timers.tick(600));
    assert.equal(focus.mock.calls.at(-1)?.arguments[0], trigger);
  }
  await sheet(sort);
  await tap('cards.side.board');
  await sheet(get('[data-id="board.blue"] [data-id="filters.tags"]'));
  await tap('board.compare');
  bare(id('player.red'));
  bare(id('players.compare'));
  await tap('players.compare');
  bare(id('compare.megacredits'));
  await tap('compare.megacredits');
  bare(id('compare.reset'));
  await tap('filters.close');
  await act(() => t.mock.timers.tick(600));
  assert.equal(focus.mock.calls.at(-1)?.arguments[0], id('board.compare'));
  await tap('cards.side.hand');
  assert.equal(id('cards.scroll'), hand);
  assert.equal(tool('search'), search);
});
