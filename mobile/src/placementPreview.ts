import {decide, type Draft} from './decisions.ts';
import {placementCategories, viewerSeat, type PlacementOffer, type PlacementScores, type PlayerView, type Prompt, type Space} from './game.ts';
import {tileNames} from './presentation.ts';
import {visiblePoints} from './standings.ts';

const units = ['titanium', 'steel', 'plants', 'cards'] as const;
type Score = {color: string; category: keyof PlacementScores; sources: string[]};

function sameOrder<T>(values: T[] | undefined, expected: T[]) {
  return Array.isArray(values) && values.length === expected.length && values.every((value, i) => value === expected[i]);
}

function matches(root: Prompt | undefined, path: number[], prompt: Prompt) {
  if (!Array.isArray(path)) return false;
  for (const index of path) {
    if (!Number.isSafeInteger(index) || index < 0 || (root?.type !== 'and' && root?.type !== 'or')) return false;
    root = root.options?.[index];
  }
  return root === prompt;
}

function unique(ids: string[] | undefined): ids is string[] {
  return Array.isArray(ids) && new Set(ids).size === ids.length && ids.every(id => typeof id === 'string' && id.length > 0);
}

function city(tile?: number) {
  return tile === 2 || tile === 3;
}

// The Worker establishes adjacency. The phone checks each source against the board shown for this step.
function previewFor(view: PlayerView, offer: PlacementOffer, space: Space) {
  const {tileType, color, bonuses, rate} = offer;
  const target = offer.targets?.[space.id];
  const seats = new Set(view.players.map(p => p.color));
  const board = new Map(view.game.spaces.map(s => [s.id, s]));
  if (Array.isArray(offer.targets) || !target || typeof target !== 'object' || Array.isArray(target) ||
      seats.size !== view.players.length || !seats.has(color) || board.size !== view.game.spaces.length ||
      view.players.some(p => p.color === view.color ? !p.isActive : p.isActive) ||
      !Number.isInteger(tileType) || !tileNames[tileType] || typeof bonuses !== 'boolean' ||
      (tileType !== 1 && (!bonuses || color !== view.color)) ||
      space.tileType !== undefined || space.placement || 'cube' in space || 'coOwner' in space ||
      (space.color !== undefined && space.color !== color)) return;

  function neighbor(id: string) {
    const source = board.get(id);
    if (!source || space.id === id || space.spaceType === 'colony' || source.spaceType === 'colony' ||
        'coOwner' in source || 'cube' in source) return;
    if (space.a9 && source.a9) {
      const rows = 'ABCDEFGHJ';
      if (Math.abs(rows.indexOf(space.a9[0]) - rows.indexOf(source.a9[0])) > 1 ||
          Math.abs(Number(space.a9[1]) - Number(source.a9[1])) > 1) return;
    }
    if (source.tileType === 1 ? source.color !== undefined : !source.color || !seats.has(source.color)) return;
    return source;
  }

  const {bonus, oceans} = target;
  let income;
  if (bonuses) {
    if (view.game.phase === 'solar' || rate === undefined || !Number.isSafeInteger(rate) || rate < 0 ||
        !Array.isArray(space.bonus) || !sameOrder(bonus, space.bonus) ||
        !space.bonus.every(b => Number.isInteger(b) && units[b]) ||
        !unique(oceans) || oceans.some(id => neighbor(id)?.tileType !== 1)) return;
    const megacredits = rate * oceans.length;
    if (!Number.isSafeInteger(megacredits)) return;
    const printed = [...new Set(space.bonus)].map(b => ({
      unit: units[b], amount: space.bonus.filter(symbol => symbol === b).length,
    }));
    income = {color, printed, megacredits, oceans};
  } else if (rate !== undefined || bonus !== undefined || oceans !== undefined) return;

  function existingScorer(source: Space) {
    if (tileType === 0 && city(source.tileType)) return 'city';
    if (tileType === 1 && source.tileType === 3) return 'Capital';
    if (city(tileType) && source.tileType === 4) return 'Commercial District';
  }

  function supports(id: string, category: keyof PlacementScores, owner: string) {
    if (id === space.id) return tileType === 0 && category === 'greenery' && owner === color;
    const source = neighbor(id);
    if (!source) return false;
    if (existingScorer(source) === category) return source.color === owner;
    if (owner !== color) return false;
    if (category === 'city') return city(tileType) && source.tileType === 0;
    if (category === 'Capital') return tileType === 3 && oceans?.includes(id);
    return category === 'Commercial District' && tileType === 4 && city(source.tileType);
  }

  const scores: Score[] = [];
  for (const player of view.players) {
    if (!visiblePoints(view, player)) continue;
    const owner = player.color;
    const points = owner === view.color ? target.own : target.rivals?.[owner];
    for (const category of placementCategories) {
      const sources = points?.[category];
      if (unique(sources) && sources.length && sources.every(id => supports(id, category, owner))) {
        scores.push({color: owner, category, sources});
      }
    }
  }

  const affected = view.game.gameOptions.showVP === 'yours' && unique(target.affected) ? target.affected.filter(id => {
    const source = neighbor(id);
    return source && source.color !== view.color && existingScorer(source);
  }) : [];
  const contributors = new Set([...(income?.oceans ?? []), ...scores.flatMap(s => s.sources), ...affected]);
  contributors.delete(space.id);
  if (contributors.size > 6) return;
  return {tileType, income, scores, affected, contributors: [...contributors]};
}

// The engine pays no placement bonus while the World Government acts.
export function withholdsBonus(view: PlayerView) {
  return view.game.phase === 'solar' || Array.isArray(view.placements) && view.placements.some(offer => offer?.bonuses === false);
}

export function placementSelection(view: PlayerView, prompt: Prompt, draft: Draft) {
  if (prompt.type !== 'space' || !Array.isArray(prompt.spaces) || !decide(view, prompt, draft).response) return;
  const space = view.game.spaces.find(s => s.id === draft.value);
  if (!space) return;

  // A claim only reserves the space. Its bonus comes with the tile.
  const withheld = prompt.title === 'Select space for claim' || withholdsBonus(view);

  if (!Array.isArray(view.placements) || !unique(prompt.spaces) || !view.requestId ||
      view.thisPlayer.isActive !== true || !viewerSeat(view) || view.game.gameOptions.boardName !== 'Tharsis' ||
      !['action', 'preludes', 'production', 'solar'].includes(view.game.phase)) return {space, preview: undefined, unpaid: withheld};

  const offers = view.placements.filter(offer => offer && matches(view.waitingFor, offer.path, prompt));
  const preview = offers.length === 1 && sameOrder(offers[0].spaces, prompt.spaces)
    ? previewFor(view, offers[0], space) : undefined;
  return {space, preview, unpaid: preview ? !preview.income : withheld};
}
