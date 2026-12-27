import assert from 'node:assert/strict';
import {existsSync, readFileSync} from 'node:fs';
import {createRequire, registerHooks} from 'node:module';
import {test, type TestContext} from 'node:test';
import React, {act} from 'react';
import ts from 'typescript';
import type {PlayerView, PublicPlayer} from '../src/game.ts';

// Draw the actual cards, with native controls replaced by plain elements.
const require = createRequire(import.meta.url);
const {JSDOM} = require('jsdom');
const {window} = new JSDOM('<main></main>');
const screen = {width: 440, height: 956, fontScale: 1};
Object.assign(globalThis, {window, document: window.document, IS_REACT_ACT_ENVIRONMENT: true, screen, react: React, require: String,
  requestAnimationFrame: setImmediate, cancelAnimationFrame: clearImmediate, focused: []});
window.HTMLElement.prototype.measureLayout = () => {};
const {createRoot} = require('react-dom/client');
const element = `
  const element = kind => ({children, testID, onPress, source, ...p}) => react.createElement(kind,
    {ref: p.ref, 'data-testid': testID, 'data-art': source, 'data-on': p['aria-checked'], 'aria-hidden': p['aria-hidden'], 'aria-label': p.accessibilityLabel, onClick: onPress && (e => { e.stopPropagation(); onPress(e); })}, children);
`;
const mocks: Record<string, string> = {
  'react-native': element + `
    export const View = element('div'), ScrollView = View, Modal = View, Text = element('span'), Image = element('i'),
      Pressable = element('button'), TextInput = element('b'), Switch = TextInput, RefreshControl = TextInput, ActivityIndicator = TextInput;
    export const Platform = {OS: 'ios'}, LayoutAnimation = {configureNext() {}}, AccessibilityInfo = {sendAccessibilityEvent: e => focused.push(e.dataset.testid)}, Keyboard = {dismiss() {}},
      StyleSheet = {flatten: style => Object.assign({}, ...[style].flat(Infinity)), create: styles => styles}, useWindowDimensions = () => screen;
  `,
  'react-native-safe-area-context': 'export const useSafeAreaInsets = () => ({top: 0, bottom: 0})',
  '@expo/vector-icons/Ionicons': "export default Object.assign(p => react.createElement('u', {'data-testid': p.testID}), {glyphMap: {}})",
  'expo-linear-gradient': element + "export const LinearGradient = element('div')",
  './boardArt': `export const boardArt = new Proxy({}, {
    get: (_, name) => name, getOwnPropertyDescriptor: () => ({configurable: true, enumerable: true, value: ''}),
  })`,
};
const hooks = registerHooks({
  resolve(name, context, next) {
    if (Object.hasOwn(mocks, name)) return {shortCircuit: true, url: 'data:text/javascript,' + encodeURIComponent(mocks[name])};
    if (!name.startsWith('./') || name.includes('.', 2)) return next(name, context);
    return next(name + (existsSync(new URL(name + '.tsx', context.parentURL)) ? '.tsx' : '.ts'), context);
  },
  load(url, context, next) {
    if (url.endsWith('.json')) return {shortCircuit: true, format: 'module', source: 'export default ' + readFileSync(new URL(url), 'utf8')};
    if (!url.endsWith('.tsx')) return next(url, context);
    const source = ts.transpileModule(readFileSync(new URL(url), 'utf8'), {
      compilerOptions: {jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022},
    }).outputText;
    return {shortCircuit: true, format: 'module', source};
  },
});
const {Covered} = await import('../src/navigation.ts');
const {CardRow} = await import('../src/CardRow.tsx');
const {CardRows} = await import('../src/CardList.tsx');
const {Tableau} = await import('../src/Tableau.tsx');
const {default: Play} = await import('../src/Play.tsx');
test.after(() => hooks.deregister());

async function draw(t: TestContext, node: React.ReactNode) {
  const main = window.document.querySelector('main');
  const root = createRoot(main);
  t.after(() => act(() => root.unmount()));
  await act(() => root.render(node));
  return {
    render: (next: React.ReactNode) => act(() => root.render(next)),
    art: () => Array.from(main.querySelectorAll('[data-art]'), (e: Element) => e.getAttribute('data-art')),
    ids: () => Array.from(main.querySelectorAll('[data-testid]'), (e: Element) => e.getAttribute('data-testid')),
    text: () => main.textContent as string,
    html: () => main.innerHTML as string,
    shown: () => {
      const copy = main.cloneNode(true);
      copy.querySelectorAll('[aria-hidden=true]').forEach((e: Element) => e.remove());
      return copy.textContent as string;
    },
    tap: (query: string) => act(() => main.querySelector(query).click()),
  };
}
const playable = {playable: true, requirements: []};

