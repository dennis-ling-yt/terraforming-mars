import React from 'react';
import {AccessibilityInfo} from 'react-native';

// True inside a screen that something else covers. Card sheets there close, and nothing takes focus.
export const Covered = React.createContext(false);

export const CardSearch = React.createContext<{active: boolean; change: (active: boolean) => void} | undefined>(undefined);

// True on Turn while it shows the viewer's Drafted cards.
export const DraftedShown = React.createContext(false);

export const SheetVisibility = React.createContext<((visible: boolean) => void) | undefined>(undefined);

export type StepBack = {label: string; back: () => void; path?: string};
export const PublishBack = React.createContext<((step?: StepBack) => void) | undefined>(undefined);

// Only the visible form owns the arrow. Keep its callback current without republishing on every edit.
export function useStepBack(step?: StepBack) {
  const publish = React.useContext(PublishBack);
  const current = React.useRef<StepBack>(undefined);
  React.useLayoutEffect(() => {
    current.current = step;
    return () => {current.current = undefined;};
  });
  const label = step?.label;
  const path = step?.path;
  React.useLayoutEffect(() => {
    if (!publish || !label) return;
    publish({label: label === 'Cancel' ? 'Back to actions' : label, path, back: () => current.current?.back()});
    return () => publish(undefined);
  }, [publish, label, path]);
}

export function preference(event: 'screenReaderChanged' | 'reduceMotionChanged' | 'reduceTransparencyChanged',
  read: () => Promise<boolean>, update: (value: boolean) => void) {
  if (typeof read !== 'function') return;
  let active = true;
  let pending = true;
  function apply(value: boolean) {
    if (!active) return;
    pending = false;
    update(value);
  }
  let handle;
  try {
    handle = AccessibilityInfo?.addEventListener?.(event, apply);
  } catch {
    return;
  }
  if (!handle) return;

  // A change received during the initial read is newer than the answer.
  void Promise.resolve().then(read).catch(() => true).then(value => {
    if (pending) apply(value);
  });
  return () => {
    active = false;
    handle.remove();
  };
}
