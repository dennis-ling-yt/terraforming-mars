import assert from 'node:assert/strict';
import {test, type TestContext} from 'node:test';
import {act, createElement as h} from 'react';
import {draw, measure, native, screen} from './draw.ts';
import type {PlacementOffer, PlayerView, Prompt, Space} from '../src/game.ts';

const {AccessibilityInfo} = await import('react-native');
const {default: PlaySession} = await import('../src/PlaySession.tsx');

function game() {
  const player = {name: 'Sol', color: 'red', tableau: [], tags: {}, isActive: true,
    victoryPointsBreakdown: {total: 20, terraformRating: 20}};
  const spaces: Space[] = [
    {id: '18', a9: 'C5', spaceType: 'land', bonus: [], tileType: 2, color: 'red'},
    {id: '25', a9: 'D5', spaceType: 'land', bonus: [2, 2]},
    {id: '26', a9: 'D6', spaceType: 'land', bonus: [2]},
    {id: '34', a9: 'E6', spaceType: 'ocean', bonus: [2, 2], tileType: 1},
    {id: '35', a9: 'E7', spaceType: 'land', bonus: [], tileType: 2, color: 'green'},
    {id: '36', a9: 'E8', spaceType: 'ocean', bonus: []},
  ];
  const prompt: Prompt = {type: 'space', title: 'Choose a space', buttonLabel: 'Place greenery', spaces: ['25', '26']};
  const offer: PlacementOffer = {
    path: [], spaces: ['25', '26'], color: 'red', tileType: 0, bonuses: true, rate: 2,
    targets: {
      '26': {bonus: [2], oceans: ['34'], own: {greenery: ['26'], city: ['18']}, affected: ['35']},
      '25': {bonus: [2, 2], oceans: ['34'], own: {greenery: ['25'], city: ['18']}},
    },
  };
  const view = {
    thisPlayer: player, color: 'red', players: [player, {...player, name: 'Luna', color: 'green', isActive: false}],
    requestId: 'one', waitingFor: prompt, placements: [offer],
    cardsInHand: [], draftedCards: [], preludeCardsInHand: [], dealtProjectCards: [],
    game: {phase: 'action', generation: 2, gameOptions: {boardName: 'Tharsis', showVP: 'yours'}, passedPlayers: [],
      temperature: -30, oxygenLevel: 0, oceans: 1, spaces, milestones: [], awards: []},
  } as unknown as PlayerView;
  return {view, prompt, offer, spaces, target: offer.targets['26']};
}

async function mount(t: TestContext, view: PlayerView) {
  const speak = t.mock.fn((label: string) => label);
  Object.assign(AccessibilityInfo, {announceForAccessibility: speak});
  t.after(() => {Reflect.deleteProperty(AccessibilityInfo, 'announceForAccessibility');});
  const save = t.mock.fn();
  const page = (next: PlayerView, refreshing = false) => h(PlaySession, {
    service: 'local', account: 'Sol', table: 'one', title: 'Test', view: next, busy: false, refreshing, save,
    onPreview: () => assert.fail('preview'), onPreviewFailure: () => assert.fail(),
    onSubmit: () => assert.fail('submit'), onBack: () => assert.fail('back'), onRematch() {},
    onRefresh: () => assert.fail('refresh'),
  });
  const ui = await draw(t, page(view));
  const layout = () => act(() => measure(ui.id('map.board'), screen.width - 32, 400));
  const result = () => ui.id('placement.result');
  const label = () => result()?.getAttribute('aria-label') ?? '';
  return {...ui, layout, result, label, speak, save, refresh: (next: PlayerView, refreshing = false) => ui.render(page(next, refreshing))};
}

const state = (node: Element) => Reflect.get(native(node), 'accessibilityState');

