import assert from 'node:assert/strict';
import {test} from 'node:test';
import {act, createElement as h} from 'react';
import {draw, measure, native, screen} from './draw.ts';
import type {GestureResponderEvent} from 'react-native';
import type {PlayerView} from '../src/game.ts';
import {pressGuard} from '../src/turnDraft.ts';
import {size} from '../src/design.ts';

const {GameHeader} = await import('../src/GameHeader.tsx');
const player = {name: 'Sol', color: 'blue', terraformRating: 20};
const view = {color: 'blue', thisPlayer: player, players: [player], game: {
  generation: 3, phase: 'action', gameOptions: {showVP: 'none'}, passedPlayers: [], temperature: -30, oxygenLevel: 0, oceans: 2,
}} as unknown as PlayerView;

for (const [width, root, nested] of [[375, 291, 225], [440, 356, 290]]) {
  test('Back and Games reserve space before layout in both directions at ' + width, async t => {
    screen.width = width;
    const header = (payment: boolean, delayed = false) => h(GameHeader, {
      title: 'Test', player: view.thisPlayer, view, busy: false, onBack() {},
      stepBack: payment ? {label: 'Back to standard projects', back() {}} : undefined,
      retry: delayed ? () => {} : undefined,
    });
    const {id, text, get, render} = await draw(t, header(false));
    const container = () => id('game.stats').parentElement!;
    const setWidth = (value: number) => act(() => measure(container(), value, 44));
    const report = () => native(container()).onLayout;
    const late = (callback: ReturnType<typeof report>, value: number) =>
      act(() => callback({nativeEvent: {layout: {width: value, height: 44}}}));
    const viewport = () => native(id('game.globals').parentElement!).style.minWidth + 22;

    await setWidth(root);
    const prior = report();
    await render(header(true));
    assert.equal(native(get('[aria-label="Back to standard projects"]')).style.width, 44);
    assert.equal(native(get('[aria-label="Back to games"]')).style.minWidth, 58);
    assert.equal(text(id('game.phase')), width === 375 ? 'G3' : 'Gen 3');
    await render(header(true, true));
    assert.equal(viewport(), nested);
    await setWidth(nested - 15);
    await late(prior, root);
    assert.equal(viewport(), nested - 15);
    const payment = report();
    await render(header(false, true));
    assert.equal(viewport(), root);
    await setWidth(root - 20);
    await late(payment, nested);
    await late(prior, root);
    assert.equal(viewport(), root - 20);
    await render(header(false));
    assert.equal(text(id('game.phase')), 'Gen 3');
  });
}

for (const width of [375, 440]) {
  test('panning an oversized seat cannot change the player or game tab at ' + width, async t => {
    const {GameSwipes, Swipes} = await import('../src/gameSwipes.ts');
    const swipes = new Swipes();
    const select = t.mock.fn();
    swipes.windowWidth = width;
    swipes.page = {index: 2, count: 4, select};
    swipes.reader = false;
    Object.assign(screen, {width, fontScale: 3.571});
    const rival = {...player, color: 'red', name: 'Luna', terraformRating: 104, victoryPointsBreakdown: {total: 107}};
    const table = {...view, players: [player, rival], game: {...view.game, gameOptions: {showVP: 'all'}}} as unknown as PlayerView;
    const {id} = await draw(t, h(GameSwipes, {value: swipes}, h(GameHeader, {
      title: 'Test', player: table.thisPlayer, view: table, busy: false, select, onBack: () => assert.fail(),
    })));
    const row = id('cards.seats');
    const seat = id('seat.red');
    assert.ok(native(seat).style.width > width - 32 - native(id('game.scoreKey')).style.width - 16);
    assert.equal(Reflect.get(native(row), 'snapToInterval'), undefined);
    const touch = {pageX: 140, pageY: 90, identifier: 1, timestamp: 1000};
    const start = {nativeEvent: {...touch, touches: [touch]}};
    const fire = (name: string, event: object) => Reflect.get(swipes.handlers, name)(event);
    fire('onTouchStartCapture', start);
    Reflect.get(native(row.parentElement!), 'onTouchStart')(start);
    fire('onTouchStart', start);
    const moved = {...touch, pageX: 250, timestamp: 1100};
    const move = {nativeEvent: {...moved, touches: [moved]}};
    assert.equal(fire('onMoveShouldSetResponderCapture', move), false);
    fire('onTouchMoveCapture', move);
    const up = {nativeEvent: {...moved, touches: []}};
    fire('onTouchEndCapture', up);
    Reflect.get(native(seat), 'onPress')(up);
    assert.equal(select.mock.callCount(), 0);
    await act(() => seat.click());
    assert.equal(select.mock.callCount(), 1);
  });
}

