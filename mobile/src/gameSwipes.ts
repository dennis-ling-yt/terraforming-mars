import React from 'react';
import type {GestureResponderEvent, KeyDownEvent, KeyUpEvent, LayoutChangeEvent, NativeTouchEvent} from 'react-native';
import {type Cover, CurrentCover, useCoverVisit} from './cover.ts';
import type {Off} from './UI';
import {pointerPress, pressContact, pressGuard, pressStart} from './turnDraft.ts';

const intent = 12;

function movedFrom(start: NativeTouchEvent, touch: NativeTouchEvent) {
  return Math.abs(touch.pageX - start.pageX) >= intent || Math.abs(touch.pageY - start.pageY) >= intent;
}

type Route = {index: number; count: number; select: (index: number) => void; pair?: string};
type TabMotion = {move: (distance: number) => void; follow: (x: number) => void; finish: (changing: boolean) => void; snap: () => void};

// The left edge of the first tab on the page and the width of each tab.
type Track = {left: number; step: number};
type Drag = {start: NativeTouchEvent; route: Route; width: number; motion?: TabMotion; track?: Track;
  state: 'waiting' | 'requested' | 'claimed'};

export const GameSwipes = React.createContext<Swipes | undefined>(undefined);

// ScrollView must still see the start to take over a vertical drag.
const protectedStarts = new WeakSet<NativeTouchEvent>();

export function keepTouch(event: GestureResponderEvent) {
  protectedStarts.add(event.nativeEvent);
}

// With `retire`, a callback saved before something covered the screen stays dead after it returns.
// That renders the component each time, so only controls that send, pay or undo ask for it.
export function usePressVisit(action?: object | string, off: Off = false, retire = false) {
  const covered = !!off;
  const cover = React.useContext(CurrentCover);
  const returned = useCoverVisit(retire);
  const visit = React.useMemo(() => {
    const state = {shown: false};
    return {state, get live() {return state.shown && !cover?.covered;}};
  }, [covered, action, cover, returned]);
  React.useLayoutEffect(() => {
    visit.state.shown = !covered;
    return () => {visit.state.shown = false;};
  }, [visit, covered]);
  return visit;
}

export function useTurnPress(press?: (event: GestureResponderEvent, began?: number) => void, action?: object, off: Off = false) {
  const covered = !!off;
  const web = typeof window !== 'undefined' && typeof window.KeyboardEvent === 'function';
  const visit = usePressVisit(action, covered, !covered);
  const [pressCanceled, setPressCanceled] = React.useState(false);
  const start = React.useRef<(ReturnType<typeof pressContact> & {visit: typeof visit}) | undefined>(undefined);
  const release = React.useCallback(() => {
    const contact = start.current;
    if (!contact?.keyboard) return;

    // Enter can click repeatedly before keyup. Space clicks once after release.
    if (contact.enter) start.current = undefined;
    else setTimeout(() => {
      if (start.current === contact) start.current = undefined;
    }, 0);
  }, []);
  const cancelKey = React.useCallback(() => {
    if (!start.current?.keyboard) return;
    start.current = undefined;

    // Pressable can keep its pressed style indefinitely if focus moves before keyup.
    setPressCanceled(true);
  }, []);
  React.useLayoutEffect(() => {
    // Keep the original visit so a queued click cannot confirm a choice after returning.
    if (web && !visit.live && start.current?.keyboard) setPressCanceled(true);
  }, [visit, web]);
  React.useEffect(() => {
    if (!web) return;

    // React Native Web skips press-out when Space is released outside a button.
    function keyUp(event: KeyboardEvent) {
      if ((event.key === ' ' || event.key === 'Spacebar') && !start.current?.enter) release();
    }
    document.addEventListener('keyup', keyUp, true);
    window.addEventListener('blur', cancelKey);
    return () => {
      document.removeEventListener('keyup', keyUp, true);
      window.removeEventListener('blur', cancelKey);
    };
  }, [cancelKey, release, web]);

  // After a canceled Space, the next keydown can arrive without press-in.
  function onKeyDown(event: KeyDownEvent) {
    const {key, repeat} = event.nativeEvent;
    if (!visit.live || (key !== 'Enter' && key !== ' ' && key !== 'Spacebar')) return;
    if (repeat) {
      if (pressCanceled || !start.current?.keyboard) event.preventDefault();
      return;
    }
    if (pressCanceled) setPressCanceled(false);
    start.current = {time: event.timeStamp, keyboard: true, enter: key === 'Enter', visit};
  }

  // A Space held through a window switch can still click on release.
  function onKeyUp(event: KeyUpEvent) {
    const {key} = event.nativeEvent;
    if ((key === ' ' || key === 'Spacebar') && (pressCanceled || !start.current?.keyboard)) event.preventDefault();
  }

  return {
    ...(web && {onKeyDown, onKeyUp, onBlur: cancelKey, pressCanceled}),
    onPressIn(event: GestureResponderEvent) {
      if (!visit.live) return;

      // A stray repeat can start Pressable feedback after a drag ended without a click.
      if ('repeat' in event.nativeEvent && event.nativeEvent.repeat) {
        if (!pressCanceled) setPressCanceled(true);
        return;
      }
      if (pressCanceled) setPressCanceled(false);
      start.current = {...pressContact(event), visit};
    },
    onPressOut: release,
    onPress(event: GestureResponderEvent) {
      if (!visit.live) return;
      const contact = start.current;
      if (!contact?.enter) start.current = undefined;
      if (contact && contact.visit !== visit && (contact.keyboard || !event || pointerPress(event))) return;
      press?.(event, event && pressStart(event, contact));
    },
  };
}

