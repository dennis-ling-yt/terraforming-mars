import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
import {test} from 'node:test';
import {act, createElement as h, Fragment} from 'react';
import {draw, native, screen} from './draw.ts';
import {c, layout} from '../src/design.ts';
import {filterCards, handDefaults, type Filters} from '../src/filterCards.ts';
import type {PlayerView} from '../src/game.ts';

const {AccessibilityInfo, Platform, StyleSheet} = await import('react-native');
const touch = {pressed: false};
Object.assign(globalThis, {touch});
const hooks = registerHooks({
  resolve(name, context, next) {
    if (name === 'expo-secure-store') return {shortCircuit: true, url: 'data:text/javascript,export const getItemAsync = async () => null'};
    if (name === 'expo') return {shortCircuit: true, url: 'data:text/javascript,export const uuid = {namespace:{}, v5: () => "local"}'};
    if (name !== 'react-native') return next(name, context);
    const base = JSON.stringify(next(name, context).url);
    const source = `
      export * from ${base};
      import {Pressable as Button} from ${base};
      export const Pressable = ({style, ...props}) => react.createElement(Button, {
        ...props, style: typeof style === 'function' ? style(touch) : style,
      });
    `;
    return {shortCircuit: true, url: 'data:text/javascript,' + encodeURIComponent(source)};
  },
  load(url, context, next) {
    // Each device starts with its own module availability check.
    return next(url.split('?device=')[0], context);
  },
});
test.after(() => hooks.deregister());

const readers = ['isReduceTransparencyEnabled', 'isDarkerSystemColorsEnabled'] as const;
const events = ['reduceTransparencyChanged', 'darkerSystemColorsChanged'];
const listeners = new Map<string, Set<(value: boolean) => void>>();
const change = (key: string, value: boolean) => act(() => listeners.get(key)?.forEach(fn => fn(value)));
let initial: PromiseWithResolvers<boolean>;
const allowGlass = () => act(async () => initial.resolve(false));
const device = {installed: true, api: true, liquid: true};
const load = globalThis.require;
Object.assign(globalThis, {require(name: string) {
  if (name === 'expo') return {requireOptionalNativeModule: (key: string) => device.installed && key === 'ExpoGlassEffect'};
  if (name === 'expo-glass-effect') {
    assert.ok(device.installed);
    return {
      isGlassEffectAPIAvailable: () => device.api, isLiquidGlassAvailable: () => device.liquid,
      GlassView: (p: {glassEffectStyle: string; tintColor: string; pointerEvents: string}) =>
        h('i', {'data-glass': p.glassEffectStyle, 'data-tint': p.tintColor, 'data-events': p.pointerEvents}),
    };
  }
  return load(name);
}});
Object.assign(Platform, {Version: '26.1'});
Object.assign(StyleSheet, {flatten: (style: object) => Object.assign({}, ...[style].flat(5))});
test.beforeEach(() => {
  initial = Promise.withResolvers<boolean>();
  Object.assign(AccessibilityInfo, {
    isReduceTransparencyEnabled: () => initial.promise,
    isDarkerSystemColorsEnabled: () => initial.promise,
    addEventListener(key: string, fn: (value: boolean) => void) {
      if (!listeners.has(key)) listeners.set(key, new Set());
      const set = listeners.get(key)!;
      set.add(fn);
      return {remove: () => set.delete(fn)};
    },
  });
  touch.pressed = false;
});
const {Glass} = await import('../src/Glass.tsx');
const {Button, Tool} = await import('../src/UI.tsx');
const {CardFilters} = await import('../src/CardFilters.tsx');
const {CardRow} = await import('../src/CardRow.tsx');
const {default: PlayForm} = await import('../src/PlayForm.tsx');
const {cardInfo} = await import('../src/cards.ts');
const state = (element: Element) => Reflect.get(native(element), 'accessibilityState');