test('a late generation measurement cannot shift compact stats after entering payment', async t => {
  screen.width = 375;
  const header = (nested: boolean) => h(GameHeader, {
    title: 'Test', player: view.thisPlayer, view, busy: false, onBack() {},
    stepBack: nested ? {label: 'Back to standard projects', back() {}} : undefined,
  });
  const {id, render} = await draw(t, header(false));
  const prior = native(id('game.phase')).onLayout;
  for (const [index, stat] of ['phase', 'temperature', 'oxygen', 'oceans'].entries()) {
    Object.assign(id('game.' + stat), {getBoundingClientRect: () => ({width: [17, 62, 65, 36][index]})});
  }
  await render(header(true));
  const gap = () => native(id('game.globals')).style.gap;
  assert.equal(gap(), 24.5);
  await act(() => prior({nativeEvent: {layout: {width: 42, height: 20}}}));
  assert.equal(gap(), 24.5);
  await act(() => measure(id('game.phase'), 26, 20));
  assert.equal(gap(), 22.5);
});

test('payment progress follows the measured 276 pt cutoff beside Games', async t => {
  screen.width = 440;
  const {id} = await draw(t, h(GameHeader, {
    title: 'Test', player: view.thisPlayer, view, busy: false, onBack() {},
    stepBack: {label: 'Back to standard projects', back() {}},
  }));
  const progressSize = () => native(id('game.phase').firstElementChild!).style.fontSize;
  assert.equal(progressSize(), size.body);
  const resize = (width: number) => act(() => measure(id('game.stats').parentElement!, width, 44));
  await resize(264);
  await act(() => {
    ['phase', 'temperature', 'oxygen', 'oceans'].forEach((key, i) => measure(id('game.' + key), [45, 72, 83, 52][i], 20));
  });
  assert.ok(!id('game.overflow'));
  await resize(225);
  assert.ok(id('game.overflow'));
  await resize(275);
  assert.equal(progressSize(), size.small);
  await resize(276);
  assert.equal(progressSize(), size.body);
});

for (const width of [375, 440]) {
  test('stat spacing adapts to the measured row on payment and return at ' + width, async t => {
    screen.width = width;
    const header = (nested: boolean) => h(GameHeader, {
      title: 'Test', player: view.thisPlayer, view, busy: false, onBack() {},
      stepBack: nested ? {label: 'Back to standard projects', back() {}} : undefined,
    });
    const {id, render} = await draw(t, header(false));
    const gap = () => native(id('game.globals')).style.gap;
    await act(() => {
      ['phase', 'temperature', 'oxygen', 'oceans'].forEach((key, i) => measure(id('game.' + key), [40, 60, 60, 40][i], 20));
    });
    assert.equal(gap(), width === 375 ? 31.5 : 48);
    const root = native(id('game.stats').parentElement!).onLayout;
    await render(header(true));
    await act(() => root({nativeEvent: {layout: {width: width - 84, height: 44}}}));
    assert.equal(gap(), width === 375 ? 20.5 : 32.5);
    await render(header(false));
    assert.equal(gap(), width === 375 ? 31.5 : 48);
  });
}

