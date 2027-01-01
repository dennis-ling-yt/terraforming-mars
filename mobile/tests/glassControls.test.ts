import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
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
});
test.after(() => hooks.deregister());

const load = globalThis.require;
const effects = ['expo-glass-effect', 'expo-blur'];
const loaded: Array<string> = [];
let installed = true;
Object.assign(globalThis, {require(name: string) {
  if (effects.includes(name)) loaded.push(name);
  if (name === 'expo') return {requireOptionalNativeModule: () => installed};
  if (name === 'expo-glass-effect') return {
    isGlassEffectAPIAvailable: () => true, isLiquidGlassAvailable: () => true,
    GlassView: () => h('i', {'data-glass': true}),
  };
  return load(name);
}});
test.after(() => assert.deepEqual(loaded, []));
Object.assign(Platform, {Version: '26.1'});
Object.assign(StyleSheet, {flatten: (style: object) => Object.assign({}, ...[style].flat(5))});
test.beforeEach(() => {touch.pressed = false;});
const {Button, Control, Field, Tool} = await import('../src/UI.tsx');
const {CardFilters} = await import('../src/CardFilters.tsx');
const {CardRow} = await import('../src/CardRow.tsx');
const {default: PlayForm} = await import('../src/PlayForm.tsx');
const {cardInfo} = await import('../src/cards.ts');
const state = (element: Element) => Reflect.get(native(element), 'accessibilityState');

test('the native dependencies keep printed gradients without glass or blur', () => {
  const {dependencies} = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  const {packages} = JSON.parse(readFileSync(new URL('../package-lock.json', import.meta.url), 'utf8'));
  for (const name of [...effects, 'expo-linear-gradient']) {
    const expected = name === 'expo-linear-gradient';
    assert.equal(Object.hasOwn(dependencies, name), expected, name);
    assert.equal(Object.hasOwn(packages[''].dependencies, name), expected, name);
    assert.equal(Object.hasOwn(packages, 'node_modules/' + name), expected, name);
  }
});

test('Web inputs stay at least 16 px after phone scaling without shrinking larger text', async t => {
  const {PhoneScale, TextInput} = await import('../src/Phone.tsx');
  const prior = Platform.OS;
  t.after(() => {Object.assign(Platform, {OS: prior});});
  Object.assign(Platform, {OS: 'web'});
  const field = (size: number) => h(PhoneScale, {value: 375 / 440},
    h(TextInput, {testID: 'input', style: {fontSize: size, lineHeight: 22}}));
  const {id, render} = await draw(t, field(16));
  const style = () => native(id('input')).style;
  assert.equal(style().fontSize, 16);
  assert.equal(style().outlineWidth, 0);
  assert.equal(style().outlineStyle, 'solid');
  await render(field(22));
  assert.equal(style().fontSize, 22 * (375 / 440));
  Object.assign(Platform, {OS: 'ios'});
  await render(field(16));
  assert.equal(style().fontSize, 16 * (375 / 440));
  assert.equal(style().outlineWidth, undefined);
});

test('Web focus highlights the whole field including its trailing control', async t => {
  const prior = Platform.OS;
  t.after(() => {Object.assign(Platform, {OS: prior});});
  Object.assign(Platform, {OS: 'web'});
  const calls: string[] = [];
  const {id} = await draw(t, h(Field, {
    label: 'Name', trailing: h(Control, {testID: 'extra', onPress() {}}),
    onFocus: () => calls.push('focus'), onBlur: () => calls.push('blur'),
  }));
  const input = id('field.Name');
  const field = input.parentElement!;
  assert.equal(id('extra').parentElement, field);
  assert.equal(native(field).style.borderColor, c.controlEdge);
  await act(() => Reflect.get(native(input), 'onFocus')({}));
  assert.equal(native(input).style.outlineWidth, 0);
  assert.equal(native(field).style.borderColor, c.revision);
  await act(() => Reflect.get(native(input), 'onBlur')({}));
  assert.equal(native(field).style.borderColor, c.controlEdge);
  assert.deepEqual(calls, ['focus', 'blur']);
});