export function useTap(press?: (event: GestureResponderEvent) => void) {
  const swipes = React.useContext(GameSwipes);
  if (!swipes || !press) return press;
  return (event: GestureResponderEvent) => {
    if (swipes.dragged(event)) return;
    swipes.cancel();
    press(event);
  };
}

// A local switch owns both directions even at the end of its range.
export function useSwipePair(second: boolean, select: (second: boolean) => void) {
  const swipes = React.useContext(GameSwipes);
  const pair = React.useId();
  const width = React.useRef(0);
  React.useLayoutEffect(() => () => swipes?.cancelPair(pair), [swipes, pair, second]);
  if (!swipes) return;
  return {
    onLayout(event: LayoutChangeEvent) {
      width.current = event.nativeEvent.layout.width;
      swipes.cancelPair(pair);
    },
    onTouchStart(event: GestureResponderEvent) {
      keepTouch(event);
      swipes.begin(event, {pair, index: Number(second), count: 2, select: i => select(i === 1)}, width.current);
    },
  };
}

export class Swipes {
  page?: Route;
  motion?: TabMotion;
  active = true;
  blocked = false;
  under?: Cover;
  reader = true;
  windowWidth = 0;
  // Highlights the tab under a finger sliding along the bar.
  hover?: (index?: number) => void;
  private pageWidth = 0;
  private drag?: Drag;
  private contact?: NativeTouchEvent;
  private repeat?: number;
  private end?: number;
  private moved = false;

  cancel = () => this.finish(false);

  cancelPair(pair: string) {
    if (this.drag?.route.pair === pair) this.cancel();
  }

  interrupt = () => {
    this.drag = undefined;
    this.hover?.();
    this.motion?.snap();
  };

  finish(changing: boolean) {
    const drag = this.drag;
    this.drag = undefined;
    if (drag?.track) this.hover?.();
    drag?.motion?.finish(changing);
  }

  begin = ({nativeEvent: start}: GestureResponderEvent, route = this.page, width?: number, track?: Track) => {
    if (!this.page || !route || !this.active || this.blocked || this.under?.covered || this.reader || this.repeat === start.timestamp ||
        start.touches.length !== 1 || start.pageX < 24 || start.pageX > this.windowWidth - 24) return;
    this.drag = {start, route, width: width || this.pageWidth || this.windowWidth,
      track, state: 'waiting', motion: track || route === this.page ? this.motion : undefined};
  };

  // A button can still receive a press after a drag inside its bounds.
  dragged(event: GestureResponderEvent) {
    const touch = event?.nativeEvent;
    const start = this.contact;
    if (!start || touch?.identifier === undefined || touch.timestamp < start.timestamp ||
        this.end !== undefined && this.end !== touch.timestamp) return false;
    return !!touch.touches?.length || this.moved || movedFrom(start, touch);
  }

