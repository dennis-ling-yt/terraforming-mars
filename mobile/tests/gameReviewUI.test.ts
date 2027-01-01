import assert from 'node:assert/strict';
import {test} from 'node:test';
import React, {act, createElement as h} from 'react';
import {draw, measure, native, screen} from './draw.ts';
import type {PlayerView, PublicPlayer} from '../src/game.ts';

const {default: PlaySession} = await import('../src/PlaySession.tsx');
const {AccessibilityInfo} = await import('react-native');

function game(n = 3) {
  const players = ['blue', 'red', 'yellow', 'green', 'black'].slice(0, n).map((color, i) => ({
    name: ['Sol', 'Nova', 'Fern', 'Lunar Expedition', 'Orion'][i], color, tableau: [], tags: {},
    megacredits: 30 + i, terraformRating: 30, cardsInHandNbr: 0,
    victoryPointsBreakdown: {total: 42 + i, terraformRating: 30, milestones: 5, awards: 0, greenery: 5,
      city: 3, victoryPoints: i - 1},
    victoryPointsByGeneration: [22, 30 - i, 42 + i],
  } as unknown as PublicPlayer));
  return {players, thisPlayer: players[0], color: 'blue', cardsInHand: [{name: 'Private card'}],
    preludeCardsInHand: [], draftedCards: [], dealtProjectCards: [], game: {phase: 'end', generation: 3,
      gameOptions: {showVP: 'yours'}, temperature: 8, oxygenLevel: 14, oceans: 9, spaces: [], passedPlayers: [],
      milestones: [], awards: [], globalsPerGeneration: [
        {temperature: -12, oxygen: 8, oceans: 2}, {temperature: 6, oxygen: 14, oceans: 9},
        {temperature: 8, oxygen: 14, oceans: 9},
      ]},
  } as unknown as PlayerView;
}

function play(view: PlayerView, overrides: Partial<React.ComponentProps<typeof PlaySession>> = {}) {
  return h(PlaySession, {view, service: 'local', table: 'one', account: 'sol', title: 'Test game', busy: false,
    onBack() {}, onRematch() {}, save() {}, async onRefresh() {}, onPreviewFailure: () => assert.fail(),
    onPreview: () => assert.fail(), onSubmit: () => assert.fail('review submitted a move'), ...overrides});
}

