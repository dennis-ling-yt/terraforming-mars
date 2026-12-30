import {ALL_RESOURCES} from '../../src/common/Resource.ts';
import {SPENDABLE_CARD_RESOURCES} from '../../src/common/inputs/Spendable.ts';
import {LogMessageDataType} from '../../src/common/logs/LogMessageDataType.ts';
import {SpaceBonus} from '../../src/common/boards/SpaceBonus.ts';
import {TileType} from '../../src/common/TileType.ts';
import {preludeFizzle} from '../server/log.mjs';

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

const printedBonuses = {titanium: SpaceBonus.TITANIUM, steel: SpaceBonus.STEEL, plants: SpaceBonus.PLANT, heat: SpaceBonus.HEAT};

// Reads what a single tile paid. The engine logs each printed bonus directly after its placement, then
// any ocean income. Only triggers that name their card can come between them.
export function tileGains(game, index) {
  const [owner, , , target] = game.gameLog[index].data;
  const bonus = game.board.spaces.find(s => s.id === target?.value)?.bonus ?? [];
  const printed = type => bonus.filter(b => b === type).length;
  const gains = [];
  const rows = [];
  for (let i = index + 1; i < game.gameLog.length; i++) {
    const line = game.gameLog[i];
    if (line.playerId !== undefined || line.message.includes(' because of ${3}')) continue;
    const [subject, amount, unit] = line.data;
    if (subject?.type !== LogMessageDataType.PLAYER || subject.value !== owner.value) break;
    const n = Number(amount?.value);
    let gain;
    if (line.message === '${0} gained ${1}:r:mc: from ${2} ocean(s)') {
      gain = {kind: 'stock', unit: 'megacredits', amount: n};
    } else if (line.message === '${0} gained ${1}${2}' && unit?.type === LogMessageDataType.RESOURCE &&
        n > 0 && n === printed(printedBonuses[unit.value])) {
      gain = {kind: 'stock', unit: unit.value, amount: n};
    } else if (draws(line) > 0 && draws(line) === printed(SpaceBonus.DRAW_CARD)) {
      gain = {kind: 'draw', amount: draws(line)};
    }
    if (!gain || gains.some(g => g.kind === gain.kind && g.unit === gain.unit)) break;
    gains.push(gain);
    rows.push(i);
  }
  return {gains, rows};
}

// Reads a logged change that a measured action can also report for that player.
export function publicChange(line) {
  const [subject, amount, unit] = line.data;
  if (line.playerId !== undefined || subject?.type !== LogMessageDataType.PLAYER) return;
  const drawn = draws(line);
  if (drawn) return {kind: 'draw', player: subject.value, amount: drawn};

  // Some cards, such as Arctic Algae, write the amount into the sentence itself.
  const fixed = /^\$\{0\} gained ([1-9]\d*):([rp]):(\w+): (?:from|for) /.exec(line.message);
  const resource = fixed?.[3] === 'mc' ? 'megacredits' : fixed?.[3];
  if (ALL_RESOURCES.includes(resource)) {
    return {kind: fixed[2] === 'p' ? 'production' : 'stock', player: subject.value, unit: resource, amount: Number(fixed[1])};
  }
  const sign = /^\$\{0\} gained /.test(line.message) ? 1 :
    /^\$\{0\} lost /.test(line.message) || line.message === '${3} stole ${1} ${2} from ${0}' ? -1 : 0;
  const n = sign * Number(amount?.value);
  if (!Number.isSafeInteger(n) || !n) return;
  if (/^\$\{0\} \w+ \$\{1\}:i:tr:/.test(line.message)) return {kind: 'tr', player: subject.value, amount: n};
  if (/^\$\{0\} \w+ \$\{1\}:r:mc: from /.test(line.message)) return {kind: 'stock', player: subject.value, unit: 'megacredits', amount: n};
  const kind = {[LogMessageDataType.RESOURCE]: 'stock', [LogMessageDataType.PRODUCTION]: 'production'}[unit?.type];
  return kind && {kind, player: subject.value, unit: unit.value, amount: n};
}

// Observe only this command. The engine also pays automatic costs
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

// The next command can continue on this game and observes it from the start.
function release(game) {
  for (const p of game.players) {
    delete p.stock.deduct;
    delete p.pay;
  }
}

// Lists one player's own changes since they were observed.
function changes(player, seat, {paid, stock, production, tr}) {
  return [
    ...Object.entries(paid).map(([unit, n]) => ['payment', seat, unit, -n]),
    ...ALL_RESOURCES.flatMap(unit => [
      ['stock', seat, unit, player.stock[unit] - stock[unit] + (paid[unit] ?? 0)],
      ['production', seat, unit, player.production[unit] - production[unit]],
    ]),
    ['tr', seat, null, player.terraformRating - tr],
  ].filter(record => record[3]);
}

