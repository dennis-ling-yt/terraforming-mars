import assert from 'node:assert/strict';
import {test} from 'node:test';
import React, {act, createElement as h} from 'react';
import {draw, measure, native, screen} from './draw.ts';
import {c, layout} from '../src/design.ts';
import type {Game, PlayerView, Space} from '../src/game.ts';

const {AccessibilityInfo, Platform} = await import('react-native');
const listeners = new Map<string, (value: boolean) => void>();
let installed = true;
let reduced = false;
const load = globalThis.require;
let blurLoads = 0;
Object.assign(globalThis, {require: (name: string) => {
  if (name === 'expo') return {requireOptionalNativeModule: (key: string) => installed && key === 'ExpoBlur'};
  if (name === 'expo-blur') {
    blurLoads++;
    assert.ok(installed, 'loading BlurView requires the native module');
    return {BlurView: ({intensity}: {intensity: number}) => h('i', {'data-blur': intensity})};
  }
  return load(name);
}});
test.after(() => assert.equal(blurLoads, 0));
Object.assign(Platform, {Version: '26.0'});
Object.assign(AccessibilityInfo, {
  isReduceTransparencyEnabled: async () => reduced,
  isDarkerSystemColorsEnabled: async () => false,
  addEventListener(key: string, listener: (value: boolean) => void) {
    listeners.set(key, listener);
    return {remove: () => listeners.delete(key)};
  },
});
const {default: PlaySession} = await import('../src/PlaySession.tsx');
const {GlobalTracks} = await import('../src/GlobalTracks.tsx');
const {default: PlayMap} = await import('../src/PlayMap.tsx');
const full = {temperature: 8, oxygenLevel: 14, oceans: 9};
const count = (n: number) => Array.from({length: n}, (_, i) => i);
function game(): PlayerView {
  const players = ['blue', 'red'].map((color, i) => ({
    color, name: i ? 'Luna' : 'Sol', terraformRating: 20, tags: {}, tableau: [], isActive: !!i,
  }));
  const spaces: Space[] = count(61).map(i => ({id: String(i), spaceType: 'land', bonus: []}));
  spaces[0].bonus = [2, 2];
  spaces[1] = {id: '1', spaceType: 'ocean', bonus: [1]};
  spaces[2] = {id: '2', spaceType: 'ocean', bonus: [], tileType: 1};
  spaces[3] = {id: '3', a9: 'A4', spaceType: 'land', bonus: [3], color: 'red', tileType: 2,
    placement: {event: 'placed', source: 'City'}};
  spaces.push({id: 'c01', spaceType: 'colony', bonus: []},
    {id: 'c02', spaceType: 'colony', bonus: [], tileType: 2, color: 'red'});
  return {players, thisPlayer: players[0], color: 'blue', cardsInHand: [], draftedCards: [],
    dealtProjectCards: [], preludeCardsInHand: [], game: {
      generation: 6, phase: 'action', gameOptions: {boardName: 'Tharsis'}, passedPlayers: [], spaces,
      ...full, oceans: 6, globalTracks: {
        temperature: {steps: count(20).map(i => 2 * i - 30), bonuses: [
          {value: -24, bonus: 'heatproduction'}, {value: -20, bonus: 'heatproduction'}, {value: 0, bonus: 'ocean'}]},
        oxygen: {steps: count(15), bonuses: [{value: 8, bonus: 'temperature'}]},
        oceans: {steps: count(10), bonuses: []},
      },
      milestones: ['Mayor', 'Gardener', 'Builder'].map((name, i) => ({name, color: i < 2 ? 'red' : undefined, scores: []})),
      awards: [{name: 'Miner', scores: players.map(p => ({color: p.color, score: 5}))}],
    }} as unknown as PlayerView;
}
function play(view: PlayerView) {
  return h(PlaySession, {view, service: 'local', table: 'one', account: 'sol', title: 'Test', busy: false,
    onBack() {}, onRematch() {}, async onRefresh() {}, onPreview: () => assert.fail(), onPreviewFailure: () => assert.fail(),
    onSubmit: () => assert.fail(), save: () => assert.fail()});
}