for (const platform of ['web', 'android', 'older', 'installed', 'api', 'liquid'] as const) {
  const reason = {web: 'web', android: 'Android', older: 'old iOS', installed: 'missing native module',
    api: 'unavailable glass API', liquid: 'unavailable Liquid Glass'};
  test('opaque fallback for ' + reason[platform], async t => {
    t.after(() => {
      Object.assign(Platform, {OS: 'ios', Version: '26.1'});
      Object.assign(device, {installed: true, api: true, liquid: true});
    });
    if (platform === 'web' || platform === 'android') Object.assign(Platform, {OS: platform});
    else if (platform === 'older') Object.assign(Platform, {Version: '18.5'});
    else device[platform] = false;
    const {Glass}: typeof import('../src/Glass.tsx') = await import('../src/Glass.tsx?device=' + platform);
    const {get, id} = await draw(t, h(Glass, {testID: 'panel'}));
    await allowGlass();
    assert.equal(native(id('panel')).style.backgroundColor, c.panel);
    assert.ok(!get('[data-glass]'));
    assert.ok(!events.some(key => listeners.get(key)?.size));
  });
}

test('one pair of listeners gates every surface, ignores late reads and resets after unmount', async t => {
  const pending = readers.map(() => Promise.withResolvers<boolean>());
  readers.forEach((key, i) => Object.assign(AccessibilityInfo, {[key]: () => pending[i].promise}));
  const group = h(Fragment, {}, h(Glass, {clear: true}), h(Glass, {}), h(Tool, {label: 'Close', icon: 'close', onPress() {}}));
  const {get, main, render} = await draw(t, group);
  for (const event of events) assert.equal(listeners.get(event)?.size, 1);
  assert.ok(!get('[data-glass]'));
  await act(() => pending[0].resolve(false));
  assert.ok(!get('[data-glass]'));
  await change(events[1], true);
  await act(() => pending[1].resolve(false));
  assert.ok(!get('[data-glass]'));
  await change(events[1], false);
  for (const event of events) {
    assert.equal(main.querySelectorAll('[data-glass]').length, 2);
    assert.ok(!get('button [data-glass]'));
    await change(event, true);
    assert.ok(!get('[data-glass]'));
    await change(event, false);
  }
  await render(null);
  for (const event of events) assert.equal(listeners.get(event)?.size, 0);
  const stale = Promise.withResolvers<boolean>();
  Object.assign(AccessibilityInfo, {isReduceTransparencyEnabled: () => stale.promise});
  await render(group);
  assert.ok(!get('[data-glass]'));
  await render(null);
  Object.assign(AccessibilityInfo, {isReduceTransparencyEnabled: async () => true});
  await render(group);
  await act(() => stale.resolve(false));
  assert.ok(!get('[data-glass]'));
});

for (const key of [...readers, 'addEventListener', 'rejected', 'throws', 'unknown', 'listener failure']) {
  test('an unavailable preference keeps the static surface for ' + key, async t => {
    if (key === 'rejected') Object.assign(AccessibilityInfo, {isDarkerSystemColorsEnabled: async () => {throw Error();}});
    else if (key === 'throws') Object.assign(AccessibilityInfo, {isReduceTransparencyEnabled() {throw Error();}});
    else if (key === 'unknown') Object.assign(AccessibilityInfo, {isReduceTransparencyEnabled: async () => undefined});
    else if (key === 'listener failure') Object.assign(AccessibilityInfo, {addEventListener() {throw Error();}});
    else Reflect.deleteProperty(AccessibilityInfo, key);
    const {id, get} = await draw(t, h(Glass, {testID: 'panel'}));
    await allowGlass();
    assert.equal(native(id('panel')).style.backgroundColor, c.panel);
    assert.ok(!get('[data-glass]'));
  });
}

