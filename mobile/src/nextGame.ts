import type {Home, Table} from './client.ts';
import {difficulties, type Difficulty} from './computers.ts';
import {seatNumber, viewerSeat, type Card, type PlayerView, type Prompt} from './game.ts';
import {lobbyGroup, usernameState} from './lobby.ts';
import {finalRanking} from './standings.ts';
import {currentRankPack} from './turnDraft.ts';

const phases = new Set(['initial_drafting', 'research', 'drafting', 'preludes', 'ceos', 'action',
  'production', 'solar', 'intergeneration']);

function present(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

type Member = {name: string; computer?: Difficulty};

function validRoster(players: Member[], account: string) {
  if (!Array.isArray(players) || players.length < 2 || players.length > 5) return false;
  const names = new Set<string>();
  for (const player of players) {
    if (!present(player?.name) || player.name.trim() !== player.name) return false;
    if (player.computer === undefined) {
      if (!usernameState(player.name, false).valid) return false;
    } else if (!present(player.computer) || !Object.hasOwn(difficulties, player.computer)) return false;
    names.add(player.name.toLowerCase());
  }
  return names.size === players.length && players.some(p => p.name === account && p.computer === undefined);
}

function sameMember(a: Member, b: Member) {
  return a.name === b.name && a.computer === b.computer;
}

function validCards(cards?: Card[]): cards is Card[] {
  return Array.isArray(cards) && cards.every(card => present(card?.name));
}

function owner(view: PlayerView, account: string, allowEnd = false) {
  if (!view?.game?.gameOptions || !(phases.has(view.game.phase) || (allowEnd && view.game.phase === 'end')) ||
      !Number.isSafeInteger(view.game.generation) ||
      view.game.generation < 1 || !Array.isArray(view.game.spaces) || !Array.isArray(view.game.passedPlayers) ||
      ![view.cardsInHand, view.preludeCardsInHand, view.dealtProjectCards, view.dealtPreludeCards,
        view.dealtCorporationCards, view.draftedCards, view.thisPlayer?.tableau].every(validCards)) return false;
  const {players, thisPlayer, color, invitedNames} = view;
  if (!validRoster(players, account) || thisPlayer?.name !== account || !viewerSeat(view)) return false;
  if (invitedNames !== undefined && (!Array.isArray(invitedNames) || invitedNames.includes(account) ||
      !invitedNames.every(name => players.some(p => p.name === name)))) return false;
  if (!players.every(p => seatNumber(p.color) && typeof p.isActive === 'boolean' && validCards(p.tableau)) ||
      new Set(players.map(p => p.color)).size !== players.length || players.filter(p => p.isActive).length !== 1) return false;
  return players.some(p => p.color === color && sameMember(p, thisPlayer) && p.isActive === thisPlayer.isActive &&
    p.needsToResearch === thisPlayer.needsToResearch && p.needsToDraft === thisPlayer.needsToDraft);
}

function validStructure(prompt: Prompt, view?: PlayerView): boolean {
  if (!prompt || (typeof prompt.title !== 'string' &&
      !(present(prompt.title?.message) && Array.isArray(prompt.title.data)))) return false;
  switch (prompt.type) {
    case 'initialCards': case 'and': case 'or':
      return Array.isArray(prompt.options) && prompt.options.length > 0 && prompt.options.every(child => validStructure(child));
    case 'card': case 'projectCard': {
      const {min = 1, max = 1, cards} = prompt;
      return validCards(cards) && Number.isSafeInteger(min) && Number.isSafeInteger(max) && min >= 0 && min <= max;
    }
    case 'rankPack': return !!view && currentRankPack(view);
    case 'space': return Array.isArray(prompt.spaces) && prompt.spaces.length > 0 && prompt.spaces.every(present);
    case 'player': return Array.isArray(prompt.players) && prompt.players.length > 0 && prompt.players.every(present);
    case 'resource': return Array.isArray(prompt.include) && prompt.include.length > 0 && prompt.include.every(present);
    case 'amount': return prompt.min !== undefined && prompt.max !== undefined && prompt.min <= prompt.max &&
      Number.isSafeInteger(prompt.min) && Number.isSafeInteger(prompt.max);
    case 'payment': return Number.isSafeInteger(prompt.amount);
    case 'productionToLose': return Number.isSafeInteger(prompt.payProduction?.cost);
    case 'resources': return Number.isSafeInteger(prompt.count);
    case 'option': return true;
    default: return false;
  }
}

// The action menu can include disabled Standard projects alongside Pass.
function available(prompt: Prompt): boolean {
  if (prompt.type === 'or') return !!prompt.options?.some(available);
  if (prompt.type === 'and' || prompt.type === 'initialCards') return !!prompt.options?.every(available);
  if (prompt.type === 'card' || prompt.type === 'projectCard') {
    const required = prompt.type === 'projectCard' ? 1 : prompt.min ?? 1;
    return (prompt.cards?.filter(c => !c.isDisabled).length ?? 0) >= required;
  }
  return true;
}

function validPrompt(view: PlayerView) {
  const prompt = view.waitingFor;
  return !!prompt && validStructure(prompt, view) && available(prompt);
}

function owesChoice(view: PlayerView, account: string) {
  const prompt = view?.waitingFor;
  return owner(view, account) && present(view.requestId) && prompt !== undefined &&
    validPrompt(view) && (prompt.optional === undefined || prompt.optional === false);
}

function waiting(view: PlayerView, account: string) {
  if (!owner(view, account) || view.closed || view.waitingFor !== undefined || view.requestId !== undefined ||
      view.computerStatus !== undefined) return false;
  const {game, thisPlayer} = view;
  if (game.phase === 'action' || game.phase === 'preludes') return !thisPlayer.isActive;

  // Opening picks wait for every corporation before the engine marks research complete.
  if (game.phase === 'research') return thisPlayer.needsToResearch === false ||
    (game.generation === 1 && present(view.pickedCorporationCard?.[0]?.name));
  if (game.phase.includes('drafting')) return thisPlayer.needsToDraft === false;
  return true;
}

// Generation order can rotate between views. Seat colors stay with their players.
function sameSeats(previous: PlayerView, next: PlayerView) {
  return next.color === previous.color && next.players.length === previous.players.length &&
    next.game.generation >= previous.game.generation &&
    previous.players.every(p => next.players.some(q => p.color === q.color && sameMember(p, q)));
}

export function stillWaiting(previous: PlayerView, next: PlayerView, account: string) {
  return waiting(next, account) && sameSeats(previous, next);
}

export function sourceUpdate(previous: PlayerView, next: PlayerView, account: string) {
  if (!owner(next, account, true) || !sameSeats(previous, next)) return false;
  if (next.computerStatus !== undefined && next.computerStatus !== 'playing' && next.computerStatus !== 'paused') return false;
  return next.waitingFor === undefined ? next.requestId === undefined :
    present(next.requestId) && validPrompt(next);
}

export function confirmedWait(before: PlayerView, after: PlayerView, account: string, requestId?: string) {
  return owesChoice(before, account) && before.computerStatus === undefined && before.requestId === requestId &&
    stillWaiting(before, after, account);
}

function joined(table: Table, account: string) {
  return present(table?.id) && table.joined === true && (table.offline === undefined || table.offline === false) &&
    typeof table.turn === 'boolean' && phases.has(table.phase ?? '') &&
    Number.isSafeInteger(table.generation) && (table.generation ?? 0) > 0 &&
    validRoster(table.names, account) &&
    table.names.every(p => p.joined === 1 || (p.joined === 0 && p.name !== account && !p.computer)) &&
    (table.waiting === undefined || (!table.turn && table.phase === 'action' && table.waiting !== account &&
      table.names.every(p => p.joined) && table.names.some(p => p.name === table.waiting && !p.computer)));
}

function sameStage(table: Table, view: PlayerView) {
  return table.phase === view.game.phase && table.generation === view.game.generation &&
    (table.waiting === undefined || view.players.some(p => p.isActive && p.name === table.waiting));
}

function matches(table: Table, view: PlayerView) {
  const invited = view.invitedNames;
  return sameStage(table, view) &&
    (!invited || table.names.every(n => invited.includes(n.name) === !n.joined)) &&
    table.names.length === view.players.length && table.names.every(n => view.players.some(p => sameMember(n, p)));
}

// Whether who a game waits for, or how it ended, is the same in the list and in this view. What only one of them tells counts as the same.
function sameStatus({waits, computerStatus, result}: Table, view: PlayerView) {
  const waiting = !waits || computerStatus === view.computerStatus && view.players.every(p =>
    p.computer || p.color === view.color || !p.timeTaken || (p.timeTaken.since !== undefined) === waits.some(row => row.name === p.name));
  return waiting && (!result || view.game.phase === 'end' && finalRanking(view).every(({player, rank}) => rank === undefined ||
    result.some(row => row.name === player.name && row.rank === rank && row.points === player.victoryPointsBreakdown.total)));
}

// Whether the list of games describes this view, as far as the list can tell.
export function listed(table: Table, view: PlayerView) {
  return table.joined && !table.offline && !!table.turn === !!view.waitingFor && matches(table, view) && sameStatus(table, view);
}

// The row of a game beside a view of it, which is newer if the game has `moved`. What the view does not tell is only in the next list.
export function relisted(table: Table, view: PlayerView, moved: boolean): Table {
  const {game: {phase, generation}, waitingFor} = view;
  const turn = !!waitingFor && !waitingFor.optional;
  return !moved && table.turn === turn && sameStage(table, view) && sameStatus(table, view) ? table :
    {...table, phase, generation, turn, waiting: undefined, waits: undefined, computerStatus: undefined, result: undefined};
}

export function readyDestination(table: Table, view: PlayerView, account: string) {
  return joined(table, account) && lobbyGroup(table) === 'Your move' && owesChoice(view, account) &&
    matches(table, view) && (view.computerStatus === undefined || view.computerStatus === 'playing' ||
      view.computerStatus === 'paused');
}

export function sourceTurn(home: Home, account: string, id: string) {
  if (home?.name !== account || !Array.isArray(home.games)) return false;
  const rows = home.games.filter(table => table?.id === id);
  return rows.length === 1 && joined(rows[0], account) && rows[0].turn;
}

export function nextGames(home: Home, account: string, id: string, source: PlayerView) {
  if (home?.name !== account || !Array.isArray(home.games) || !waiting(source, account)) return;
  const seen = new Set<string>();
  let count = 0;
  let first: string | undefined;
  for (const table of home.games) {
    if (!present(table?.id) || seen.has(table.id)) return;
    seen.add(table.id);
    const group = lobbyGroup(table);
    if (table.id !== id && (table.offline === true || table.joined === false || group === 'Finished')) continue;
    if (!joined(table, account)) return;
    if (table.id === id) {
      if (group !== 'Waiting for players' || !matches(table, source)) return;
    } else if (group === 'Your move') {
      first ??= table.id;
      count++;
    }
  }
  if (seen.has(id)) return {count, first};
}
