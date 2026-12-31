import type {ActionEffect, ActivityEntry} from './game.ts';
import type {PlacementLink} from './presentation';

export function verifiedParts(entry: ActivityEntry) {
  return entry.parts?.map(p => p.text).join('') === entry.text ? entry.parts : undefined;
}

export function actorLine<T extends ActivityEntry>(entry: T, actor?: string): T {
  if (!actor || !entry.text.startsWith(actor + ' ')) return entry;
  const address = (text: string) => text.slice(actor.length + 1).replace(/^./, first => first.toUpperCase());
  const parts = verifiedParts(entry);
  const first = parts?.[0];
  if (first && (first.card || first.icon || !first.text.startsWith(actor + ' '))) return entry;
  return {...entry, text: address(entry.text), parts: parts?.map((p, i) => (i ? p : {...p, text: address(p.text)}))};
}

// `on` is the card that holds the resource, when the line has to name it.
export type Change = ActionEffect | {kind: 'resource'; player: string; unit: string; amount: number; on?: string};
export type Counted = Exclude<Change, {kind: 'tile'}>;

// Separate what an action changed overall from each tile it placed and from its effect on every other player.
export function splitEffects(effects: ReadonlyArray<Change>, actor?: string) {
  const tiles = effects.filter(e => e.kind === 'tile');
  const changes = effects.filter((e): e is Counted => e.kind !== 'tile');

  // The totals include placement bonuses. Show each bonus once, beside its tile.
  for (const {player, gains = []} of tiles) {
    for (const gain of gains) {
      const at = changes.findIndex(e => e.kind === gain.kind && 'player' in e && e.player === player &&
        (e.kind !== 'stock' || gain.kind === 'stock' && e.unit === gain.unit));
      const rest = (at < 0 ? 0 : changes[at].amount) - gain.amount;
      if (at < 0) changes.push({...gain, player, amount: rest});
      else changes[at] = {...changes[at], amount: rest};
    }
  }
  const own: Array<Counted> = [];
  const others = new Map<string, Array<Counted>>();
  for (const change of changes) {
    if (!change.amount) continue;
    if (!('player' in change) || change.player === actor) own.push(change);
    else others.set(change.player, [...(others.get(change.player) ?? []), change]);
  }
  return {costs: own.filter(e => e.kind === 'payment'), gains: own.filter(e => e.kind !== 'payment'), tiles, others: [...others]};
}

// Groups the changes that name a card by that card, and keeps the others apart.
export function byCard(changes: ReadonlyArray<Counted>) {
  const plain: Array<Counted> = [];
  const cards = new Map<string, Array<Counted>>();
  for (const change of changes) {
    if (change.kind !== 'resource' || !change.on) plain.push(change);
    else cards.set(change.on, [...(cards.get(change.on) ?? []), change]);
  }
  return {plain, cards: [...cards]};
}

// Reverse whole actions so their costs and results keep their original reading order.
export function newestFirst<T extends ActivityEntry & {actor?: string; kind?: string}>(entries: T[]) {
  const players = new Map<string | number, number[]>();
  const sections = new Set<number[]>();
  const attached = new Set<number>();
  let boundary = entries.length;
  for (let i = entries.length - 1; i >= 0; i--) {
    const entry = entries[i];
    const key = entry.actor ?? entry.history?.actor ?? i;
    const rows = players.get(key) ?? [];
    if (!rows.length) players.set(key, rows);
    rows.push(i);
    if (!entry.history?.action && (entry.kind === 'change' ||
        (entry.actor && !entry.kind && / gained \d+ .+ from /.test(entry.text)))) continue;
    sections.add(rows);

    // An unassigned gain can belong to the last player who acted, or be a rival's passive gain.
    for (let j = i + 1; j < boundary; j++) {
      const gain = entries[j];
      if ((gain.actor ?? gain.history?.actor) === key) attached.add(j);
    }
    boundary = i;
  }
  for (const rows of players.values()) sections.add(rows);

  // Other players' triggers can appear between a play and its results.
  return Array.from(sections).flatMap(rows => {
    const ordered: T[] = [];
    for (let start = 0; start < rows.length;) {
      let end = start;
      while (end + 1 < rows.length) {
        const current = entries[rows[end]];
        const {action, role} = current.history ?? {};
        const previous = entries[rows[end + 1]];
        if (role === 'action') break;
        if (action) {
          if (previous.history?.action !== action) break;
        } else if (!attached.has(rows[end])) break;
        end++;
      }
      for (let i = end; i >= start; i--) ordered.push(entries[rows[i]]);
      start = end + 1;
    }
    return ordered;
  });
}

type Group<T> = {key: number; root: T; results: T[]};

export function groups<T extends ActivityEntry>(entries: readonly T[]) {
  const list: Group<T>[] = [];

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

// One list for every row without a tile, so an unchanged row compares equal.
const noTiles: PlacementLink[] = [];

// Keep the exact placement event for navigation. A reoccupied hex must never open a later tile.
export function actionRows<T extends ActivityEntry>(entries: T[]) {
  const tiles = new Map<string, PlacementLink[]>();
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
    return action && tiles.get(action) || (tile ? [tile] : noTiles);
  }};
}
