import {actionRows, verifiedParts} from './activityGroups.ts';
import type {ActionEffect, ActivityEntry, PlayerView, TurnEntry, Units, Payment} from './game.ts';

type Names = Record<string, string>;
type Event = ActivityEntry & Partial<TurnEntry>;
type Change = ActionEffect | {kind: 'resource'; player: string; unit: string; amount: number};
type Summary = {
  title: string;
  actor?: string;
  card?: string;
  play?: boolean;
  changes?: Change[];
  merge?: boolean;
  bonus?: boolean;
  references?: boolean;
  global?: 'temperature' | 'oxygen' | 'oceans';
};
export type DisplayEntry = ActivityEntry & {display?: Summary};

const conversion = /^used Convert (Plants|Heat) standard action$/;
const goal = /^(claimed|funded) (.+) (milestone|award)$/;

function ownPlay(e: TurnEntry, name: string) {
  if (e.kind === 'change' || e.history?.role === 'result') return false;
  if (e.kind || e.history?.role === 'action') return true;
  const text = e.text.slice(name.length + 1);
  return e.text.startsWith(name + ' ') && (conversion.test(text) || goal.test(text));
}

export function opponents({turnWindow, color, game, thisPlayer}: PlayerView) {
  if (!turnWindow) return [];
  let start = 0;
  const {entries, scope} = turnWindow;
  if (scope === 'history') {
    start = entries.length;
    for (let i = entries.length - 1; i >= 0; i--) {
      const e = entries[i];
      if (e.generation === game.generation) start = i;
      if (!e.private && e.actor === color && (!e.history?.actor || e.history.actor === color) && ownPlay(e, thisPlayer.name)) {
        start = i + 1;
        break;
      }
    }
  }
  return entries.slice(start).filter((e): e is TurnEntry & {actor: string} => !e.private && !!e.actor && e.actor !== color &&
    e.kind !== 'pass' && e.kind !== 'end' && (!e.history?.actor || e.actor === e.history.actor));
}

const units: Record<string, keyof Units> = {
  'M€': 'megacredits', plant: 'plants', steel: 'steel', titanium: 'titanium', plants: 'plants', energy: 'energy', heat: 'heat',
};

const paymentUnits: Record<string, keyof Payment> = {
  'M€': 'megacredits', steel: 'steel', titanium: 'titanium', heat: 'heat', plants: 'plants', microbe: 'microbes', floater: 'floaters',
};

function loggedPrice(text: string, player: string) {
  const changes: Change[] = [];
  for (const item of text.split(' -')) {
    const [, quantity, unit] = /^-?(\d+) (\S+)$/.exec(item) ?? [];
    if (!Object.hasOwn(paymentUnits, unit) || !Number.isSafeInteger(Number(quantity))) return;
    changes.push({kind: 'payment', player, unit: paymentUnits[unit], amount: -Number(quantity)});
  }
  return changes;
}