const keptCards = '${0} kept ${1} project cards';

// The last opening choice plays every corporation at once. Give each player their own play and purchase.
export function recordOpening(game, event, offset) {
  const before = game.players.map(observe);
  return (next, lines) => {
    release(game);

    // An unanswered choice leaves these totals incomplete.
    if (next.tail.length) return;
    for (const [seat, player] of game.players.entries()) {
      const own = lines.flatMap((line, i) => line.playerId === undefined &&
        line.data[0]?.type === LogMessageDataType.PLAYER && line.data[0].value === player.color ? [{line, index: offset + i}] : []);
      const played = own.find(({line}) => line.message === '${0} played ${1}');
      const kept = own.find(({line}) => line.message === keptCards);
      if (!played || !kept) continue;
      const id = event + ':' + seat;
      const values = changes(player, seat, before[seat]);
      const drawn = own.reduce((n, {line}) => n + draws(line), 0);
      if (drawn) values.push(['draw', seat, null, drawn]);
      const {rows} = next.history;
      for (const {index} of own) rows[index] = {...rows[index], turn: id, action: id, actor: player.color};
      rows[played.index].outcomes = values.filter(([kind]) => kind !== 'payment');
      const paid = values.filter(([kind]) => kind === 'payment');
      if (paid.length) rows[kept.index].outcomes = paid;
    }
  };
}

export function recordEffects(player, state, {start, turn, action, spaces, offset, anchor, actionMessages}) {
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
  return (next, lines, projectIndex) => {
    release(game);
    let index = prior?.index;

    // A Prelude can play a paid project. Split the results at its own public play line.
    const nested = index !== undefined && projectIndex !== undefined;
    if (nested) {
      const rows = next.history.rows;
      rows[index] = {...rows[index], outcomes: prior.values};
      index = projectIndex;
    }
    const values = prior && !nested ? [...prior.values] : [];
    const add = (kind, i, unit, n) => {
      if (!n) return;
      const at = values.findIndex(v => Array.isArray(v) && v.length === 4 &&
        v[0] === kind && v[1] === i && v[2] === unit && Number.isSafeInteger(v[3]));
      if (at < 0) {
        values.push([kind, i, unit, n]);
      } else {
        const total = values[at][3] + n;
        if (total === 0) values.splice(at, 1);
        else values[at] = [kind, i, unit, total];
      }
    };
    for (const [i, p] of game.players.entries()) {
      for (const record of changes(p, i, before[i])) add(...record);
    }
    for (const [key, n] of Object.entries(tracks(game))) add('global', -1, key, n - globals[key]);
    for (const s of game.board.spaces) {
      if (s.tile && spaces.get(s.id) !== s.tile) {
        values.push(['tile', game.players.indexOf(s.player ?? player), s.id, s.tile.tileType]);
      }
    }
    for (const [i, line] of lines.entries()) {
      const fizzled = line.message === preludeFizzle && line.data[0]?.type === LogMessageDataType.CARD;
      const subject = line.data[fizzled ? 1 : 0];
      if (line.playerId !== undefined || subject?.type !== LogMessageDataType.PLAYER) continue;
      const owner = game.players.findIndex(p => p.color === subject.value);
      if (owner < 0) continue;

      // The public fizzle sentence already includes the compensation.
      if (fizzled) add('stock', owner, 'megacredits', -15);
      if (owner === seat && anchor(line)) index ??= offset + i;
      add('draw', owner, null, draws(line));
    }

    // The replay tail survives a solar choice or a rival's reply.
    if (next.tail.length) {
      next.history.collecting = {revision: next.revision, action: start || prior.action, turn: start ? turn : prior.turn, seat, index, values};
    } else if (index !== undefined) {
      const rows = next.history.rows;
      rows[index] = {...rows[index], outcomes: values};

      // An empty list distinguishes a play covered by this action from an interrupted recording.
      for (let i = state.saved.gameLog.length; i < game.gameLog.length; i++) {
        const row = rows[i];
        if (!row?.action || row.action !== rows[index].action || row.outcomes !== undefined ||
            typeof row.turn !== 'string' || !row.turn || row.actor !== game.players[seat].color) continue;
        const line = game.gameLog[i];
        const [actor, card] = line.data;
        if (line.playerId !== undefined || !actionMessages.has(line.message) ||
            actor?.type !== LogMessageDataType.PLAYER || actor.value !== row.actor ||
            card?.type !== LogMessageDataType.CARD || typeof card.value !== 'string' || !card.value) continue;
        rows[i] = {...row, outcomes: []};
      }
    }
  };
}
