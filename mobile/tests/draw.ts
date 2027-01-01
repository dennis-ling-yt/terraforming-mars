import {existsSync, readFileSync} from 'node:fs';
import {createRequire, registerHooks} from 'node:module';
import {test, type TestContext} from 'node:test';
import React, {act} from 'react';
import {transpile} from './transpile.ts';

// As in card-drawing, mount the real component tree. Expose native layout callbacks to the tests.
const require = createRequire(import.meta.url);
const {window} = new (require('jsdom').JSDOM)('<main></main>');
const main: HTMLElement = window.document.querySelector('main');
export const screen = {width: 375, height: 667, fontScale: 1};
Object.assign(globalThis, {window, document: window.document, screen, react: React, require: String,
  IS_REACT_ACT_ENVIRONMENT: true, requestAnimationFrame: setImmediate, cancelAnimationFrame: clearImmediate});
window.HTMLElement.prototype.measureLayout = () => {};
window.HTMLElement.prototype.measureInWindow = (done: (x: number, y: number, width: number, height: number) => void) => done(0, 0, 0, 0);

// jsdom lays nothing out. These are the heights Recap reads on Turn: what is free above the turn buttons, and each action.
// A notice above the tab bar takes its height from the area.
// By default every action fits. As on iOS, what a box cuts off has no height.
export const recapLayout = {room: 500, action: 0, panel: 0};
const tabs = new WeakMap<Element, number>();
function notices(area: HTMLElement) {
  const bottom: number | undefined = area.dataset.id === 'recap.area' ? native(area)?.style.bottom : undefined;
  if (bottom === undefined) return 0;

  // None has a height when the page is first drawn, so there only the tab bar counts.
  if (!tabs.has(area)) tabs.set(area, bottom);
  return bottom - tabs.get(area)!;
}
const bounds = window.HTMLElement.prototype.getBoundingClientRect;
window.HTMLElement.prototype.getBoundingClientRect = function(this: HTMLElement) {
  const rect = bounds.call(this);
  const cut = this.parentElement && String(native(this.parentElement)?.style.overflow) === 'hidden';
  const heights: Record<string, number> = {'recap.area': recapLayout.room + 216 - notices(this), 'turn.page': 200 + recapLayout.panel, 'recap.panel': recapLayout.panel, 'recap.toggle': 44, 'recap.more': 44, 'recap.fold': 44,
    'recap.action': this.hidden || cut ? 0 : recapLayout.action};
  const height = heights[this.dataset.id ?? ''];
  return height === undefined ? rect : {...rect, height};
};

// A card the filters hide, the closed resource table, the prepared project list and the header during a search
// stay drawn out of sight. These tests ask what a player can see, unless they name one of the four.
// One that a player could reach after all counts as seen.
export const parked = '[data-id="card.parked"]';
const offstage = ['card.parked', 'stock.closed', 'choice.ready', 'game.header'];
export const unseen = offstage.map(name => '[data-id="' + name + '"][hidden][aria-hidden="true"]').join();
for (const type of [window.Element, window.DocumentFragment]) {
  const all = type.prototype.querySelectorAll;
  type.prototype.querySelectorAll = function(query: string) {
    return [...all.call(this, query)].filter((node: Element) => !node.closest(unseen) || offstage.some(name => query.includes(name)));
  };
  type.prototype.querySelector = function(query: string) {
    return this.querySelectorAll(query)[0] ?? null;
  };
}

type Fiber = {type: unknown; flags: number; stateNode: unknown; alternate: Fiber | null;
  child: Fiber | null; sibling: Fiber | null; return: Fiber | null};

// The components that rendered since the list was last emptied, each with the element that holds it.
export const renders: Array<{name: string; within?: HTMLElement}> = [];

// React reports each commit to this hook. A component that kept its last result has no work flag.
function collect(fiber: Fiber | null, before: Fiber | null | undefined, within?: HTMLElement) {
  if (fiber === before) return;
  for (let next = fiber; next; next = next.sibling) {
    const type = next.type as {name?: string; type?: {name?: string}; render?: {name?: string}} | string | null;
    const held = next.stateNode instanceof window.HTMLElement ? next.stateNode as HTMLElement : within;
    if (type && typeof type !== 'string') {
      const name = type.name || type.type?.name || type.render?.name;
      if (name && (!next.alternate || next.flags & 1)) renders.push({name, within});
    }
    if (!next.alternate || next.child !== next.alternate.child) collect(next.child, next.alternate?.child, held);
  }
}
Object.assign(globalThis, {__REACT_DEVTOOLS_GLOBAL_HOOK__: {supportsFiber: true, inject: () => 1, onCommitFiberUnmount() {},
  onPostCommitFiberRoot() {}, onCommitFiberRoot: (_: number, root: {current: Fiber}) => collect(root.current, root.current.alternate)}});
const {createRoot} = require('react-dom/client');