for (const [width, height] of [[375, 667], [440, 956]]) {
  test('D6 shares one private result and only saves the draft at ' + width, async t => {
    Object.assign(screen, {width, height});
    const {view} = game();
    const {main, id, text, tap, layout, result, label, speak, save} = await mount(t, view);
    await layout();
    assert.ok(!result());
    assert.ok(state(id('turn.submit')).disabled);
    assert.doesNotMatch(text(), /Now|At scoring|Ready/);
    assert.equal(speak.mock.callCount(), 0);
    await tap('map.26');
    assert.ok(result() && id('turn.actions').contains(result()));
    assert.equal(result().nextElementSibling, id('turn.submit'));
    assert.ok(!state(id('turn.submit')).disabled);
    assert.equal(Reflect.get(native(result()), 'accessible'), true);
    const d6 = label();
    assert.match(d6, /D6 · Land.*Now.*1 plant.*2 M€ from ocean E6.*At scoring.*1 VP greenery.*1 VP city C5/);
    assert.match(d6, /Your greenery borders Luna’s city E7$/);
    assert.equal(d6.match(/VP/g)?.length, 2);
    assert.equal(text(result()).match(/VP/g)?.length, 2);
    assert.match(text(result()), /D6 · Land.*Now.*\+1.*\+2 M€ from E6.*At scoring.*\+1 VP greenery · \+1 VP city C5.*Luna’s city E7/);
    assert.deepEqual(Array.from(result().querySelectorAll('i'), icon => icon.dataset.art), ['plants', 'oceans', 'city']);
    assert.ok(state(id('map.26')).selected && id('map.26').querySelector('[data-icon="checkmark"]'));
    for (const key of ['18', '34', '35']) {
      const cell = id('map.' + key);
      assert.ok(state(cell).disabled && !state(cell).selected);
      assert.ok(!cell.querySelector('[data-icon="checkmark"]'));
      assert.equal(native(cell).style.opacity, 1);
      assert.equal(Reflect.get(native(cell.firstElementChild!), 'pointerEvents'), 'none');
      assert.match(cell.getAttribute('aria-label')!, /Contributes/);
      assert.ok(cell.querySelector('i'));
      await tap(cell);
    }
    assert.equal(text(id('map.18').lastElementChild as HTMLElement), '1');
    assert.equal(text(id('map.35').lastElementChild as HTMLElement), '2');
    assert.equal(native(id('map.36')).style.opacity, 0.35);
    assert.equal(main.querySelectorAll('[aria-label*="Contributes"]').length, 3);
    assert.equal(save.mock.callCount(), 1);
    assert.deepEqual(save.mock.calls[0].arguments, [{step: 0, draft: {value: '26'}}]);
    await tap('map.list');
    const radios = () => Array.from(main.querySelectorAll('[data-role="radio"]'));
    assert.deepEqual(radios().map(node => node.getAttribute('aria-label')), ['D5 · Land · 2 plants', 'D6 · Land · Plant']);
    assert.deepEqual(radios().map(node => state(node).checked), [false, true]);
    assert.equal(label(), d6);
    assert.equal(speak.mock.callCount(), 1);
    assert.equal(speak.mock.calls[0].arguments[0], d6);
    await tap('list.26');
    assert.equal(save.mock.callCount(), 1);
    await tap('list.25');
    assert.deepEqual(radios().map(node => state(node).checked), [true, false]);
    assert.match(label(), /D5 · Land.*2 plants/);
    assert.doesNotMatch(label(), /D6|Luna|E7/);
    await tap('map.show');
    assert.equal(native(id('map.35')).style.opacity, 0.35);
    assert.ok(state(id('map.25')).selected);
    assert.equal(speak.mock.callCount(), 2);
    assert.equal(save.mock.callCount(), 2);
    assert.deepEqual(save.mock.calls[1].arguments, [{step: 0, draft: {value: '25'}}]);
  });
}

test('a nested pick uses the exact branch and names public city owners in both modes', async t => {
  const {view, prompt, offer, target} = game();
  view.game.gameOptions.showVP = 'all';
  target.rivals = {green: {city: ['35']}};
  offer.path = [1, 0];
  view.placements = [{...offer, path: [0], rate: 3}, offer];
  view.waitingFor = {...prompt, type: 'or', options: [structuredClone(prompt), {...prompt, type: 'and', options: [prompt]}]};
  const {id, tap, layout, label, main, speak} = await mount(t, view);
  await tap('option.1');
  await layout();
  await tap('map.26');
  const d6 = label();
  assert.match(d6, /2 M€.*\+1 VP city C5.*Luna \+1 VP city E7/);
  assert.match(d6, /At scoring You \+1 VP greenery/);
  assert.doesNotMatch(d6, /borders/);
  assert.match(id('map.35').getAttribute('aria-label')!, /Contributes/);
  await tap('map.list');
  assert.equal(label(), d6);
  assert.equal(main.querySelectorAll('[data-id="placement.result"]').length, 1);
  assert.equal(speak.mock.callCount(), 1);
});

