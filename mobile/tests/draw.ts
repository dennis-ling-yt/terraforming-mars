import {existsSync, readFileSync} from 'node:fs';
import {createRequire, registerHooks} from 'node:module';
import {test, type TestContext} from 'node:test';
import React, {act} from 'react';
import ts from 'typescript';

// As in card-drawing, mount the real component tree. Expose native layout callbacks to the tests.
const require = createRequire(import.meta.url);
const {window} = new (require('jsdom').JSDOM)('<main></main>');
const main: HTMLElement = window.document.querySelector('main');
export const screen = {width: 375, height: 667, fontScale: 1};
Object.assign(globalThis, {window, document: window.document, screen, react: React, require: String,
  IS_REACT_ACT_ENVIRONMENT: true, requestAnimationFrame: setImmediate, cancelAnimationFrame: clearImmediate});
window.HTMLElement.prototype.measureLayout = () => {};
const {createRoot} = require('react-dom/client');
const element = `
  const element = kind => p => {
    const style = Object.assign({}, ...[typeof p.style === 'function' ? p.style({}) : p.style].flat(4));
    return react.createElement(kind, {
      ref: e => {
        if (e) e.props = {...p, style};
        if (typeof p.ref === 'function') p.ref(e);
        else if (p.ref) p.ref.current = e;
      },
      'data-id': p.testID, 'data-art': p.source, 'aria-label': p.accessibilityLabel, tabIndex: p.tabIndex,
      'data-role': p.accessibilityRole, 'aria-hidden': p['aria-hidden'],
      hidden: style.opacity === 0 || style.display === 'none' || (p['aria-hidden'] && p.pointerEvents === 'none'),
      onClick: p.onPress && (e => {e.stopPropagation(); if (!p.disabled) p.onPress(e);}),
    }, p.children);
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
      StyleSheet = {flatten: style => Object.assign({}, ...[style].flat(Infinity)), create: styles => styles, hairlineWidth: 0.5}, useWindowDimensions = () => screen;
  `,
  'react-native-safe-area-context': 'export const useSafeAreaInsets = () => ({top: 20, bottom: 20})',
  '@expo/vector-icons/Ionicons': "export default Object.assign(p => react.createElement('u', {'data-icon':p.name, 'data-color':p.color}), {glyphMap:{flash:1}})",
  'expo-linear-gradient': element + "export const LinearGradient = element('div')",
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
    const source = ts.transpileModule(readFileSync(new URL(url), 'utf8'), {
      compilerOptions: {jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022},
    }).outputText;
    return {shortCircuit: true, format: 'module', source};
  },
});
test.after(() => hooks.deregister());

export async function draw(t: TestContext, node: React.ReactNode) {
  const root = createRoot(main);
  t.after(() => {
    Object.assign(screen, {width: 375, height: 667, fontScale: 1});
    return act(() => root.unmount());
  });
  const render = (next: React.ReactNode) => act(() => root.render(next));
  await render(node);
  const get = (query: string) => main.querySelector<HTMLElement>(query)!;
  const id = (name: string) => get('[data-id="' + name + '"]');
  const tap = (target: string | HTMLElement) => act(() => (typeof target === 'string' ? id(target) : target).click());
  const text = (node: HTMLElement = main) => {
    const copy = node.cloneNode(true) as HTMLElement;
    copy.querySelectorAll('[hidden]').forEach(e => e.remove());
    return copy.textContent!;
  };
  return {main, render, get, id, tap, text};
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
