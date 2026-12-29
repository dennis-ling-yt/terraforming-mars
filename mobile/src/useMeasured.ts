import React from 'react';

const measured = new Map<string, unknown>();

// State for sizes that only layout can tell. A screen that is built again starts from the last ones, so nothing in it moves.
export function useMeasured<T>(key: string, initial: T) {
  const state = React.useState(() => measured.get(key) as T | undefined ?? initial);
  const [value] = state;
  React.useEffect(() => {
    measured.set(key, value);
  }, [key, value]);
  return state;
}
