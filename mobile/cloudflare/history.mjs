import {publicEffects, recordEffects} from './action-effects.mjs';
import {Phase} from '../../src/common/Phase.ts';
import {Server} from '../../src/server/models/ServerModel.ts';
import {emptyPayment} from '../src/game.ts';
import {turnAction} from '../src/turnGuide.ts';
import {preludeChoice, turn} from './stage.mjs';
import {LogMessageDataType} from '../../src/common/logs/LogMessageDataType.ts';

const corporationAction = '${0} took the first action of ${1} corporation';
const actionMessages = new Set([
  '${0} played ${1}',
  '${0} played ${1} [ ${2} ]',
  '${0} used ${1} standard project',
  '${0} used ${1} action',
  corporationAction,
]);

function actionAnchor(line) {
  return actionMessages.has(line.message) || line.message === '${0} used ${1} standard action' ||
    line.message === '${0} claimed ${1} milestone' || line.message === '${0} funded ${1} award';
}

function directResult(line, row, card, multiple, spaces, placements) {
  if (line.message === '${0} gained ${1}${2} because of ${3}') {
    const [, , unit, source] = line.data;
    return (unit?.type === LogMessageDataType.RESOURCE || unit?.type === LogMessageDataType.PRODUCTION) &&
      source?.type === LogMessageDataType.CARD && source.value === card;
  }
  if (line.message === '${0} gained ${1}:i:tr: from ${2}') {
    const source = line.data[2];
    return source?.type === LogMessageDataType.CARD && source.value === card;
  }
  const [, verb, , target] = line.data;
  if (line.message !== '${0} ${1} ${2} at ${3}' || verb?.value !== 'placed' ||
      target?.type !== LogMessageDataType.SPACE || !target.value || row.tile?.id !== target.value ||
      typeof row.tile.event !== 'string' || !row.tile.event) return false;
  const placement = placements?.[target.value];
  if (placement?.event !== row.tile.event || placement.actor !== row.actor || placement.source !== card) return false;
  const tile = spaces.find(space => space.id === target.value)?.tile;
  return tile && tile.tileType === placement.tileType && (tile.card === card || (!multiple && tile.card === undefined));
}

export function phoneLog(game, history) {
  if (!history?.rows) return game.gameLog;

  // A later start can make even an earlier placement's inferred source ambiguous.
  const cards = new Map();
  const duplicates = new Set();
  for (const [index, line] of game.gameLog.entries()) {
    const action = history.rows[index]?.action;
    const card = line.data[1];
    if (line.playerId !== undefined || !action || !actionMessages.has(line.message) ||
        card?.type !== LogMessageDataType.CARD) continue;
    if (!cards.has(action)) cards.set(action, new Set());
    const names = cards.get(action);
    if (names.has(card.value)) duplicates.add(action);
    names.add(card.value);
  }

  // Check continuity before seat filtering so a hidden event also ends the run.
  let root;
  return game.gameLog.map((line, index) => {
    const previous = root;
    root = undefined;
    const row = history.rows[index];
    if (!row || line.playerId !== undefined) return line;
    const {turn, action, actor, cost, paid, tile} = row;
    const boundary = line.message === '${0} passed' || line.message === '${0} ended turn';
    const pending = action && history.pending?.action === action;
    if (boundary || pending) return {...line, history: {actor: boundary ? undefined : actor, cost, paid, tile}};

    const [player, ref] = line.data;
    let role;
    if (typeof turn === 'string' && turn && typeof action === 'string' && action &&
        typeof actor === 'string' && actor && player?.type === LogMessageDataType.PLAYER && player.value === actor) {
      if (actionMessages.has(line.message) && ref?.type === LogMessageDataType.CARD &&
          typeof ref.value === 'string' && ref.value) {
        role = 'action';
        root = {turn, action, actor, card: ref.value};
      } else if (previous?.action === action && previous.turn === turn && previous.actor === actor &&
          !duplicates.has(action) &&
          directResult(line, row, previous.card, cards.get(action).size > 1, game.board.spaces, history.placements)) {
        role = 'result';
        root = previous;
      }
    }
    const effects = row.outcomes && publicEffects(game, row.outcomes);
    return {...line, history: {turn, action, actor, cost, paid, tile, role, effects}};
  });
}

