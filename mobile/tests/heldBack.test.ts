import assert from 'node:assert/strict';
import {test} from 'node:test';
import {act, createElement as h} from 'react';
import {draw, native} from './draw.ts';
import type {PlayerView} from '../src/game.ts';

const {GameHeader} = await import('../src/GameHeader.tsx');
const {MoveActions} = await import('../src/PlayForm.tsx');
const {pressGuard} = await import('../src/turnDraft.ts');

function contact(startTimeStamp: number, timestamp: number, pageX: number) {
  return {nativeEvent: {identifier: 0, timestamp, pageX, pageY: 40}, touchHistory: {touchBank: [{startTimeStamp}]}};
}

test('re-entering the arrow cannot turn a held repeat into an exit', async t => {
  const view = {players: [] as PlayerView['players'], game: {generation: 2, gameOptions: {}}, thisPlayer: {color: 'blue'}} as PlayerView;
  const exit = t.mock.fn();
  const header = (stepBack?: {label: string; back: () => void}) =>
    h(GameHeader, {title: 'Game', view, player: view.thisPlayer, busy: false, onBack: exit, stepBack});
  const back = t.mock.fn();
  const {get, render} = await draw(t, header({label: 'Back to actions', back}));
  await act(() => Reflect.get(native(get('[aria-label="Back to actions"]')), 'onPress')(contact(950, 1000, 18)));
  assert.equal(back.mock.callCount(), 1);
  await render(header());
  const arrow = native(get('[aria-label="Back to games"]'));
  const enter = Reflect.get(arrow, 'onPressIn');
  const release = Reflect.get(arrow, 'onPress');
  enter(contact(1100, 1100, 53));
  enter(contact(1100, 1360, 53));
  release(contact(1100, 1370, 53));
  assert.equal(exit.mock.callCount(), 0);
  enter(contact(1500, 1500, 53));
  release(contact(1500, 1550, 53));
  assert.equal(exit.mock.callCount(), 1);
});

test('a held repeat cannot restart a preview and an accepted press guards from release', async t => {
  const submit = t.mock.fn();
  const {id} = await draw(t, h(MoveActions, {busy: false, clearance: 0, label: 'Continue', onPress: submit}));
  const release = Reflect.get(native(id('turn.submit')), 'onPress');
  pressGuard.record(1000, {pageX: 18, pageY: 40}, 'action');
  release(contact(1100, 1360, 210));
  assert.equal(submit.mock.callCount(), 0);
  release(contact(1500, 1900, 210));
  release(contact(2000, 2050, 210));
  assert.equal(submit.mock.callCount(), 1);
  pressGuard.record(2300, {pageX: 18, pageY: 40}, 'target');
  release(contact(2400, 2450, 210));
  assert.equal(submit.mock.callCount(), 2);
});

test('abandoning a second touch does not consume the next accessibility click', async t => {
  const view = {players: [] as PlayerView['players'], game: {generation: 2, gameOptions: {}}, thisPlayer: {color: 'blue'}} as PlayerView;
  const exit = t.mock.fn();
  const {PressGuard} = await import('../src/turnDraft.ts');
  const lastStep = new PressGuard();
  lastStep.record(1000);
  const {get} = await draw(t, h(GameHeader, {title: 'Game', view, player: view.thisPlayer, busy: false, onBack: exit, lastStep}));
  const arrow = native(get('[aria-label="Back to games"]'));
  Reflect.get(arrow, 'onPressIn')(contact(1100, 1100, 53));
  Reflect.get(arrow, 'onPress')({nativeEvent: {timestamp: 1600}});
  assert.equal(exit.mock.callCount(), 1);
});

test('a web click without touch history still guards from press-in', async t => {
  const submit = t.mock.fn();
  const {id} = await draw(t, h(MoveActions, {busy: false, clearance: 0, label: 'Continue', onPress: submit}));
  const button = native(id('turn.submit'));
  const click = (timeStamp: number) => ({nativeEvent: {timeStamp, pageX: 210, pageY: 510, detail: 1}});
  pressGuard.record(3000, {pageX: 18, pageY: 40}, 'action');
  Reflect.get(button, 'onPressIn')?.(click(3100));
  Reflect.get(button, 'onPress')(click(3400));
  assert.equal(submit.mock.callCount(), 0);
  Reflect.get(button, 'onPressIn')?.(click(3500));
  Reflect.get(button, 'onPress')(click(3600));
  assert.equal(submit.mock.callCount(), 1);
});

test('a held press with a touch history does not require page coordinates', async () => {
  const {pressStart} = await import('../src/turnDraft.ts');
  const held = {nativeEvent: {timestamp: 1400, identifier: 0}, touchHistory: {touchBank: [{startTimeStamp: 1100}]}};
  assert.equal(Reflect.apply(pressStart, undefined, [held]), 1100);
});

test('a held Space key cannot restart a preview on web', async t => {
  const submit = t.mock.fn();
  const {id} = await draw(t, h(MoveActions, {busy: false, clearance: 0, label: 'Continue', onPress: submit}));
  const button = native(id('turn.submit'));
  pressGuard.record(4000, {pageX: 18, pageY: 40}, 'action');
  Reflect.get(button, 'onPressIn')({nativeEvent: {key: ' ', timeStamp: 4100}});
  Reflect.get(button, 'onPress')({nativeEvent: {timeStamp: 4400, detail: 0, pageX: 0, pageY: 0}});
  assert.equal(submit.mock.callCount(), 0);
});