for (const [i, reader] of readers.entries()) {
  test('a restrictive initial answer blocks glass until ' + events[i], async t => {
    Object.assign(AccessibilityInfo, {[reader]: async () => true});
    const {get, render} = await draw(t, h(Glass, {}));
    await allowGlass();
    assert.ok(!get('[data-glass]'));
    await change(events[i], false);
    assert.ok(get('[data-glass]'));
    await render(h(Glass, {}, h(Tool, {label: 'Back', icon: 'chevron-back', onPress() {}})));
    assert.ok(!get('button [data-glass]'));
    await change(events[1 - i], true);
    assert.ok(!get('[data-glass]'));
  });
}

function checkMaterial(control: HTMLElement) {
  const glass = control.querySelector<HTMLElement>('[data-glass="regular"]');
  assert.ok(glass);
  assert.equal(glass.dataset.events, 'none');
  assert.ok(Number.parseInt(glass.dataset.tint!.slice(7), 16) < 255);
  assert.ok(!control.querySelector('button'));
  for (let node = glass.parentElement; node && node.tagName !== 'MAIN'; node = node.parentElement) {
    assert.equal(native(node).style.opacity ?? 1, 1);
  }
  assert.equal(native(control).style.backgroundColor, 'transparent');
  return glass.dataset.tint;
}

test('the premeasured Hand mounts native glass only when the controls become visible', async t => {
  const {default: PlaySession} = await import('../src/PlaySession.tsx');
  const player = {color: 'blue', name: 'Sol', isActive: true, megacredits: 38, tags: {}, tableau: []};
  const view = {
    color: player.color, thisPlayer: player, players: [player, {...player, name: 'Luna', color: 'red'}],
    cardsInHand: [{name: 'Mine'}], draftedCards: [], preludeCardsInHand: [], dealtProjectCards: [],
    game: {phase: 'action', generation: 2, gameOptions: {boardName: 'Tharsis'}, passedPlayers: [], spaces: []},
    waitingFor: {type: 'option', title: 'Pass', buttonLabel: 'Pass'}, requestId: 'first',
  } as unknown as PlayerView;
  const {id, tap} = await draw(t, h(PlaySession, {
    view, title: 'Game', service: 'local', account: 'Sol', table: 'one', busy: false, save() {},
    onBack() {}, onRematch() {}, async onRefresh() {}, onPreview: () => assert.fail(),
    onPreviewFailure: () => assert.fail(), onSubmit: () => assert.fail(),
  }));
  await allowGlass();
  const list = id('cards.scroll');
  for (let pass = 0; pass < 2; pass++) {
    const hidden = list.closest<HTMLElement>('[aria-hidden="true"]');
    assert.ok(hidden);
    assert.equal(native(hidden).style.opacity ?? 1, 1, 'the prepared scroll surface must not be composited with zero alpha');
    assert.ok(!list.querySelector('[data-glass]'));
    await tap('tab.2');
    assert.equal(id('cards.scroll'), list);
    checkMaterial(id('cards.side.hand'));
    assert.ok(!id('seat.blue').querySelector('[data-glass]'));
    assert.equal(id('game.underline').parentElement, id('seat.blue'));
    assert.equal(native(id('game.underline')).style.backgroundColor, c.warning);
    assert.ok(!id('game.stock').querySelector('[data-glass]'));
    checkMaterial(id('filters.ready'));
    await tap('tab.0');
  }
});

test('pressed and disabled toolbar icons retain bare, separate targets', async t => {
  const back = (disabled: boolean) => h(Tool, {icon: 'chevron-back', label: 'Back', onPress() {}, disabled});
  touch.pressed = true;
  const {get, render} = await draw(t, back(false));
  await allowGlass();
  const button = get('button');
  assert.ok(!get('[data-glass]'));
  assert.ok(native(button).style.opacity < 1);
  touch.pressed = false;
  await render(back(true));
  assert.ok(state(button).disabled);
  assert.equal(native(button).style.backgroundColor, undefined);
  assert.equal(native(button).style.width, layout.tap);
});

