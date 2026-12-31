import {messageText} from '../src/game.ts';
import {ALL_RESOURCES} from '../../src/common/Resource.ts';

const NEW_GENERATION = 1;
const RAW_STRING = 1, PLAYER = 2, CARD = 3, CARDS = 14, RESOURCE = 15, PRODUCTION = 16, CARD_RESOURCE = 17;
function resource(name) {
  return ['mc', 'megacredits'].includes(name) ? 'M€' : name.replaceAll('-', ' ');
}

// Card resources share their icon names with the printed card faces.
function icon(name, card) {
  if (card) return 'res-' + name.toLowerCase().replaceAll(' ', '-');
  return name === 'mc' ? 'megacredits' : name;
}

function normalize(value) {
  return value.replace(/:i:tr:/g, ' TR')
    .replace(/:(r|p|cr):([\w-]+):/gi, (_, kind, name) => ' ' + resource(name) + (kind === 'p' ? ' production' : ''))
    .replace(/\b1 project cards\b/g, '1 project card')
    .replace(/\s+/g, ' ').trim();
}

const firstPlayer = 'First player this generation is ${0}';
const goesFirst = '${0} goes first this generation';

// The owner only matters when a player takes resources from someone else's card.
const removed = '${0} removed ${1}${2} from ${3}\'s ${4}';
const removedOwn = '${0} removed ${1}${2} from ${4}';
function template({message, data}) {
  if (message === firstPlayer) return goesFirst;
  return message === removed && data[0]?.value === data[3]?.value ? removedOwn : message;
}

// Only mark placeholders actually rendered for this viewer. Drop the decoration
// if the resulting runs do not reproduce the legacy text exactly.
export function activityEntry(item, players, symbols = false) {
  const data = item.data.map(d => {
    if (d.type === PLAYER) return {...d, value: players.find(p => p.color === d.value)?.name ?? d.value};
    if ([RESOURCE, PRODUCTION, CARD_RESOURCE].includes(d.type)) {
      return {...d, value: ' ' + resource(d.value) + (d.type === PRODUCTION ? ' production' : '')};
    }
    return d;
  });
  const message = template(item);
  const text = normalize(messageText({message,data}));
  const result = {text,private:!!item.playerId,timestamp:item.timestamp};
  if (item.history && !item.playerId) result.history = item.history;
  if (text.includes('\u0000')) return result;
  const references = [];
  const tagged = data.map(({type,value},i) => {
    const mark = part => '\u0000' + (references.push(part)-1) + '\u0000';
    if (type === CARD && typeof value === 'string' && value) return {type,value:mark({text:value,card:value})};
    if (symbols && type === PLAYER && !message.startsWith('${' + i + '}') && players.some(p => p.color === item.data[i].value)) {
      return {type,value:mark({text:value,player:item.data[i].value})};
    }
    if (type === CARDS && Array.isArray(value) && value.every(v => typeof v === 'string' && v)) {
      return {type,value:value.map(card => mark({text:card,card}))};
    }
    if (symbols && [RESOURCE, PRODUCTION, CARD_RESOURCE].includes(type)) {
      return {type,value:' ' + mark({text:value.trim(),icon:icon(item.data[i].value, type === CARD_RESOURCE)})};
    }
    return {type,value};
  });
  const decorated = messageText({message,data:tagged}).replace(/:(r|p|cr):([\w-]+):/gi, (_,kind,unit) => {
    const text = resource(unit) + (kind === 'p' ? ' production' : '');
    return ' \u0000' + (references.push({text,icon:icon(unit, kind === 'cr')})-1) + '\u0000';
  });
  if (!references.length) return result;
  const parts = normalize(decorated).split('\u0000').map((value,i) => i%2 ? references[Number(value)] : {text:value});
  if (parts.some(p => p?.card || p?.icon || p?.player) && parts.every(Boolean) && parts.map(p => p.text).join('') === text) {
    result.parts = parts.filter(p => p.text);
  }
  return result;
}

export function recapAllowed(view) {
  return view.game.phase !== 'end' && view.players.length > 0 && view.players.every(player => player.tableau?.length);
}

export function recapRow(row) {
  return !['The id of this game is ${0}', 'This game id was ${0}', 'This game was a clone from game ${0}'].includes(row.message);
}

