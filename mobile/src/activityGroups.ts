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

// The actor comes from the visible event, never from parsing a player's name.
export function shortLine(entry: ActivityEntry, actor?: string): ActivityEntry {
  if (!actor || !entry.history?.action || entry.private || !entry.text.startsWith(actor + ' ')) return entry;
  const strip = (text: string) => text.slice(actor.length + 1).replace(/^./, first => first.toUpperCase());
  const first = entry.parts?.[0];
  if (first && (first.card || first.icon || !first.text.startsWith(actor + ' '))) return entry;
  return {...entry, text: strip(entry.text), parts: entry.parts?.map((p, i) => (i ? p : {...p, text: strip(p.text)}))};
}

// Server sequence is authoritative even when multiple effects have the same
// timestamp. Keep the original action numbers when reading a turn backwards.
export function newestFirst(entries: ActivityEntry[]) {
  return groups(entries).map(group => ({
    ...group,
    actions: group.actions.slice().reverse().map(events => events.slice().reverse()),
  }));
}