  handlers = {
    onLayout: ({nativeEvent}: LayoutChangeEvent) => {
      this.interrupt();
      this.pageWidth = nativeEvent.layout.width;
    },
    onStartShouldSetResponderCapture: (event: GestureResponderEvent) => {
      if (!pressGuard.captureRepeat(event)) return false;
      this.repeat = event.nativeEvent.timestamp;
      this.cancel();
      return true;
    },
    onTouchStartCapture: ({nativeEvent}: GestureResponderEvent) => {
      this.cancel();
      this.moved = nativeEvent.touches.length !== 1;
      this.contact = nativeEvent;
      this.end = undefined;
    },
    onTouchStart: (event: GestureResponderEvent) => {
      if (!protectedStarts.has(event.nativeEvent)) this.begin(event);
    },
    onResponderStart: ({nativeEvent}: GestureResponderEvent) => {
      if (nativeEvent.touches.length > 1) this.cancel();
    },
    onTouchMoveCapture: ({nativeEvent}: GestureResponderEvent) => {
      if (nativeEvent.touches.length !== 1) {
        this.moved = true;
        this.cancel();
      }
      if (this.contact && movedFrom(this.contact, nativeEvent)) this.moved = true;
    },
    onTouchEndCapture: ({nativeEvent}: GestureResponderEvent) => {
      if (!this.contact || nativeEvent.timestamp < this.contact.timestamp) return;
      if (!nativeEvent.touches.length) this.end = nativeEvent.timestamp;
      if (this.drag?.state !== 'claimed') this.cancel();
    },
    onTouchCancel: this.cancel,
    onMoveShouldSetResponderCapture: ({nativeEvent}: GestureResponderEvent) => {
      const drag = this.drag;
      if (!drag || drag.state !== 'waiting' || !this.matches(nativeEvent, drag)) return false;
      const dx = Math.abs(nativeEvent.pageX - drag.start.pageX);
      const dy = Math.abs(nativeEvent.pageY - drag.start.pageY);
      if (Math.max(dx, dy) < intent) return false;
      if (dx < 1.5 * dy) {
        this.cancel();
        return false;
      }
      drag.state = 'requested';
      this.moved = true;
      return true;
    },
    onResponderGrant: ({nativeEvent}: GestureResponderEvent) => {
      const drag = this.drag;
      if (drag?.state !== 'requested' || !this.matches(nativeEvent, drag)) return;
      drag.state = 'claimed';
      this.follow(drag, nativeEvent);
    },
    onResponderReject: this.cancel,
    onResponderTerminate: this.cancel,
    onResponderMove: ({nativeEvent}: GestureResponderEvent) => {
      const drag = this.drag;
      if (drag?.state === 'claimed' && this.matches(nativeEvent, drag)) {
        this.follow(drag, nativeEvent);
      }
    },
    onResponderRelease: ({nativeEvent}: GestureResponderEvent) => {
      const drag = this.drag;
      if (drag?.state !== 'claimed' || !this.matches(nativeEvent, drag, 0)) return;
      if (drag.track) {
        const under = this.slot(drag, nativeEvent);
        if (under !== drag.route.index) drag.route.select(under);
        return this.cancel();
      }
      const dx = drag.start.pageX - nativeEvent.pageX;
      const next = drag.route.index + Math.sign(dx);
      if (Math.abs(dx) >= Math.min(80, Math.max(44, drag.width / 5)) && next >= 0 && next < drag.route.count) {
        drag.route.select(next);
      }
      this.cancel();
    },
  };

  // The tab under the finger, or the nearest one past either end.
  private slot({track, route}: Drag, {pageX}: NativeTouchEvent) {
    return track ? Math.max(0, Math.min(route.count - 1, Math.floor((pageX - track.left) / track.step))) : route.index;
  }

  // A page drag moves the selection with the page. A drag along the bar keeps it under the finger.
  private follow(drag: Drag, event: NativeTouchEvent) {
    const {track, route, motion} = drag;
    if (!track) return motion?.move(drag.start.pageX - event.pageX);
    this.hover?.(this.slot(drag, event));
    motion?.follow(Math.max(0, Math.min((route.count - 1) * track.step, event.pageX - track.left - track.step / 2)));
  }

  private matches(event: NativeTouchEvent, {start}: Drag, fingers = 1) {
    if (event.timestamp < start.timestamp) return false;
    if (event.touches.length === fingers && event.identifier === start.identifier) return true;
    this.cancel();
    return false;
  }
}