// History omits the seat on unassigned events. Only strip one unambiguous player prefix.
export function summary(entry: Event, names: Names, viewer?: string): Summary | undefined {
  if (entry.private || entry.parts && !verifiedParts(entry)) return;
  let actor = entry.actor ?? entry.history?.actor;
  if (!actor) {
    const matches = Object.keys(names).filter(key => entry.text.startsWith(names[key] + ' '));
    if (matches.length === 1) actor = matches[0];
  }
  const text = entry.text;
  const card = entry.parts?.find(p => p.card && p.text === p.card)?.card;
  if (entry.parts?.some(p => p.card && p.card !== p.text)) return;
  if (card && text.startsWith(card + ' fizzled. ')) {
    const owner = Object.keys(names).filter(key => text === card + ' fizzled. ' + names[key] + ' gains 15 M€');
    if (owner.length === 1) return {title: 'Could not play', actor: owner[0], card,
      changes: [{kind: 'stock', player: owner[0], unit: 'megacredits', amount: 15}]};
  }
  if (!actor || !names[actor] || !text.startsWith(names[actor] + ' ')) {
    if (/^Generation \d+$/.test(text)) return {title: text};
    if (text.startsWith('First player this generation is ')) return {title: 'First player · ' + text.slice('First player this generation is '.length)};
    if (text === 'Final greenery placement') return {title: 'Final greenery'};
    if (/^Discarded \d+ cards? /.test(text)) return {title: 'Discarded', references: true};
    if (text.startsWith('Preservation Program for ')) return {title: 'Preservation Program', references: true};
    return;
  }
  const body = text.slice(names[actor].length + 1);
  const convert = conversion.exec(body);
  if (convert) return {actor, title: 'Converted ' + convert[1].toLowerCase(), play: true};
  const claim = goal.exec(body);
  if (claim) return {actor, title: (claim[1] === 'claimed' ? 'Claimed ' : 'Funded ') + claim[2], play: true};
  if (body.startsWith('used ') && entry.parts?.filter(part => part.card).length === 2) {
    return {actor, title: 'Used', references: true, play: true};
  }
  if (body === 'bought no cards') return {actor, title: 'Bought no cards'};
  if (body === 'placed an ocean') return {actor, title: 'Placed an ocean'};
  if (!card && body.endsWith(' standard project')) return {actor, title: body.replace(/^used /, 'Built ').replace(/ standard project$/, ''), play: true};
  if (card && (body.startsWith('played ' + card) || body.startsWith('used ' + card) || body === 'took the first action of ' + card + ' corporation')) {
    if (entry.history && !entry.history.actor && (entry.history.tile || entry.history.paid)) return;
    const price = body.slice(('played ' + card).length);
    if (price.startsWith(' [ ') && entry.history?.cost === undefined && !entry.history?.paid && !entry.history?.effects && price !== ' [ 0 ]') {
      if (!price.startsWith(' [ -') || !price.endsWith(' ]')) return;
      const changes = loggedPrice(price.slice(3, -2), actor);
      if (!changes) return;
      return {actor, title: 'Played', card, play: true, changes};
    }
    const standard = body.endsWith(' standard project');
    const title = body.startsWith('played ') ? 'Played' : standard ? 'Built' : 'Used';
    return {actor, title: card.replace(/:SP$/, '') === 'Sell Patents' ? 'Sold patents' : title, card, play: true};
  }
  if (body === 'passed' || body === 'ended turn') return {actor, title: body === 'passed' ? 'Passed' : 'Ended turn'};
  const purchase = /^(bought|drew|kept) (\d+) (?:project )?card(?:s|\(s\))?$/.exec(body);
  if (purchase) {
    const title = purchase[1] === 'bought' ? (purchase[2] === '1' ? 'Bought a card' : 'Bought cards') : purchase[1] === 'kept' ? 'Kept' : 'Drew';
    return {actor, title, play: purchase[1] === 'bought', merge: purchase[1] === 'drew',
      changes: [{kind: 'draw', player: actor, amount: Number(purchase[2])}]};
  }
  const sale = /^sold (\d+) patents?$/.exec(body);
  if (sale) return {actor, title: 'Sold ' + sale[1] + (sale[1] === '1' ? ' patent' : ' patents'), merge: true};
  const placed = /^placed (.+?) (?:tile )?at (\w+)$/.exec(body);
  if (placed) return {actor, title: 'Placed' + body.slice(6)};
  const gain = /^(gained|lost|stole) (\d+) (M€|steel|titanium|plants?|energy|heat|TR)( production)?(.*)$/.exec(body);
  if (gain) {
    const [, verb, qty, unit, production, from] = gain;
    const amount = Number(qty) * (verb === 'lost' ? -1 : 1);
    const ocean = /^ from \d+ ocean\(s\)$/.test(from);
    const source = card && (from === ' from ' + card || from === ' because of ' + card);
    const discard = /^ by discarding (\d+) cards?$/.exec(from);
    const tags = card && from.startsWith(' for playing ' + card + ', which has ');
    const victim = entry.change?.from;
    let title: string;
    if (ocean) title = 'Ocean bonus';
    else if (source) title = 'From';
    else if (tags) title = from.endsWith('no tags.') ? 'No tags on' : 'One tag on';
    else if (discard) title = 'Discarded ' + discard[1] + (discard[1] === '1' ? ' card' : ' cards');
    else if (verb === 'stole') title = 'Stole' + (victim && viewer === victim && from === ' from ' + names[victim] ? ' from you' : from);
    else if (from.startsWith(' from ')) title = 'From ' + from.slice(6);
    else if (from.startsWith(' because of ')) title = (verb === 'lost' ? 'Lost to ' : 'From ') + from.slice(12);
    else if (from) return;
    else if (!entry.history?.action && production) title = amount < 0 ? 'Production fell' : 'Production rose';
    else if (!entry.history?.action && unit !== 'TR') title = (amount < 0 ? 'Lost ' : 'Received ') + (unit === 'M€' ? 'credits' : units[unit]);
    else title = production ? 'Production' : unit === 'TR' ? 'Terraform rating' : verb === 'lost' ? 'Lost' : 'Gained';
    return {actor, title, card: source || tags ? card : undefined, merge: !from || ocean || !!source, bonus: ocean || !!tags || !!discard,
      changes: [unit === 'TR' ? {kind: 'tr', player: actor, amount} :
        {kind: production ? 'production' : 'stock', player: actor, unit: units[unit], amount}]};
  }
  const resource = /^(added|removed) (\d+|a) (Animal|Microbe|Fighter|Science|Floater|Asteroid|Director) (?:to|from) (.+)$/i.exec(body);
  if (resource && card) {
    const [, verb, qty, unit, target] = resource;
    const owner = target.endsWith("'s " + card) ? target.slice(0, -card.length - 3) : undefined;
    if (!owner && target !== card) {
      if (target === card + ' to draw a card') return {actor, title: 'Draw with', card,
        changes: [{kind: 'resource', player: actor, unit: unit.toLowerCase(), amount: -1}]};
      return {actor, title: 'Card resources', references: true};
    }
    const amount = (qty === 'a' ? 1 : Number(qty)) * (verb === 'added' ? 1 : -1);
    const title = verb === 'added' ? 'Added to' : 'Removed from';
    return {actor, title: owner && owner !== names[actor] ? title + ' ' + owner + '’s' : title, card, merge: !owner || owner === names[actor],
      changes: [{kind: 'resource', player: actor, unit: unit.toLowerCase(), amount}]};
  }
  const government = /^acted as World Government and (increased oxygen level|increased temperature|placed an ocean)$/.exec(body);
  if (government) {
    const global = government[1] === 'placed an ocean' ? 'oceans' : government[1] === 'increased temperature' ? 'temperature' : 'oxygen';
    return {actor, title: 'World Government · ' + government[1], global, merge: true};
  }
  if (body === 'found life!') return {actor, title: 'Found life'};
  if (body.startsWith('revealed and discarded ') && card) return {actor, title: 'Revealed and discarded', card};
  if (body.startsWith('is using their ') && card) return {actor, title: 'Exchanged a card with', card};
  if (card && /^(drew|bought|discarded|copied) /.test(body)) return {actor, title: body.split(' ')[0], references: true};
}

