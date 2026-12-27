import React from 'react';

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