test('paired symbols, two oceans and mixed scoring sources stay distinct', async t => {
  const {view, spaces, offer, target} = game();
  spaces[0].tileType = 4;
  spaces[4].tileType = 0;
  spaces[5] = {id: '19', a9: 'C6', spaceType: 'ocean', tileType: 1, bonus: []};
  offer.tileType = 3;
  offer.rate = 3;
  target.oceans = ['34', '19'];
  target.own = {city: ['35'], Capital: ['34', '19'], 'Commercial District': ['18']};
  const {tap, label, result, refresh, text} = await mount(t, view);
  await tap('map.list');
  await tap('list.26');
  assert.match(label(), /6 M€ from oceans E6, C6/);
  assert.match(text(result()), /\+1 VP city from Luna’s greenery E7.*\+2 VP Capital from oceans E6, C6.*\+1 VP Commercial District C5/);
  assert.doesNotMatch(label(), /Luna \+|borders/);
  for (const [index, unit] of ['titanium', 'steel', 'plants', 'cards'].entries()) {
    spaces[2].bonus = target.bonus = [index, index];
    await refresh({...view});
    assert.ok(result().querySelector('[data-art="' + unit + '"]'));
    assert.ok(label().includes(unit === 'cards' ? 'Draw 2 cards' : '+2 ' + unit));
    assert.equal(text(result()).match(/\+2 VP Capital/g)?.length, 1);
  }
});

test('missing evidence restores the printed label and a verified empty placement omits empty sections', async t => {
  const {view, offer, spaces, target} = game();
  const {tap, result, id, layout, refresh, text, label} = await mount(t, view);
  await layout();
  await tap('map.26');
  assert.ok(result());
  await refresh({...view, placements: undefined});
  assert.match(text(id('turn.actions')), /D6 · Land · Plant/);
  assert.equal(native(id('turn.actions').firstElementChild!).style.lineHeight, 18);
  assert.doesNotMatch(text(id('turn.actions')), /Now|At scoring|Luna/);
  assert.equal(native(id('map.18')).style.opacity, 0.35);
  offer.tileType = 10;
  spaces[2].spaceType = 'ocean';
  spaces[2].bonus = target.bonus = [];
  target.oceans = [];
  await refresh({...view});
  assert.equal(label(), 'D6 · Ocean reserve');
  assert.equal(text(result()), label());
});

test('a compound form shows only the most recently picked result, even when revisiting the first part', async t => {
  const {view, prompt, offer} = game();
  view.waitingFor = {...prompt, type: 'and', options: [prompt, structuredClone(prompt)]};
  view.placements = [{...offer, path: [0]}, {...offer, path: [1], rate: 3}];
  const {main, tap, label} = await mount(t, view);
  const at = (name: string, index: number) => main.querySelectorAll<HTMLElement>('[data-id="' + name + '"]')[index];
  for (const i of [0, 1]) {
    await tap(at('map.list', i));
    await tap(at('list.26', i));
    assert.ok(label().includes('+' + (2 + i) + ' M€'));
    assert.equal(main.querySelectorAll('[data-id="placement.result"]').length, 1);
  }
  await tap(at('list.25', 0));
  assert.match(label(), /D5.*2 M€/);
});

