import assert from 'node:assert/strict';
import {Swipes} from '../src/gameSwipes.ts';
import {native} from './draw.ts';

export function assertProtectedRow(row: Element) {
  const swipes = new Swipes();
  swipes.reader = false;
  swipes.windowWidth = 375;
  swipes.page = {index: 1, count: 4, select: () => assert.fail('changed tab')};
  const event = (x: number) => {
    const point = {identifier: 1, pageX: x, pageY: 180, timestamp: 1000 + x};
    return {nativeEvent: {...point, touches: [point]}, stopPropagation: () => assert.fail('blocked vertical scroll')};
  };
  const fire = (name: string, touch: object) => Reflect.get(swipes.handlers, name)(touch);
  const down = event(150);
  fire('onTouchStartCapture', down);
  Reflect.get(native(row), 'onTouchStart')(down);
  fire('onTouchStart', down);
  assert.equal(fire('onMoveShouldSetResponderCapture', event(250)), false);
}