for (const [width, ...natural] of [
  [375, 39.15, 40.2, 51.25, 78.3, 38.35],
  [402, 39.85, 40.8, 51.75, 78.7, 38.65],
  [440, 39.7, 40.27, 51.83, 78.4, 38.97],
]) {
  test('stat spacing settles when pixel rounding changes the measured widths at ' + width, async t => {
    Object.assign(screen, {width, fontScale: 1});
    const scored = {...player, victoryPointsBreakdown: {total: 31}};
    const own = {...view, thisPlayer: scored, players: [scored], game: {...view.game, gameOptions: {showVP: 'yours'}}} as unknown as PlayerView;
    const header = (oxygenLevel: number) => h(GameHeader, {
      view: {...own, game: {...own.game, oxygenLevel}}, title: 'Test', player: own.thisPlayer, busy: false, onBack() {},
    });
    const {id, render} = await draw(t, header(9));
    const spacing = () => Object.assign({}, ...Reflect.get(native(id('game.stats')), 'contentContainerStyle'));
    const round = (x: number) => Math.round(x * 3) / 3;
    async function settle(widths: number[]) {
      const gaps: number[] = [];
      for (let pass = 0; pass < 12; pass++) {
        const {gap, paddingLeft} = spacing();
        gaps.push(gap);
        let left = 56 + paddingLeft;
        const rounded = widths.map((size, i) => {
          if (i === 2) left += native(id('game.globals')).style.marginLeft;
          const start = left;
          left += size + gap;
          return round(start + size) - round(start);
        });
        await act(() => ['phase', 'ownScore', 'temperature', 'oxygen', 'oceans'].forEach((name, i) =>
          measure(id('game.' + name), rounded[i], 20)));
      }
      assert.equal(new Set(gaps.slice(4)).size, 1, 'gaps: ' + gaps.join(', '));
      return gaps.at(-1)!;
    }
    const before = await settle(natural);

    // A real change still updates the spacing.
    await render(header(14));
    assert.ok(await settle(natural.map((size, i) => i === 3 ? size + 8 : size)) < before);
  });
}

test('Games leaves room for its label at large text without shrinking the target', async t => {
  screen.width = 375;
  screen.fontScale = 1.35;
  const {get, text} = await draw(t, h(GameHeader, {
    title: 'Test', player: view.thisPlayer, view, busy: false, onBack() {},
    stepBack: {label: 'Back to standard projects', back() {}},
  }));
  const games = get('[aria-label="Back to games"]');
  assert.equal(text(games), 'Games');
  const {width, minWidth, height, paddingHorizontal} = native(games).style;
  assert.deepEqual([width, minWidth, height, paddingHorizontal], [undefined, 58, 44, 4]);
});

test('the second tap on Games is not one on the button that appears under it', async t => {
  t.after(() => pressGuard.record(-Infinity));
  const {get} = await draw(t, h(GameHeader, {
    title: 'Test', player: view.thisPlayer, view, busy: true, onBack() {},
    stepBack: {label: 'Back to standard projects', back() {}},
  }));
  const event = {nativeEvent: {timestamp: performance.now(), pageX: 350, pageY: 26}} as unknown as GestureResponderEvent;
  assert.ok(!pressGuard.captureRepeat(event));
  await act(() => Reflect.get(native(get('[aria-label="Back to games"]')), 'onPress')(event));
  assert.ok(pressGuard.captureRepeat(event));
});

test('the prior Games size cannot widen the stats row after enlarging text at the same width', async t => {
  screen.width = 440;
  const nested = () => h(GameHeader, {
    title: 'Test', player: view.thisPlayer, view, busy: false, onBack() {},
    stepBack: {label: 'Back to projects', back() {}},
  });
  const {id, render} = await draw(t, nested());
  const container = () => id('game.stats').parentElement!;
  const old = native(container()).onLayout;
  screen.fontScale = 1.6;
  await render(nested());
  await act(() => {
    measure(container(), 263, 44);
    ['phase', 'temperature', 'oxygen', 'oceans'].forEach((key, i) => measure(id('game.' + key), [55, 90, 100, 62][i], 20));
  });
  assert.ok(id('game.overflow'));
  await act(() => old({nativeEvent: {layout: {width: 290, height: 44}}}));
  assert.ok(id('game.overflow'));
});

