import React from 'react';
import {AccessibilityInfo, Clipboard, Platform} from 'react-native';

export const copyFailure = 'Could not copy. Try again';

async function put(text: string | Promise<string>, signal: AbortSignal) {
  if (Platform.OS !== 'web') {
    const value = await text;
    if (!signal.aborted) Clipboard.setString(value);
  } else if (typeof text === 'string' || typeof ClipboardItem === 'undefined') {
    const value = typeof text === 'string' ? text : await text;
    if (!signal.aborted) await navigator.clipboard.writeText(value);
  } else {
    // Safari allows a copy only in the tap itself, so hand it the text before it is here.
    await navigator.clipboard.write([new ClipboardItem({'text/plain': text.then(value => {
      if (signal.aborted) throw Error('Canceled');
      return new Blob([value], {type: 'text/plain'});
    })})]);
  }
}

export function useCopyGame(load?: (signal: AbortSignal) => Promise<string>) {
  const [state, set] = React.useState<'loading' | 'copied' | 'failed'>();
  const loaded = React.useRef<string>(undefined);
  const request = React.useRef<AbortController>(undefined);
  React.useEffect(() => () => request.current?.abort(), []);
  React.useEffect(() => {
    if (state !== 'copied') return;
    const timer = setTimeout(() => set(undefined), 2000);
    return () => clearTimeout(timer);
  }, [state]);

  async function copy() {
    if (!load) return;
    request.current?.abort();
    const {signal} = request.current = new AbortController();
    const end = (next: 'copied' | 'failed', spoken: string) => {
      if (signal.aborted) return;
      set(next);
      AccessibilityInfo.announceForAccessibility?.(spoken);
    };
    set('loading');
    try {
      // A second try copies what the first one loaded, still inside its own tap.
      const text = loaded.current ?? load(signal).then(value => loaded.current = value);
      if (typeof text !== 'string') text.catch(() => {});
      await put(text, signal);
      end('copied', 'Copied');
    } catch {
      end('failed', copyFailure);
    }
  }
  return {state, copy};
}
