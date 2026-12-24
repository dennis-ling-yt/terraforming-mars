import {Phase} from '../../src/common/Phase.ts';
import {Server} from '../../src/server/models/ServerModel.ts';
import {emptyPayment} from '../src/game.ts';
import {turnAction} from '../src/turnGuide.ts';
import {turn} from './stage.mjs';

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
  return next => {
    const rows = {...current.rows};
    const placements = {...current.placements};
    const lines = game.gameLog.slice(offset);
    let source = conversion ?? (first ? undefined : previous?.source);
    let play;
    for (const [i, line] of lines.entries()) {
      if (line.playerId) continue;
      const [actor, ref] = line.data;
      if (actor?.type !== 2 || actor.value !== seat) continue;
      if (!solo && action !== 'end' && action !== 'pass' && (first || previous || game.phase === Phase.PRELUDES)) {
        rows[offset + i] = {turn: group.turn, action: group.action, actor: seat};
      }
      if (
        ref?.type === 3 &&
        [
          '${0} played ${1}',
          '${0} played ${1} [ ${2} ]',
          '${0} used ${1} standard project',
          '${0} used ${1} action',
          '${0} took the first action of ${1} corporation',
        ].includes(line.message)
      ) {
        source = ref.value;
        play = offset + i;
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
          line.data?.[3]?.type === 13 &&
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
      if (at !== undefined && !rows[at]?.tile) rows[at] = {...rows[at], tile: link};
    }
    const waiting = player.getWaitingFor();
    const pending =
      !solo &&
      waiting &&
      !turn(waiting) &&
      game.generation === generation &&
      game.activePlayer === player &&
      (game.phase === Phase.ACTION || (game.phase === Phase.PRELUDES && waiting.type !== 'card'));
    next.history = {
      version: 1,
      rows,
      placements,
      pending: pending ? {...group, source} : undefined,
      last: !solo && !pending && turn(waiting) ? group : undefined,
    };
    return next;
  };
}
