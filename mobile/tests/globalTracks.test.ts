import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRequire, registerHooks} from 'node:module';
import {test} from 'node:test';
import React from 'react';
import ts from 'typescript';
import type {Game} from '../src/game.ts';

const {renderToStaticMarkup} = createRequire(import.meta.url)('react-dom/server');
// Render the real component with React Native's web controls. Only the icons are replaced.
const hooks = registerHooks({
  resolve(name, context, next) {
    if (name === './Phone') return next(name + '.tsx', context);
    if (name === './GameIcon') return {shortCircuit: true, url: 'data:text/javascript,export const GameIcon = () => null'};
    if (name === 'react-native') return next('react-native-web/dist/cjs/index.js', context);
    return next(name.startsWith('./') && context.parentURL?.includes('/mobile/src/') && !name.includes('.', 2) ? name + '.ts' : name, context);
  },
  load(url, context, next) {
    if (!url.endsWith('.tsx')) return next(url, context);
    const source = ts.transpileModule(readFileSync(new URL(url), 'utf8'), {
      compilerOptions: {jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022},
    }).outputText;
    return {shortCircuit: true, format: 'module', source};
  },
});
const {GlobalTracks} = await import('../src/GlobalTracks.tsx');
test.after(() => hooks.deregister());

const game = {phase: 'action', temperature: -2, oxygenLevel: 1, oceans: 1, globalTracks: {
  temperature: {steps: [-2, 0], bonuses: [{value: 0, bonus: 'ocean'}]},
  oxygen: {steps: [0, 1, 2], bonuses: [{value: 1, bonus: 'temperature'}]},
  oceans: {steps: [0, 1, 2], bonuses: []},
}} as unknown as Game;
const render = (game: Game): string => renderToStaticMarkup(React.createElement(GlobalTracks, {game}));

test('a screen reader meets each scale as one image that names its bonuses', () => {
  const html = render(game);
  const images = html.match(/<[^>]*role="img"[^>]*>/g) ?? [];
  assert.deepEqual(images.map(tag => tag.match(/aria-label="([^"]*)"/)?.[1]), [
    'Temperature -2 of 0 degrees Celsius, 1 step left. Ocean at 0, in 1 step.',
    'Oxygen 1 of 2 percent, 1 step left. +2°C at 1, reached.',
    'Oceans 1 of 2, 1 left.',
  ]);
  // Groups each scale on iPhone. The web controls ignore it.
  const scales: React.ReactElement<{accessible?: boolean}>[] = GlobalTracks.type({game}).props.children;
  assert.deepEqual(scales.map(scale => scale.props.accessible), [true, true, true]);
});

test('a bonus marker is drawn and changes once its step is reached', () => {
  const marker = (oxygenLevel: number) => render({...game, oxygenLevel})
    .match(/<div class="([^"]*)"><div class="[^"]*"><div[^>]*>\+2°</)?.[1];
  assert.ok(marker(0));
  assert.ok(marker(1));
  assert.notEqual(marker(0), marker(1));
});

test('an older server gets the plain numbers as text', () => {
  const html = render({...game, globalTracks: undefined});
  assert.ok(!html.includes('role="img"'));
  assert.deepEqual(html.replace(/<[^>]*>/g, '|').split(/\|+/).filter(Boolean),
    ['Temperature', '-2 / 8°C', 'Oxygen', '1 / 14%', 'Oceans', '1 / 9']);
});