test('List keeps the offered order and the summary separates credited income from Capital points', async t => {
  const {view, prompt, offer, target, spaces} = game();
  prompt.spaces = offer.spaces = ['26', '25'];
  offer.tileType = 1;
  offer.color = 'green';
  spaces[0].tileType = 3;
  target.own = {Capital: ['18']};
  const {id, tap, main, label, result, text} = await mount(t, view);
  await tap('map.list');
  assert.deepEqual(Array.from(main.querySelectorAll<HTMLElement>('[data-role="radio"]'), row => row.dataset.id),
    ['list.26', 'list.25']);
  await tap('list.26');
  assert.match(label(), /Now for Luna.*1 plant.*2 M€.*At scoring.*\+1 VP Capital C5/);
  assert.match(label(), /before costs/);
  assert.match(text(result()), /before costs/);
  assert.match(text(result()), /You \+1 VP Capital C5/);
  assert.doesNotMatch(text(result()), /Luna \+1 VP/);
  assert.ok(state(id('list.26')).checked);
});

test('a verified zero rate names the ocean and a private district has only a neighbor relation', async t => {
  const {view, offer, spaces, target} = game();
  offer.tileType = 2;
  offer.rate = 0;
  spaces[0].tileType = 0;
  spaces[4].tileType = 4;
  target.own = {city: ['18']};
  const {tap, label, text, result} = await mount(t, view);
  await tap('map.list');
  await tap('list.26');
  assert.match(label(), /0 M€ from ocean E6.*\+1 VP city from your greenery C5/);
  for (const line of [text(result()), label()]) {
    assert.match(line, /Your city borders Luna’s Commercial District E7$/);
    assert.equal(line.match(/VP/g)?.length, 1);
  }
});

test('a public rival listed first cannot take credit for the active seat’s greenery', async t => {
  const {view, target} = game();
  view.game.gameOptions.showVP = 'all';
  view.players.reverse();
  target.rivals = {green: {city: ['35']}};
  const {tap, label} = await mount(t, view);
  await tap('map.list');
  await tap('list.26');
  assert.match(label(), /Luna \+1 VP city E7 · You \+1 VP greenery/);
});

test('a tall result scrolls independently and the selected hex stays above the confirmation', async t => {
  Object.assign(screen, {width: 375, height: 667, fontScale: 1.8});
  const {view} = game();
  const {id, layout, tap, result} = await mount(t, view);
  await layout();
  const scroll = id('turn.scroll');
  const scrollTo = t.mock.fn();
  Object.assign(scroll, {getInnerViewRef: () => scroll, scrollTo});
  Object.assign(id('map.26'), {measureLayout: (_: Element, read: (...bounds: number[]) => void) => read(100, 300, 38, 33)});
  await act(() => measure(scroll, 375, 350));
  await tap('map.26');
  await act(() => measure(scroll, 375, 225));
  assert.ok(scrollTo.mock.calls.some(call => {
    const {y} = call.arguments[0];
    return y <= 300 && y + 225 >= 333;
  }));
  assert.ok(native(result()).style.maxHeight <= 150);
  assert.equal(result().nextElementSibling, id('turn.submit'));
});

test('solar oceans explicitly give no placement income even without a scoring neighbor', async t => {
  const {view, offer, spaces} = game();
  view.game.phase = 'solar';
  spaces[2].spaceType = 'ocean';
  Object.assign(offer, {tileType: 1, bonuses: false, rate: undefined, targets: {'26': {}}});
  const {layout, tap, label, speak, result, text} = await mount(t, view);
  await layout();
  await tap('map.26');
  assert.equal(label(), 'D6 · Ocean reserve. No placement income');
  assert.equal(speak.mock.calls[0].arguments[0], label());
  await tap('map.list');
  assert.match(text(result()), /No placement income/);
  assert.equal(speak.mock.callCount(), 1);
});

test('private cities share one line per owner in the result and speech', async t => {
  const {view, offer, prompt, spaces, target} = game();
  prompt.spaces = offer.spaces = ['26'];
  spaces[1] = {id: '25', a9: 'D5', spaceType: 'land', bonus: [], tileType: 2, color: 'green'};
  spaces[5] = {id: '19', a9: 'C6', spaceType: 'land', bonus: [], tileType: 2, color: 'blue'};
  view.players.push({...view.players[1], color: 'blue', name: 'Mai'});
  target.affected = ['35', '19', '25'];
  const {layout, tap, text, result, label, id} = await mount(t, view);
  await layout();
  await tap('map.26');
  for (const key of target.affected) assert.match(id('map.' + key).getAttribute('aria-label')!, /Contributes/);
  for (const mode of ['map', 'list']) {
    if (mode === 'list') await tap('map.list');
    for (const line of [text(result()), label()]) {
      assert.match(line, /Your greenery borders Luna’s cities E7 and D5/);
      assert.equal(line.match(/Luna/g)?.length, 1);
      assert.match(line, /Your greenery borders Mai’s city C6/);
      assert.equal(line.match(/VP/g)?.length, 2);
    }
  }
});

