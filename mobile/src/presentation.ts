import type {ActivityEntry, Card, PlayCheck, PlayerView, Space} from './game.ts';
import {playLabels} from './cardGuide.ts';
import {standardProjects} from './effects.ts';
import {largeCard, layout, smallCard} from './design.ts';

export function openingLocked(view: PlayerView) {
  const opening =
    view.waitingFor?.type === 'initialCards' ||
    view.game.phase === 'initial_drafting' ||
    (view.game.generation === 1 && view.game.phase === 'research');
  return (
    opening &&
    !(
      view.cardsInHand?.length ||
      view.draftedCards?.length ||
      startingCards(view).length ||
      view.thisPlayer.tableau?.length
    )
  );
}

// The engine plays every corporation together, so an early pick waits off the board until all seats choose.
export function startingCards(view: PlayerView) {
  const played = view.thisPlayer.tableau ?? [];
  const corporation = (view.pickedCorporationCard ?? []).filter(pick => !played.some(card => card.name === pick.name));
  return [...corporation, ...(view.preludeCardsInHand ?? [])];
}

export function contentWidth(width: number) {
  return Math.min(width, layout.maxWidth) - 2 * layout.gutter;
}

export function gridSize(width: number, fontScale: number, paired = false, available = contentWidth(width)) {
  const scaled = available / Math.max(1, fontScale);
  const count = scaled < contentWidth(345) ? 1 : scaled >= contentWidth(430) && !paired ? 3 : 2;
  return dimensions(available, count);
}

export function cardGrid(width: number, fontScale: number, visible = 1, available = contentWidth(width)) {
  const scaled = available / Math.max(1, fontScale);
  const count = scaled < 200 ? 1 : visible === 2 || visible === 4 || scaled < contentWidth(layout.compact) ? 2 : 3;
  return dimensions(available, count);
}

function dimensions(available: number, count: number) {
  const gap = count === 3 ? 6 : 8;
  return {count, gap, width: (available - (count - 1) * gap) / count, measurements: count === 3 ? smallCard : largeCard};
}

export function readiness(card: Card, check?: PlayCheck) {
  if (!check) return;
  if (check.playable) return {label: 'Ready', more: 0};
  const reasons = (card.facts?.losses ?? [])
    .filter(l => !l.met)
    .map(l => 'Need ' + l.count + ' ' + l.unit + (l.stock ? '' : ' prod.'));
  const label = playLabels(check)?.label;
  if (label && label !== 'Cannot play now') reasons.push(...label.split(' · '));
  const distinct = [...new Set(reasons)];
  return {label: distinct[0] ?? 'Cannot play now', more: Math.max(0, distinct.length - 1)};
}

export function orderStandardProjects(cards: ReadonlyArray<Card>) {
  const printed = standardProjects.map(card => card.name);
  return [...cards].sort((a, b) =>
    (a.calculatedCost ?? Infinity) - (b.calculatedCost ?? Infinity) ||
    printed.indexOf(a.name) - printed.indexOf(b.name));
}

export function referenceProjects(name?: string) {
  return orderStandardProjects(standardProjects.map(card =>
    card.name === 'Power Plant:SP' && name === 'ThorGate' ? {...card, calculatedCost: 8} : card
  ));
}

// Numeric IDs match the server's TileType.
export const tileNames = [
  'Greenery',
  'Ocean',
  'City',
  'Capital',
  'Commercial District',
  'Ecological Zone',
  'Industrial Center',
  'Lava Flows',
  'Mining Area',
  'Mining Rights',
  'Mohole Area',
  'Natural Preserve',
  'Nuclear Zone',
  'Restricted Area',
];

export const offMars: Record<string, string> = {c01: 'Ganymede', c02: 'Phobos'};
export function spaceName({id, a9}: Pick<Space, 'id' | 'a9'>) {
  return offMars[id] ?? a9 ?? id;
}

export type PlacementLink = {id: string; event: string};
export function placementTarget(spaces: Space[], target: PlacementLink) {
  if (!target.id || typeof target.event !== 'string' || !target.event) return;
  const matches = spaces.filter(s => s.id === target.id || s.placement?.event === target.event);
  if (matches.length !== 1) return;
  const [space] = matches;
  if (space.id !== target.id || space.placement?.event !== target.event) return;
  if (space.tileType === undefined || !Number.isInteger(space.tileType) || !tileNames[space.tileType]) return;
  if (space.spaceType === 'colony' && !offMars[space.id]) return;
  return space.id;
}

export function activityPlacement(entry: ActivityEntry, spaces: Space[], actor: string | undefined, locate?: (target: PlacementLink) => void) {
  const target = !entry.private && entry.history?.tile;
  if (!target || !locate) return;
  const id = placementTarget(spaces, target);
  const space = id ? spaces.find(space => space.id === id) : undefined;
  if (space?.tileType === undefined) return;
  return {tile: space.tileType, coordinate: spaceName(space), locate,
    actor: actor && !entry.parts && entry.text.startsWith(actor + ' ') ? actor : undefined, open: () => locate(target)};
}

// The children stay in deal order for focus, including when measurements change.
export function placements(heights: number[], count: number, width: number, gap: number, downColumns = false, initial = heights) {
  const columns = Array<number>(count).fill(0);

  // A later warning can push cards down, but must not move them to another column.
  const balance = Array<number>(count).fill(0);
  let column = 0;
  let end = Math.ceil(heights.length / count);
  const positions = heights.map((height, i) => {
    if (!downColumns) {
      column = balance.indexOf(Math.min(...balance));
      balance[column] += initial[i] + gap;
    } else if (i === end) {
      column++;
      end += Math.ceil((heights.length - i) / (count - column));
    }
    const top = columns[column];
    columns[column] += height + gap;
    return {left: column * (width + gap), top};
  });
  return {positions, height: Math.max(0, Math.max(...columns) - gap)};
}

// The cells in the first rows of the grid, whichever way `placements` fills it.
export function firstCells(total: number, count: number, rows: number, downColumns = false) {
  const {positions} = placements(Array<number>(total).fill(1), count, 1, 0, downColumns);
  return positions.flatMap(({top}, i) => top < rows ? [i] : []);
}

export function fitBlockers(width: number, widths: ReadonlyArray<number>, moreWidth: (n: number) => number, gap: number) {
  let used = 0;
  let count = 0;
  for (const [i, size] of widths.entries()) {
    used += size + (i ? gap : 0);
    const more = widths.length - i - 1;
    if (used + (more ? gap + moreWidth(more) : 0) <= width) count = i + 1;
  }
  return {count, more: count ? widths.length - count : 0};
}
