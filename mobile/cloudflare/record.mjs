import {cardName, emptyPayment, messageText} from '../src/game.ts';
import {activityEntry, recapRow} from '../server/log.mjs';
import {tileTypeToString} from '../../src/common/TileType.ts';
import {SpaceName} from '../../src/common/boards/SpaceName.ts';
import {spaceBonusToString} from '../../src/common/boards/SpaceBonus.ts';
import {LogMessageDataType} from '../../src/common/logs/LogMessageDataType.ts';
import {EXPANSIONS, MODULE_NAMES} from '../../src/common/cards/GameModule.ts';
import {turn} from './stage.mjs';
import {nextPack} from './stack-ranking.mjs';

const units = {megacredits: 'M€', steel: 'steel', titanium: 'titanium', plants: 'plants', energy: 'energy', heat: 'heat'};
const labels = {...units, spireScience: 'Spire science'};
const payment = emptyPayment();
const amounts = source => Object.fromEntries(Object.entries(units).map(([key, label]) => [label, source[key]]));
const names = list => list.map(item => item.name);

function spaceName(game, id) {
  if (id === SpaceName.GANYMEDE_COLONY) return 'Ganymede';
  if (id === SpaceName.PHOBOS_SPACE_HAVEN) return 'Phobos';
  if (Object.hasOwn(game.board.A9, id)) return game.board.A9[id];
  throw Error('Unknown map space.');
}

function keyed(entries) {
  const result = Object.fromEntries(entries);
  if (Object.keys(result).length !== entries.length) throw Error('A name repeats.');
  return result;
}

const cards = list => keyed(list.map(name => [name, true]));

function position(game) {
  const tiles = [];
  for (const {id, tile, player} of game.board.spaces) {
    if (!tile && !player) continue;
    const kind = tile ? tileTypeToString[tile.tileType] : 'claimed';
    tiles.push([spaceName(game, id), player ? kind + ', ' + player.name : kind]);
  }
  return {
    generation: game.generation, phase: game.phase, temperature: game.getTemperature(), oxygen: game.getOxygenLevel(),
    oceans: game.board.getOceanSpaces().length, order: names(game.playersInGenerationOrder),
    passed: [...game.passedPlayers].map(id => game.getPlayerById(id).name), turn: game.activePlayer.name,
    milestones: keyed(game.claimedMilestones.map(({milestone, player}) => [milestone.name, player.name])),
    awards: keyed(game.fundedAwards.map(({award, player}) => [award.name, player.name])),
    tiles: keyed(tiles),
    players: keyed(game.players.map(p => {
      const played = p.tableau.asArray();
      const corp = p.tableau.corporations()[0] ?? p.pickedCorporationCard;
      return [p.name, {
        ...(corp && {corporation: corp.name}), TR: p.terraformRating, stock: amounts(p.stock), production: amounts(p.production),
        hand: cards(names(p.cardsInHand)), preludes: cards(names(p.preludeCardsInHand)),
        drafted: cards([...names(p.draftedCards), ...(p.pendingResearch?.cards ?? [])]),
        played: keyed(played.map(c => [c.name, c.resourceCount ?? 0])),
        tags: Object.fromEntries(Object.entries(p.tags.countAllTags()).filter(([, n]) => n)),
      }];
    })),
  };
}

const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);

function changes(before, after) {
  const patch = [];
  for (const key of Object.keys(before)) {
    if (!Object.hasOwn(after, key)) patch.push([key, null]);
  }
  for (const key of Object.keys(after)) {
    const old = Object.hasOwn(before, key) ? before[key] : undefined;
    const value = after[key];
    if (old === value) continue;
    if (object(old) && object(value)) {
      const nested = changes(old, value);
      if (nested) patch.push([key, nested]);
    } else if (!Array.isArray(value) || JSON.stringify(old) !== JSON.stringify(value)) {
      patch.push([key, value]);
    }
  }
  return patch.length ? Object.fromEntries(patch) : undefined;
}