for (const width of [375, 440]) {
  test('generation and the three tracks share the gaps to Home or Back and the far edge at ' + width, async t => {
    Object.assign(screen, {width, fontScale: 1});
    const header = (generation: number, nested: boolean) => h(GameHeader, {
      view: {...view, game: {...view.game, generation}}, title: 'Test', player: view.thisPlayer, busy: false, onBack() {},
      stepBack: nested ? {label: 'Back to projects', back() {}} : undefined,
    });
    const {id, render} = await draw(t, header(1, false));
    for (const nested of [false, true]) {
      for (const generation of [1, 12]) {
        await render(header(generation, nested));
        const sizes = [generation === 1 ? 25 : 33, 50, 52, 32];
        await act(() => ['phase', 'temperature', 'oxygen', 'oceans'].forEach((name, i) =>
          measure(id('game.' + name), sizes[i], 20)));
        const {gap, paddingLeft = 0} = Object.assign({}, ...Reflect.get(native(id('game.stats')), 'contentContainerStyle'));
        const toolbar = native(id('game.stats').parentElement!.parentElement!).style;
        const ink = (nested ? 5 : 11) * width / 440;
        assert.ok(Math.abs(toolbar.paddingLeft + 22 - ink - 16) <= 2);
        const first = 8 + 22 - ink + paddingLeft;
        const inset = nested ? (58 - 39 * width / 440) / 2 : 0;
        const viewport = width - toolbar.paddingLeft - toolbar.paddingRight - 52 - (nested ? 66 : 0);
        const trackOffset = native(id('game.globals')).style.marginLeft;
        const last = viewport - sizes.reduce((a, b) => a + b) - 3 * gap - paddingLeft - trackOffset;
        assert.equal(gap, native(id('game.globals')).style.gap);
        assert.ok(Math.abs(first - gap) < 3);
        assert.ok(Math.abs(trackOffset + 5 * width / 440) < 2);
        assert.ok(Math.abs(last + (nested ? 8 + inset - gap : 0)) <= 2);
        assert.ok(Math.abs(toolbar.paddingRight + inset - 16) <= 1);
        assert.ok(!id('game.overflow'));
      }
    }
  });
}

for (const width of [375, 440]) {
  test('enlarged progress labels keep recognizable track icons at ' + width, async t => {
    Object.assign(screen, {width, fontScale: 1.6});
    const {id} = await draw(t, h(GameHeader, {title: 'Test', player: view.thisPlayer, view, busy: false, onBack() {}}));
    for (const key of ['temperature', 'oxygen', 'oceans']) {
      const art = native(id('game.' + key).querySelector('[data-art]')!).style;
      assert.ok(art.width >= 16 && art.height === art.width);
    }
  });
}

test('large text spreads leading space before the first shared track across the opening page', async t => {
  Object.assign(screen, {width: 440, fontScale: 1.6});
  const mine = {...view.thisPlayer, victoryPointsBreakdown: {total: 20}};
  const state = {...view, players: [mine], thisPlayer: mine, game: {...view.game, gameOptions: {showVP: 'yours'}}} as PlayerView;
  const {id} = await draw(t, h(GameHeader, {view: state, player: state.thisPlayer, title: 'Test', roster: true, busy: false, onBack() {}}));
  await act(() => measure(id('game.stats').parentElement!, 290, 44));
  await act(() => ['phase', 'ownScore', 'temperature', 'oxygen', 'oceans'].forEach((key, i) =>
    measure(id('game.' + key), [40, 64, 80, 90, 72][i], 44)));
  assert.ok(id('game.overflow'));
  assert.ok(native(id('game.phase')).style.marginLeft < 20);
  assert.ok(native(id('game.phase')).style.marginRight > 12);
  assert.ok(!id('game.scoreRule'));
});

