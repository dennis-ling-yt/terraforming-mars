import {publicChange, publicEffects, recordEffects, recordOpening, tileGains} from './action-effects.mjs';
import {Phase} from '../../src/common/Phase.ts';
import {Server} from '../../src/server/models/ServerModel.ts';
import {emptyPayment} from '../src/game.ts';
import {turnAction} from '../src/turnGuide.ts';
import {preludeFizzle} from '../server/log.mjs';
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

function turnBoundary(line) {
  return line.message === '${0} passed' || line.message === '${0} ended turn' || line.message === 'Generation ${0}';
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

// The public totals hold no amount for these. They only say which action they belong to.
const uncounted = new Set([
  '${0} added ${1}${2} to ${3}',
  'Discarded ${0} cards ${1}',
  'Drew and discarded ${0}',
  '${0} for ${1} is blocking 1:i:tr:',
]);

// Finds the lines about other players that belong to a complete action, and those that repeat its totals.
function coveredChanges(lines, rows, incomplete) {
  const covered = new Map();
  const reports = new Map();
  let open;
  for (const [index, line] of lines.entries()) {
    if (line.playerId !== undefined) continue;
    const own = rows[index]?.action;
    const {action, turn, actor, effects} = line.history ?? {};
    if (effects && !incomplete.has(action) && (effects.length || action !== open?.history.action)) {
      open = {history: {turn, action, actor, counted: true}, effects};
    } else if (own ? own !== open?.history.action : turnBoundary(line)) open = undefined;
    if (!open || own) continue;
    if (uncounted.has(line.message)) {
      covered.set(index, {of: open.history.action});
      continue;
    }
    const change = publicChange(line);
    if (!change || change.player === open.history.actor) continue;
    const total = open.effects.find(e => e.kind === change.kind && e.player === change.player && e.unit === change.unit);
    if (!total) continue;
    if (!reports.has(total)) reports.set(total, []);
    reports.get(total).push({index, amount: change.amount, history: open.history});
  }

  // A total is what is left after every gain and loss, so all its lines count when together they fit it.
  for (const [{amount: total}, list] of reports) {
    const fits = n => n * total > 0 && Math.abs(n) <= Math.abs(total);
    const all = fits(list.reduce((n, {amount}) => n + amount, 0));
    let sum = 0;
    for (const {index, amount, history} of list) {
      if (!all && !(amount * total > 0 && fits(sum + amount))) continue;
      sum += amount;
      covered.set(index, history);
    }
  }
  return covered;
}

export function phoneLog(game, history) {
  if (!history?.rows) return game.gameLog;
  const rows = {...history.rows};

  // A later start can make even an earlier placement's inferred source ambiguous.
  const cards = new Map();
  const duplicates = new Set();
  for (const [index, line] of game.gameLog.entries()) {
    const action = rows[index]?.action;
    const card = line.data[1];
    if (line.playerId !== undefined || !action || !actionMessages.has(line.message) ||
        card?.type !== LogMessageDataType.CARD) continue;
    if (!cards.has(action)) cards.set(action, new Set());
    const names = cards.get(action);
    if (names.has(card.value)) duplicates.add(action);
    names.add(card.value);
  }

  // Tie each placement to the bonuses logged with it.
  const gains = new Map();
  for (const [index, line] of game.gameLog.entries()) {
    if (line.message !== '${0} ${1} ${2} at ${3}' || line.data[1]?.value !== 'placed') continue;
    const row = rows[index];
    let action = row?.action;
    if (!action && !row?.outcomes) continue;
    const gained = tileGains(game, index);

    // A final greenery saved by an earlier release has its totals, but no action that ties its other lines to them.
    if (!action) {
      action = 'final:' + index;
      rows[index] = {...row, turn: action, action};
      for (let i = index + 1; i < game.gameLog.length; i++) {
        const next = game.gameLog[i];
        if (rows[i] || turnBoundary(next)) break;
        if (next.playerId === undefined && next.data[0]?.value === row.actor) rows[i] = {turn: action, action, actor: row.actor};
      }
    }
    gains.set(action + ':' + line.data[3]?.value, {owner: line.data[0]?.value, ...gained});
  }
  const income = new Set(Array.from(gains.values()).flatMap(({rows}) => rows));

  const published = new Map();
  const incomplete = new Set();
  const counts = [];

  // Check continuity before seat filtering so a hidden event also ends the run.
  let root;
  const lines = game.gameLog.map((line, index) => {
    const previous = root;
    root = undefined;
    const row = rows[index];
    if (!row || line.playerId !== undefined) return line;
    const {turn, action, actor, cost, paid, tile} = row;
    const boundary = turnBoundary(line);
    const pending = action && history.pending?.action === action;
    if (boundary || pending) return {...line, history: {actor: boundary ? undefined : actor, cost, paid, tile}};

    const [player, ref, unit] = line.data;
    const effects = row.outcomes && publicEffects(game, row.outcomes)?.map(effect => {
      const tile = effect.kind === 'tile' && gains.get(action + ':' + effect.space);
      return tile && tile.owner === actor && tile.gains.length ? {...effect, gains: tile.gains} : effect;
    });
    const detail = {turn, action, actor, cost, paid, tile, effects};
    if (typeof turn === 'string' && turn && typeof action === 'string' && action &&
        typeof actor === 'string' && actor && player?.type === LogMessageDataType.PLAYER && player.value === actor) {
      if (effects) published.set(action, actor);
      if (actionMessages.has(line.message) && ref?.type === LogMessageDataType.CARD &&
          typeof ref.value === 'string' && ref.value) {
        detail.role = 'action';
        if (!effects) incomplete.add(action);
        root = {turn, action, actor, card: ref.value};
      } else if (income.has(index) || (line.message === '${0} ${1} ${2} card(s)' && ref?.value === 'drew') ||
          ((line.message === '${0} gained ${1}${2}' || line.message === '${0} lost ${1}${2}') &&
            (unit?.type === LogMessageDataType.RESOURCE || unit?.type === LogMessageDataType.PRODUCTION)) ||
          line.message === '${0} gained ${1}:i:tr:' || line.message === '${0} lost ${1}:i:tr:') {
        counts.push(detail);
      } else {
        // The totals hold every change of the player who acts, also one that names its source. They cannot name the
        // cards of a public draw.
        const change = publicChange(line);
        if (change && change.kind !== 'draw') counts.push(detail);
        if (previous?.action === action && previous.turn === turn && previous.actor === actor && !duplicates.has(action) &&
            directResult(line, row, previous.card, cards.get(action).size > 1, game.board.spaces, history.placements)) {
          detail.role = 'result';
          root = previous;
        }
      }
    }
    return {...line, history: detail};
  });
  for (const row of counts) {
    if (published.get(row.action) === row.actor && !incomplete.has(row.action)) row.counted = true;
  }
  for (const [index, detail] of coveredChanges(lines, rows, incomplete)) lines[index] = {...lines[index], history: detail};
  return lines;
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
  let group =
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
  const prelude = game.phase === Phase.PRELUDES && preludeChoice(player, prompt);
  const final = conversion === 'Final greenery' && cmd?.type === 'space';
  const firstAction = prompt?.type === 'or' && prompt.options.some(o => o.title?.message === 'Take first action of ${0} corporation');
  const start = final || prelude || firstAction || (first && action !== 'pass' && action !== 'end');
  const effects = recordEffects(player, state, {
    start: start && event, turn: group.turn, action, spaces, offset, actionMessages,
    anchor: line => actionAnchor(line) || (final && line.data[1]?.value === 'placed'),
  });

  const opening = prompt?.type === 'initialCards' ? recordOpening(game, event, offset) : undefined;

  // World Government Advisor suspends the action. Only resume a collector accepted by recordEffects.
  const prior = current.collecting;
  const resumed = !start && effects && game.phase === Phase.SOLAR && state.saved.phase === Phase.ACTION &&
    state.tail.length && typeof prior.turn === 'string' && prior.turn;
  if (resumed) group = {actor: game.players[prior.seat].color, generation, action: prior.action, turn: prior.turn};
  const solo = !resumed && !final && game.phase !== Phase.ACTION && game.phase !== Phase.PRELUDES;

  // An action already records what it paid. Outside one, the log only counts the cards that were bought.
  let bought;
  if (!effects) {
    const pay = player.pay.bind(player);
    player.pay = payment => {
      pay(payment);
      bought = payment;
    };
  }
  return next => {
    if (!effects) delete player.pay;
    const rows = {...current.rows};
    const placements = {...current.placements};
    const lines = game.gameLog.slice(offset);
    let source = conversion ?? (first ? undefined : previous?.source);
    let play;
    let projectIndex;
    let turnId = group.turn;
    let segments = 0;
    let started = first || prelude || final || !!previous || !!resumed;
    for (const [i, line] of lines.entries()) {
      if (line.playerId !== undefined) {
        // A rival's filtered log must not join actions across a private entry.
        turnId = undefined;
        continue;
      }
      const [subject, ref] = line.data;
      const actor = line.message === preludeFizzle && subject?.type === LogMessageDataType.CARD ? ref : subject;
      if (actor?.type !== LogMessageDataType.PLAYER || actor.value !== group.actor) continue;
      if (ref?.type === LogMessageDataType.CARD && line.message === corporationAction) started = true;
      if (!solo && action !== 'end' && action !== 'pass' && started) {
        turnId ??= event + ':' + ++segments;
        rows[offset + i] = {turn: turnId, action: group.action, actor: group.actor};
      }
      if (bought && line.message === '${0} ${1} ${2} card(s)' && ref?.value === 'bought') {
        const paid = Object.fromEntries(Object.entries(bought).filter(([, amount]) => amount > 0));
        rows[offset + i] = {...rows[offset + i], actor: group.actor, paid};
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
    opening?.(next, lines);
    return next;
  };
}
