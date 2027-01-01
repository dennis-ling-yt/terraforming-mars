// The Worker build substitutes inert GameLoader and Database implementations.
// Only the caller persists the returned JSON and decides which seat may see it.
import {checkSteps, describeSteps, preludeChoice, previewSteps} from './stage.mjs';
import {beginRanking, nextPack, rankPack, resolveRanking} from './stack-ranking.mjs';
import {projectPlacements} from './placements.mjs';
import {phoneLog, recordHistory} from './history.mjs';
import {recorder, recordText} from './record.mjs';
import {explainCards, recordPlay} from './card-values.mjs';
import {explainHand} from './explain-hand.mjs';
import {AwardScorer} from '../../src/server/awards/AwardScorer.ts';
import {Game} from '../../src/server/Game.ts';
import {Player} from '../../src/server/Player.ts';
import {GameLogs} from '../../src/server/routes/GameLogs.ts';
import {recapAllowed, recapRow, turnEnd, turnWindow} from '../server/log.mjs';
import {phonePrompt} from '../server/turns.mjs';
import {Server} from '../../src/server/models/ServerModel.ts';
import {globalInitialize} from '../../src/server/globalInitialize.ts';
import {StrongRandom} from '../../src/common/utils/Random.ts';
import {Timer} from '../../src/common/Timer.ts';
import {Phase} from '../../src/common/Phase.ts';
import {GameError} from '../src/game.ts';
import {cardInfo} from '../src/cards.ts';
import {checkEnvelope, checkResume, checkVitor, envelope, incompatible, preset} from './checkpoint.mjs';
import {CardName} from '../../src/common/cards/CardName.ts';
import {MAX_AWARDS} from '../../src/common/constants.ts';

globalInitialize();

const copy = (value) => JSON.parse(JSON.stringify(value));

// A live game includes callbacks that serialize() deliberately omits. Only
// compact the action history when the engine can rebuild the current prompt.
function canCheckpoint(game, before) {
  if (game.phase === Phase.END) return true;
  if (game.deferredActions.length) return false;
  if (game.phase === Phase.DRAFTING) return true;
  if (game.phase === Phase.RESEARCH) {
    if (game.generation === 1) {
      return game.players.every((p) => p.pickedCorporationCard || p.getWaitingFor()?.type === 'initialCards');
    }
    return game.players.every((p) => game.hasResearched(p) || p.pendingResearch);
  }

  const active = game.activePlayer;
  const prompt = active.getWaitingFor();
  if (!prompt || game.players.some((p) => p !== active && p.getWaitingFor())) return false;
  if (game.phase === Phase.PRELUDES) {
    // A response to a prelude (for example, the second ocean of Great
    // Aquifer) is different from the next top-level prelude selection.
    return preludeChoice(active, prompt);
  }
  if (game.phase === Phase.PRODUCTION) {
    return game.gameIsOver() && prompt.type === 'or' && prompt.title === 'Place any final greenery from plants';
  }
  return game.phase === Phase.ACTION && prompt.type === 'or' &&
    (game.phase !== before.phase || active !== before.active ||
     active.actionsTakenThisGame > before.count || game.latestSave !== before.save);
}

function checkpoint(game) {
  // A card's warnings belong to the live instance, not the serialized name.
  const warnings = [];
  game.players.forEach((p, seat) => {
    p.cardsInHand.forEach((card, index) => {
      if (card.warnings.size) warnings.push([seat, index, card.name, [...card.warnings]]);
    });
  });

  // A restored game sets up its decks afresh. Drop what a discarded card was warned about, so that
  // it is the same card if a game that goes on in memory deals it again.
  const {drawPile, discardPile} = game.projectDeck;
  for (const card of [...drawPile, ...discardPile]) card.clearWarnings();
  return {saved: copy(game.serialize()), warnings, tail: []};
}

function restoreTimers(game, timers) {
  game.players.forEach((p, i) => {
    p.timer = Timer.deserialize(timers[i]);
  });
}

