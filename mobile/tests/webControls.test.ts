import 'react-native-web/dist/cjs/index.js';
import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
import {test} from 'node:test';
import {act, createElement as h, Fragment} from 'react';
import {draw} from './draw.ts';
import {guardNextPress} from '../src/turnDraft.ts';

const hooks = registerHooks({
  resolve(name, context, next) {
    return next(name === 'react-native' ? 'react-native-web/dist/cjs/index.js' : name, context);
  },
});
const {Control, Button} = await import('../src/UI.tsx');
test.after(() => hooks.deregister());

test('web controls expose the current state through the actual browser attributes', async t => {
  const {get} = await draw(t, h(Fragment, {},
    h(Control, {accessibilityRole: 'tab', accessibilityState: {selected: true}}),
    h(Control, {accessibilityRole: 'checkbox', accessibilityState: {checked: false}}),
    h(Control, {accessibilityRole: 'button', accessibilityState: {expanded: true}}),
    h(Button, {label: 'Draft', busy: true, onPress: () => assert.fail()})));
  assert.ok(get('[role="tab"][aria-selected="true"]'));
  assert.ok(get('[role="checkbox"][aria-checked="false"]'));
  assert.ok(get('[role="button"][aria-expanded="true"]'));
  assert.ok(get('[aria-label="Draft"][aria-busy="true"][aria-disabled="true"]'));
});

test('Enter activates a link or guarded choice once, and Space released over a link does nothing', async t => {
  const events: string[] = [];
  const {get} = await draw(t, h(Fragment, {},
    h(Control, {accessibilityRole: 'link', onPress: guardNextPress(() => events.push('History'))}),
    h(Control, {accessibilityRole: 'link', disabled: true, onPress: () => assert.fail()}),
    h(Control, {accessibilityRole: 'radio', onPress: guardNextPress(() => events.push('Heat'))})));
  const key = (node: HTMLElement, type: string, key: string, repeat = false) => {
    node.dispatchEvent(new window.KeyboardEvent(type, {bubbles: true, cancelable: true, key, repeat}));
  };
  const link = get('[role="link"]');
  const radio = get('[role="radio"]');
  await act(() => {
    key(radio, 'keydown', ' ');
    key(link, 'keyup', ' ');
    for (const node of [link, get('[role="link"][aria-disabled="true"]'), radio]) {
      node.focus();
      key(node, 'keydown', 'Enter');
      key(node, 'keydown', 'Enter', true);
      key(node, 'keyup', 'Enter');
    }
  });
  assert.deepEqual(events, ['History', 'Heat']);
});

test('a flat primary action forwards keydown, keyup and both edges of a press', async t => {
  const events: string[] = [];
  const {get} = await draw(t, h(Button, {label: 'Continue',
    onKeyDown: event => events.push('down ' + event.nativeEvent.key), onKeyUp: event => events.push('up ' + event.nativeEvent.key),
    onPressIn: () => events.push('in'), onPressOut: () => events.push('out'), onPress: () => events.push('press')}));
  const button = get('[aria-label="Continue"]');
  await act(() => {
    button.focus();
    button.dispatchEvent(new window.KeyboardEvent('keydown', {bubbles: true, key: ' '}));
    button.dispatchEvent(new window.KeyboardEvent('keyup', {bubbles: true, key: ' '}));
    button.click();
  });
  assert.deepEqual(events, ['in', 'down  ', 'up  ', 'out', 'press']);
});
