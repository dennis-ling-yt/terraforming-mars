import {startTransition} from 'react';
import {Platform} from 'react-native';

// Runs work the player is not waiting for in the background, and returns a function that cancels it.
//
// An iPhone builds all views on the thread that draws them. There the work waits, in milliseconds, until the screen
// the player asked for has been up for a moment.
export function afterScreen(work: () => void, wait = 150) {
  if (Platform.OS !== 'ios') {
    startTransition(work);
    return;
  }
  const timer = setTimeout(() => startTransition(work), wait);
  return () => clearTimeout(timer);
}
