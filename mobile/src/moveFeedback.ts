import type {Action, PlayerView, Units} from './game.ts';
import {productionRates} from './inventory.ts';
import {placementTarget, type PlacementLink} from './presentation.ts';
import {hasSeat} from './turnDraft.ts';

export type MoveFeedback = {
  resources: Partial<Record<keyof Units, {stock?: number; production?: number}>>;
  hand?: ReadonlyArray<string>;
  placements?: ReadonlyArray<PlacementLink>;
};

export type TimedFeedback = MoveFeedback & {expiresAt: number};

const choices = new Set(['space', 'player', 'option', 'or', 'and', 'amount',
  'resource', 'resources', 'productionToLose', 'payment', 'card', 'projectCard']);

function nonempty(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function ownerRevision(view: PlayerView, account: string) {
  if (!view?.game || view.computerStatus !== undefined || typeof view.marker !== 'string') return;
  const {color, players, thisPlayer, game, waitingFor, requestId} = view;
  if (game.phase !== 'action' && game.phase !== 'preludes') return;
  if (!Number.isSafeInteger(game.generation) || game.generation < 1) return;
  if (!nonempty(account) || thisPlayer?.name !== account || !nonempty(color) || !Array.isArray(players)) return;
  const name = account.trim().toLowerCase();
  let matches = 0;
  for (const player of players) {
    if (!nonempty(player?.name) || !nonempty(player.color)) return;
    if (player.color === color || player.name.trim().toLowerCase() === name) matches++;
  }
  if (matches !== 1 || !hasSeat(view)) return;
  if (waitingFor === undefined) {
    if (requestId !== undefined) return;
  } else if (!nonempty(requestId) || !choices.has(waitingFor?.type)) return;

  const marker = /^(0|[1-9]\d*):([1-9]\d*)(:v2)?$/.exec(view.marker);
  if (!marker || Number(marker[2]) > players.length || !!marker[3] !== (game.phase === 'action')) return;
  const value = Number(marker[1]);
  if (Number.isSafeInteger(value)) return value;
}

// Nested answers belong to one engine command. Only a staged submission can advance several revisions.
function isCommand(action: Action, spaces: Set<string>): boolean {
  if (!choices.has(action?.type) || Array.isArray(action)) return false;
  switch (action.type) {
    case 'or':
      return typeof action.index === 'number' && Number.isSafeInteger(action.index) && action.index >= 0 &&
        isCommand(action.response as Action, spaces);
    case 'and':
      return Array.isArray(action.responses) && action.responses.every(response => isCommand(response, spaces));
    case 'space':
      if (!nonempty(action.spaceId)) return false;
      spaces.add(action.spaceId);
      return true;
    case 'card':
      return Array.isArray(action.cards) && action.cards.every(nonempty);
    default:
      return true;
  }
}

function difference(before: number, after: number, minimum = 0) {
  if (!Number.isSafeInteger(before) || !Number.isSafeInteger(after) ||
      before < minimum || after < minimum || before === after) return;
  const delta = after - before;
  if (Number.isSafeInteger(delta)) return delta;
}

function newInHand(before: PlayerView, after: PlayerView) {
  const previous = [before.cardsInHand, before.preludeCardsInHand];
  const current = [after.cardsInHand, after.preludeCardsInHand];
  if (!previous.every(Array.isArray) || !current.every(Array.isArray)) return [];

  const seen = new Set<string>();
  for (const card of previous.flat()) {
    if (!nonempty(card?.name)) return [];
    seen.add(card.name);
  }
  const added = new Set<string>();
  for (const card of current.flat()) {
    const name = card?.name;
    if (!nonempty(name)) continue;
    if (seen.has(name)) added.delete(name);
    else added.add(name);
    seen.add(name);
  }
  return [...added];
}

function newPlacements(before: PlayerView, after: PlayerView, start: number, end: number, answers: ReadonlySet<string>) {
  const previous = before.game.spaces;
  const {generation} = after.game;
  const links: PlacementLink[] = [];
  const spaces = after.game.spaces;
  if (![previous, spaces].every(board => Array.isArray(board) && board.every(space => nonempty(space?.id)))) return links;
  for (const {id, placement, tileType, color, a9} of spaces) {
    if (/[:\s]/.test(id) || !placement || placement.actor !== after.color || placement.tileType !== tileType) continue;
    if (a9 !== undefined && !nonempty(a9)) continue;
    const {event} = placement;
    if (!nonempty(event)) continue;
    const revision = Number(event.split(':')[1]);
    if (!Number.isSafeInteger(revision) || revision <= start || revision > end ||
        event !== `${generation}:${revision}:${id}`) continue;

    // The engine clears ocean ownership, so History can fall back to the submitter.
    if (tileType === 1 ? color !== undefined || !answers.has(id) : color !== after.color) continue;
    const matches = previous.filter(space => space.id === id || space.placement?.event === event);
    const [prior] = matches;
    if (matches.length !== 1 || prior.id !== id || prior.tileType !== undefined || prior.placement !== undefined) continue;
    if (prior.color !== undefined && prior.color !== after.color) continue;
    const link = {id, event};
    if (placementTarget(spaces, link)) links.push(link);
  }
  return links;
}

export function moveFeedback(before: PlayerView, after: PlayerView, account: string,
  submitted: {requestId?: string; action: Action}): MoveFeedback | undefined {
  const start = ownerRevision(before, account);
  const end = ownerRevision(after, account);
  if (start === undefined || end === undefined || before.color !== after.color ||
      before.game.generation !== after.game.generation ||
      (before.game.phase === 'action' && after.game.phase !== 'action')) return;
  const {requestId, action} = submitted;
  if (!requestId || requestId !== before.requestId || requestId === after.requestId) return;
  const commands = action?.type === 'staged' ? action.actions : [action];
  if (!Array.isArray(commands) || commands.length < 1 || commands.length > 16 || end - start !== commands.length ||
      commands[0]?.type !== before.waitingFor?.type) return;
  const answers = new Set<string>();
  for (const step of commands) if (!isCommand(step, answers)) return;

  const a = productionRates(before.thisPlayer);
  const b = productionRates(after.thisPlayer);
  const resources: MoveFeedback['resources'] = {};
  for (const key of Object.keys(a) as (keyof Units)[]) {
    const stock = difference(before.thisPlayer[key], after.thisPlayer[key]);
    const production = difference(a[key], b[key], key === 'megacredits' ? -5 : 0);
    if (stock || production) resources[key] = {...(stock && {stock}), ...(production && {production})};
  }
  const hand = newInHand(before, after);
  const placements = newPlacements(before, after, start, end, answers);
  if (!Object.keys(resources).length && !hand.length && !placements.length) return;
  return {resources, ...(hand.length && {hand}), ...(placements.length && {placements})};
}