test('enlarged projects keep oceans when all four fields fit at the minimum gap', async t => {
  Object.assign(screen, {width: 375, fontScale: 1.6});
  const {id, render, text} = await draw(t, h(GameHeader, {view, player: view.thisPlayer, title: 'Test', busy: false, onBack() {}}));
  for (const generation of [1, 12]) {
    const state = {...view, game: {...view.game, generation}};
    await render(h(GameHeader, {view: state, player: state.thisPlayer, title: 'Test', busy: false, onBack() {},
      stepBack: {label: 'Back to projects', back() {}}}));
    await act(() => {
      measure(id('game.stats').parentElement!, 241, 44);
      ['phase', 'temperature', 'oxygen', 'oceans'].forEach((key, i) =>
        measure(id('game.' + key), [generation === 1 ? 16 : 25, 72, 82, 49][i], 32));
    });
    assert.equal(text(id('game.phase')), 'G' + generation);
    assert.ok(!id('game.overflow'));
    assert.ok(native(id('game.globals')).style.gap >= 4);
    await act(() => measure(id('game.stats').parentElement!, 205, 44));
    assert.ok(id('game.overflow'));
    assert.equal(native(id('game.globals')).style.gap, 12);
  }
});

test('enlarged web payments use the space inside Back and Games for the track gaps', async t => {
  const {Platform} = await import('react-native');
  t.mock.property(Platform, 'OS', 'web');
  Object.assign(screen, {width: 375, height: 667, fontScale: 1.6});
  const {id} = await draw(t, h(GameHeader, {view, player: view.thisPlayer, title: 'Test', busy: false, onBack() {},
    stepBack: {label: 'Back to projects', back() {}}}));
  assert.equal(native(id('game.stats').parentElement!.parentElement!).style.gap, 0);
  await act(() => ['phase', 'temperature', 'oxygen', 'oceans'].forEach((key, i) =>
    measure(id('game.' + key), [20, 80, 88, 56][i], 32)));
  assert.ok(!id('game.overflow'));
});

test('enlarged web payments reserve the minimum gap between oceans and Games', async t => {
  const {Platform} = await import('react-native');
  t.mock.property(Platform, 'OS', 'web');
  Object.assign(screen, {width: 579, height: 900, fontScale: 2.6});
  const {id} = await draw(t, h(GameHeader, {view, player: view.thisPlayer, title: 'Test', busy: false, onBack() {},
    stepBack: {label: 'Back to projects', back() {}}}));
  const fields = ['phase', 'temperature', 'oxygen', 'oceans'].map(key => id('game.' + key));
  const widths = [30, 133, 142, 75];
  await act(() => {
    measure(id('game.stats').parentElement!, 411, 44);
    fields.forEach((field, i) => measure(field, widths[i], 32));
  });
  assert.ok(id('game.overflow'));
  const globals = native(id('game.globals')).style;
  assert.equal(globals.marginLeft, 0);
  const stats = native(id('game.stats'));
  const {gap} = Object.assign({}, ...Reflect.get(stats, 'contentContainerStyle'));
  const fieldWidth = fields.reduce((total, field, i) => {
    const {marginLeft, marginRight} = native(field).style;
    return total + marginLeft + widths[i] + marginRight;
  }, 0);
  const content = fieldWidth + gap + 2 * globals.gap + globals.marginLeft;
  assert.equal(Reflect.get(stats, 'snapToOffsets').at(-1), content - 389);
  await act(() => measure(id('game.stats').parentElement!, 420, 44));
  assert.ok(!id('game.overflow'));
  assert.ok(native(id('game.globals')).style.marginLeft < 0);
});

test('the bar takes its smaller size before a number leaves it', async t => {
  Object.assign(screen, {width: 440, fontScale: 1.35});
  const {id, text} = await draw(t, h(GameHeader, {title: 'Test', player: view.thisPlayer, view, busy: false, onBack() {}}));
  const fit = (widths: Record<string, number>) => act(() => {
    for (const [key, width] of Object.entries(widths)) measure(id('game.' + key), width, 24);
  });
  assert.equal(text(id('game.phase')), 'Gen 3');
  await fit({phase: 70, temperature: 95, oxygen: 120, oceans: 95});
  assert.equal(text(id('game.phase')), 'G3');
  await fit({phase: 30, temperature: 85, oxygen: 105, oceans: 85});
  assert.equal(text(id('game.phase')), 'G3');
});

