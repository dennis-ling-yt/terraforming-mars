import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
import {test} from 'node:test';
import {createElement as h} from 'react';
import type {Home, Table} from '../src/client.ts';
import {c} from '../src/design.ts';
import {draw, native} from './draw.ts';

const hooks = registerHooks({
  resolve(name, context, next) {
    if (name !== 'react-native') return next(name, context);
    return {shortCircuit: true, url: 'data:text/javascript,' + encodeURIComponent('export * from ' + JSON.stringify(next(name, context).url) + '; export const Clipboard = {};')};
  },
});
test.after(() => hooks.deregister());
const {Lobby} = await import('../src/LobbyView.tsx');

const game: Table = {id: 'a', title: 'First', host: 'luna', joined: true, muted: false, phase: 'action', generation: 8, turn: false,
  names: ['sol', 'luna', 'nova'].map(name => ({name, joined: 1}))};
const list = (...games: Array<Partial<Table>>) => h(Lobby, {busy: false, open() {}, create() {}, join() {}, retry() {},
  home: {name: 'sol', games: games.map((patch, i) => ({...game, id: String(i), ...patch}))} as Home});

test('each row has a solid fill and one line about who the game waits for or how it ended', async t => {
  const {main, get, tap, text} = await draw(t, list(
    {title: 'Mine', turn: true, waits: [{name: 'luna', label: 'luna'}]},
    {title: 'Theirs', waits: [{name: 'luna', label: 'luna'}, {name: 'nova', label: 'nova'}], waiting: 'luna'},
    {title: 'Old service', waiting: 'luna'},
    {title: 'Hosted', host: 'sol', waits: [{name: 'nova', label: 'nova (green)'}], names: [...game.names.slice(0, 2), {name: 'nova', joined: 0}]},
    {title: 'Stuck', host: 'sol', waits: [{name: 'nova', label: 'nova'}], computerStatus: 'paused', names: [...game.names.slice(0, 2), {name: 'nova', joined: 0}]},
    {title: 'Invited', joined: false},
    {title: 'Over', phase: 'end', generation: 11, result: [{name: 'nova', label: 'nova', rank: 1, points: 84}, {name: 'sol', label: 'sol', rank: 2, points: 71}]},
    {title: 'Over before', phase: 'end', generation: 12},
  ));
  await tap('lobby.finished');
  const row = (title: string) => get('[aria-label^="Open ' + title + ',"]');
  assert.equal(text(row('Mine')), 'MineYour turnGeneration 8sol, luna, nova');
  assert.equal(text(row('Theirs')), 'TheirsWaiting for luna and novaGeneration 8sol, luna, nova');
  assert.equal(text(row('Old service')), 'Old serviceWaiting for luna · Generation 8 · actionsol, luna, nova');
  assert.equal(text(row('Hosted')), 'HostedGeneration 8sol, luna, nova (invited)');
  assert.equal(text(row('Stuck')), 'StuckComputer turn pausedGeneration 8sol, luna, nova (invited)');
  assert.equal(text(row('Over')), 'Over2nd · 71 VP, nova won with 84Generation 11sol, luna, nova');
  assert.equal(text(row('Over before')), 'Over beforeGeneration 12sol, luna, nova');
  assert.match(main.textContent!, /Waiting for nova to accept\./);

  const filled = (node: Element | null): boolean => !!node && node !== main && (String(native(node as HTMLElement)?.style?.backgroundColor) === c.panel || filled(node.parentElement));
  const controls = [...main.querySelectorAll('button')];
  assert.ok(controls.length > 9);
  for (const control of controls) assert.ok(filled(control), control.getAttribute('aria-label')!);
});