function apply(state, patch) {
  if (!object(patch)) return patch;
  if (!object(state)) state = {};
  const entries = Object.entries(state).filter(([key]) => !Object.hasOwn(patch, key));
  for (const [key, value] of Object.entries(patch)) {
    if (value !== null) entries.push([key, apply(Object.hasOwn(state, key) ? state[key] : undefined, value)]);
  }
  return Object.fromEntries(entries);
}

const playerName = (game, color) => game.players.find(p => p.color === color).name;

function worded(game, message) {
  const data = message.data.map(d => {
    if (d.type === LogMessageDataType.PLAYER) return {...d, value: playerName(game, d.value)};
    if (d.type === LogMessageDataType.SPACE) return {...d, value: spaceName(game, d.value)};
    return d;
  });
  return {...message, data};
}

function words(values, allowed = units) {
  return Object.entries(values).filter(([k, n]) => Object.hasOwn(allowed, k) && n > 0)
    .map(([k, n]) => n + ' ' + (labels[k] ?? k)).join(' + ') || 'nothing';
}

function describe(game, before, player, input, cmd) {
  const prompt = typeof input.title === 'string' ? input.title : messageText(worded(game, input.title));
  const title = turn(input) ? '' : cardName(prompt).trim();
  const say = text => [title, text].filter(Boolean).join(': ');
  switch (cmd.type) {
    case 'or': {
      const part = describe(game, before, player, input.options[cmd.index], cmd.response);
      return {did: say(part.did), from: part.from};
    }
    case 'and':
    case 'initialCards': {
      const parts = cmd.responses.map((response, i) => describe(game, before, player, input.options[i], response));
      const from = parts.flatMap(p => p.from ?? []);
      return {did: say(parts.map(p => p.did).join('; ')), from: from.length ? from : undefined};
    }
    case 'card': {
      const offered = names(input.cards);
      const visible = [player.hand, player.preludes, player.drafted, ...Object.values(before.players).map(p => p.played)];
      const hidden = offered.some(name => !visible.some(set => Object.hasOwn(set, name)));
      return {did: say(cmd.cards.join(', ') || 'none'), from: hidden ? offered : undefined};
    }
    case 'projectCard': return {did: say(cardName(cmd.card) + ', paid ' + words(cmd.payment, payment))};
    case 'payment': return {did: say('paid ' + words(cmd.payment, payment))};
    case 'space': return {did: say(spaceName(game, cmd.spaceId))};
    case 'player': return {did: say(playerName(game, cmd.player))};
    case 'amount': return {did: say(String(cmd.amount))};
    case 'resource': return {did: say(units[cmd.resource])};
    case 'resources':
    case 'productionToLose': return {did: say(words(cmd.units))};
    default: return {did: title};
  }
}

function decision(game, state, seat, cmd, before) {
  if (state.ballot) {
    const pack = nextPack(state.ballot, seat);
    return {did: 'Rank pack ' + (pack.index + 1) + ' of ' + pack.total + ': ' + cmd.cards.join(', '), from: pack.cards};
  }
  const player = game.players[seat];
  return describe(game, before, before.players[player.name], player.getWaitingFor(), cmd);
}

// A batch can be abandoned at any step. Only the envelope that reaches persist owns its notes.
const notes = new WeakMap();

function append(state, result, note) {
  notes.set(result, [...(notes.get(state) ?? []), note]);
}

export const recorder = {
  before(game, state, seat, cmd) {
    const before = position(game);
    return {before, log: game.gameLog.length, gen: game.generation, player: game.players[seat].name,
      ...decision(game, state, seat, cmd, before)};
  },
  after(game, state, result, note) {
    const at = Math.floor((Date.now() - game.gameLog[0].timestamp) / 1000);
    append(state, result, note && {...note, n: result.revision, at, after: position(game)});
  },
  failed: append,
};

function gap(head, revision, state) {
  const missing = revision - head.revision;
  const patch = changes(head.state, state);
  if (missing || patch) return {missing, changes: patch};
}

function validHead(head) {
  return Number.isSafeInteger(head?.revision) && head.revision >= 0 && object(head.state) && object(head.state.players);
}