// As on a phone, a new window or text size renders the components that read it.
const resized = {readers: new Set<() => void>(), subscribe(read: () => void) {
  resized.readers.add(read);
  return () => resized.readers.delete(read);
}};
Object.assign(globalThis, {resized});
const element = `
  const element = kind => p => {
    const style = Object.assign({}, ...[typeof p.style === 'function' ? p.style({}) : p.style].flat(4));

    // As on a phone, a ref stays attached while its view is drawn again.
    const drawn = react.useRef({}), own = {...p, style};
    react.useInsertionEffect(() => {
      drawn.current.props = own;
      if (drawn.current.node) drawn.current.node.props = own;
    });
    const attach = react.useCallback(e => {
      drawn.current.node = e;
      if (e) e.props = drawn.current.props;
      if (typeof p.ref === 'function') p.ref(e);
      else if (p.ref) p.ref.current = e;
    }, [p.ref]);
    return react.createElement(kind, {
      ref: attach,
      'data-id': p.testID, 'data-art': p.source, 'aria-label': p.accessibilityLabel, tabIndex: p.tabIndex,
      'data-role': p.accessibilityRole, 'aria-hidden': p['aria-hidden'],
      hidden: style.opacity === 0 || style.display === 'none' || (p['aria-hidden'] && p.pointerEvents === 'none'),
      onClick: p.onPress && (e => {e.stopPropagation(); if (!p.disabled) p.onPress(e);}),

      // As on a phone, a list also draws its refresh control.
    }, p.refreshControl ? react.createElement(react.Fragment, null, p.children, p.refreshControl) : p.children);
  };
`;
const mocks: Record<string, string> = {
  'react-native': element + `
    export const View = element('div'), ScrollView = View, Modal = element('aside'), Text = element('span'),
      Image = element('i'), Pressable = element('button'), TextInput = element('b'), Switch = TextInput,
      RefreshControl = TextInput, ActivityIndicator = TextInput, Keyboard = {dismiss() {}},
      Platform = {OS:'ios'}, PixelRatio = {get: () => 3}, LayoutAnimation = {configureNext() {}},
      AccessibilityInfo = {sendAccessibilityEvent() {}, isReduceMotionEnabled: async () => false,
        addEventListener: () => ({remove() {}})},
      StyleSheet = {flatten: style => Object.assign({}, ...[style].flat(Infinity)), create: styles => styles, hairlineWidth: 0.5}, useWindowDimensions = () => {
        react.useSyncExternalStore(resized.subscribe, () => [screen.width, screen.height, screen.fontScale].join());
        return screen;
      };
  `,
  'react-native-safe-area-context': 'export const useSafeAreaInsets = () => ({top: 20, bottom: 20})',
  '@expo/vector-icons/Ionicons': "export default Object.assign(p => react.createElement('u', {'data-icon':p.name, 'data-color':p.color}), {glyphMap:{flash:1}})",
  'expo-linear-gradient': element + "export const LinearGradient = element('div')",
  // What the app draws ahead is ready at once, except your own hidden board, which repeats what is on another player's.
  // A test that sets `ahead` runs the work itself.
  './afterScreen': `export function afterScreen(work, wait) {
    if (!globalThis.ahead) return wait > 300 ? undefined : react.startTransition(work);
    ahead.add(work);
    return () => ahead.delete(work);
  }`,
  './boardArt': `export const boardArt = new Proxy({}, {
    get: (_, name) => name, getOwnPropertyDescriptor: (_, name) => name === 'flash' ? undefined : ({configurable:true, enumerable:true, value:''}),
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
    return {shortCircuit: true, format: 'module', source: transpile(url)};
  },
});
test.after(() => hooks.deregister());

export async function draw(t: TestContext, node: React.ReactNode, place: HTMLElement = main) {
  const root = createRoot(place);
  t.after(() => {
    Object.assign(screen, {width: 375, height: 667, fontScale: 1});
    Object.assign(recapLayout, {room: 500, action: 0, panel: 0});
    return act(() => root.unmount());
  });
  const render = (next: React.ReactNode) => act(() => {
    resized.readers.forEach(read => read());
    root.render(next);
  });
  await render(node);
  const get = (query: string) => place.querySelector<HTMLElement>(query)!;
  const id = (name: string) => get('[data-id="' + name + '"]');
  const tap = (target: string | HTMLElement) => act(() => (typeof target === 'string' ? id(target) : target).click());
  const text = (node: HTMLElement = place) => {
    const copy = node.cloneNode(true) as HTMLElement;
    copy.querySelectorAll('[hidden], ' + unseen).forEach(e => e.remove());
    return copy.textContent!;
  };
  const close = () => act(() => root.unmount());
  return {close, main: place, render, get, id, tap, text};
}

export function native(element: Element) {
  return (element as Element & {props: {
    style: Record<string, number>;
    accessibilityHint?: string;
    onLayout: (event: {nativeEvent: {layout: {width: number; height: number}}}) => void;
  }}).props;
}

export function measure(element: Element, width: number, height: number) {
  native(element).onLayout({nativeEvent: {layout: {width, height}}});
}
