import {publicEffects, recordEffects} from './action-effects.mjs';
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

// The public totals hold no amount for these, so only the command that wrote them says which action they belong to.
const uncounted = new Set([
  '${0} added ${1}${2} to ${3}',
  'Discarded ${0} cards ${1}',
  'Drew and discarded ${0}',
  '${0} for ${1} is blocking 1:i:tr:',
]);

// Finds the saved total that a line about another player repeats, such as a gain, an attack or a theft.
function rivalChange(line, actor, effects) {
  if (line.playerId !== undefined || !actor || !effects) return;
  const [owner, quantity, unit, source] = line.data;
  if (owner?.type !== LogMessageDataType.PLAYER || owner.value === actor ||
      quantity?.type !== LogMessageDataType.RAW_STRING) return;
  const count = Number(quantity.value);
  if (!Number.isSafeInteger(count) || count <= 0) return;
  const rating = /^\$\{0\} (gained|lost) \$\{1\}:i:tr:( from \$\{2\})?$/.exec(line.message);
  if (rating) {
    const amount = rating[1] === 'lost' ? -count : count;
    return effects.find(e => e.kind === 'tr' && e.player === owner.value && e.amount === amount);
  }
  const theft = line.message === '${3} stole ${1} ${2} from ${0}';
  const change = /^\$\{0\} (gained|lost) \$\{1\}\$\{2\}( because of \$\{3\})?$/.exec(line.message);
  if (!theft && !change) return;
  const kind = unit?.type === LogMessageDataType.PRODUCTION ? 'production' :
    unit?.type === LogMessageDataType.RESOURCE ? 'stock' : undefined;
  const same = e => e.kind === kind && e.unit === unit.value;

  // A theft also names what the thief gained, so the action has to show both sides. The thief's own total can hold more,
  // such as a corporation's bonus for the card, just as it holds the lines about the thief's other gains.
  if (theft && (source?.type !== LogMessageDataType.PLAYER || source.value !== actor ||
      !effects.some(e => same(e) && e.player === actor && e.amount >= count))) return;
  const amount = theft || change?.[1] === 'lost' ? -count : count;
  return effects.find(e => same(e) && e.player === owner.value && e.amount === amount);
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

  const published = new Map();
  const incomplete = new Set();
  const counts = [];
  const rivals = [];

  // Check continuity before seat filtering so a hidden event also ends the run.
  let root;
  const lines = game.gameLog.map((line, index) => {
    const previous = root;
    root = undefined;
    const row = history.rows[index];
    if (!row || line.playerId !== undefined) return line;
    if (Number.isSafeInteger(row.coveredBy)) {
      rivals.push([index, row.coveredBy]);
      return line;
    }
    const {turn, action, actor, cost, paid, tile} = row;
    const boundary = line.message === '${0} passed' || line.message === '${0} ended turn';
    const pending = action && history.pending?.action === action;
    if (boundary || pending) return {...line, history: {actor: boundary ? undefined : actor, cost, paid, tile}};

    const [player, ref, unit] = line.data;
    const effects = row.outcomes && publicEffects(game, row.outcomes);
    const detail = {turn, action, actor, cost, paid, tile, effects};
    if (typeof turn === 'string' && turn && typeof action === 'string' && action &&
        typeof actor === 'string' && actor && player?.type === LogMessageDataType.PLAYER && player.value === actor) {
      if (effects) published.set(action, actor);
      if (actionMessages.has(line.message) && ref?.type === LogMessageDataType.CARD &&
          typeof ref.value === 'string' && ref.value) {
        detail.role = 'action';
        if (!effects) incomplete.add(action);
        root = {turn, action, actor, card: ref.value};
      } else if ((line.message === '${0} ${1} ${2} card(s)' && ref?.value === 'drew') ||
          ((line.message === '${0} gained ${1}${2}' || line.message === '${0} lost ${1}${2}') &&
            (unit?.type === LogMessageDataType.RESOURCE || unit?.type === LogMessageDataType.PRODUCTION)) ||
          line.message === '${0} gained ${1}:i:tr:' || line.message === '${0} lost ${1}:i:tr:') {
        counts.push(detail);
      } else if (previous?.action === action && previous.turn === turn && previous.actor === actor &&
          !duplicates.has(action) &&
          directResult(line, row, previous.card, cards.get(action).size > 1, game.board.spaces, history.placements)) {
        detail.role = 'result';
        root = previous;
      }
    }
    return {...line, history: detail};
  });
  for (const row of counts) {
    if (published.get(row.action) === row.actor && !incomplete.has(row.action)) row.counted = true;
  }
  const covered = new Set();
  for (const [index, source] of rivals) {
    const root = lines[source]?.history;
    if (!root?.action || published.get(root.action) !== root.actor) continue;
    if (lines[index].playerId !== undefined) continue;
    if (!uncounted.has(lines[index].message)) {
      const change = rivalChange(lines[index], root.actor, root.effects);
      if (!change || covered.has(change)) continue;
      covered.add(change);
    }
    lines[index] = {...lines[index], history: {coveredBy: root.action}};
  }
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
    const index = effects?.(next, lines, projectIndex);
    if (index === undefined) return next;

    // A later choice can change the total again. Recheck it when projecting the finished action.
    const root = rows[index];
    if (!root?.action) return next;
    let totals;
    let earlier;
    const matched = new Set();
    for (const [i, line] of lines.entries()) {
      if (rows[offset + i] || line.playerId !== undefined || line.data[0]?.value === root.actor) continue;
      if (uncounted.has(line.message)) {
        rows[offset + i] = {coveredBy: index};
        continue;
      }
      totals ??= publicEffects(game, root.outcomes ?? next.history.collecting?.values);
      const change = rivalChange(line, root.actor, totals);
      if (!change || matched.has(change)) continue;
      if (!start && (prior.index === undefined || prior.index === index)) {
        earlier ??= publicEffects(game, prior.values);
        if (!earlier || earlier.some(e => e.player === change.player && e.kind === change.kind && e.unit === change.unit)) continue;
      }
      matched.add(change);
      rows[offset + i] = {coveredBy: index};
    }
    return next;
  };
}
