import React from 'react';
import {AccessibilityInfo, AppState, Clipboard, Platform} from 'react-native';

export const copyWords = {loading: undefined, copied: 'Copied', failed: 'Could not copy. Try again'};

async function put(text: string | Promise<string>, signal: AbortSignal) {
  if (Platform.OS !== 'web') {
    const value = await text;
    if (signal.aborted) return;

    // iOS can drop a copy from the background without a word.
    if (AppState.currentState === 'background') throw Error('In the background');
    Clipboard.setString(value);
  } else if (typeof text === 'string' || typeof ClipboardItem === 'undefined') {
    const value = typeof text === 'string' ? text : await text;
    if (!signal.aborted) await navigator.clipboard.writeText(value);
  } else {
    // Safari allows a copy only in the tap itself, so hand it the text before it is here.
    const blob = text.then(value => {
      if (signal.aborted) throw Error('Canceled');
      return new Blob([value], {type: 'text/plain'});
    });
    blob.catch(() => {});
    await navigator.clipboard.write([new ClipboardItem({'text/plain': blob})]);
  }
}

export function useCopyGame(load?: (signal: AbortSignal) => Promise<string>) {
  const [state, set] = React.useState<keyof typeof copyWords>();
  const loaded = React.useRef<string>(undefined);
  const request = React.useRef<AbortController>(undefined);
  React.useEffect(() => () => request.current?.abort(), []);
  React.useEffect(() => {
    if (state !== 'copied') return;
    const timer = setTimeout(() => set(undefined), 2000);
    return () => clearTimeout(timer);
  }, [state]);

  async function copy() {
    if (!load || state === 'loading') return;
    request.current?.abort();
    const {signal} = request.current = new AbortController();
    const end = (next: 'copied' | 'failed') => {
      if (signal.aborted) return;
      set(next);
      AccessibilityInfo.announceForAccessibility?.(copyWords[next]);
    };
    set('loading');
    try {
      // A second try copies what the first one loaded, still inside its own tap.
      const text = loaded.current ?? load(signal).then(value => {
        if (typeof value !== 'string' || !value) throw Error('Missing game text');
        loaded.current = value;
        return value;
      });
      await put(text, signal);
      end('copied');
    } catch {
      end('failed');
    }
  }
  return {state, copy};
}