for (const [width, fontScale] of [[375, 1], [440, 1], [375, 1.8], [440, 1.8]]) {
  test('buttons keep one target and visible feedback at ' + width + ' scale ' + fontScale, async t => {
    Object.assign(screen, {width, fontScale});
    const actions: string[] = [];
    const buttons = (disabled = false) => h(Fragment, {},
      h(Button, {testID: 'action', label: 'Retry', disabled, onPress: () => actions.push('retry')}),
      h(Button, {testID: 'copy', label: 'Copy', accessibilityLabel: 'Copy invitation', soft: true, feedback: 'Copied', onPress() {}}),
      h(Tool, {label: 'Back', icon: 'chevron-back', disabled, onPress: () => actions.push('back')}));
    const {id, get, render, tap} = await draw(t, buttons());
    await allowGlass();
    const action = id('action');
    const back = get('[aria-label="Back"]');
    assert.equal(native(action).style.backgroundColor, c.cyan);
    assert.notEqual(native(id('copy')).style.backgroundColor, c.cyan);
    assert.ok(!get('[data-glass]'));
    assert.equal(id('copy').getAttribute('aria-label'), 'Copy invitation');
    assert.deepEqual(Reflect.get(native(id('copy')), 'accessibilityValue'), {text: 'Copied'});
    const controls = [action, back];
    const resting = controls.map(node => native(node).style);
    touch.pressed = true;
    await render(buttons());
    for (const [i, node] of controls.entries()) {
      assert.ok(!node.querySelector('[data-glass]'));
      assert.equal(node.dataset.role, 'button');
      assert.ok(native(node).style.minHeight >= layout.tap);
      assert.notDeepEqual(native(node).style, resting[i]);
      await tap(node);
    }
    touch.pressed = false;
    await render(buttons(true));
    for (const node of controls) {
      assert.ok(state(node).disabled);
      assert.ok(!node.querySelector('[data-glass]'));
      await tap(node);
    }
    assert.deepEqual(actions, ['retry', 'back']);
    assert.equal(native(action).style.backgroundColor, c.raised);
    await render(buttons());
    assert.equal(native(action).style.backgroundColor, c.cyan);
    assert.equal(action, id('action'));
    assert.ok(!action.querySelector('[data-glass]'));
  });
}

test('toolbar selections stay distinct and return focus to the same control', async t => {
  const card = {name: 'Fish'};
  const rows = [{card, info: cardInfo(card.name), ready: true}];
  const updates: Filters[] = [];
  const focus = t.mock.method(AccessibilityInfo, 'sendAccessibilityEvent');
  const toolbar = (mode: 'hand' | 'played', filters = handDefaults) => h(CardFilters, {mode, filters, eligible: true,
    result: filterCards(rows, filters, true), total: 1, choices: ['animal'], actions: false, change: next => updates.push(next)});
  const {id, tap, get, render} = await draw(t, toolbar('played'));
  await allowGlass();
  t.mock.timers.enable({apis: ['setTimeout']});
  const trigger = id('filters.tags');
  checkMaterial(trigger);
  await tap(trigger);
  assert.notEqual(Reflect.get(native(get('aside')), 'animationType'), 'fade');
  assert.ok(!id('filters.close').querySelector('[data-glass]'));
  assert.ok(state(trigger).expanded);
  const tag = id('filters.tag.animal');
  const unselected = checkMaterial(tag);
  await tap(tag);
  assert.equal(tag.dataset.role, 'checkbox');
  assert.ok(state(tag).checked);
  assert.notEqual(checkMaterial(tag), unselected);
  await tap('filters.apply');
  t.mock.timers.tick(600);
  assert.deepEqual(updates, [{...handDefaults, tags: ['animal']}]);
  assert.equal(focus.mock.calls.at(-1)?.arguments[0], trigger);
  await render(toolbar('hand'));
  const direct = id('filters.tag.animal');
  const off = checkMaterial(direct);
  await tap(direct);
  assert.deepEqual(updates[1], {...handDefaults, tags: ['animal']});
  await render(toolbar('hand', updates[1]));
  assert.ok(state(direct).selected);
  assert.notEqual(checkMaterial(direct), off);
  await tap('filters.sort');
  checkMaterial(id('filters.order.type'));
  assert.equal(id('filters.order.type').dataset.role, 'radio');
  assert.ok(state(id('filters.order.type')).checked);
  assert.equal(id('filters.order.type').getAttribute('aria-label'), 'By type');
});

