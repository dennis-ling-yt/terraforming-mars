import type {ActivityEntry} from './game.ts';
import type {PlacementLink} from './presentation';

export function verifiedParts(entry: ActivityEntry) {
  return entry.parts?.map(p => p.text).join('') === entry.text ? entry.parts : undefined;
}

export function actorLine<T extends ActivityEntry>(entry: T, actor?: string): T {
  if (!actor || entry.private || !entry.text.startsWith(actor + ' ')) return entry;
  const address = (text: string) => text.slice(actor.length + 1).replace(/^./, first => first.toUpperCase());
  const parts = verifiedParts(entry);
  const first = parts?.[0];
  if (first && (first.card || first.icon || !first.text.startsWith(actor + ' '))) return entry;
  return {...entry, text: address(entry.text), parts: parts?.map((p, i) => (i ? p : {...p, text: address(p.text)}))};
}

// Reverse whole actions so their costs and results keep their original reading order.
export function newestFirst<T extends ActivityEntry & {actor?: string; kind?: string}>(entries: T[]) {
  const players = new Map<string | number, T[]>();
  for (let end = entries.length; end > 0;) {
    let start = end - 1;
    const last = entries[start];
    const actor = last.actor ?? last.history?.actor;
    while (start && actor) {
      const current = entries[start];
      const {action, turn, role} = current.history ?? {};
      const previous = entries[start - 1];
      if (role === 'action' || (previous.actor ?? previous.history?.actor) !== actor) break;
      if (action && turn) {
        if (previous.history?.action !== action || previous.history.turn !== turn) break;
      } else if (current.kind !== 'change') break;
      start--;
    }
    const key = actor ?? end;
    const rows = players.get(key) ?? [];
    for (let i = start; i < end; i++) rows.push(entries[i]);
    players.set(key, rows);
    end = start;
  }
  return Array.from(players.values()).flat();
}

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

// Keep the exact placement event for navigation. A reoccupied hex must never open a later tile.
export function actionRows<T extends ActivityEntry>(entries: T[]) {
  const tiles = new Map<string, PlacementLink[]>();
  const empty: PlacementLink[] = [];
  const measured = new Set<string>();
  const incomplete = new Set<string>();
  const placements = new Set<string>();
  function identity(entry: ActivityEntry) {
    const {actor, action} = entry.history ?? {};
    return entry.private === false && actor && action ? JSON.stringify([actor, action]) : undefined;
  }
  for (const entry of entries) {
    const {effects, tile, role} = entry.history ?? {};
    const action = identity(entry);
    if (!action) continue;
    if (effects) measured.add(action);
    else if (role === 'action') incomplete.add(action);
    for (const effect of effects ?? []) {
      if (effect.kind === 'tile') placements.add(action + ':' + effect.space);
    }
    if (tile) tiles.set(action, [...(tiles.get(action) ?? []), tile]);
  }
  const rows = entries.filter(entry => {
    const h = entry.history;
    if (!h || h.effects || h.role === 'action') return true;
    const action = identity(entry);
    if (!action) return true;
    if (h.tile) return !placements.has(action + ':' + h.tile.id);
    return !measured.has(action) || incomplete.has(action) || (!h.counted && h.role !== 'result');
  });
  return {rows, links(entry: ActivityEntry) {
    const action = identity(entry);
    const tile = entry.history?.tile;
    return action && tiles.get(action) || (tile ? [tile] : empty);
  }};
}
