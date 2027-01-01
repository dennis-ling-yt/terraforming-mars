import {byType, orderCards, type ActionStatus, type CardOrder} from './cardGuide.ts';
import type {Card} from './game.ts';
import type {Info} from './cards.ts';

export type CardGroup = 'all' | 'actions' | 'ready' | 'used';
export type Filters = {tags: string[]; query: string; group: CardGroup; order: CardOrder | 'type'};
export const defaults: Filters = {tags: [], query: '', group: 'all', order: 'original'};
export const handDefaults: Filters = {...defaults, order: 'type'};
type Item = {card: Card; info: Info; tags?: string[]; ready: boolean; status?: ActionStatus; cost?: number};

export function toggleTag(selected: string[], tag: string) {
  return selected.includes(tag) ? selected.filter(t => t !== tag) : [...selected, tag];
}

function inGroup(row: Item, group: CardGroup) {
  if (group === 'ready') return row.ready;
  if (group === 'actions') return !!row.info.hasAction;
  if (group === 'used') return row.status === 'Used this generation';
  return true;
}

// Match cards, not symbols — Research has two Science tags and still counts once.
function countTags(rows: Array<Item>) {
  const counts = new Map<string, number>();
  for (const row of rows) {
    for (const tag of new Set(row.tags ?? row.info.tags)) counts.set(tag, (counts.get(tag) ?? 0) + 1);
  }
  return counts;
}

// Each count applies the other controls, never its own.
export function filterCards<T extends Item>(items: T[], filters: Filters, eligible: boolean) {
  const {group, tags, order} = filters;
  const query = filters.query.trim().toLowerCase();
  const named = items.filter(row => row.card.name.toLowerCase().includes(query));
  const tagged = (row: Item, selected: string[]) => !selected.length || selected.some(t => (row.tags ?? row.info.tags).includes(t));
  const matches = named.filter(row => tagged(row, tags));
  const byGroup = (key: CardGroup) => matches.filter(row => inGroup(row, key)).length;
  const paused = !eligible && group === 'ready';
  const sort = !eligible && order === 'ready' ? 'original' : order;
  const matching = new Set(paused ? [] : matches.filter(row => inGroup(row, group)));
  const ordered = sort === 'type' ? byType(items, ['automated', 'active', 'event']) : orderCards(items, sort);
  const visible = ordered.filter(row => matching.has(row));
  let counts: Map<string, number> | undefined;
  return {
    get counts() {
      return counts ??= countTags(named.filter(row => inGroup(row, group)));
    },
    // The same counts without any filter.
    get printed() {
      return countTags(items);
    },
    visible, hidden: ordered.filter(row => !matching.has(row)), byGroup, paused, sort, filtered: !!query || !!tags.length || group !== 'all',
  };
}