test('a compact enlarged result stops after complete lines above the action', async t => {
  Object.assign(screen, {width: 375, height: 667, fontScale: 23 / 17});
  const {view} = game();
  const {tap, layout, result, id, label} = await mount(t, view);
  await layout();
  await tap('map.26');
  const row = result().firstElementChild!;
  const line = native(row.firstElementChild!).style.lineHeight * screen.fontScale;
  const gap = native(row).style.rowGap;
  const limit = native(result()).style.maxHeight;
  assert.ok(limit >= 5 * line + 3 * gap && limit <= 5 * line + 4 * gap + 2);
  assert.ok(limit <= screen.height * 0.2);
  assert.match(label(), /city C5.*city E7/);
  assert.equal(result().nextElementSibling, id('turn.submit'));
});

test('both seat rims clear the diagonal of the next highlighted hex at Fit and Zoom', async t => {
  const {view} = game();
  const {tap, id, layout, get} = await mount(t, view);
  await layout();
  await tap('map.26');
  for (const size of [38, 56]) {
    for (const key of ['18', '35']) {
      const cell = id('map.' + key);
      const {width, height} = native(cell).style;
      const seat = native(cell.lastElementChild!).style;
      const radius = seat.borderRadius;
      const tip = (width - 1) / Math.sqrt(3) - height / 2;
      const clearance = (seat.left + radius + Math.sqrt(3) * (seat.bottom + radius - tip)) / 2 - radius;
      assert.equal(width, size);
      assert.equal(seat.width, 13);
      assert.equal(seat.height, 13);
      assert.equal(radius, 6);
      assert.ok(clearance >= 0.5, 'full rim visible on ' + key + ' at ' + size);
    }
    if (size === 38) await tap(get('[aria-label="Zoom"]'));
  }
});

test('only verified solar rows describe printed symbols without promising a draw', async t => {
  const {view, offer, spaces} = game();
  view.game.phase = 'solar';
  spaces[1].spaceType = spaces[2].spaceType = 'ocean';
  spaces[2].bonus = [3];
  Object.assign(offer, {tileType: 1, bonuses: false, rate: undefined, targets: {'25': {}, '26': {}}});
  const {id, tap, text, refresh, label} = await mount(t, view);
  await tap('map.list');
  await tap('list.25');
  for (const key of ['25', '26']) assert.equal(text(id('list.' + key)), id('list.' + key).getAttribute('aria-label'));
  assert.equal(text(id('list.25')), 'D5 · Ocean reserve · 2 plants printed');
  assert.equal(text(id('list.26')), 'D6 · Ocean reserve · 1 card printed');
  assert.match(label(), /No placement income/);
  delete offer.targets['26'];
  await refresh({...view});
  assert.equal(text(id('list.26')), 'D6 · Ocean reserve · Draw 1 card');
  await refresh({...view, placements: undefined});
  assert.equal(text(id('list.25')), 'D5 · Ocean reserve · 2 plants');
});

test('the selected List radio has a straight underline and a check', async t => {
  const {view} = game();
  const {tap, id} = await mount(t, view);
  await tap('map.list');
  await tap('list.25');
  const row = id('list.25');
  assert.ok(state(row).checked && row.querySelector('[data-icon="checkmark-circle"]'));
  assert.equal(native(row).style.borderBottomWidth, 2);
  assert.equal(native(row).style.borderRadius, 0);
});