test('large private scores use the space inside Home and keep the scroll hint clear of Games', async t => {
  const {Platform} = await import('react-native');
  t.mock.property(Platform, 'OS', 'web');
  Object.assign(screen, {width: 440, fontScale: 1.6});
  const mine = {...player, victoryPointsBreakdown: {total: 128}};
  const state = {...view, players: [mine], thisPlayer: mine, game: {...view.game, generation: 12, gameOptions: {showVP: 'yours'}}} as PlayerView;
  const props = {view: state, player: state.thisPlayer, title: 'Test', busy: false, onBack() {}};
  const {id, render} = await draw(t, h(GameHeader, {...props, draftRoster: true}));
  await act(() => ['phase', 'ownScore', 'temperature', 'oxygen', 'oceans'].forEach((key, i) =>
    measure(id('game.' + key), [30, 62, 83, 96, 74][i], 32)));
  assert.ok(!id('game.overflow'));
  assert.ok(native(id('game.globals')).style.gap >= 9);
  screen.width = 375;
  await render(h(GameHeader, {...props, draftRoster: true}));
  const inside = native(id('game.oxygen')).style.gap;
  const targetSize = native(id('game.oxygen').lastElementChild!).style.fontSize;
  assert.equal(targetSize, size.compact);
  const widths = [25.7, 53.1, 65 + 2 * inside, 74 + 2 * inside, 56 + 3 * inside];
  await act(() => ['phase', 'ownScore', 'temperature', 'oxygen', 'oceans'].forEach((key, i) =>
    measure(id('game.' + key), widths[i], 32)));
  assert.ok(!id('game.overflow'));
  assert.ok(native(id('game.globals')).style.gap >= 8);
  await render(h(GameHeader, {...props, stepBack: {label: 'Back to projects', back() {}}}));
  assert.ok(native(id('game.overflow')).style.marginRight >= 4);
});

for (const [fontScale, sizes] of [[1, [39, 42, 66, 73, 61]], [1.35, [22, 50, 64, 87, 65]]] as const) {
  test('every gap from Back to Games is the same during a move at text size ' + fontScale, async t => {
    Object.assign(screen, {width: 440, fontScale});
    const mine = {...view.thisPlayer, victoryPointsBreakdown: {total: 45}};
    const state = {...view, players: [mine], thisPlayer: mine, game: {...view.game, gameOptions: {showVP: 'yours'}}} as PlayerView;
    const {id} = await draw(t, h(GameHeader, {title: 'Test', player: state.thisPlayer, view: state, busy: false, onBack() {},
      stepBack: {label: 'Back to projects', back() {}}}));
    const viewport = 440 - 44 - 58 - 16 - (16 - Math.max(4, (58 - 39 * fontScale) / 2));
    await act(() => {
      measure(id('game.stats').parentElement!, viewport, 44);
      ['phase', 'ownScore', 'temperature', 'oxygen', 'oceans'].forEach((key, i) => measure(id('game.' + key), sizes[i], 20));
    });
    assert.ok(!id('game.overflow'));
    const {gap, paddingLeft} = Object.assign({}, ...Reflect.get(native(id('game.stats')), 'contentContainerStyle'));
    const {marginLeft, marginRight} = native(id('game.stats')).style;
    const inset = Math.max(4, (58 - 39 * fontScale) / 2);
    const first = 8 + 22 - 5 + marginLeft + paddingLeft;
    const strip = viewport - marginLeft - marginRight;
    const last = strip - paddingLeft - sizes.reduce((a, b) => a + b, 0) - 4 * gap - native(id('game.globals')).style.marginLeft + marginRight + 8 + inset;
    assert.ok(Math.abs(first - gap) <= 0.5, first + ' and ' + gap);
    assert.ok(Math.abs(last - gap) <= 3, last + ' and ' + gap);
  });
}