// Invalidate the obsolete prompt before accepting an index from a phone. A read
// must give the same new request ID on every retry until the next move is saved.
export function loadTurn(state) {
  try {
    const {saved} = state;
    if (saved.phase !== Phase.ACTION || saved.fundedAwards.length !== MAX_AWARDS) return state;
    const seat = saved.players.findIndex(p => p.id === saved.activePlayer);
    const pending = saved.players[seat].pendingInitialActions;
    if (pending?.length !== 1 || pending[0] !== CardName.VITOR) return state;
    checkEnvelope(state);
    const game = replay({...state, tail: []});
    if (!game.allAwardsFunded() || game.activePlayer !== game.players[seat]) throw incompatible();
    if (state.tail.length) checkEvent(state.tail[0], game.players.length);
    checkVitor(game, state, seat, game.activePlayer.tableau.get(CardName.VITOR));
    if (state.tail.length) restoreTimers(game, state.tail[0].timers);
    const ids = [...state.requestIds];
    ids[seat] += ':vitor';
    return {...state, ...envelope(game, state.revision, ids, checkpoint(game))};
  } catch {
    throw incompatible();
  }
}

function restore(state) {
  try {
    checkEnvelope(state);
    const game = replay(state);
    checkResume(game, state);
    return game;
  } catch {
    // Never expose engine errors containing private state or replace a game
    // when a newer Worker cannot faithfully recover the previous decision.
    throw incompatible();
  }
}

// Games in memory, each tied to the one envelope it stands at. Nothing changes an envelope
// once it exists, so its object identity is the key and no entry can be out of date.
const games = new WeakMap();

// Whoever takes a game files it again only when it still stands at an envelope. A game left
// changed by a rejection, a preview or an exception is then never used a second time.
function take(state, careful) {
  const game = games.get(state);
  games.delete(state);
  return careful || !game ? restore(state) : game;
}

// Restores the game for the next command ahead of time.
export function warm(state) {
  if (!games.has(state)) games.set(state, restore(state));
}

function checkEvent(event, players) {
  if (!Number.isInteger(event.seat) || !isCommand(event.cmd) || !Array.isArray(event.times) ||
      !event.times.every(Number.isSafeInteger) || !Array.isArray(event.timers) || event.timers.length !== players) {
    throw incompatible();
  }
}

function replay(state) {
  // Deserialization rebuilds inputs, may save again, and mutates its argument.
  // Our snapshots store the live save cursor rather than a database row ID.
  const game = Game.deserialize(copy(state.saved));
  game.lastSaveId = state.saved.lastSaveId;
  restoreTimers(game, state.saved.players.map((p) => p.timer));
  for (const [seat, index, name, warnings] of state.warnings) {
    const card = game.players[seat].cardsInHand[index];
    if (card?.name !== name) throw new Error('Saved hand does not match this engine version.');
    card.clearWarnings();
    for (const warning of warnings) card.addWarning(warning);
  }
  for (const event of state.tail) {
    checkEvent(event, game.players.length);
    const offset = game.gameLog.length;
    game.players[event.seat].process(copy(event.cmd));
    if (game.gameLog.length - offset !== event.times.length) throw new Error('Game history changed during replay.');
    event.times.forEach((time, i) => {
      game.gameLog[offset + i].timestamp = time;
    });
    restoreTimers(game, event.timers);
  }
  return game;
}

// The engine regenerates IDs on deserialization. Track prompt identity across
// a single live transition instead, so a different seat's pick cannot cancel
// a decision already open on a friend's phone.
function decisions(game, previous = [], ids = [], actingSeat = -1) {
  return game.players.map((player, seat) => {
    const prompt = player.getWaitingFor();
    if (!prompt) return null;
    return seat !== actingSeat && prompt === previous[seat] ? ids[seat] : crypto.randomUUID();
  });
}

// Validate container types here. Some engine inputs check lengths and iterate
// over the provided values, which also works on an unintended scalar string.
function isCommand(action) {
  if (!action || typeof action !== 'object' || Array.isArray(action) || typeof action.type !== 'string') return false;
  switch (action.type) {
    case 'initialCards':
    case 'and':
      return Array.isArray(action.responses) && action.responses.every(isCommand);
    case 'or':
      return Number.isSafeInteger(action.index) && action.index >= 0 && isCommand(action.response);
    case 'card':
      return Array.isArray(action.cards) && action.cards.every((name) => typeof name === 'string');
    default:
      return true; // The engine validates every command against the actual prompt.
  }
}