test('Map and List name suppressed prints without changing seated contributors or legacy draws', async t => {
  const {view, offer, spaces} = game();
  spaces[0].tileType = 3;
  spaces[1].spaceType = spaces[2].spaceType = 'ocean';
  spaces[2].bonus = offer.targets['26'].bonus = [3];
  const {id, layout, tap, refresh} = await mount(t, view);
  await layout();
  const name = (key: string) => id(key).getAttribute('aria-label');
  assert.equal(name('map.26'), 'D6 · Ocean reserve · Draw 1 card');
  view.game.phase = 'solar';
  Object.assign(offer, {tileType: 1, bonuses: false, rate: undefined, targets: {'25': {}, '26': {own: {Capital: ['18']}}}});
  await refresh({...view});
  await tap('map.26');
  assert.equal(name('map.26'), 'D6 · Ocean reserve · 1 card printed');
  assert.equal(name('map.25'), 'D5 · Ocean reserve · 2 plants printed');
  assert.equal(name('map.18'), 'Seat 1, C5 · Capital · Sol, Contributes');
  assert.ok(state(id('map.26')).selected);
  const labels = [name('map.25'), name('map.26')];
  await tap('map.list');
  assert.deepEqual([name('list.25'), name('list.26')], labels);
  await tap('map.show');
  await refresh({...view, placements: undefined});
  assert.equal(name('map.26'), 'D6 · Ocean reserve · Draw 1 card');
});

test('claim badges stay clear of the centers of volcanic and single prints', async t => {
  screen.width = 390;
  const {view, spaces} = game();
  Object.assign(spaces[1], {a9: 'D1', color: 'red', highlight: 'volcanic', bonus: [2, 0]});
  spaces[2].color = 'red';
  const {id, layout} = await mount(t, view);
  await layout();
  for (const key of ['25', '26']) {
    const cell = id('map.' + key);
    const {width, height} = native(cell).style;
    const {left, bottom, width: diameter} = native(cell.lastElementChild!).style;
    const icon = cell.querySelector('[data-art="plants"]')!;
    const offset = native(icon.parentElement!).style;
    const x = width / 2 + (offset.left ?? 0) - (key === '25' ? native(icon).style.width / 2 : 0);
    const y = height / 2 + (offset.top ?? (key === '25' ? 7.5 : 0));
    assert.ok(Math.hypot(x - left - diameter / 2, height - bottom - diameter / 2 - y) > diameter / 2);
    if (key === '26') {
      assert.ok(y + native(icon).style.height / 2 < height - bottom - diameter);
      assert.ok(x + native(icon).style.width / 2 < width - 12);
    }
  }
});

test('complete claimed volcanic prints and terrain fit beside the seat, check and following tip', async t => {
  const {view, spaces} = game();
  Object.assign(spaces[1], {a9: 'D1', color: 'red', highlight: 'volcanic', bonus: [2, 0]});
  Object.assign(spaces[2], {a9: 'E1', color: 'red', highlight: 'volcanic', bonus: [2, 2]});
  const {id, tap, layout, get} = await mount(t, view);
  for (const width of [320, 375, 390, 440, 536]) {
    screen.width = width;
    await layout();
    if (width === 536) await tap(get('[aria-label="Zoom"]'));
    for (const key of ['25', '26']) {
      await tap('map.' + key);
      const cell = id('map.' + key);
      const {width: w, height: h} = native(cell).style;
      const seat = native(cell.lastElementChild!).style;
      const check = native(cell.querySelector('[data-icon="checkmark"]')!.parentElement!).style;
      const icons = cell.querySelectorAll('i');
      const terrain = icons[icons.length - 3];
      const print = icons[icons.length - 1];
      const {left, top} = native(print.parentElement!).style;
      const side = native(print).style.width;
      assert.ok(w / 2 + left + side < w - check.width);
      assert.ok(h / 2 + top + side / 2 < h - seat.height);
      const mark = native(terrain.parentElement!).style;
      const size = native(terrain).style.width;
      assert.ok(mark.left > seat.left + seat.width && mark.top > check.top + check.height);
      assert.ok(mark.top > h / 2 + top + side / 2);
      assert.ok(mark.top + size < 1.5 * h - (mark.left + size - 1) / Math.sqrt(3));
    }
  }
});