test('finished and reopened games offer the review, preserving Rematch and the original results', async t => {
  const view = game();
  const rematch = t.mock.fn();
  const focused: Element[] = [];
  t.mock.method(AccessibilityInfo, 'sendAccessibilityEvent', (node: Element) => focused.push(node));
  const {id, tap, get, text, render} = await draw(t, play({...view, game: {...view.game, phase: 'production'}}));
  assert.ok(!id('review.open'));
  for (const initial of [true, false]) {
    if (!initial) await render(null);
    await render(play(view, {onRematch: rematch}));
    const trigger = id('review.open');
    await tap(trigger);
    assert.match(text(id('review.scores')), /Fern wins by 1 VP/);
    assert.match(text(id('review.scores')), /Terraform rating.*Milestones.*Awards.*Greenery.*Cities.*Cards.*Total/);
    assert.doesNotMatch(text(get('aside')), /Private card/);
    assert.match(text(id('review.yellow')), /^Fern#1/);
    assert.match(text(id('review.blue')), /^Sol#3/);
    assert.ok(get('[aria-label="Sol, Cards, -1 VP"]'));
    assert.ok(!id('review.pace'));
    await tap('review.tab.pace');
    await tap('review.close');
    assert.ok(!get('aside') && trigger.isConnected);
    await act(() => new Promise(resolve => setTimeout(resolve, 650)));
    assert.ok(focused.includes(trigger));
    await tap(trigger);
    assert.ok(id('review.scores'));
    await tap('review.close');
    await tap(get('[aria-label="Rematch"]'));
  }
  assert.equal(rematch.mock.callCount(), 2);
});

test('generation selection sets every reading together and persists across tabs and a same-seat refresh', async t => {
  const focused: Element[] = [];
  t.mock.method(AccessibilityInfo, 'sendAccessibilityEvent', (node: Element) => focused.push(node));
  const view = game();
  const {tap, text, id, render, get} = await draw(t, play(view));
  await tap('review.open');
  await tap('review.tab.pace');
  const pace = () => text(id('review.pace'));
  assert.match(pace(), /Generation 3.*Final.*Fern.*44.*Nova.*43.*Sol.*42.*8°C.*14%.*9 \/ 9/);
  assert.match(pace(), /projected awards.*final greenery/i);
  assert.ok(Reflect.get(native(id('review.next')), 'disabled'));
  await tap('review.previous');
  assert.match(pace(), /Generation 2.*Fern.*28.*Nova.*29.*Sol.*30.*6°C.*14%.*9 \/ 9/);
  await tap('review.tab.scores');
  await tap('review.tab.pace');
  const next = structuredClone(view);
  next.players[0].victoryPointsByGeneration![1] = 31;
  await render(play(next));
  assert.match(pace(), /Generation 2.*Sol.*31/);
  await tap('review.generation');
  await tap(get('[aria-label="Go to generation 1"]'));
  await act(() => new Promise(resolve => setImmediate(resolve)));
  assert.equal(focused.at(-1) === id('review.generation'), true);
  assert.match(pace(), /Generation 1.*Fern.*22.*Nova.*22.*Sol.*22.*-12°C.*8%.*2 \/ 9/);
  assert.ok(Reflect.get(native(id('review.previous')), 'disabled'));
  await tap('review.next');
  assert.match(pace(), /Generation 2/);
});

test('a restored partial log leaves breaks in the chart and shows no invented moments', async t => {
  const view = game();
  view.players[0].victoryPointsByGeneration![1] = NaN;
  delete view.game.globalsPerGeneration;
  const {id, tap, text, render, get} = await draw(t, play(view));
  await tap('review.open');
  assert.doesNotMatch(text(id('review.scores')), /Key moments/);
  await tap('review.tab.pace');
  await act(() => measure(id('review.chart.yellow'), 255, 114));
  assert.ok(!id('review.line.blue.1') && !id('review.line.blue.2'));
  assert.ok(id('review.point.blue.0') && id('review.line.red.1'));
  await tap('review.previous');
  assert.match(text(id('review.pace')), /Sol Unavailable/);
  for (const label of ['Temperature', 'Oxygen', 'Oceans']) assert.ok(get('[aria-label="' + label + ', Unavailable"]'));
  const old = structuredClone(view);
  for (const p of old.players) delete p.victoryPointsByGeneration;
  await render(play(old));
  assert.match(text(id('review.pace')), /history.*unavailable/i);
  assert.ok(!id('review.generation'));
  await tap('review.tab.scores');
  assert.match(text(id('review.scores')), /Fern wins/);
});

test('the modal is scoped to the finished seat, table and account', async t => {
  const v = game();
  const {render, tap, get, id} = await draw(t, null);
  for (const page of [play(v, {account: 'other'}), play(v, {table: 'other'}),
    play({...v, color: 'red', thisPlayer: v.players[1]}), play({...v, game: {...v.game, phase: 'action'}})]) {
    await render(play(v));
    await tap('review.open');
    await render(page);
    assert.ok(!get('aside'));
  }
  await render(play({...v, thisPlayer: {...v.thisPlayer, name: 'Other'}}));
  assert.ok(!id('review.open'));
  assert.ok(id('scores.final') && get('[aria-label="Rematch"]') && get('[aria-label="View players"]'));
});

test('a reassigned seat cannot open a board from the final scores', async t => {
  const view = game();
  const {get, id, tap} = await draw(t, play({...view, thisPlayer: {...view.thisPlayer, name: 'Other'}}));
  for (const control of [get('[aria-label="View players"]'), id('player.blue')]) {
    assert.ok(Reflect.get(native(control), 'accessibilityState').disabled);
    await tap(control);
    assert.ok(Reflect.get(native(id('tab.0')), 'accessibilityState').selected);
  }
});

for (const width of [375, 440]) {
  test('five player results keep labeled scores reachable at ' + width, async t => {
    Object.assign(screen, {width, fontScale: 1});
    const view = game(5);
    const {tap, id, text, render} = await draw(t, play(view));
    await tap('review.open');
    assert.ok(Reflect.get(native(id('review.columns')), 'horizontal'));
    assert.ok(!id('review.columns').contains(id('review.labels')));
    assert.match(text(id('review.green')), /Lunar \u200bExpedition/);
    assert.ok(id('review.scores').closest('aside')?.querySelector('[data-art="backdrop"]'));
    assert.equal(native(id('review.green').firstElementChild!).style.justifyContent, 'flex-end');
    assert.equal(native(id('review.labels').firstElementChild!).style.alignItems, 'flex-start');
    assert.equal(native(id('review.labels').firstElementChild!).style.justifyContent, 'flex-end');
    const scroller = id('review.columns');
    assert.equal(Reflect.get(native(scroller), 'showsHorizontalScrollIndicator'), true);
    assert.match(text(id('review.labels')), /5 players/);
    const last = id('review.blue').lastElementChild!;
    const column = native(id('review.blue')).style.width;
    const offsets: number[] = [];
    Object.assign(scroller, {getInnerViewRef: () => scroller, scrollTo: ({x}: {x: number}) => offsets.push(x)});
    Object.assign(last, {measureLayout: (_: Element, done: (x: number, y: number, w: number) => void) =>
      done(4 * column, 0, column)});
    Reflect.get(native(last), 'onFocus')({currentTarget: last});
    assert.ok(offsets[0] > 0 && offsets[0] + width - 32 - native(id('review.labels')).style.width >= 5 * column);
    const next = structuredClone(view);
    next.players[3].victoryPointsBreakdown.city++;
    screen.fontScale = 1.8;
    await render(play(next));
    assert.ok(!id('review.columns'));
    assert.match(text(id('review.green')), /Breakdown unavailable.*45/);
    assert.match(text(id('review.blue')), /Terraform rating.*30.*Cards.*-1.*42/);
  });
}

test('a surviving global series keeps the generation axis when VP and oceans are missing', async t => {
  const view = game();
  for (const player of view.players) delete player.victoryPointsByGeneration;
  view.game.globalsPerGeneration![2].oceans = 8;
  const {tap, id} = await draw(t, play(view));
  await tap('review.open');
  await tap('review.tab.pace');
  await act(() => measure(id('review.chart.temperature'), 240, 114));
  assert.ok(id('review.chart.temperature').querySelector('[data-id="review.tick.3"]'));
  assert.ok(id('review.line.oxygen.1') && !id('review.point.oceans.0'));
});

test('coincident values and shared names keep distinct spoken colors and black keeps a visible outline', async t => {
  const view = game(5);
  view.players[0].name = view.players[4].name;
  const {tap, get, id, text} = await draw(t, play(view));
  await tap('review.open');
  assert.match(text(id('review.scores')), /Orion \(black\) wins/);
  assert.ok(get('[aria-label="Orion (black), #1"]'));
  assert.ok(get('[aria-label="Orion (blue), Total VP, 42"]'));
  await tap('review.tab.pace');
  await tap('review.generation');
  await tap(get('[aria-label="Go to generation 1"]'));
  for (const color of ['blue', 'black']) assert.ok(get('[aria-label="Orion (' + color + '), 22 VP"]'));
  assert.ok(id('review.outline.black'));
});

test('the native sheet returns to the same results on escape and guards the opening touch', async t => {
  const {id, get, tap} = await draw(t, play(game()));
  const title = id('scores.final');
  const focused: Element[] = [];
  t.mock.method(AccessibilityInfo, 'sendAccessibilityEvent', (node: Element) => focused.push(node));
  const event = {nativeEvent: {pageX: 223, pageY: 128, timestamp: 8000}};
  await act(() => Reflect.get(native(id('review.open')), 'onPress')(event));
  const sheet = native(get('aside'));
  Reflect.get(sheet, 'onShow')();
  assert.ok(focused.some(node => node.textContent === 'Game review'));
  const root = native(get('aside').firstElementChild!);
  const repeat = Reflect.get(root, 'onStartShouldSetResponderCapture');
  assert.ok(repeat(event));
  assert.ok(!repeat({nativeEvent: {...event.nativeEvent, pageX: 50}}));
  await act(() => Reflect.get(root, 'onAccessibilityEscape')());
  assert.ok(!get('aside') && id('scores.final') === title);
  await tap('review.open');
  await act(() => Reflect.get(native(get('aside')), 'onRequestClose')());
  assert.ok(!get('aside') && id('scores.final') === title);
});

test('both graphs keep aligned selection and announce the new generation', async t => {
  Object.assign(screen, {fontScale: 1, width: 375});
  const speech: string[] = [];
  Object.assign(AccessibilityInfo, {announceForAccessibility: (text: string) => speech.push(text)});
  t.after(() => {Reflect.deleteProperty(AccessibilityInfo, 'announceForAccessibility');});
  const {id, tap} = await draw(t, play(game()));
  await tap('review.open');
  await tap('review.tab.pace');
  const axes = ['yellow', 'temperature'];
  for (const key of axes) await act(() => measure(id('review.chart.' + key), 252, 114));
  for (const key of axes) {
    for (let i = 0; i < 3; i++) assert.equal(native(id('review.point.' + key + '.' + i)).style.left + 7, i * 126);
  }
  await tap('review.previous');
  for (const key of axes) assert.equal(native(id('review.highlight.' + key)).style.left + 8, 126);
  assert.deepEqual(speech, ['Generation 2']);
});

test('the global requirements share one graph from their start to their goal', async t => {
  const {id, tap, text, main} = await draw(t, play(game()));
  await tap('review.open');
  await tap('review.tab.pace');
  const chart = id('review.chart.temperature');
  await act(() => measure(chart, 252, 114));
  assert.ok(!id('review.chart.oxygen') && !id('review.chart.oceans'));
  assert.match(text(chart), /^GoalStart123$/);
  const top = (point: string) => native(id('review.point.' + point)).style.top + 7;
  for (const [point, share] of [['temperature.0', 18 / 38], ['oxygen.0', 8 / 14], ['oceans.0', 2 / 9],
    ['temperature.1', 36 / 38], ['oxygen.1', 1], ['oceans.1', 1], ['temperature.2', 1]] as const) {
    assert.ok(Math.abs(top(point) - 114 * (1 - share)) < 0.001, point);
  }

  // Each icon stands over the generation that completed it. Two of one generation never overlap.
  const goals = ['temperature', 'oxygen', 'oceans'].map(key => native(id('review.goal.' + key)).style);
  assert.deepEqual(goals.map(goal => goal.left + 8), [252, 126, 126]);
  assert.ok(goals[1].top - goals[2].top >= 16);
  assert.ok(native(chart.parentElement!).style.marginTop >= -goals[2].top);

  // The lines differ without their color: one is whole, two have dashes of different lengths.
  const dashes = ['temperature', 'oxygen', 'oceans'].map(key => id('review.line.' + key + '.1'));
  assert.equal(dashes[0].childElementCount, 0);
  const [oxygen, oceans] = dashes.slice(1).map(line => native(line.firstElementChild!).style.width);
  assert.ok(oxygen > oceans);

  // At the goal the lines run on, and only a requirement completed there has a mark.
  assert.ok(id('review.line.oceans.2') && !id('review.point.oceans.2') && !id('review.point.oxygen.2'));
  assert.equal(main.querySelectorAll('[data-id^="review.goal."]').length, 3);
});

test('the icons of requirements completed in neighboring generations stay apart in a long game', async t => {
  const view = game();
  const n = view.game.generation = 16;
  for (const p of view.players) p.victoryPointsByGeneration = Array(n).fill(42);
  view.game.globalsPerGeneration = Array.from({length: n}, (_, i) => (
    {temperature: i === n - 1 ? 8 : 6, oxygen: i >= n - 2 ? 14 : 13, oceans: i >= n - 3 ? 9 : 8}));
  const {id, tap} = await draw(t, play(view));
  await tap('review.open');
  await tap('review.tab.pace');
  const chart = id('review.chart.temperature');
  for (const width of [159, 600]) {
    await act(() => measure(chart, width, 342));
    const goals = ['temperature', 'oxygen', 'oceans'].map(key => native(id('review.goal.' + key)).style);
    for (const [a, b] of [[0, 1], [0, 2], [1, 2]]) {
      assert.ok(Math.abs(goals[a].left - goals[b].left) >= 16 || Math.abs(goals[a].top - goals[b].top) >= 16, width + ': ' + a + b);
    }
    assert.ok(native(chart.parentElement!).style.marginTop >= -Math.min(...goals.map(goal => goal.top)));
    assert.equal(new Set(goals.map(goal => goal.top)).size, width === 159 ? 2 : 1);
  }
});

test('a gap in the global history hides when a requirement was completed', async t => {
  const view = game();
  Reflect.deleteProperty(view.game.globalsPerGeneration![0], 'oceans');
  const {id, tap, get} = await draw(t, play(view));
  await tap('review.open');
  await tap('review.tab.pace');
  await act(() => measure(id('review.chart.temperature'), 252, 114));
  assert.ok(!id('review.line.oceans.1') && id('review.line.oceans.2'));
  assert.ok(id('review.point.oceans.1') && !id('review.goal.oceans') && id('review.goal.oxygen'));
  await tap('review.generation');
  await tap(get('[aria-label="Go to generation 1"]'));
  assert.ok(get('[aria-label="Oceans, Unavailable"]') && get('[aria-label="Oxygen, 8%"]'));
});

test('a staged preview at the end of terraforming cannot open the finished game review', async t => {
  const finished = game();
  const view = structuredClone(finished);
  view.game.phase = 'action';
  view.requestId = 'predators';
  view.thisPlayer.tableau = [{name: 'Predators'}];
  view.waitingFor = {type: 'card', title: 'Choose', buttonLabel: 'Select', min: 1, max: 1,
    selectBlueCardAction: true, cards: [{name: 'Predators', stage: true}]};
  const preview = t.mock.fn(async () => ({...finished, player: finished.thisPlayer, boundary: 'handoff' as const}));
  const {id, tap, render} = await draw(t, play(view, {onPreview: preview}));
  await tap('select.Predators');
  await act(async () => Reflect.get(native(id('turn.submit')), 'onPress')({nativeEvent: {timestamp: Date.now() + 500}}));
  assert.equal(preview.mock.callCount(), 1);
  assert.ok(!id('review.open') && !id('scores.final'));
  await render(play(finished));
  assert.ok(id('review.open') && id('scores.final'));
});

test('three short score headings fit at 375 and scrolling columns accommodate longer names', async t => {
  screen.width = 375;
  const {id, tap, render} = await draw(t, play(game()));
  await tap('review.open');
  assert.equal(Reflect.get(native(id('review.columns')), 'scrollEnabled'), false);
  assert.equal(native(id('review.labels').firstElementChild!).style.justifyContent, 'center');
  await render(play(game(5)));
  assert.equal(Reflect.get(native(id('review.columns')), 'scrollEnabled'), true);
  const width = native(id('review.green')).style.width;
  assert.ok(width >= 90 && 2 * width + native(id('review.labels')).style.width <= 375 - 32);
});

test('Scores and Pace block game swipes only while the review is open', async t => {
  Object.assign(AccessibilityInfo, {isScreenReaderEnabled: async () => false, addEventListener: () => ({remove() {}})});
  t.after(() => {
    Reflect.deleteProperty(AccessibilityInfo, 'isScreenReaderEnabled');
    Reflect.deleteProperty(AccessibilityInfo, 'addEventListener');
  });
  const {main, tap, id} = await draw(t, play(game(5)));
  const claimsSwipe = () => {
    const root = native(main.firstElementChild!);
    const event = (pageX: number) => {
      const touch = {identifier: 1, pageX, pageY: 250, timestamp: 1000 + pageX};
      return {nativeEvent: {...touch, touches: [touch]}};
    };
    const down = event(150);
    Reflect.get(root, 'onTouchStartCapture')(down);
    Reflect.get(root, 'onTouchStart')(down);
    const claim = Reflect.get(root, 'onMoveShouldSetResponderCapture')(event(240));
    Reflect.get(root, 'onTouchCancel')();
    return claim;
  };
  assert.ok(claimsSwipe());
  await tap('review.open');
  assert.equal(claimsSwipe(), false);
  await tap('review.tab.pace');
  assert.equal(claimsSwipe(), false);
  assert.ok(id('review.pace'));
  await tap('review.close');
  assert.ok(Reflect.get(native(id('tab.0')), 'accessibilityState').selected);
  assert.ok(claimsSwipe());
});

for (const width of [375, 440]) {
  test('large text keeps the review title and generation control compact at ' + width, async t => {
    Object.assign(screen, {width, fontScale: 2.4});
    const view = game(5);
    const {tap, get, id, text, render} = await draw(t, play(view));
    assert.match(text(), /46\u00a0VP/);
    await tap('review.open');
    const title = get('aside [data-role="header"] span');
    assert.equal(Reflect.get(native(title), 'numberOfLines'), 1);
    assert.equal(Reflect.get(native(title), 'adjustsFontSizeToFit'), true);
    await tap('review.tab.pace');
    const picker = id('review.generation');
    assert.equal(picker.getAttribute('aria-label'), 'Generation 3');
    assert.equal(text(picker), 'Gen 3');
    await tap('review.previous');
    assert.equal(picker.getAttribute('aria-label'), 'Generation 2');
    assert.equal(text(picker), 'Gen 2');
    await render(null);
    view.game.generation = 12;
    view.players[0].victoryPointsByGeneration = Array(12).fill(42);
    await render(play(view));
    await tap('review.open');
    await tap('review.tab.pace');
    assert.equal(id('review.generation').getAttribute('aria-label'), 'Generation 12');
    assert.equal(text(id('review.generation')), 'Gen 12');
  });
}

test('a touch starting on the review sheet stays off the game tabs', async t => {
  const {assertProtectedRow} = await import('./protectedRow.ts');
  const {tap, get} = await draw(t, play(game(5)));
  await tap('review.open');
  assertProtectedRow(get('aside').firstElementChild!);
  await tap('review.tab.pace');
  assertProtectedRow(get('aside').firstElementChild!);
});

test('large review text keeps the fitted heading and stacked scores vertically centered', async t => {
  Object.assign(screen, {width: 375, fontScale: 2.4});
  const {tap, get} = await draw(t, play(game(5)));
  await tap('review.open');
  const title = native(get('aside [data-role="header"] span'));
  const row = native(get('[aria-label="Sol, Cards, -1 VP"]'));
  assert.equal(row.style.alignContent, 'center');
  assert.equal(row.style.alignItems, 'center');
  assert.ok(row.style.paddingVertical > 0 && row.style.minHeight === 44);
  assert.equal(title.style.lineHeight, undefined);
});

test('the black Pace triangle uses one glyph size for both layers in the legend and chart', async t => {
  const view = game(5);
  view.players[2].color = 'black';
  view.players[4].color = 'yellow';
  const {main, id, tap} = await draw(t, play(view));
  await tap('review.open');
  await tap('review.tab.pace');
  await act(() => measure(id('review.chart.yellow'), 255, 114));
  const outlines = [...main.querySelectorAll('[data-id="review.outline.black"]')];
  assert.equal(outlines.length, 4);
  for (const outline of outlines) {
    const point = outline.parentElement!;
    const diameter = point.closest('[data-id="review.point.black.2"]') ? 13 : 10;
    const border = React.Children.toArray(Reflect.get(native(outline), 'children'));
    const fill = React.Children.toArray(Reflect.get(native(point), 'children'))[1];
    assert.equal(border.length, 4);
    assert.equal(native(point).style.width, 15);
    assert.equal(native(point).style.height, 15);
    assert.equal(native(point).style.alignItems, 'center');
    assert.equal(native(point).style.justifyContent, 'center');
    const shifts = [];
    for (const icon of [...border, fill]) {
      assert.ok(React.isValidElement<{name: string; size: number; style?: {transform?: object[]}}>(icon));
      assert.equal(icon.props.name, 'triangle');
      assert.equal(icon.props.size, diameter);
      if (icon === fill) assert.equal(icon.props.style, undefined);
      else shifts.push(icon.props.style?.transform);
    }
    assert.deepEqual(shifts, [[-1, 0], [1, 0], [0, -1], [0, 1]].map(([translateX, translateY]) =>
      [{translateX}, {translateY}]));
  }
});

for (const [width, fontScale] of [[375, 1], [375, 2.4], [440, 1], [440, 2.4]]) {
  test('Pace reads each player without decorative outlines at ' + width + ' scale ' + fontScale, async t => {
    Object.assign(screen, {width, fontScale});
    const {id, tap} = await draw(t, play(game(5)));
    await tap('review.open');
    await tap('review.tab.pace');
    for (const axis of ['black', 'temperature']) await act(() => measure(id('review.chart.' + axis), 252, 114));
    for (const generation of [3, 2]) {
      if (generation === 2) await tap('review.previous');
      const labels = [...id('review.pace').querySelectorAll('[aria-label$=" VP"]')];
      assert.deepEqual(labels.map(el => el.getAttribute('aria-label')), ['Orion', 'Lunar Expedition', 'Fern', 'Nova', 'Sol']
        .map((name, i) => name + ', ' + (generation === 3 ? 46 - i : 26 + i) + ' VP'));
      for (const label of labels) assert.equal(label.closest('[aria-hidden="true"]'), null);
      const outlines = id('review.pace').querySelectorAll('[data-id^="review.outline."]');
      assert.equal(outlines.length, 5 + 5 * 3 + 3 + 3 + 2 + 2);
      for (const outline of outlines) assert.equal(outline.getAttribute('aria-hidden'), 'true');
    }
  });
}