// Keep annotations outside the serialized game. Replay compares the exact original log.
export function recordHistory(player, state, cmd) {
  const game = player.game;
  const prompt = player.getWaitingFor();
  const seat = player.color;
  const offset = game.gameLog.length;
  const generation = game.generation;
  const steel = player.steel;
  const current = state.history ?? {};
  const previous =
    current.pending?.actor === seat && current.pending.generation === generation ? current.pending : undefined;
  const first = turn(prompt);
  const previousTurn = current.last;
  const sameTurn =
    first &&
    player.actionsTakenThisRound === 1 &&
    previousTurn?.actor === seat &&
    previousTurn.generation === generation;
  const event = generation + ':' + (state.revision + 1);
  const group =
    first || !previous
      ? {actor: seat, generation, action: event, turn: sameTurn ? previousTurn.turn : event}
      : previous;
  const spaces = new Map(game.board.spaces.map(s => [s.id, s.tile]));
  const selected = first && cmd?.type === 'or' && prompt.options[cmd.index];
  const action = selected && turnAction(prompt, selected);
  let input = prompt;
  while (cmd?.type === 'or') {
    input = input?.options?.[cmd.index];
    cmd = cmd.response;
  }
  const conversion =
    action === 'plants'
      ? 'Plant conversion'
      : action === 'heat'
        ? 'Heat conversion'
        : prompt?.title === 'Place any final greenery from plants'
          ? 'Final greenery'
          : undefined;
  const card = cmd?.type === 'projectCard' ? cmd.card : undefined;
  const price =
    card &&
    input?.type === 'projectCard' &&
    Server.getWaitingFor(player, input)?.cards?.find(c => c.name === card)?.calculatedCost;
  const solo = game.phase !== Phase.ACTION && game.phase !== Phase.PRELUDES;
  const prelude = game.phase === Phase.PRELUDES && preludeChoice(player, prompt);
  const final = conversion === 'Final greenery' && cmd?.type === 'space';
  const firstAction = prompt?.type === 'or' && prompt.options.some(o => o.title?.message === 'Take first action of ${0} corporation');
  const start = final || prelude || firstAction || (first && action !== 'pass' && action !== 'end');
  const effects = recordEffects(player, state, {
    start: start && event, action, spaces, offset,
    anchor: line => actionAnchor(line) || (final && line.data[1]?.value === 'placed'),
  });
  return next => {
    const rows = {...current.rows};
    const placements = {...current.placements};
    const lines = game.gameLog.slice(offset);
    let source = conversion ?? (first ? undefined : previous?.source);
    let play;
    let projectIndex;
    let turnId = group.turn;
    let segments = 0;
    let started = first || prelude || !!previous;
    for (const [i, line] of lines.entries()) {
      if (line.playerId) {
        // A rival's filtered log must not join actions across a private entry.
        turnId = undefined;
        continue;
      }
      const [actor, ref] = line.data;
      if (actor?.type !== LogMessageDataType.PLAYER || actor.value !== seat) continue;
      if (ref?.type === LogMessageDataType.CARD && line.message === corporationAction) started = true;
      if (!solo && action !== 'end' && action !== 'pass' && started) {
        turnId ??= event + ':' + ++segments;
        rows[offset + i] = {turn: turnId, action: group.action, actor: seat};
      }
      if (ref?.type === LogMessageDataType.CARD && actionMessages.has(line.message)) {
        source = ref.value;
        play = offset + i;
        if (source === card) projectIndex = play;
        if (source === card && Number.isInteger(price) && cmd.payment) {
          const paid = Object.fromEntries(
            Object.keys(emptyPayment())
              .filter(key => cmd.payment[key] > 0)
              .map(key => [key, cmd.payment[key]])
          );
          const cash = Object.keys(paid).every(key => key === 'megacredits') && (paid.megacredits ?? 0) === price;
          rows[play] = {...rows[play], cost: cash ? price : undefined, paid: cash ? undefined : paid};
        } else if (
          source === 'Space Elevator' &&
          line.message === '${0} used ${1} action' &&
          steel - player.steel === 1
        ) {
          rows[play] = {...rows[play], paid: {steel: 1}};
        }
      }
    }
    for (const space of game.board.spaces) {
      if (spaces.get(space.id) === space.tile) continue;
      delete placements[space.id];
      if (!space.tile) continue;
      const index = lines.findIndex(
        line =>
          !line.playerId &&
          line.data?.[3]?.type === LogMessageDataType.SPACE &&
          line.data[3].value === space.id &&
          line.data[1]?.value === 'placed'
      );
      const id = space.id;
      const link = {event: event + ':' + id, id};
      const cause = space.tile.card ?? source;
      placements[id] = {
        event: link.event,
        source: cause,
        actor: space.player?.color ?? seat,
        tileType: space.tile.tileType,
      };
      // The engine has no separate placement log line for orbital cities.
      const at = index >= 0 ? offset + index : play;
      if (at !== undefined && !rows[at]?.tile) rows[at] = {...rows[at], actor: placements[id].actor, tile: link};
    }
    const waiting = player.getWaitingFor();
    const pending =
      !solo &&
      waiting &&
      !turn(waiting) &&
      game.generation === generation &&
      game.activePlayer === player &&
      (game.phase === Phase.ACTION ||
        (game.phase === Phase.PRELUDES && !preludeChoice(player, waiting)));
    next.history = {
      version: 1,
      rows,
      placements,
      pending: pending ? {...group, source, turn: turnId} : undefined,
      last: !solo && !pending && turnId && turn(waiting) ? {...group, turn: turnId} : undefined,
    };
    effects?.(next, lines, projectIndex);
    return next;
  };
}
