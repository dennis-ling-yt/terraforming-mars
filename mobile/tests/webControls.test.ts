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

const {useTurnPress} = await import('../src/gameSwipes.ts');

for (const [loss, space] of [['window blur', '34'], ['button blur', '33']]) {
  test('lost Space release after ' + loss + ' clears the pressed look until a fresh press', async t => {
    const answers: string[] = [];
    function Place({space}: {space: string}) {
      const submit = useTurnPress(() => answers.push(space));
      return h(Button, {label: 'Place', move: true, ...submit});
    }
    const {get, render} = await draw(t, h(Place, {space: '33'}));
    const button = get('[aria-label="Place"]');
    const key = (type: string, key: string, repeat = false) => button.dispatchEvent(
      new window.KeyboardEvent(type, {bubbles: true, cancelable: true, key, repeat}));
    const opacity = () => window.getComputedStyle(button).opacity;
    const normal = opacity();
    await act(() => {button.focus(); key('keydown', ' ');});
    const held = opacity();
    assert.notEqual(held, normal);
    await act(() => {
      if (loss === 'window blur') window.dispatchEvent(new window.Event('blur'));
      else button.blur();
    });
    assert.equal(opacity(), normal);
    await render(h(Place, {space}));
    await act(() => {
      button.focus();
      for (const repeat of [' ', 'Enter']) assert.equal(key('keydown', repeat, true), false);
    });
    assert.equal(document.activeElement, button);
    assert.equal(opacity(), normal);
    assert.deepEqual(answers, []);
    await act(() => {key('keydown', ' ');});
    assert.equal(opacity(), held);
    await act(() => {
      if (key('keyup', ' ')) button.click();
    });
    assert.equal(opacity(), normal);
    assert.deepEqual(answers, [space]);
  });
}

test('a repeated Space arriving on a different button never starts its pressed feedback', async t => {
  function Choice({label}: {label: string}) {
    return h(Button, {label, ...useTurnPress(() => assert.fail())});
  }
  const {get} = await draw(t, h(Fragment, {}, h(Choice, {label: 'First'}), h(Choice, {label: 'Second'})));
  const first = get('[aria-label="First"]');
  const second = get('[aria-label="Second"]');
  const normal = window.getComputedStyle(second).opacity;
  await act(() => {
    first.focus();
    first.dispatchEvent(new window.KeyboardEvent('keydown', {bubbles: true, key: ' '}));
    second.focus();
    second.dispatchEvent(new window.KeyboardEvent('keydown', {bubbles: true, key: ' ', repeat: true, cancelable: true}));
  });
  assert.equal(window.getComputedStyle(second).opacity, normal);
  await act(() => {
    if (second.dispatchEvent(new window.KeyboardEvent('keyup', {bubbles: true, key: ' ', cancelable: true}))) second.click();
  });
});

test('Place returns at normal brightness if Space was released while updates were delayed', async t => {
  const submit = t.mock.fn();
  function Place({delayed}: {delayed: boolean}) {
    const press = useTurnPress(submit, undefined, delayed);
    return h(Button, {label: 'Place', disabled: delayed, ...press});
  }
  const {get, render} = await draw(t, h(Place, {delayed: false}));
  const button = get('[aria-label="Place"]');
  const opacity = () => window.getComputedStyle(button).opacity;
  const normal = opacity();
  await act(() => {
    button.focus();
    button.dispatchEvent(new window.KeyboardEvent('keydown', {bubbles: true, key: ' '}));
  });
  assert.notEqual(opacity(), normal);
  await render(h(Place, {delayed: true}));
  await act(() => {document.body.dispatchEvent(new window.KeyboardEvent('keyup', {key: ' ', bubbles: true}));});
  await render(h(Place, {delayed: false}));
  assert.equal(opacity(), normal);
  assert.equal(submit.mock.callCount(), 0);
});

test('an outside focus ring leaves the link text and default control outline alone', async t => {
  const {get} = await draw(t, h(Fragment, {},
    h(Control, {accessibilityRole: 'link', accessibilityLabel: 'Standard projects', focusOffset: 2}),
    h(Control, {accessibilityRole: 'link', accessibilityLabel: 'View all activity'})));
  const projects = get('[aria-label="Standard projects"]');
  const activity = get('[aria-label="View all activity"]');
  const offset = (element: HTMLElement) => window.getComputedStyle(element).outlineOffset;
  const resting = offset(projects);
  await act(() => projects.focus());
  assert.equal(offset(projects), '2px');
  await act(() => activity.focus());
  assert.equal(offset(projects), resting);
  assert.equal(offset(activity), '-2px');
});