for (const run of [
  {name: 'Nitrogen-Rich Asteroid', art: 'tr', expected: 2},
  {name: 'Mohole', art: 'heat', expected: 6},
  {name: 'Experimental Forest', art: 'badge:plant', expected: 2},
]) {
  test(JSON.stringify(run), async t => {
    const {art} = await draw(t, React.createElement(CardRow, {card: {name: run.name}}));
    assert.equal(art().filter(name => name === run.art).length, run.expected);
  });
}

test('a chosen card keeps its status', async t => {
  const {ids, text} = await draw(t, React.createElement(CardRow,
    {card: {name: 'Mohole'}, check: playable, selected: true, onPress() {}}));
  assert.ok(ids().includes('card.playStatus'));
  assert.match(text(), /Playable.*Undo/);
});

test('a warning under a card opens its details', async t => {
  const {tap, text} = await draw(t, React.createElement(CardRow,
    {card: {name: 'Mohole'}, onPress() {}, warnings: React.createElement('em', {}, 'Careful')}));
  assert.doesNotMatch(text(), /Select card/);
  await tap('em');
  assert.match(text(), /Select card/);
});

test('a covered screen closes its card details', async t => {
  const screenOf = (covered: boolean) => React.createElement(Covered, {value: covered},
    React.createElement(CardRow, {card: {name: 'Mohole'}, onPress() {}}));
  const {tap, text, render} = await draw(t, screenOf(false));
  await tap('button');
  assert.match(text(), /Select card/);
  await render(screenOf(true));
  assert.doesNotMatch(text(), /Select card/);
  await render(screenOf(false));
  assert.doesNotMatch(text(), /Select card/);
});

for (const run of [
  {covered: false, expected: ['details.Mohole']},
  {covered: true, expected: []},
]) {
  test('focus returns only to a card still on screen ' + JSON.stringify(run), async t => {
    const focused = (globalThis as unknown as {focused: string[]}).focused;
    focused.length = 0;
    const left = {current: false};
    const screenOf = (covered: boolean, open: boolean) => React.createElement(Covered, {value: covered},
      React.createElement(CardRow, {card: {name: 'Mohole'}, detail: {open, show() {}, left}}));
    const {render} = await draw(t, screenOf(false, true));
    t.mock.timers.enable({apis: ['setTimeout']});
    await render(screenOf(false, false));
    t.mock.timers.tick(300);
    await render(screenOf(run.covered, false));
    t.mock.timers.tick(600);
    assert.deepEqual(focused, run.expected);
  });
}

for (const run of [
  {width: 440, chosen: 1, expected: 2},
  {width: 440, chosen: 2, expected: 4},
  {width: 440, chosen: 4, expected: 5},
  {width: 320, chosen: 2, expected: 3},
]) {
  test('payment follows the row of the chosen card ' + JSON.stringify(run), async t => {
    screen.width = run.width;
    t.after(() => { screen.width = 440; });
    const names = ['Mohole', 'Comet', 'Farming', 'Birds', 'Fish'];
    const {ids} = await draw(t, React.createElement(CardRows, {
      rows: names.map((name, i) => ({card: {name}, selected: i === run.chosen, onPress() {}})),
      payment: React.createElement('p', {'data-testid': 'payment'}),
    }));
    const order = ids().filter(id => id === 'payment' || id?.startsWith('details.'));
    assert.equal(order.indexOf('payment'), run.expected);
  });
}

test('an action that leaves the board does not cost the next card its focus', async t => {
  const focused = (globalThis as unknown as {focused: string[]}).focused;
  focused.length = 0;
  const left = {current: true};
  const screenOf = (covered: boolean, open: boolean) => React.createElement(Covered, {value: covered},
    React.createElement(CardRow, {card: {name: 'Mohole'}, detail: {open, show() {}, left}}));
  const {render} = await draw(t, screenOf(false, true));
  t.mock.timers.enable({apis: ['setTimeout']});
  await render(screenOf(true, false));
  await render(screenOf(false, false));
  await render(screenOf(false, true));
  await render(screenOf(false, false));
  t.mock.timers.tick(600);
  assert.deepEqual(focused, ['details.Mohole']);
});

test('each tag count on a board is read by its own name', async t => {
  const {html} = await draw(t, React.createElement(Tableau, {
    player: {tableau: [{name: 'Mohole'}], tags: {building: 1, event: 2, newtag: 3}} as unknown as PublicPlayer,
    cards: [], grouped: false,
  }));
  for (const label of ['Building ×1', 'Event ×2', 'newtag ×3']) assert.ok(html().includes(`aria-label="${label}"`), label);
});

