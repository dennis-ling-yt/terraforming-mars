import assert from 'node:assert/strict';
import {native} from './draw.ts';

export const frames: Array<() => void> = [];
export class Value {
  current: number;
  constructor(value: number) {this.current = value;}
  setValue(value: number) {this.current = value;}
  stopAnimation(read: (value: number) => void) {
    const frame = this.current;
    frames.push(() => read(frame));
  }
}

// The bubble stands at the sum of its slide and the gap it closes, within the bar.
export function add(a: Value, b: Value) {
  return {interpolate({inputRange, outputRange, extrapolate}: {inputRange: number[]; outputRange: number[]; extrapolate: string}) {
    assert.equal(extrapolate, 'clamp');
    assert.deepEqual(inputRange, outputRange);
    return {get current() {return Math.max(inputRange[0], Math.min(a.current + b.current, inputRange[1]));}};
  }};
}
export const slides: Array<{from: number; to: number; stopped: boolean; frame: (progress: number) => void}> = [];
export function timing(value: Value, {toValue, duration, useNativeDriver}: {
  toValue: number; duration: number; useNativeDriver: boolean;
}) {
  assert.ok(useNativeDriver && duration > 0);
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
  const {transform} = native(id('game.pill')).style as {transform?: Array<{translateX: number | {current: number}}>};
  assert.ok(transform);
  const x = transform[0].translateX;
  return typeof x === 'number' ? x : x.current;
}

export function tabFrame(id: (name: string) => HTMLElement, index: number) {
  const tab = id('tab.' + index);
  const content = tab.firstElementChild!;
  assert.ok(content.contains(tab.querySelector('span')) && content.contains(tab.querySelector('u')));
  const {transform} = native(id('game.pill')).style as {transform?: Array<{translateX: number | {current: number}}>};
  const x = transform?.[0].translateX;
  return {still: native(content).style.transform === undefined, position: typeof x === 'object' ? x.current : undefined};
}

// Only the bubble moves. The captions stand still.
export function levelTabs(frame: (index: number) => ReturnType<typeof tabFrame>) {
  assert.ok([0, 1, 2, 4, 3].every(i => frame(i).still));
}
