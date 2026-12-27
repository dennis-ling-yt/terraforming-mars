import type {ActivityEntry} from './game.ts';

type Group = {key: number; root: ActivityEntry; results: ActivityEntry[]};

export function groups(entries: readonly ActivityEntry[]) {
  const list: Group[] = [];

  // Count from the oldest visible event so prepends never renumber existing actions.
  for (let i = entries.length - 1; i >= 0; i--) {
    const entry = entries[i];
    const {turn, actor, action, role} = entry.history ?? {};
    const previous = list.at(-1);
    const start = previous?.root.history;
    if (
      previous && previous.root.private === false && start?.role === 'action' &&
      entry.private === false && role === 'result' &&
      typeof turn === 'string' && turn && turn === start.turn &&
      typeof actor === 'string' && actor && actor === start.actor &&
      typeof action === 'string' && action && action === start.action
    ) {
      previous.results.push(entry);
    } else {
      list.push({key: entries.length - i, root: entry, results: []});
    }
  }
  for (const group of list) group.results.reverse();
  return list.reverse();
}