test('the three live scales show thresholds, rewards, endpoints and unavailable bonuses before completion', async t => {
  const tracks = (values: Partial<Game>) => h(GlobalTracks, {game: {...game().game, ...values}});
  const {id, text, render} = await draw(t, tracks({temperature: -30, oxygenLevel: 0, oceans: 0}));
  const label = (key: string) => id('track.' + key).getAttribute('aria-label')!;
  assert.match(label('temperature'), /19 steps left.*Heat production at -24, in 3 steps.*Ocean at 0, in 15 steps/);
  assert.match(label('oxygen'), /plus 2 degrees Celsius at 8.*in 8 steps/i);
  assert.ok(id('track.oxygen').querySelector('[data-art="temperature"]'));
  assert.equal(id('track.oceans').querySelectorAll('[data-art="oceans"]').length, 9);
  assert.match(text(id('track.temperature')), /−30.*\+8/);
  const bulb = id('track.temperature').lastElementChild!.firstElementChild!;
  assert.equal(native(bulb.firstElementChild!).style.right, 0);
  assert.equal(native(bulb.firstElementChild!).style.left, native(bulb).style.flexBasis / 2);
  for (const partial of [{temperature: 6}, {oxygenLevel: 7}, {oceans: 8}]) {
    await render(tracks({...full, ...partial}));
    assert.doesNotMatch(text(), /terraformed/);
    assert.match(label('oxygen'), partial.oxygenLevel ? /unavailable/ : /reached/);
  }
  for (const globalTracks of [undefined, {...game().game.globalTracks!, oxygen: {steps: [], bonuses: []}}]) {
    await render(tracks({...full, globalTracks}));
    assert.equal(text(), 'Temperature8 / 8°COxygen14 / 14%Oceans9 / 9');
  }
  await render(tracks({...full, temperature: undefined}));
  assert.doesNotMatch(text(), /terraformed|undefined|NaN/);
  assert.match(text(), /Temperature\?/);
});

for (const width of [375, 440]) {
  test('completion covers only the scales and undo restores them in place at ' + width, async t => {
    Object.assign(screen, {width, height: width === 375 ? 667 : 956});
    const view = game();
    const {get, id, text, render, tap} = await draw(t, play(view));
    await tap('tab.1');
    const list = id('mars.scroll');
    const panel = id('tracks');
    const board = id('map.board');
    const content = Object.assign({}, ...(native(list) as ReturnType<typeof native> & {contentContainerStyle: object[]}).contentContainerStyle);
    assert.equal(content.padding, 16);
    assert.ok(content.paddingBottom > 80);
    assert.equal(panel.nextElementSibling, board);
    assert.match(text(list), /Oceans 6 \/ 9.*Milestones.*Awards.*Miner\*.*2 tied/);
    assert.equal(id('game.globals').querySelectorAll('[data-icon="checkmark-circle"]').length, 2);
    await act(() => measure(board, width - layout.gutter * 2, 400));
    assert.equal(board.querySelectorAll('button[data-id^="map."]').length, 63);
    list.scrollTop = 64;
    const done = structuredClone(view);
    Object.assign(done.game, full);
    done.game.milestones[2].color = 'blue';
    await render(play(done));
    const overlay = id('tracks.complete');
    assert.ok(overlay && panel.contains(overlay));
    assert.equal(text(overlay), 'Mars is terraformed!');
    assert.equal(overlay.getAttribute('aria-label'), text(overlay));
    assert.equal(native(overlay.querySelector('span')!).style.fontSize, 22 * (width / 440));
    assert.equal(native(panel).style.overflow, 'hidden');
    assert.equal(native(overlay).style.position, 'absolute');
    assert.equal(native(overlay).style.inset, 0);
    assert.equal(native(overlay).style.alignItems, 'center');
    assert.equal(native(overlay).style.justifyContent, 'center');
    assert.ok(!get('[data-blur]'));
    assert.equal(native(overlay).style.backgroundColor, c.panel);
    assert.equal(Reflect.get(native(overlay), 'pointerEvents'), 'none');
    assert.equal(id('game.globals').querySelectorAll('[data-icon="checkmark-circle"]').length, 3);
    assert.match(text(list), /Awards.*Milestones/);
    for (const key of ['temperature', 'oxygen', 'oceans']) {
      assert.match(id('track.' + key).getAttribute('aria-label')!, /complete/);
    }
    await render(play(view));
    assert.ok(!get('[data-blur]') && !id('tracks.complete'));
    assert.ok(board === id('map.board') && panel === id('tracks') && list === id('mars.scroll'));
    assert.equal(list.scrollTop, 64);
    assert.match(text(list), /Milestones.*Awards/);
    assert.deepEqual([...listeners.keys()], ['reduceTransparencyChanged']);
  });
}