function bare(control: HTMLElement, width: number = layout.tap) {
  const style = native(control).style;
  assert.ok(!control.querySelector('button, [data-glass]'));
  assert.ok(style.minWidth >= width && style.minHeight >= layout.tap);
  assert.equal(style.borderWidth, undefined);
  assert.equal(style.backgroundColor, undefined);
  assert.ok(!style.borderBottomWidth);
}

for (const platform of ['web', 'android', 'older', 'installed', 'missing']) {
  test('fields and controls retain focus, keyboard and press handlers on ' + platform, async t => {
    installed = platform !== 'missing';
    Object.assign(Platform, {OS: ['web', 'android'].includes(platform) ? platform : 'ios', Version: platform === 'older' ? '18' : '26'});
    t.after(() => {
      installed = true;
      Object.assign(Platform, {OS: 'ios', Version: '26.1'});
    });
    const events: Array<string> = [];
    const ref = {current: null};
    const handlers = {
      onFocus: () => events.push('focus'), onBlur: () => events.push('blur'),
      onPressIn: () => events.push('in'), onPressOut: () => events.push('out'),
      onKeyDown: () => events.push('key'), onKeyUp: () => events.push('release'), onPress: () => events.push('press'),
    };
    const tree = (disabled = false) => h(Fragment, {},
      h(Field, {label: 'Name', onChangeText: text => events.push(text), onBlur: handlers.onBlur}),
      h(Control, {...handlers, ref, testID: 'control', disabled, accessibilityRole: 'checkbox', accessibilityState: {checked: true}}));
    const {id, render, tap, get} = await draw(t, tree());
    const field = id('field.Name');
    const button = id('control');
    assert.equal(ref.current, button);
    assert.ok(!get('[data-glass]'));
    assert.equal(native(field.parentElement!).style.borderWidth, 1);
    bare(button);
    const send = (key: string) => act(() => {Reflect.get(native(button), key)({nativeEvent: {key: 'Enter'}});});
    Reflect.get(native(field), 'onChangeText')('Sol');
    Reflect.get(native(field), 'onBlur')();
    await send('onFocus');
    assert.ok(native(button).style.outlineWidth > 0);
    await send('onKeyDown');
    await send('onPressIn');
    touch.pressed = true;
    await render(tree());
    assert.ok(native(button).style.opacity < 1);
    await send('onKeyUp');
    await send('onPressOut');
    touch.pressed = false;
    await render(tree());
    assert.equal(native(button).style.opacity ?? 1, 1);
    await tap(button);
    await send('onBlur');
    assert.equal(native(button).style.outlineWidth ?? 0, 0);
    await render(tree(true));
    assert.ok(state(button).disabled && state(button).checked);
    assert.ok(native(button).style.opacity < 1);
    await tap(button);
    assert.deepEqual(events, ['Sol', 'blur', 'focus', 'key', 'in', 'release', 'out', 'press', 'blur']);
  });
}

test('the premeasured Hand retains the same bare controls and returns without exposing hidden targets', async t => {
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
  const list = id('cards.scroll');
  for (let pass = 0; pass < 2; pass++) {
    const hidden = list.closest<HTMLElement>('[aria-hidden="true"]');
    assert.ok(hidden);
    assert.equal(Reflect.get(native(hidden), 'pointerEvents'), 'none');
    assert.ok(!list.querySelector('[data-glass]'));
    await tap('tab.2');
    assert.equal(id('cards.scroll'), list);
    assert.ok(!list.closest('[aria-hidden="true"]'));
    bare(id('cards.side.hand'));
    assert.ok(!id('seat.blue').querySelector('[data-glass]'));
    assert.ok(!id('game.underline'));
    assert.equal(native(id('order.ring.blue').nextElementSibling!).style.color, c.cyan);
    assert.ok(!id('game.stock').querySelector('[data-glass]'));
    bare(id('filters.ready'));
    await tap('tab.0');
  }
});