test('a longer enlarged 440 result also ends on a whole line', async t => {
  Object.assign(screen, {width: 440, height: 956, fontScale: 23 / 17});
  const {view} = game();
  const {tap, layout, result} = await mount(t, view);
  await layout();
  await tap('map.26');
  const row = result().firstElementChild!;
  const gap = native(row).style.rowGap;
  const pitch = native(row.firstElementChild!).style.lineHeight * screen.fontScale + gap;
  assert.ok(Math.abs(native(result()).style.maxHeight + gap - 6 * pitch) < 1);
});

test('the occupied Capital clears its seat and the top of the picker hex before and after contributing', async t => {
  const {view, offer, spaces} = game();
  view.game.phase = 'solar';
  spaces[0].tileType = 3;
  spaces[4].tileType = 4;
  spaces[1].spaceType = spaces[2].spaceType = 'ocean';
  Object.assign(offer, {tileType: 1, bonuses: false, rate: undefined, targets: {'25': {}, '26': {own: {Capital: ['18']}}}});
  const {id, layout, tap, get} = await mount(t, view);
  for (const contributing of [false, true]) {
    if (contributing) await tap('map.26');
    for (let size = 32; size <= 56; size++) {
      screen.width = size * 9 + 32;
      await layout();
      if (size === 56) await tap(get('[aria-label="Zoom"]'));
      const cell = id('map.18');
      const {width, height} = native(cell).style;
      const seat = native(cell.lastElementChild!).style;
      const art = native(cell.querySelector('[data-art$="tile-capital.png"]')!).style;
      const top = (height - art.height) / 2 + (art.top ?? 0);
      assert.equal(width, size);
      assert.equal(art.height, Math.round((size - (contributing ? 7 : 0)) * 0.47));
      assert.equal(seat.height, 13);

      // The Capital runs from row 4 through row 83 in the 96 px artwork.
      assert.ok(top + art.height * 4 / 96 >= 1, 'spire at ' + size);
      const fill = native(cell.querySelectorAll('[data-art$="hex.png"]')[Number(contributing)]).style;
      for (const [x, y] of [[4, 4], [12, 20], [24, 32], [44, 44]]) {
        const edge = (height - fill.height) / 2 + art.width * x / 96 / Math.sqrt(3);
        assert.ok(top + art.height * y / 96 >= edge + 1, 'roof at ' + size);
      }
      assert.ok(top + art.height * 84 / 96 <= height - seat.height - 1, 'base at ' + size);
      const district = native(id('map.35').querySelector('[data-art$="tile-commercial.png"]')!).style;
      if (size < 56) assert.ok((height + district.height) / 2 + district.top <= height - seat.height);
      else assert.equal(district.top, 0);
      if (size === 56) {
        assert.equal(art.top ?? 0, 0);
        await tap(get('[aria-label="Fit"]'));
      }
    }
  }
});

test('only an overflowing compact result clears the ocean tip at the end in Map and List', async t => {
  Object.assign(screen, {width: 375, height: 667, fontScale: 23 / 17});
  const {view, spaces, target} = game();
  view.players[1].name = 'LongPlayerName99';
  spaces[1] = {id: '25', a9: 'D5', spaceType: 'land', bonus: [], tileType: 2, color: 'green'};
  target.affected = ['35', '25'];
  const {tap, layout, id, result, label} = await mount(t, view);
  await layout();
  await tap('map.26');
  const padding = () => Reflect.get(native(result()), 'contentContainerStyle').paddingBottom ?? 0;
  const content = async (height: number) => {
    const change = Reflect.get(native(result()), 'onContentSizeChange');
    if (change) await act(() => change(343, height));
  };
  const limit = native(result()).style.maxHeight;
  assert.equal(Math.round(limit), 130);
  for (const mode of ['map', 'list']) {
    if (mode === 'list') await tap('map.list');
    assert.equal(padding(), mode === 'list' ? 3.5 : 0);
    await content(130 + padding());
    assert.equal(padding(), 0);

    // At 2x the faint bottom row of the ocean needs a full 76 pt of scroll after rounding.
    await content(202);
    assert.ok(Math.round(202 + padding()) - 130 >= 76);
    await content(204);
    assert.equal(padding(), 3.5);
    await content(204 + padding());
    assert.equal(padding(), 3.5);
    assert.equal(native(result()).style.maxHeight, limit);
    assert.match(label(), /E6.*C5.*cities E7 and D5/);
    assert.ok(!state(id('turn.submit')).disabled);
    assert.ok(mode === 'map' ? state(id('map.26')).selected : state(id('list.26')).checked);
  }
});