test('older binaries and Reduce Transparency show an opaque result from the first render', async t => {
  t.after(() => {installed = true; reduced = false;});
  const complete = h(GlobalTracks, {game: {...game().game, ...full}});
  installed = false;
  const {get, id, render} = await draw(t, complete);
  assert.equal(native(id('tracks.complete')).style.backgroundColor, c.panel);
  assert.ok(!get('[data-blur]'));
  await render(null);
  installed = true;
  reduced = true;
  await render(complete);
  assert.equal(native(id('tracks.complete')).style.backgroundColor, c.panel);
  assert.ok(!get('[data-blur]'));
});

test('terrain leaves bonuses visible, distinguishes filled oceans and keeps placement evidence in the sheet', async t => {
  const view = game();
  const {get, id, tap, text} = await draw(t, h(PlayMap, {view}));
  await act(() => measure(id('map.board'), 343, 400));
  const color = (key: string) => native(id('map.' + key).firstElementChild!.firstElementChild!).style.tintColor;
  assert.equal(color('0'), c.land);
  assert.ok(parseInt(c.land.slice(-2), 16) >= 190);
  assert.equal(id('map.0').querySelectorAll('[data-art="plants"]').length, 2);
  assert.equal(color('1'), c.oceanReserve);
  assert.ok(id('map.1').querySelector('[data-art="steel"]'));
  assert.equal(color('2'), c.ocean);
  assert.ok(id('map.2').querySelector('[data-art="oceans"]'));
  assert.ok(!id('map.1').querySelector('[data-art="oceans"]'));
  assert.match(id('map.c01').getAttribute('aria-label')!, /Ganymede Colony.*Off Mars/);
  await tap('map.c02');
  assert.match(text(get('aside')), /Phobos Space Haven.*Source not recorded.*no adjacent spaces/);
  await tap(get('[aria-label="Close tile"]'));
  await tap('map.3');
  assert.match(text(get('aside')), /Tharsis · A4.*City.*Luna.*Printed space bonusCardPlaced byCity · Standard project.*1 VP/);
  await tap(Array.from(get('aside').querySelectorAll('button')).find(button => text(button).includes('Placed by'))!);
  assert.match(text(get('aside aside')), /Place a city tile and increase M€ production one step/);
  await tap(get('[aria-label="Done"]'));
  await tap(get('[aria-label="Back to Mars"]'));
  await tap('map.0');
  assert.doesNotMatch(text(get('aside')), /Placed by|Source not recorded/);
});

for (const [width, scale] of [[375, 2], [440, 3]]) {
  test('one continuous hex covers land, outlines, zoom and tile details at ' + scale + 'x', async t => {
    Object.assign(screen, {width, fontScale: scale === 2 ? 1 : 1.35});
    const view = game();
    const feedback = {resources: {}, placements: [{id: '3', event: 'placed'}], expiresAt: Date.now() + 3000};
    const {get, id, tap, render} = await draw(t, h(PlayMap, {view, feedback}));
    await act(() => measure(id('map.board'), width - 32, 400));
    const size = Math.floor((width - 32) / 9);
    const mask = '[data-art="./art/hex.png"]';
    function check(node: Element, w: number, color: string) {
      assert.ok(node?.matches(mask));
      assert.equal(node.parentElement!.childElementCount, 1);
      assert.equal(Reflect.get(native(node.parentElement!), 'pointerEvents'), 'none');
      assert.equal(Reflect.get(native(node), 'resizeMode'), 'stretch');
      const style = native(node).style;
      assert.equal(style.tintColor, color);
      assert.equal(style.width, w);
      assert.ok(Math.abs(style.height - w * 4 / Math.sqrt(12)) < 0.001);
      assert.ok(!Number.isInteger(style.height * scale));
    }
    const land = id('map.5');
    assert.equal(native(land).style.width, size);
    assert.equal(native(land).style.height, Math.ceil(size * 0.866));
    check(land.querySelector(mask)!, size - 3, c.land);
    const city = () => id('map.3').querySelectorAll(mask);
    assert.equal(city().length, 2);
    check(city()[0], size - 1, c.gold);
    check(city()[1], size - 6, c.city);
    await tap(get('[aria-label="Zoom"]'));
    check(city()[0], 55, c.gold);
    check(city()[1], 50, c.city);
    await tap('map.3');
    check(get('aside ' + mask), 67, c.city);
    await tap(get('[aria-label="Close tile"]'));
    await render(h(PlayMap, {view, highlight: '3'}));
    check(city()[0], size - 1, c.minimum);
    check(city()[1], size - 8, c.city);
  });
}