export function create(names, draft = false, showVP = 'yours', fastMode = false) {
  const stackRanking = draft === 'stack';
  const {players, options} = preset(names, stackRanking || draft, showVP, fastMode);
  const seats = players.map((p) => new Player(p.name, p.color, false, 0, 'p' + crypto.randomUUID()));
  const game = Game.newInstance('g' + crypto.randomUUID(), seats, seats[0].id, 's' + crypto.randomUUID(),
    options, StrongRandom.newInstance());
  const turnCuts = Object.fromEntries(seats.map(p => [p.color, null]));
  const state = {...envelope(game, 0, decisions(game), checkpoint(game)), turnCuts};
  return stackRanking ? {...state, stackRanking: true} : state;
}

export function preview(state, seatIndex, actions, careful) {
  if (state.ballot) throw new GameError(400, 'Finish ranking this pack first.');
  checkSteps(actions, isCommand);
  if (!Number.isInteger(seatIndex) || !state.requestIds[seatIndex]) {
    throw new GameError(409, 'There is no pending choice for this player.');
  }
  return copy(previewSteps(take(state, careful), seatIndex, actions));
}

export function requiredRequests(state) {
  const game = take(state);
  const required = pendingRequests(state, game.players.map(p => p.getWaitingFor()));
  games.set(state, game);
  return required;
}

// Optional draft repicks also have request IDs, but nobody is waiting for them.
function pendingRequests(state, prompts) {
  return prompts.map((prompt, i) => prompt && !prompt.optional ? state.requestIds[i] : null);
}

export function copyGame(storage, state, stackRanking) {
  return recordText(storage, restore(state), state.revision, stackRanking);
}

// A careful play restores the game from its envelope before every command, whatever is in memory.
export function play(state, seatIndex, action, onRequests, careful) {
  if (action?.type === 'staged') {
    const review = preview(state, seatIndex, action.actions, careful);
    if (review.prompt) throw new GameError(400, 'Finish choosing before you confirm.');
    // Only Table persists the result and runs bots, once the entire chain
    // succeeds. Each native command retains its revision and replay event.
    return action.actions.reduce((next, cmd, i) => play(next, seatIndex, cmd, i === 0 ? onRequests : undefined, careful), state);
  }
  const game = take(state, careful);
  if (!Number.isInteger(seatIndex) || seatIndex < 0 || seatIndex >= state.requestIds.length) {
    throw new GameError(400, 'Invalid seat.');
  }
  if (!state.requestIds[seatIndex]) throw new GameError(409, 'There is no pending choice for this player.');
  if (!isCommand(action)) throw new GameError(400, 'Choose an action.');
  let note;
  try {
    note = recorder.before(game, state, seatIndex, action);
  } catch { /* Only an accepted command can leave a gap. */ }
  const accepted = result => {
    games.set(result, game);
    try {
      recorder.after(game, state, result, note);
    } catch {
      recorder.failed(state, result);
    }
    return result;
  };
  const previous = game.players.map((p) => p.getWaitingFor());
  onRequests?.(pendingRequests(state, previous));
  if (state.ballot) {
    return accepted(lockPack(game, state, seatIndex, action));
  }
  const before = {
    phase: game.phase, generation: game.generation, active: game.activePlayer, count: game.activePlayer.actionsTakenThisGame,
    save: game.latestSave, logLength: game.gameLog.length,
    claimed: game.claimedMilestones.length, funded: game.fundedAwards.length,
  };
  const cmd = copy(action);
  const outcome = recordPlay(game.players[seatIndex], cmd, state);
  const history = recordHistory(game.players[seatIndex], state, cmd);
  const finish = next => {
    next.turnCuts = state.turnCuts;

    // Tharsis goals have distinct names. Seat order stays fixed even when the first player changes.
    // Count after replay so an older claim never acquires today's scores.
    const scores = {...state.goalScores};
    for (const {milestone} of game.claimedMilestones.slice(before.claimed)) {
      scores[milestone.name] = game.players.map(p => milestone.getScore(p));
    }
    for (const {award} of game.fundedAwards.slice(before.funded)) {
      const scorer = new AwardScorer(game, award);
      scores[award.name] = game.players.map(p => scorer.get(p));
    }
    if (Object.keys(scores).length) next.goalScores = scores;

    // World Government Advisor temporarily suspends the action while choosing a parameter.
    const resumed = before.phase === Phase.SOLAR && state.saved.phase === Phase.ACTION && state.tail.length;
    if (before.phase === Phase.ACTION || resumed) {
      const owner = before.active.color;
      const end = game.gameLog.slice(before.logLength).findIndex(row => turnEnd(row, owner));

      // A pass may already have started production. A silent handoff waits for every effect.
      if (end >= 0 || before.active !== game.activePlayer) {
        const length = end >= 0 ? before.logLength + end + 1 : game.gameLog.length;
        const cut = {length, generation: before.generation, boundary: crypto.randomUUID()};
        next.turnCuts = {...state.turnCuts, [owner]: cut};
      }
    }
    const result = history(outcome(next));
    if (state.stackRanking) {
      result.stackRanking = true;
      if (game.phase === Phase.DRAFTING) {
        result.ballot = beginRanking(game.generation, game.players.map(p => p.draftHand.map(c => c.name)));
      }
    }
    return accepted(result);
  };
  try {
    game.players[seatIndex].process(copy(cmd));
  } catch {
    throw new GameError(400, 'The game rejected this choice. Review your selection and try again.');
  }
  const requestIds = decisions(game, previous, state.requestIds, seatIndex);
  const revision = state.revision + 1;
  if (canCheckpoint(game, before)) return finish(envelope(game, revision, requestIds, checkpoint(game)));

  // Keep just the inputs after the last safe checkpoint. Replaying them with
  // its saved RNG rebuilds nested choices without inventing new log times.
  const event = {
    seat: seatIndex, cmd,
    times: game.gameLog.slice(before.logLength).map((entry) => entry.timestamp),
    timers: game.players.map((p) => p.timer.serialize()),
  };
  return finish(envelope(game, revision, requestIds,
    {saved: state.saved, warnings: state.warnings, tail: [...state.tail, event]}));
}