function prepareRecord(sql, baseRevision) {
  sql.exec('CREATE TABLE IF NOT EXISTS record (id INTEGER PRIMARY KEY, text TEXT)');
  const row = sql.exec('SELECT text FROM record WHERE id=-1').toArray()[0];
  let head;
  if (row) {
    try {
      head = JSON.parse(row.text);
    } catch { /* A damaged head cannot tell us which game these rows belong to. */ }
  }
  if (validHead(head) && head.revision <= baseRevision) return head;

  // A failed insert must not bring back a discarded branch.
  sql.exec('DELETE FROM record');
}

function write(sql, batch, head) {
  if (!head) {
    const first = batch[0];
    const start = {after: first.n - 1, log: first.log, state: first.before};
    sql.exec('INSERT INTO record VALUES (0,?)', JSON.stringify(start));
    head = {revision: start.after, state: first.before};
  }
  const lines = [];
  for (const {n, at, gen, player, did, from, before, after} of batch) {
    const skipped = gap(head, n - 1, before);
    if (skipped) lines.push(skipped);
    lines.push({n, at, gen, player, did, from, changes: changes(before, after)});
    head = {revision: n, state: after};
  }
  sql.exec('INSERT INTO record VALUES (?,?)', head.revision, JSON.stringify(lines));
  sql.exec('INSERT OR REPLACE INTO record VALUES (-1,?)', JSON.stringify(head));
}

export function saveRecord(storage, state) {
  try {
    const batch = notes.get(state);
    if (!batch) return true;
    notes.delete(state);
    const head = prepareRecord(storage.sql, state.revision - batch.length);
    const recorded = batch.filter(Boolean);
    if (recorded.length) storage.transactionSync(() => write(storage.sql, recorded, head));
    return recorded.length === batch.length;
  } catch {
    return false;
  }
}

// A lost or damaged row leaves a hole in the numbers or ends at another state than the head.
function read(storage, revision, final) {
  const [last, initial, ...rows] = storage.sql.exec('SELECT id, text FROM record ORDER BY id').toArray();
  if (last?.id !== -1 || initial?.id !== 0) return;
  const head = JSON.parse(last.text);
  const start = JSON.parse(initial.text);
  const decisions = rows.flatMap(row => JSON.parse(row.text));
  let n = start.after, state = start.state;
  for (const line of decisions) {
    n += line.missing ?? 1;
    if (line.n !== undefined && line.n !== n) return;
    state = apply(state, line.changes ?? {});
  }
  if (!validHead(head) || n !== head.revision || n > revision || changes(state, head.state)) return;
  const tail = gap(head, revision, final);
  if (tail) decisions.push(tail);
  return {start, decisions};
}

function legend(game) {
  return keyed(game.board.spaces.map(({id, spaceType, bonus, volcanic}) => {
    const gains = bonus.map(spaceBonusToString).map(name => name.toLowerCase());
    const rewards = [...new Set(gains)].map(name => {
      const count = gains.filter(gain => gain === name).length;
      return count === 1 ? name : count + ' ' + name;
    });
    return [spaceName(game, id), [spaceType, volcanic && 'volcanic', id === game.board.noctisCitySpaceId && 'reserved for Noctis City', ...rewards]
      .filter(Boolean).join(', ')];
  }));
}

function result(game) {
  const scores = game.players.map(p => ({p, points: p.getVictoryPoints()}));
  return keyed(scores.map(({p, points}) => {
    const {total, terraformRating, milestones, awards, greenery, city, victoryPoints, detailsCards} = points;
    const ahead = scores.filter(s => s.points.total > total || (s.points.total === total && s.p.megaCredits > p.megaCredits));
    return [p.name, {
      place: ahead.length + 1, total, TR: terraformRating, milestones, awards, greenery, cities: city, cardPoints: victoryPoints,
      cards: keyed(detailsCards.filter(c => c.victoryPoint).map(c => [c.cardName, c.victoryPoint])),
      byGeneration: p.victoryPointsByGeneration,
    }];
  }));
}