// A cut, generation filter or preview may leave the gain without its source.
function coveredGain(entry: DisplayEntry, source: DisplayEntry | undefined, viewer?: string) {
  const play = source?.display;
  const gain = entry.display?.changes?.[0];
  if (!play?.play || play.references || play.actor === viewer || play.actor !== source?.history?.actor ||
      !entry.display?.merge || entry.display.card || !gain ||
      (gain.kind !== 'stock' && gain.kind !== 'production' && gain.kind !== 'tr') ||
      gain.player === play.actor || gain.player !== entry.display.actor || gain.amount <= 0) return;
  return source?.history?.effects?.find(e => e.kind === gain.kind && e.player === gain.player &&
    e.amount === gain.amount && (e.kind === 'tr' || 'unit' in gain && 'unit' in e && e.unit === gain.unit));
}

// Both feeds enter in log order. The same action id can cover several opening cards.
export function presentRows<T extends Event>(entries: T[], names: Names, tileAt: (entry: T) => number | undefined, viewer?: string) {
  const {rows, links} = actionRows(entries);
  const roots = new Map<string, number>();
  const included = new Set(rows);
  const list: (T & DisplayEntry)[] = entries.map((entry, index) => {
    if (!included.has(entry)) return entry;
    const display = summary(entry, names, viewer);
    if (!display) return entry;
    const h = entry.history;
    if (h?.tile && display.actor && !entry.parts && display.title.startsWith('Placed ')) {
      const tileType = tileAt(entry);
      if (tileType !== undefined) {
        display.title = 'Placed';
        if (h.effects?.some(e => e.kind === 'tile' && e.space === h.tile?.id)) return {...entry, display};
        display.merge = true;
        display.changes = [{kind: 'tile', player: display.actor, tileType, space: h.tile.id}];
      }
    }
    const row = {...entry, display};
    if (h?.action && (h.role === 'action' || display.play)) {
      roots.set(h.action, roots.has(h.action) ? -1 : index);
    }
    return row;
  });
  const covered = new Set<ActionEffect>();
  let current: DisplayEntry | undefined;
  const visible = list.filter((entry, i) => {
    const previous = list[i - 1];
    if (entry.private || entry.ordinal !== undefined && (previous?.ordinal === undefined ||
        previous.generation !== entry.generation || previous.ordinal + 1 !== entry.ordinal)) current = undefined;
    if (!entry.display && !included.has(entry)) return false;
    if (entry.display?.play) current = entry;
    const {display, history: h} = entry;
    if (h?.coveredBy) {
      const match = coveredGain(entry, list[roots.get(h.coveredBy) ?? -1], viewer);
      if (match && !covered.has(match)) {
        covered.add(match);
        return false;
      }
    }
    if (!display || !(display.merge || display.bonus) || !h?.action || !h.turn || !h.actor || h.actor !== display.actor) return true;
    const index = roots.get(h.action);
    if (index === undefined || index < 0 || index >= i) return true;
    const root = list[index];
    const play = root.display;
    if (!play?.play || root.history?.actor !== h.actor ||
        play.card && root.history.role !== 'action' || root.history.turn !== h.turn ||
        play.actor !== h.actor || (display.card && display.card !== play.card) ||
        Math.floor(root.timestamp / 60000) !== Math.floor(entry.timestamp / 60000)) return true;

    // Keep the reader on named followups that also carry their own History metadata.
    if (entry.ordinal === undefined && display.card && h.role === 'result' && !entry.parts?.some(p => p.icon)) return true;
    const saved = root.history.effects;
    if (display.global) return !saved?.some(e => e.kind === 'global' && e.unit === display.global && e.amount > 0);
    if (root === current && play.card === 'Sell Patents' && !display.changes) {
      play.title = display.title;
      return false;
    }
    if (!display.changes) return true;
    const change = display.changes[0];
    // A single saved stock total includes bonuses, even if the log reports them individually.
    if (display.bonus && saved?.some(e => e.kind === 'stock' && e.player === h.actor && e.unit === 'megacredits')) return false;
    if (!display.merge) return true;
    if (saved && change.kind !== 'resource') {
      return !saved.some(e => e.kind === change.kind && 'player' in e && e.player === h.actor &&
        'unit' in e && 'unit' in change && e.unit === change.unit && e.amount === change.amount);
    }

    // A filtered seat can leave an ordinal gap. It cannot alter a saved total,
    // but it does break the sequence needed to attach older, unmeasured results.
    if (root !== current) return true;
    if (change.kind === 'tile' && change.space === root.history.tile?.id) return false;
    (play.changes ??= []).push(...display.changes);
    return false;
  });
  return {rows: visible, links};
}