// The engine stays at the original deal until the final ballot arrives.
// A lock changes only that player's prompt. Settlement is a single table write.
function lockPack(game, state, seat, action) {
  if (action.type !== 'rankPack') throw new GameError(400, 'Rank all cards to lock this pack.');
  const ballot = rankPack(state.ballot, seat, action);
  const rows = resolveRanking(ballot);
  const revision = state.revision + 1;
  if (!rows) {
    const requestIds = state.requestIds.slice();
    requestIds[seat] = nextPack(ballot, seat) ? crypto.randomUUID() : null;
    return {...state, revision, requestIds, ballot};
  }
  // A short deck can leave only one card per player. Otherwise the engine
  // assigns the final leftover automatically and creates the purchase offers.
  const passes = Math.max(1, rows.length - 1);
  for (let r = 0; r < passes; r++) {
    game.players.forEach((p, i) => {
      if (game.phase !== Phase.DRAFTING || !p.needsToDraft || !p.draftHand.some(c => c.name === rows[r][i])) {
        throw incompatible();
      }
      p.process({type:'card', cards:[rows[r][i]]});
    });
  }
  if (game.phase !== Phase.RESEARCH) throw incompatible();
  const {ballot: completed, ...prior} = state;
  return {...prior, ...envelope(game, revision, decisions(game), checkpoint(game))};
}

function rankingPrompt(state, index, view) {
  if (!state.ballot) return;
  const pack = nextPack(state.ballot, index);
  for (const p of [...view.players, view.thisPlayer]) {
    const seat = state.saved.players.findIndex(s => s.color === p.color);
    p.needsToDraft = !!state.requestIds[seat];
  }
  if (!pack) {
    view.waitingFor = undefined;
    return;
  }
  // Derive fresh display facts for the receiving seat, never copy the
  // original owner's discounts, warnings or private choices.
  view.waitingFor = {type:'rankPack', title:'Rank your top pick first', buttonLabel:'Lock pack',
    index:pack.index, total:pack.total, generation:pack.generation, cards:pack.cards.map(name => ({name}))};
}

