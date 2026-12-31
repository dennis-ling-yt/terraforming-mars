import assert from 'node:assert/strict';
import {native} from './draw.ts';

export const frames: Array<() => void> = [];
export class Value {
  current: number;
  constructor(value: number) {this.current = value;}
  setValue(value: number) {this.current = value;}
  interpolate({inputRange, outputRange, extrapolate}: {
    inputRange: number[]; outputRange: number[]; extrapolate: string;
  }) {
    assert.equal(extrapolate, 'clamp');
    return {value: this, inputRange, outputRange};
  }
  stopAnimation(read: (value: number) => void) {
    const frame = this.current;
    frames.push(() => read(frame));
  }
}
export const slides: Array<{from: number; to: number; stopped: boolean; frame: (progress: number) => void}> = [];
export function spring(value: Value, {toValue, stiffness, damping, mass, useNativeDriver}: {
  toValue: number; stiffness: number; damping: number; mass: number; useNativeDriver: boolean;
}) {
  assert.ok(useNativeDriver);

  // An overshoot past an end tab must stay inside the bar.
  assert.ok(damping / (2 * Math.sqrt(stiffness * mass)) > 0.8);
  const from = value.current;
  let done: ((result: {finished: boolean}) => void) | undefined;
  const slide = {from, to: toValue, stopped: false, frame(progress: number) {
    if (slide.stopped) return;
    value.setValue(from + (toValue - from) * progress);
    if (progress === 1) done?.({finished: true});
  }};
  return {start(callback?: typeof done) {done = callback; slides.push(slide);}, stop() {slide.stopped = true;}};
}

export function pillPosition(id: (name: string) => HTMLElement) {
  const {transform} = native(id('game.pill')).style as {transform?: Array<{translateX: number | Value}>};
  assert.ok(transform);
  const x = transform[0].translateX;
  return typeof x === 'number' ? x : x.current;
}

export function tabFrame(id: (name: string) => HTMLElement, index: number) {
  const tab = id('tab.' + index);
  const content = tab.firstElementChild!;
  assert.ok(content.contains(tab.querySelector('span')) && content.contains(tab.querySelector('u')));
  const {transform} = native(content).style as {transform?: Array<{translateY: number | ReturnType<Value['interpolate']>}>};
  assert.ok(transform);
  const lift = transform[0].translateY;
  if (typeof lift === 'number') return {lift, position: undefined};
  const {value, inputRange, outputRange} = lift;
  const position = value.current;
  const x = Math.max(inputRange[0], Math.min(position, inputRange.at(-1)!));
  const i = inputRange.findIndex((stop, i) => i > 0 && x <= stop);
  const progress = (x - inputRange[i - 1]) / (inputRange[i] - inputRange[i - 1]);
  return {position, lift: outputRange[i - 1] + progress * (outputRange[i] - outputRange[i - 1])};
}

export function levelTabs(frame: (index: number) => ReturnType<typeof tabFrame>) {
  assert.deepEqual([0, 1, 2, 4, 3].map(i => frame(i).lift), [0, 0, 0, 0, 0]);
}