test('owned special tiles clear the picker seat without moving ordinary or unowned artwork', async t => {
  const {default: PlayMap} = await import('../src/PlayMap.tsx');
  const {view, spaces} = game();
  spaces.splice(0, spaces.length);
  for (let tileType = 4; tileType <= 13; tileType++) {
    spaces.push({id: String(tileType), spaceType: 'land', bonus: [], tileType, color: 'red'});
  }
  spaces.push({id: '14', spaceType: 'land', bonus: [], tileType: 11});
  spaces.push({id: '15', spaceType: 'land', bonus: [], tileType: 4, color: 'red'});
  const {id, render} = await draw(t, h(PlayMap, {view}));
  for (const picker of [false, true]) {
    if (picker) await render(h(PlayMap, {view, onPick: () => assert.fail(), contributors: ['15']}));
    for (let width = 32; width <= 56; width++) {
      await act(() => measure(id('map.board'), width * 9, 400));
      for (const space of spaces) {
        const cell = id('map.' + space.id);
        const art = native(cell.querySelector('[data-art*="tile-"]')!).style;
        const side = Math.round((width - (picker && space.id === '15' ? 7 : 0)) * 0.47);
        if (!picker || !space.color || width === 56) {
          assert.equal(art.height, side);
          assert.equal(art.top, 0);
          continue;
        }
        const {height} = native(cell).style;
        const seat = native(cell.lastElementChild!).style;
        assert.equal(seat.height, 13);
        assert.equal(art.height, width < 35 ? Math.min(side, height - 15) : side);
        const top = (height - art.height) / 2 + art.top;
        assert.ok(top >= 1 && top + art.height <= height - seat.height, space.id + ' at ' + width);
      }
    }
  }
});

for (const mode of ['map', 'list']) {
  test('solar ' + mode + ' keeps verified print labels while the result is hidden during refresh', async t => {
    const {view, offer, spaces} = game();
    view.game.phase = 'solar';
    spaces[0].tileType = 3;
    spaces[1].spaceType = spaces[2].spaceType = 'ocean';
    spaces[2].bonus = [3, 3];
    Object.assign(offer, {tileType: 1, bonuses: false, rate: undefined, targets: {'25': {own: {Capital: ['18']}}, '26': {}}});
    const {id, tap, refresh, label, text, speak, layout} = await mount(t, view);
    await layout();
    await tap('map.25');
    assert.equal(speak.mock.callCount(), 1);
    if (mode === 'list') await tap('map.list');
    const name = (key: string) => id(mode + '.' + key).getAttribute('aria-label');
    for (const refreshing of [false, true, false]) {
      await refresh(view, refreshing);
      assert.equal(name('26'), 'D6 · Ocean reserve · 2 cards printed');
      assert.equal(name('25'), 'D5 · Ocean reserve · 2 plants printed');
      if (refreshing) assert.equal(label(), '');
      else assert.match(label(), /No placement income/);
      if (mode === 'map') {
        assert.equal(name('18')?.includes('Contributes'), !refreshing);
        assert.ok(state(id('map.25')).selected);
      } else {
        assert.equal(text(id('list.25')), name('25'));
        assert.equal(text(id('list.26')), name('26'));
        assert.ok(state(id('list.25')).checked);
      }
    }
    assert.equal(speak.mock.callCount(), 1);
    for (const placements of [undefined, [{...offer, targets: {}}]]) {
      await refresh({...view, placements}, true);
      assert.equal(name('26'), 'D6 · Ocean reserve · Draw 2 cards');
      assert.equal(name('25'), 'D5 · Ocean reserve · 2 plants');
    }
  });
}