function visibleRows(id, log, marker, state) {
  const rows = new GameLogs().getVisibleLogs(id, marker ? log.slice(marker) : log).filter(recapRow);

  // A choice delegated to another seat can outlive the history grouper's pending prompt.
  if (state.tail.length && state.saved.phase === Phase.ACTION) {
    const unresolved = new Set(log.slice(state.saved.gameLog.length));
    for (const [i, row] of rows.entries()) {
      if (!row.history || !unresolved.has(row)) continue;
      const {action, turn, of, ...history} = row.history;
      rows[i] = {...row, history};
    }
  }
  return rows;
}

export function turnWindowFor(view, log, state) {
  if (!recapAllowed(view)) return;
  const cut = state.turnCuts?.[view.color];
  const exact = Number.isSafeInteger(cut?.length) && cut.length > 0 && cut.length <= log.length &&
    Number.isSafeInteger(cut.generation) && cut.generation > 0 && cut.generation <= view.game.generation &&
    typeof cut.boundary === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(cut.boundary);
  const rows = visibleRows(view.id, log, exact ? cut.length : 0, state);

  const scope = exact ? 'turn' : cut === null ? 'start' : 'history';
  const window = turnWindow(view.players, rows, scope, exact ? cut : undefined, cardInfo);

  // Your own actions are not in your Recap, so what they gave or took from another player stands alone there.
  return {...window, entries: window.entries.map(entry =>
    entry.actor && entry.actor !== view.color && entry.history?.actor === view.color ? {...entry, history: undefined} : entry)};
}

// Always restores the save itself, so it also proves that a later request can.
// Builds the views of `seats`, by default all, and says in `summary` which seats owe a decision.
export function inspect(state, phone = false, seats) {
  const game = restore(state);
  const views = [];
  for (const i of seats ?? game.players.keys()) {
    const p = game.players[i];
    const view = Server.getPlayerModel(p);
    rankingPrompt(state, i, view);
    phonePrompt(view.waitingFor);
    if (phone && state.goalScores) for (const goal of [...view.game.milestones, ...view.game.awards]) {
      const scores = state.goalScores[goal.name];
      if (goal.color && Array.isArray(scores) && scores.length === game.players.length && scores.every(Number.isFinite)) {
        goal.snapshot = game.players.map(({color}, seat) => ({color, score: scores[seat]}));
      }
    }
    if (phone) for (const space of view.game.spaces) {
      const record = state.history?.placements?.[space.id];
      if (record && space.tileType === record.tileType) space.placement = record;
    }
    explainHand(p, view);
    explainCards(p, view, state);
    describeSteps(p, view.waitingFor);
    view.requestId = state.requestIds[i] ?? undefined;
    if (phone && view.requestId) view.placements = projectPlacements(p, view.waitingFor);
    views[i] = view;
  }
  const {phase, generation, activePlayer} = game;
  const summary = {phase, generation, active: activePlayer.name,
    pending: pendingRequests(state, game.players.map(p => phase === Phase.END ? undefined : p.getWaitingFor()))};
  return {...copy({views, log: phone ? phoneLog(game, state.history) : game.gameLog}), summary};
}

// Project one seat through the same visibility boundary as a phone. Never
// provide the policy with a Game instance or any other player's prompt.
export function computerViews(state, indices, careful) {
  const game = take(state, careful);
  const views = indices.map(index => {
    const view = privateModel(game.players[index]);
    const passing = view.waitingFor?.title;
    rankingPrompt(state, index, view);
    // Draft scoring reads the next public seat from the engine's pass title.
    if (view.waitingFor?.type === 'rankPack') view.waitingFor.title = passing;
    return view;
  });
  games.set(state, game);
  return views;
}

function privateModel(player) {
  const {id, requestId, game: {spectatorId, ...board}, players, thisPlayer, ...view} =
    Server.getPlayerModel(player);
  const strip = ({id, discordId, ...player}) => player;
  return copy({...view, game: board, players: players.map(strip), thisPlayer: strip(thisPlayer)});
}
