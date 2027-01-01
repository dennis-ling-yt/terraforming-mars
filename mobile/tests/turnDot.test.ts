import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createElement as h} from 'react';
import {draw, native} from './draw.ts';
import {app, before, waiting} from './nextGameApp.ts';
import type {PlayerView} from '../src/game.ts';

const {default: PlaySession} = await import('../src/PlaySession.tsx');
const {default: Activity} = await import('../src/Activity.tsx');
const {AccessibilityInfo} = await import('react-native');
const view = before as unknown as PlayerView;
const idle = waiting as unknown as PlayerView;

const marked = (tab: HTMLElement) => {
  const dot = [...tab.querySelectorAll('div')].some(node => native(node).style?.borderRadius === 4);
  assert.equal(tab.getAttribute('aria-label'), dot ? 'Your turn' : 'Turn');
  return dot;
};

function play(view: PlayerView, props: object = {}) {
  return h(PlaySession, {service: 'local', view, account: 'sol', table: 'one', title: 'First', busy: false,
    save() {}, onBack() {}, onRematch() {}, async onRefresh() {}, onSubmit() {},
    onPreview: () => assert.fail(), onPreviewFailure: () => assert.fail(),
    history: route => h(Activity, {...route, id: 'one', token: '', foreground: true, view, spaces: [], names: {}, revision: 'one', expired() {}}),
    ...props});
}

test('the dot stays on Turn through every tab until the game stops waiting', async t => {
  t.mock.method(globalThis, 'fetch', async () => Response.json([]));
  const {id, tap, render} = await draw(t, play(view));
  assert.ok(marked(id('tab.0')));
  for (const tab of [1, 0, 2, 0, 4, 3, 0, 1]) {
    await tap('tab.' + tab);
    assert.ok(marked(id('tab.0')), 'tab ' + tab);
  }
  await render(play(idle));
  assert.ok(!marked(id('tab.0')));
  await tap('tab.0');
  assert.ok(!marked(id('tab.0')));
  await render(play({...view, requestId: 'again'}));
  assert.ok(marked(id('tab.0')));
});

for (const [name, prompt] of Object.entries({
  draft: {type: 'card', title: 'Select a card to keep', buttonLabel: 'Keep', cards: [{name: 'Mine'}, {name: 'Comet'}], min: 1, max: 1},
  buying: {type: 'card', title: 'Select card(s) to buy', buttonLabel: 'Buy', cards: [{name: 'Mine'}], min: 0, max: 1},
  target: {type: 'player', title: 'Select player', buttonLabel: 'Choose', players: ['blue']},
})) {
  test('the dot also waits for a ' + name + ' answer', async t => {
    const {id, tap} = await draw(t, play({...view, waitingFor: prompt} as unknown as PlayerView));
    await tap('tab.1');
    assert.ok(marked(id('tab.0')));
  });
}

for (const [name, view, props] of [
  ['a finished game', {...before, game: {...before.game, phase: 'end'}}, {}],
  ['a pick that can still be changed', {...before, waitingFor: {...before.waitingFor, optional: true}}, {}],
  ['a move that is on its way', before, {busy: true, answering: true}],
  ['a move that may have gone through', before, {confirmMove() {}}],
] as const) {
  test('no dot for ' + name, async t => {
    const {id} = await draw(t, play(view as unknown as PlayerView, props));
    assert.ok(!marked(id('tab.0')));
  });
}

test('a check for updates keeps the dot', async t => {
  const {id} = await draw(t, play(view, {busy: true, refreshing: true}));
  assert.ok(marked(id('tab.0')));
});

test('a turn that arrives on another tab is announced once', async t => {
  const messages: string[] = [];
  const announce = AccessibilityInfo.announceForAccessibility;
  AccessibilityInfo.announceForAccessibility = message => messages.push(message);
  t.after(() => {AccessibilityInfo.announceForAccessibility = announce;});
  const {tap, render} = await draw(t, play(idle));
  await tap('tab.1');
  await render(play(view));
  await tap('tab.0');
  await tap('tab.2');
  await render(play({...view, marker: 'same turn'} as PlayerView));
  assert.deepEqual(messages, ['Your turn']);
});

test('the dot goes with the answer, returns after a refusal and with the next choice, and skips an unconfirmed move', async t => {
  const {id, open, submit, run} = await app(t);
  await open();
  assert.ok(marked(id('tab.0')));
  let move = await submit();
  assert.ok(!marked(id('tab.0')));
  await run(() => move.reply({error: 'Choose again'}, 400));
  assert.ok(marked(id('tab.0')));
  move = await submit();
  await run(() => move.reply({...before, marker: '7:2:v2', requestId: 'another'}));
  assert.ok(marked(id('tab.0')));
  move = await submit();
  await run(() => move.reply({error: 'Lost'}, 504));
  assert.ok(!marked(id('tab.0')));
});

test('asking the computers to go on keeps the dot and every tab but History', async t => {
  const {id, open, button, press, take, run} = await app(t);
  await open({...before, computerStatus: 'paused'});
  take('/changes');
  await press(button('Retry computer turn'));
  const call = take('/retry-computer');
  assert.ok(marked(id('tab.0')));
  assert.deepEqual([0, 1, 2, 3, 4].map(tab => !!Reflect.get(native(id('tab.' + tab)), 'disabled')), [false, false, false, true, false]);
  await run(() => call.reply({...before, marker: '7:2:v2'}));
  assert.ok(marked(id('tab.0')));
  assert.ok(!Reflect.get(native(id('tab.3')), 'disabled'));
});

test('a move on its way leaves the open History tab alone', async t => {
  t.mock.method(globalThis, 'fetch', async () => Response.json([]));
  const {id, tap, render} = await draw(t, play(view));
  await tap('tab.3');
  await render(play(view, {busy: true}));
  assert.ok(!Reflect.get(native(id('tab.3')), 'disabled'));
});