test('pressed and disabled toolbar icons retain bare, separate targets', async t => {
  const back = (disabled: boolean) => h(Tool, {icon: 'chevron-back', label: 'Back', onPress() {}, disabled});
  touch.pressed = true;
  const {get, render} = await draw(t, back(false));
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
  t.mock.timers.enable({apis: ['setTimeout']});
  assert.ok(!id('filters.tags'));
  const trigger = id('filters.sort');
  bare(trigger);
  await tap(trigger);
  assert.notEqual(Reflect.get(native(get('aside')), 'animationType'), 'fade');
  assert.ok(!id('filters.close').querySelector('[data-glass]'));
  assert.ok(state(trigger).expanded);
  await tap('filters.close');
  t.mock.timers.tick(600);
  assert.equal(focus.mock.calls.at(-1)?.arguments[0], trigger);
  await render(toolbar('hand'));
  const direct = id('filters.tag.animal');
  bare(direct, 0);
  assert.ok(!direct.querySelector('[data-icon="checkmark"]'));
  await tap(direct);
  assert.deepEqual(updates[0], {...handDefaults, tags: ['animal']});
  await render(toolbar('hand', updates[0]));
  assert.ok(state(direct).selected);
  bare(direct, 0);
  assert.ok(direct.querySelector('[data-icon="checkmark"]'));
  await tap('filters.sort');
  bare(id('filters.order.type'));
  assert.ok(id('filters.order.type').querySelector('[data-icon="checkmark"]'));
  assert.equal(id('filters.order.type').dataset.role, 'radio');
  assert.ok(state(id('filters.order.type')).checked);
  assert.equal(id('filters.order.type').getAttribute('aria-label'), 'By type');
});

test('turn choices and revision keep their actions separate from printed pieces', async t => {
  const view = {color: 'blue', players: []} as unknown as PlayerView;
  const updates: unknown[] = [];
  const {get, id, tap, render} = await draw(t, h(PlayForm, {view, draft: {value: 'steel'}, onChange: next => updates.push(next),
    prompt: {type: 'resource', title: 'Pick', buttonLabel: 'Select', include: ['steel', 'plants']}}));
  const selected = get('[data-role="radio"]');
  bare(selected);
  assert.ok(selected.querySelector('[data-icon="checkmark"]'));
  assert.ok(!selected.nextElementSibling?.querySelector('[data-icon]'));
  await tap(selected.nextElementSibling as HTMLElement);
  assert.equal(updates.length, 1);
  await render(h(CardRow, {card: {name: 'Mine'}, selected: true, onPress: () => updates.push('undo')}));
  assert.ok(!get('[data-glass]'));
  await act(async () => id('details.Mine').click());
  assert.notEqual(Reflect.get(native(get('aside')), 'animationType'), 'fade');
  assert.ok(!id('reader.face').querySelector('[data-glass]'));
  const undo = get('[aria-label="Undo selection"]');
  bare(undo);
  await tap(undo);
  assert.deepEqual(updates, [{value: 'plants'}, 'undo']);
});

test('the resource comparison exposes the selected column', async t => {
  const {AllPlayers} = await import('../src/PlayerComparison.tsx');
  const view = {players: [], game: {gameOptions: {}}} as unknown as PlayerView;
  const {id, tap} = await draw(t, h(AllPlayers, {view, select: () => assert.fail()}));
  await tap('comparison.resources');
  await tap('comparison.sort.steel');
  assert.ok(state(id('comparison.sort.steel')).selected);
  assert.ok(!id('comparison.sort.steel').querySelector('[data-glass]'));
  assert.notEqual(native(id('comparison.sort.steel')).style.backgroundColor, native(id('comparison.sort.plants')).style.backgroundColor);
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
  const friend = get('[data-role="checkbox"]');
  assert.ok(state(friend).checked && state(friend).disabled);
  bare(friend);
  await tap(friend);
  await tap(get('[aria-label="Generation 3"]'));
  const current = get('[aria-label="Go to generation 3"]');
  assert.ok(state(current).selected);
  const other = get('[aria-label="Go to generation 2"]');
  const color = (control: HTMLElement) => native(control.firstElementChild as HTMLElement).style.color;
  bare(current);
  assert.deepEqual([color(current), color(other)], [c.cyan, c.muted]);
});
