import type {ActivityEntry} from './game.ts';

type Group = {key: string; actions: ActivityEntry[][]; latest: ActivityEntry};

export function groups(entries: ActivityEntry[]) {
  const list: Group[] = [];
  // Input is newest first. Only consecutive, explicitly recorded actions may fold.
  for (let i = entries.length - 1; i >= 0; i--) {
    const entry = entries[i];
    const {turn, actor, action} = entry.history ?? {};
    const previous = list.at(-1);
    const before = previous?.latest.history;
    const groupable = !entry.private && turn && actor && action;
    if (
      groupable &&
      previous &&
      !previous.latest.private &&
      before?.action &&
      before.turn === turn &&
      before.actor === actor &&
      (action === before.action || previous.actions.length < 2)
    ) {
      if (action === before.action) previous.actions.at(-1)!.push(entry);
      else previous.actions.push([entry]);
      previous.latest = entry;
    } else {
      list.push({
        key: JSON.stringify([turn, actor, action, entries.length - i]),
        actions: [[entry]],
        latest: entry,
      });
    }
  }
  return list.reverse();
}

// Server sequence is authoritative even when multiple effects have the same
// timestamp.
export function newestFirst(entries: ActivityEntry[]) {
  return groups(entries).map(group => ({
    ...group,
    actions: group.actions.slice().reverse().map(events => events.slice().reverse()),
  }));
}