export function turnEnd(row, color) {
  if (row.playerId !== undefined || row.data[0]?.type !== PLAYER || row.data[0].value !== color) return;
  if (row.message === '${0} passed') return 'pass';
  if (row.message === '${0} ended turn') return 'end';
}

export const preludeFizzle = '${0} fizzled. ${1} gains 15:r:mc:';
const plays = new Map([
  ['${0} played ${1}', 'card'],
  ['${0} played ${1} [ ${2} ]', 'card'],
  ['${0} used ${1} standard project', 'standard'],
  ['${0} used ${1} action', 'action'],
  ['${0} took the first action of ${1} corporation', 'action'],
]);

const stolen = '${3} stole ${1} ${2} from ${0}';

// Names the player a public row is about.
function rowActor(row, players) {
  const [subject, value, , source] = row.data;
  const player = item => item?.type === PLAYER && players.some(p => p.color === item.value);
  if (row.message === preludeFizzle) return subject?.type === CARD && player(value) ? value.value : undefined;
  const theft = row.message === stolen;
  if (!player(subject) || (theft ? !player(source) : !row.message.startsWith('${0} '))) return;
  return theft ? source.value : subject.value;
}

// Every History row leads with its player. A private row can only belong to the viewer.
export function historyEntry(row, players, viewer) {
  const actor = row.playerId ? viewer : rowActor(row.message === firstPlayer ? {...row, message: goesFirst} : row, players);
  const entry = activityEntry(row, players, true);
  return actor ? {...entry, actor} : entry;
}

function describe(row, entry, players) {
  if (entry.private) return;
  const actor = rowActor(row, players);
  if (!actor) return;
  entry.actor = actor;
  if (row.message === preludeFizzle) return;
  const [subject, value, resource] = row.data;
  const theft = row.message === stolen;
  const kind = turnEnd(row, entry.actor) ?? (value?.type === CARD && plays.get(row.message));
  if (kind) entry.kind = kind;

  // Only the stock log templates specify both the sign and the affected unit.
  const delta = /^\$\{0\} (gained|lost) \$\{1\}\$\{2\}( because of \$\{3\})?$/.exec(row.message);
  if (!theft && !delta) return;
  const amount = Number(value?.value);
  if (value?.type !== RAW_STRING || !Number.isSafeInteger(amount) || amount <= 0 ||
      ![RESOURCE, PRODUCTION].includes(resource?.type) || !ALL_RESOURCES.includes(resource.value)) return;
  entry.kind = 'change';
  entry.change = {unit: resource.value, amount: delta?.[1] === 'lost' ? -amount : amount};
  if (resource.type === PRODUCTION) entry.change.production = true;
  if (theft) entry.change.from = subject.value;
}

// Only seat-visible rows reach this projection. History can split a single action across turns.
export function turnWindow(players, rows, scope, cut, cardInfo) {
  let generation = cut?.generation ?? 1;
  let ordinal = 0;
  const actions = {};
  const seen = new Set();
  const entries = rows.map(row => {
    const entry = activityEntry(row, players, true);
    const next = row.type === NEW_GENERATION && Number(row.data[0]?.value);
    if (Number.isSafeInteger(next) && next > generation) {
      generation = next;
      ordinal = 0;
    }
    entry.generation = generation;
    entry.ordinal = ++ordinal;
    describe(row, entry, players);
    const {actor, action} = entry.history ?? {};
    const key = actor + ':' + action;
    if (scope !== 'history' && actor && action && actor === entry.actor && !seen.has(key)) {
      seen.add(key);

      // History also groups the corporation and opening Preludes with their effects under an action ID.
      const opening = row.message === preludeFizzle || (entry.kind === 'card' && ['corporation', 'prelude'].includes(cardInfo(row.data[1].value).type));
      if (!opening) actions[actor] = (actions[actor] ?? 0) + 1;
    }
    return entry;
  });
  return {scope, boundary: cut?.boundary, entries, actions};
}

// Draft and older clients read the short preview without the turn-specific fields.
export function recapPreview({scope, entries}) {
  if (!entries.length) return undefined;
  return {sinceMove: scope === 'turn', entries: entries.slice(-3).map(({actor, kind, change, generation, ordinal, ...entry}) => entry)};
}