for (const height of [667, 844, 956]) {
  test('a payment with no card says what it is for at height ' + height, async t => {
    screen.height = height;
    t.after(() => { screen.height = 956; });
    const player = {name: 'You', color: 'red', megacredits: 10, heat: 5, tableau: [], tags: {}, victoryPointsBreakdown: {total: 20}};
    const {shown} = await draw(t, React.createElement(Play, {
      view: {
        color: 'red', cardsInHand: [], dealtProjectCards: [], preludeCardsInHand: [], thisPlayer: player, players: [player],
        game: {generation: 2, gameOptions: {}, temperature: -30, oxygenLevel: 0, oceans: 0, spaces: [], milestones: [], awards: []},
        waitingFor: {type: 'payment', title: 'Select how to pay for milestone', buttonLabel: 'Pay', amount: 8, paymentOptions: {heat: true}},
      } as unknown as PlayerView,
      onSubmit() {}, onRefresh: async () => {}, onBack() {}, onMenu() {}, onActivity() {}, save() {}, covered: false,
    } as unknown as React.ComponentProps<typeof Play>));
    assert.equal(shown().split('Select how to pay for milestone').length, 2);
    assert.match(shown(), /Pay 8 M€/);
  });
}

function comparison(shared: boolean) {
  const players = [
    {name: 'Alice', color: 'red', heat: 3, heatProduction: 13, steel: 0, victoryPointsBreakdown: {total: 20}},
    {name: 'Bob', color: 'blue', heat: 4, heatProduction: 0, steel: 0, victoryPointsBreakdown: {total: 31}},
  ];
  return {color: 'red', players, thisPlayer: players[0], game: {
    phase: 'action', passedPlayers: [], gameOptions: {showVP: shared ? 'all' : 'yours'},
  }} as unknown as PlayerView;
}

test('Compare separates stock from production, applies each measure immediately and restores turn order', async t => {
  const {Players} = await import('../src/Players.tsx');
  const {ids, tap, art, text, html} = await draw(t, React.createElement(Players, {view: comparison(false)}));
  const menu = () => tap('[data-testid="players.compare"]');
  const players = () => ids().filter(id => id?.startsWith('player.'));
  const stock = ['megacredits', 'steel', 'titanium', 'plants', 'energy', 'heat'];
  await menu();
  assert.match(text(), /General.*Stock.*Production/);
  assert.deepEqual(ids().filter(id => id?.startsWith('compare.')), [
    'terraformRating', 'cardsInHandNbr', ...stock, 'megacreditProduction', 'steelProduction',
    'titaniumProduction', 'plantProduction', 'energyProduction', 'heatProduction',
  ].map(key => 'compare.' + key));
  assert.deepEqual(art().filter(name => name && stock.includes(name)), [...stock, ...stock]);
  assert.doesNotMatch(html(), /Victory points|31 VP/);
  await tap('[data-testid="compare.heat"]');
  assert.equal(ids().includes('compare.heatProduction'), false);
  assert.deepEqual(players(), ['player.blue', 'player.red']);
  assert.match(html(), /aria-label="Compare · Heat"/);
  await menu();
  assert.ok(window.document.querySelector('[data-testid="compare.heat"][data-on=true]'));
  await tap('[data-testid="compare.heatProduction"]');
  assert.match(html(), /aria-label="Compare · Heat production"/);
  assert.match(html(), /Heat production 13/);
  assert.deepEqual(players(), ['player.red', 'player.blue']);
  await menu();
  await tap('[data-testid="compare.steel"]');
  assert.deepEqual(players(), ['player.red', 'player.blue']);
  await menu();
  await tap('[data-testid="compare.heat"]');
  await tap('[data-testid="compare.reset"]');
  assert.deepEqual(players(), ['player.red', 'player.blue']);
  assert.match(text(), /Turn order/);
  assert.doesNotMatch(text(), /Compare ·/);
});

test('Compare drops the score option and current score ranking when VP sharing is unavailable', async t => {
  const {Players} = await import('../src/Players.tsx');
  const page = (shared: boolean) => React.createElement(Players, {view: comparison(shared)});
  const {ids, tap, render, html} = await draw(t, page(true));
  await tap('[data-testid="players.compare"]');
  await tap('[data-testid="compare.vp"]');
  assert.match(html(), /Compare · Victory points/);
  assert.deepEqual(ids().filter(id => id?.startsWith('player.')), ['player.blue', 'player.red']);
  await render(page(false));
  await tap('[data-testid="players.compare"]');
  assert.deepEqual(ids().filter(id => id?.startsWith('player.')), ['player.red', 'player.blue']);
  assert.doesNotMatch(html(), /compare\.vp|Victory points|31 VP/);
});
