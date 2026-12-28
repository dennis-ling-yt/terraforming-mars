import {ALL_RESOURCES} from '../../src/common/Resource.ts';
import {SPENDABLE_CARD_RESOURCES} from '../../src/common/inputs/Spendable.ts';
import {LogMessageDataType} from '../../src/common/logs/LogMessageDataType.ts';
import {TileType} from '../../src/common/TileType.ts';

const tracks = game => ({
  temperature: game.getTemperature(), oxygen: game.getOxygenLevel(), oceans: game.board.getOceanSpaces().length,
});

// Only expand known public values. Never copy arbitrary saved objects or draw data to a phone.
export function publicEffects(game, records) {
  if (!Array.isArray(records)) return;
  const list = [];
  for (const record of records) {
    if (!Array.isArray(record) || record.length !== 4) return;
    const [kind, seat, unit, amount] = record;
    if (!Number.isSafeInteger(amount) || !Number.isInteger(seat)) return;
    if (kind === 'global') {
      if (seat !== -1 || !['temperature', 'oxygen', 'oceans'].includes(unit)) return;
      list.push({kind, unit, amount});
      continue;
    }
    const player = game.players[seat]?.color;
    if (!player) return;
    if (kind === 'tile') {
      if (!game.board.spaces.some(s => s.id === unit) || TileType[amount] === undefined) return;
      list.push({kind, player, space: unit, tileType: amount});
    } else if (kind === 'tr' || kind === 'draw') {
      if (unit !== null || (kind === 'draw' && amount <= 0)) return;
      list.push({kind, player, amount});
    } else {
      if (kind === 'payment' && amount >= 0) return;
      if (!['stock', 'production', 'payment'].includes(kind) ||
          !(ALL_RESOURCES.includes(unit) || kind === 'payment' && SPENDABLE_CARD_RESOURCES.includes(unit))) return;
      list.push({kind, player, unit, amount});
    }
  }
  return list;
}

function draws(line) {
  const [, verb, count] = line.data;
  if (line.message === '${0} ${1} ${2} card(s)' && verb.value === 'drew') return Number(count.value);
  if (line.message === '${0} drew ${1}' && verb.type === LogMessageDataType.CARDS) return verb.value.length;
  return 0;
}

// Observe only this command's restored instance. The engine also pays automatic costs
// without a submitted payment, and a net balance can hide a simultaneous gain.
function observe(player) {
  const paid = {};
  const deduct = player.stock.deduct.bind(player.stock);
  player.stock.deduct = (unit, amount, options) => {
    const previous = player.stock[unit];
    deduct(unit, amount, options);
    const spent = previous - player.stock[unit];
    if (spent > 0 && !options?.from) paid[unit] = (paid[unit] ?? 0) + spent;
  };
  const pay = player.pay.bind(player);
  player.pay = payment => {
    pay(payment);
    for (const unit of SPENDABLE_CARD_RESOURCES) {
      if (payment[unit] > 0) paid[unit] = (paid[unit] ?? 0) + payment[unit];
    }
  };
  return {paid, stock: player.stock.asUnits(), production: player.production.asUnits(), tr: player.terraformRating};
}

export function recordEffects(player, state, {start, action, card, spaces, offset, anchor}) {
  const game = player.game;
  const prior = start ? undefined : state.history?.collecting;
  if (!start) {
    if (!prior || prior.revision !== state.revision || prior.seat !== state.tail[0]?.seat ||
        !Array.isArray(prior.values)) return;

    // Never overwrite an earlier action after a restore or a change of writer.
    if (prior.index !== undefined && (!Number.isInteger(prior.index) || prior.index < state.saved.gameLog.length ||
        prior.index >= offset || state.history.rows[prior.index]?.action !== prior.action)) return;
  }
  const seat = prior?.seat ?? game.players.indexOf(player);
  const before = game.players.map(observe);
  const globals = tracks(game);

  // The normal greenery action subtracts plants directly, after paying placement bonuses.
  if (action === 'plants') before[seat].paid.plants = player.plantsNeededForGreenery;
  return (next, lines) => {
    let index = prior?.index;

    // A Prelude can play a paid project. Split the results at its own public play line.
    const nested = index !== undefined && card ? lines.findIndex(line =>
      line.playerId === undefined && line.data[0]?.value === player.color &&
      line.data[1]?.type === LogMessageDataType.CARD && line.data[1].value === card && anchor(line)) : -1;
    if (nested >= 0) {
      const rows = next.history.rows;
      rows[index] = {...rows[index], outcomes: prior.values};
      index = offset + nested;
    }
    const values = prior && nested < 0 ? [...prior.values] : [];
    const add = (kind, i, unit, n) => {
      if (n) values.push([kind, i, unit, n]);
    };
    for (const [i, p] of game.players.entries()) {
      const {paid, stock, production, tr} = before[i];
      for (const [unit, n] of Object.entries(paid)) add('payment', i, unit, -n);
      for (const unit of ALL_RESOURCES) {
        add('stock', i, unit, p.stock[unit] - stock[unit] + (paid[unit] ?? 0));
        add('production', i, unit, p.production[unit] - production[unit]);
      }
      add('tr', i, null, p.terraformRating - tr);
    }
    for (const [key, n] of Object.entries(tracks(game))) add('global', -1, key, n - globals[key]);
    for (const s of game.board.spaces) {
      if (s.tile && spaces.get(s.id) !== s.tile) {
        values.push(['tile', game.players.indexOf(s.player ?? player), s.id, s.tile.tileType]);
      }
    }
    for (const [i, line] of lines.entries()) {
      const subject = line.data[0];
      if (line.playerId !== undefined || subject?.type !== LogMessageDataType.PLAYER) continue;
      const owner = game.players.findIndex(p => p.color === subject.value);
      if (owner < 0) continue;
      if (owner === seat && anchor(line)) index ??= offset + i;
      add('draw', owner, null, draws(line));
    }

    // Unlike the display grouping, the replay tail survives a solar choice or a rival's reply.
    if (next.tail.length) {
      next.history.collecting = {revision: next.revision, action: start || prior.action, seat, index, values};
    } else if (index !== undefined) {
      const rows = next.history.rows;
      rows[index] = {...rows[index], outcomes: values};
    }
  };
}
