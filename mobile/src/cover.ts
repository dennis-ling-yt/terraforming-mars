import React from 'react';

// Tells the presses inside a screen whether something covers it.
// They ask as they happen, so covering a screen renders none of its controls.
export class Cover {
  private on: boolean;
  private changes = 0;
  private readonly outer: ReadonlyArray<Cover>;
  private readonly listeners = new Set<() => void>();

  constructor(on = false, outer: ReadonlyArray<Cover> = []) {
    this.on = on;
    this.outer = outer;
  }

  get covered(): boolean {
    return this.on || this.outer.some(cover => cover.covered);
  }

  // A press that began before the screen was covered must not finish after it returns.
  get visit(): number {
    return this.outer.reduce((sum, cover) => sum + cover.visit, this.changes);
  }

  set(on: boolean) {
    if (this.on === on) return;
    this.on = on;
    this.changes++;
    this.notify();
  }

  protected notify() {
    for (const listener of [...this.listeners]) listener();
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    const outer = this.outer.map(cover => cover.subscribe(listener));
    return () => {
      this.listeners.delete(listener);
      outer.forEach(stop => stop());
    };
  };
}

// Covers a part that folds away. Presses there open nothing, and what is already open from it stays.
export class Fold extends Cover {
  protected override notify() {}
}

const Drawn = React.createContext(false);
export const CurrentCover = React.createContext<Cover | undefined>(undefined);

// Covers the whole game once the player has left it. Nothing more is prepared there.
export const LeftGame = React.createContext(new Cover());

// Returns `state`, or what was last drawn from it once the player has left the game.
export function useUntilLeft<T>(state: T) {
  const left = React.useContext(LeftGame);
  const last = React.useRef(state);
  const drawn = left.covered ? last.current : state;
  React.useLayoutEffect(() => {last.current = drawn;});
  return drawn;
}

// Marks a covered screen. Card sheets there close, and nothing takes focus.
// `by` covers the same screen without rendering it, so nothing there may be drawn from it.
export function Covered({value, by, children}: {value: boolean; by?: Cover; children?: React.ReactNode}) {
  const outer = React.useContext(CurrentCover);
  const drawn = React.useContext(Drawn);
  const cover = React.useMemo(() => new Cover(value, [outer, by].filter(item => !!item)), [outer, by]);
  React.useLayoutEffect(() => cover.set(value), [cover, value]);
  return React.createElement(Drawn, {value: drawn || value}, React.createElement(CurrentCover, {value: cover}, children));
}

// For a component that looks different while covered. A press needs only `CurrentCover`.
export function useCovered() {
  return React.useContext(Drawn);
}

export function useCover(cover: Cover) {
  return React.useSyncExternalStore(cover.subscribe, () => cover.covered);
}

export function useCoverVisit(on: boolean) {
  const cover = React.useContext(CurrentCover);
  return React.useSyncExternalStore(on && cover ? cover.subscribe : never, () => on && cover ? cover.visit : 0);
}

const never = () => () => {};

// Closes a sheet or menu when something covers the screen it belongs to.
export function useCloseCovered(open: boolean, close: () => void) {
  const cover = React.useContext(CurrentCover);
  React.useLayoutEffect(() => {
    if (!open || !cover) return;
    const check = () => {if (cover.covered) close();};
    check();
    return cover.subscribe(check);
  }, [open, cover]);
}

// Keeps one identity while always running the body of the latest render, as a press on a fresh render would.
export function useLatest<A extends Array<unknown>, R>(body: (...args: A) => R) {
  const current = React.useRef(body);
  React.useInsertionEffect(() => {current.current = body;});
  return React.useCallback((...args: A) => current.current(...args), []);
}