test('turn choices and revision keep their actions separate from printed pieces', async t => {
  const view = {color: 'blue', players: []} as unknown as PlayerView;
  const updates: unknown[] = [];
  const {get, id, tap, render} = await draw(t, h(PlayForm, {view, draft: {value: 'steel'}, onChange: next => updates.push(next),
    prompt: {type: 'resource', title: 'Pick', buttonLabel: 'Select', include: ['steel', 'plants']}}));
  await allowGlass();
  const selected = get('[data-role="radio"]');
  assert.notEqual(checkMaterial(selected), checkMaterial(selected.nextElementSibling as HTMLElement));
  await tap(selected.nextElementSibling as HTMLElement);
  assert.equal(updates.length, 1);
  await render(h(CardRow, {card: {name: 'Mine'}, selected: true, onPress: () => updates.push('undo')}));
  assert.ok(!get('[data-glass]'));
  await act(async () => id('details.Mine').click());
  assert.notEqual(Reflect.get(native(get('aside')), 'animationType'), 'fade');
  assert.ok(!id('reader.face').querySelector('[data-glass]'));
  const undo = get('[aria-label="Undo selection"]');
  checkMaterial(undo);
  await tap(undo);
  assert.deepEqual(updates, [{value: 'plants'}, 'undo']);
});

test('map tabs and the comparison menu expose separate selected and checked states', async t => {
  const {MapMode} = await import('../src/PlayMap.tsx');
  const {Players} = await import('../src/Players.tsx');
  const view = {players: [], game: {gameOptions: {}}} as unknown as PlayerView;
  const changes: boolean[] = [];
  const {id, tap} = await draw(t, h(Fragment, {}, h(MapMode, {list: false, onChange: list => changes.push(list)}), h(Players, {view})));
  await allowGlass();
  assert.ok(state(id('map.show')).selected);
  assert.notEqual(checkMaterial(id('map.show')), checkMaterial(id('map.list')));
  await tap('map.list');
  assert.deepEqual(changes, [true]);
  await tap('players.compare');
  checkMaterial(id('compare.steel'));
  await tap('compare.steel');
  await tap('players.compare');
  assert.ok(state(id('compare.steel')).checked);
  assert.notEqual(checkMaterial(id('compare.steel')), checkMaterial(id('compare.plants')));
});

test('generation shortcuts and friend choices preserve selection and busy states', async t => {
  const {default: Activity} = await import('../src/Activity.tsx');
  const {FriendChoices} = await import('../src/Setup.tsx');
  const view = {players: [{color: 'blue', name: 'Sol'}], game: {generation: 3, gameOptions: {}}} as unknown as PlayerView;
  const home = {name: 'Sol', games: []} as unknown as import('../src/client.ts').Home;
  const {get, tap} = await draw(t, h(Fragment, {},
    h(Activity, {id: 'local', token: 'local', view, foreground: false, visible: true,
      clearance: 0, expired() {}, locate() {}, names: {}, spaces: []}),
    h(FriendChoices, {home, busy: true, selected: ['Moon'], toggle: () => assert.fail(), run: async () => {}})));
  await allowGlass();
  const friend = get('[data-role="checkbox"]');
  assert.ok(state(friend).checked && state(friend).disabled);
  checkMaterial(friend);
  await tap(friend);
  await tap(get('[aria-label="Generation 3"]'));
  const current = get('[aria-label="Go to generation 3"]');
  assert.ok(state(current).selected);
  assert.notEqual(checkMaterial(current), checkMaterial(get('[aria-label="Go to generation 2"]')));
});