const about = [
  'Begin with start.state, the position after start.after decisions.',
  'Read decisions in order through the number n you want and apply each changes object as a JSON Merge Patch.',
  'Merge objects by key, remove a key for null and replace other values, including whole lists.',
  'Apply changes even when missing gives a count of unrecorded decisions, or zero when the state changed without one.',
  'Each decision gives seconds since the start (at), generation (gen), who answered (player) and the choice (did).',
  'The from list shows every card offered when at least one is missing from the position, as in the opening deal, a pack in the draft or cards just drawn.',
  'Card sets are objects keyed by name, and the number beside a played card counts resources on it.',
  'Look in drafted for picks or a research offer and in preludes for unplayed preludes.',
  'In tags, each count is for a tag in play, with played events under event.',
  'Spaces lists every map space with its kind and bonus. Tiles holds what lies on a space, followed by its owner, if any.',
  'The letter of a space is its row, A in the north to J in the south without an I, and the number its place in the row from the west.',
  'The rows are centered and have 5, 6, 7, 8, 9, 8, 7, 6 and 5 spaces.',
  'Away from the edge, a space touches the two beside it and two in each row next to it, and Ganymede and Phobos touch none.',
  'Use order for turn order, passed for players who passed and turn for the current player.',
  'Ignore turn in research and drafting, when everyone chooses at once. Computer names include their level.',
  'In result, place ranks the players and every other number is victory points. History, if present, is the public log before start.',
].join(' ');

function incomplete(after, decisions) {
  if (!decisions.length) return 'There is no usable record of the decisions. Only the public history and the final state are here.';
  const gaps = [];
  let n = after;
  for (const line of decisions) {
    if (line.n !== undefined) n = line.n;
    else if (!line.missing) gaps.push('the state changed without a recorded decision after decision ' + n);
    else {
      const count = line.missing;
      const end = n + count;
      const range = line === decisions.at(-1) ? 'after decision ' + n :
        'between decisions ' + n + ' and ' + (end + 1);
      gaps.push(count + (count === 1 ? ' decision was' : ' decisions were') + ' not recorded ' + range);
      n = end;
    }
  }
  const reasons = [];
  if (after) reasons.push('The record starts after decision ' + after + '.');
  if (gaps.length) {
    const text = gaps.join(', and ');
    reasons.push(text[0].toUpperCase() + text.slice(1) + '.');
  }
  return reasons.join(' ') || undefined;
}

export function recordText(storage, game, revision, stackRanking) {
  const final = position(game);
  let record;
  try {
    record = read(storage, revision, final);
  } catch { /* Older games have no record table. An unreadable row also leaves only the final state. */ }
  const {start, decisions} = record ?? {start: {after: revision, log: game.gameLog.length, state: final}, decisions: []};
  const {after, log, state} = start;
  const reason = incomplete(after, decisions);
  const history = after || !record ? game.gameLog.slice(0, log).filter(row => !row.playerId && recapRow(row))
    .map(row => cardName(activityEntry(worded(game, row), []).text)) : undefined;
  const {boardName, draftVariant, fastModeOption, expansions} = game.gameOptions;
  const info = {
    started: new Date(game.gameLog[0].timestamp).toISOString(), map: boardName,
    draft: stackRanking ? 'stack ranking' : draftVariant ? 'on' : 'off', fastMode: !!fastModeOption,
    expansions: EXPANSIONS.filter(name => expansions[name]).map(name => MODULE_NAMES[name]),
    players: names(game.players),
  };
  const header = {format: 'terraformars-game', version: 1, about, complete: !reason, incomplete: reason, history,
    game: info, spaces: legend(game), start: {after, state}};
  const fields = Object.entries(header).filter(([, value]) => value !== undefined)
    .map(([key, value]) => JSON.stringify(key) + ':' + JSON.stringify(value));
  fields.push('"decisions":[\n' + decisions.map(line => JSON.stringify(line)).join(',\n') + '\n]');
  fields.push('"result":' + JSON.stringify(result(game)));
  return '{' + fields.join(',\n') + '}';
}
