import {otherName} from './computers.ts';
import {actionRows, verifiedParts, type Change, type Counted} from './activityGroups.ts';
import type {PlacementLink} from './presentation';
import type {ActivityEntry, PlayerView, TurnEntry, Units, Payment} from './game.ts';

type Names = Record<string, string>;
type Event = ActivityEntry & Partial<TurnEntry>;
export type Seat = {color: string; name: string};
type Summary = {
  title: string;
  actor?: string;
  card?: string;
  play?: boolean;
  changes?: Change[];
  sale?: boolean;
  purchase?: boolean;
  references?: boolean;
  // Another player whom the title names, in the words of the title.
  rival?: Seat;
  // The id of a named space, which the line puts after its title.
  space?: string;
  global?: 'temperature' | 'oxygen' | 'oceans';
};
// `by` is the acting player's name as the log writes it, which a screen can show in other words.
export type DisplayEntry = ActivityEntry & {display?: Summary; by?: string; notes?: DisplayEntry[]};

const conversion = /^used Convert (Plants|Heat) standard action$/;
const goal = /^(claimed|funded) (.+) (milestone|award)$/;

// The engine also logs its own steps. None of these is something a player did.
const engineStep = new RegExp('^(?:Generation \\d+|Final greenery placement|Final greenery phase is skipped .+|Good luck .+!|' +
  '(?:There are not enough cards|The \\w+ discard pile has been|First player this generation is|This game id was|The id of this game is|This game was a clone from game) .+)$');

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

  // An earlier service still ties what your own action gave another player to that action, which is not in this list.
  return entries.slice(start).map(e => e.actor !== color && e.history?.actor === color ? {...e, history: undefined} : e)
    .filter((e): e is TurnEntry & {actor: string} => !e.private && !!e.actor && e.actor !== color &&
      e.kind !== 'pass' && e.kind !== 'end' && (!e.history?.actor || e.history.actor === e.actor));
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
    if (/^Discarded \d+ cards? /.test(text)) return {title: 'Discarded', references: true};
    if (text.startsWith('Preservation Program for ')) return {title: 'Preservation Program', references: true};
    return;
  }
  const body = text.slice(names[actor].length + 1);
  const named = entry.parts?.find(p => p.player)?.player;
  const convert = conversion.exec(body);
  if (convert) return {actor, title: 'Converted ' + convert[1].toLowerCase(), play: true};
  const claim = goal.exec(body);
  if (claim) return {actor, title: (claim[1] === 'claimed' ? 'Claimed ' : 'Funded ') + claim[2], play: true};
  if (body.startsWith('used ') && entry.parts?.filter(part => part.card).length === 2) {
    return {actor, title: 'Used', references: true, play: true};
  }
  const nothing = /^(bought|drew|kept) (?:no cards|0 (?:project )?card(?:s|\(s\)))$/.exec(body);
  if (nothing) return {actor, title: nothing[1][0].toUpperCase() + nothing[1].slice(1) + ' no cards'};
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
    return {actor, title: card === 'Sell Patents' ? 'Sold patents' : title, card, play: true};
  }
  if (body === 'passed' || body === 'ended turn') return {actor, title: body === 'passed' ? 'Passed' : 'Ended turn'};
  const purchase = /^(bought|drew|kept) (\d+) (?:project )?card(?:s|\(s\))?$/.exec(body);
  if (purchase) {
    const title = purchase[1] === 'drew' ? 'Drew' : (purchase[1] === 'bought' ? 'Bought ' : 'Kept ') + (purchase[2] === '1' ? 'a card' : 'cards');
    return {actor, title, play: purchase[1] === 'bought', purchase: purchase[1] === 'bought',
      changes: [{kind: 'draw', player: actor, amount: Number(purchase[2])}]};
  }
  const sale = /^sold (\d+) patents?$/.exec(body);
  if (sale) return {actor, title: 'Sold ' + sale[1] + (sale[1] === '1' ? ' patent' : ' patents'), sale: true};
  const placed = /^placed (.+?) (?:tile )?at (\w+)$/.exec(body);
  if (placed) return {actor, title: body.slice(0, -placed[2].length - 4).replace('placed', 'Placed'), space: placed[2]};
  const gain = /^(gained|lost|stole) (\d+) (M€|steel|titanium|plants?|energy|heat|TR)( production)?(.*)$/.exec(body);
  if (gain) {
    const [, action, qty, unit, production, rest] = gain;

    // A player who has to pick their own supply only loses it.
    const own = action === 'stole' && rest === ' from ' + names[actor];
    const [verb, from] = own ? ['lost', ''] : [action, rest];
    const amount = Number(qty) * (verb === 'lost' ? -1 : 1);
    const ocean = /^ from \d+ ocean\(s\)$/.test(from);
    const source = card && (from === ' from ' + card || from === ' because of ' + card);
    const discard = /^ by discarding (\d+) cards?$/.exec(from);
    const tags = card && from.startsWith(' for playing ' + card + ', which has ');
    const other = from.replace(/^ (?:from|because of) /, '');
    const rival = entry.change?.from ?? named ?? Object.keys(names).find(key => names[key] === other);
    const who = !!viewer && viewer === rival && other === names[rival] ? 'you' : otherName(other);
    const measured = !!entry.history?.action && entry.history.actor === actor;
    let title: string;
    if (ocean) title = 'Ocean bonus';
    else if (source) title = 'From';
    else if (tags) title = from.endsWith('no tags.') ? 'No tags on' : 'One tag on';
    else if (discard) title = 'Discarded';
    else if (verb === 'stole') title = 'Stole from ' + who;
    else if (from.startsWith(' from ')) title = 'From ' + who;
    else if (from.startsWith(' because of ')) title = (verb === 'lost' ? 'Lost to ' : 'From ') + who;
    else if (from) return;
    else if (!measured && production) title = amount < 0 ? 'Production fell' : 'Production rose';
    else if (!measured && unit !== 'TR') title = (amount < 0 ? 'Lost ' : 'Received ') + (unit === 'M€' ? 'credits' : units[unit]);
    else title = production ? 'Production' : unit === 'TR' ? 'Terraform rating' : verb === 'lost' ? 'Lost' : 'Gained';
    const changes: Change[] = [unit === 'TR' ? {kind: 'tr', player: actor, amount} :
      {kind: production ? 'production' : 'stock', player: actor, unit: units[unit], amount}];
    if (discard) changes.push({kind: 'draw', player: actor, amount: -Number(discard[1])});
    return {actor, title, card: source || tags ? card : undefined,
      rival: rival && other && title.endsWith(' ' + who) ? {color: rival, name: who} : undefined, changes};
  }
  const resource = /^(added|removed) (\d+|a) (Animal|Microbe|Fighter|Science|Floater|Asteroid|Director) (?:to|from) (.+)$/i.exec(body);
  if (resource && card) {
    const [, verb, qty, unit, target] = resource;
    const owner = target.endsWith("'s " + card) ? target.slice(0, -card.length - 3) : undefined;
    const victim = named ?? Object.keys(names).find(key => names[key] === owner);
    if (owner ? !victim : target !== card) {
      if (target === card + ' to draw a card') return {actor, title: 'Draw with', card,
        changes: [{kind: 'resource', player: actor, unit: unit.toLowerCase(), amount: -1}]};
      return {actor, title: 'Card resources', references: true};
    }
    const amount = (qty === 'a' ? 1 : Number(qty)) * (verb === 'added' ? 1 : -1);
    const title = verb === 'added' ? 'Added to' : 'Removed from';
    const rival = owner && victim && victim !== actor ?
      {color: victim, name: victim === viewer ? 'your' : otherName(owner)} : undefined;
    return {actor, title: rival ? title + ' ' + rival.name + (victim === viewer ? '' : '’s') : title, card, rival,
      changes: [{kind: 'resource', player: actor, unit: unit.toLowerCase(), amount}]};
  }
  const government = /^acted as World Government and (increased oxygen level|increased temperature|placed an ocean)$/.exec(body);
  if (government) {
    const global = government[1] === 'placed an ocean' ? 'oceans' : government[1] === 'increased temperature' ? 'temperature' : 'oxygen';
    // One step of the scale, as the rules set it.
    return {actor, title: 'World Government', global, changes: [{kind: 'global', unit: global, amount: global === 'temperature' ? 2 : 1}]};
  }
  if (body === 'found life!') return {actor, title: 'Found life'};
  if (body.startsWith('revealed and discarded ') && card) return {actor, title: 'Revealed and discarded', card};
  if (body.startsWith('is using their ') && card) return {actor, title: 'Exchanged a card with', card,
    changes: [{kind: 'draw', player: actor, amount: -1}]};
  if (card && /^(drew|bought|discarded|copied) /.test(body)) return {actor, title: body.split(' ')[0], references: true};
}

// These cards log what they take and leave out what they give, so taking from yourself changes nothing.
const silentGain = new Set(['Asteroid Mining Consortium', 'Energy Tapping', 'Power Supply Consortium']);

const ends = ({title}: Summary) => title === 'Passed' || title === 'Ended turn';

function sameUnit(change: Change, effect: Change): effect is Counted {
  if (change.kind === 'tile' || effect.kind === 'tile' || effect.kind !== change.kind) return false;
  return ('player' in effect ? effect.player : undefined) === ('player' in change ? change.player : undefined) &&
    ('unit' in effect ? effect.unit : undefined) === ('unit' in change ? change.unit : undefined) &&
    ('on' in effect ? effect.on : undefined) === ('on' in change ? change.on : undefined);
}

function sameTotal(change: Change, effect: Change): effect is Counted {
  return sameUnit(change, effect) && change.kind !== 'tile' && Math.sign(effect.amount) === Math.sign(change.amount);
}

/* The resource on a card that a payment of this kind takes. */
export function cardResource(unit: string) {
  return unit === 'spireScience' ? 'science' : unit.replace(/s$/, '');
}

// The service saves what an action cost as its payment, which its log can also call a loss.
function paidFor(change: Change, effect: Change): effect is Counted {
  return (change.kind === 'stock' || change.kind === 'resource') && change.amount < 0 && effect.kind === 'payment' &&
    effect.player === change.player && change.unit === (change.kind === 'resource' ? cardResource(effect.unit) : effect.unit);
}

function addChanges(display: Summary, changes: ReadonlyArray<Change>) {
  const list = display.changes ??= [];
  for (const change of changes) {
    const at = list.findIndex(c => sameTotal(change, c));
    const last = list[at];
    if (last && 'amount' in last && 'amount' in change) {
      list[at] = {...last, amount: last.amount + change.amount};
    } else list.push(change);
  }
}

/* What an entry's own record says was paid for it. */
export function payments({history: h}: ActivityEntry): Array<Change> {
  const player = h?.actor;
  if (!player) return [];
  return Object.entries({...h.cost && {megacredits: h.cost}, ...h.paid}).filter(([, amount]) => amount > 0)
    .map(([unit, amount]) => ({kind: 'payment', player, unit: unit as keyof Payment, amount: -amount}));
}

/* What a line that names the viewer's own cards says was done with them. */
export function ownVerb(text: string) {
  return /^You (bought|drew) /.exec(text)?.[1] ?? (/^\S+ discarded /.test(text) ? 'discarded' : undefined);
}

// The log names your own cards right after the public line that only counts them.
function namesCards(entry: ActivityEntry, line?: DisplayEntry, owner?: string) {
  const change = line?.display?.changes?.[0];
  if (!entry.private || !line || line.private || owner && line.display?.actor !== owner || change?.kind !== 'draw') return false;
  const verb = ownVerb(entry.text);
  return !!verb && line.display?.title.toLowerCase().startsWith(verb === 'discarded' ? 'exchanged' : verb) === true &&
    verifiedParts(entry)?.filter(p => p.card).length === Math.abs(change.amount);
}

// Both feeds enter in log order. The same action id can cover several opening cards.
// With `nameCards`, a resource that an action puts on another card keeps the name of that card.
export function presentRows<T extends Event>(entries: T[], names: Names, tileAt: (entry: T) => number | undefined, viewer?: string, owner = viewer, nameCards = false) {
  const {rows, links} = actionRows(entries);
  const included = new Set(rows);
  const list = entries.map((entry): T & DisplayEntry => {
    const display = summary(entry, names, viewer);
    const h = entry.history;
    if (display?.space && h?.tile && display.actor && !entry.parts) {
      const tileType = tileAt(entry);
      if (tileType !== undefined) {
        Object.assign(display, {title: 'Placed', space: undefined});
        if (!h.effects?.some(e => e.kind === 'tile' && e.space === h.tile?.id)) {
          display.changes = [{kind: 'tile', player: display.actor, tileType, space: h.tile.id}];
        }
      }
    }
    return {...entry, display, by: names[display?.actor ?? h?.actor ?? '']};
  });

  // An unfinished action has no number yet. Until its player goes on, all their saved lines belong to it.
  const open = new Map<string, string>();
  const roots = new Map<string, number[]>();
  const actions = list.map(({display, history: h, private: hidden, kind}, i) => {
    if (kind === 'pass' || kind === 'end' || display && ends(display)) open.clear();
    if (hidden) return;
    if (!h?.actor) return h?.of;
    const root = display?.actor === h.actor && (display.play ? !display.purchase && !display.references : !!h.effects);
    if (h.action) {
      open.delete(h.actor);
    } else if (root) {
      open.set(h.actor, 'open ' + i);
    }
    const action = h.action ?? (display?.purchase ? undefined : open.get(h.actor));
    if (action && root) roots.set(action, [...(roots.get(action) ?? []), i]);
    return action;
  });

  // The log takes a card resource before it names the play that it pays for.
  for (const [i, action] of actions.entries()) {
    if (!action || list[i].history?.action || !roots.get(action)?.includes(i)) continue;
    const price = payments(list[i]);
    for (let j = i - 1; j >= 0 && !actions[j] && list[j].history?.actor === list[i].history?.actor &&
        list[j].display?.changes?.every(c => price.some(e => paidFor(c, e))); j--) actions[j] = action;
  }

  const placed = new Map<ActivityEntry, PlacementLink[]>();

  function named(changes: Change[], {card}: Summary, play: Summary) {
    return !nameCards || !card || card === play.card ? changes : changes.map(c => c.kind === 'resource' ? {...c, on: card} : c);
  }

  // Returns the row that shows this line, or -1 when the line repeats an action outside this list.
  function place(entry: T & DisplayEntry, i: number): number {
    const {display, history: h} = entry;
    const action = actions[i];
    const plays = action ? roots.get(action) ?? [] : [];
    const before = plays.filter(n => n < i);

    // The opening pays for its cards after the corporation, which can still add resources to itself.
    const holder = display?.title === 'Added to' ? before.findLast(n => list[n].display?.card === display.card) : undefined;
    const index = holder ?? before.at(-1) ?? plays[0] ?? -1;
    if (action && !h?.actor) {
      const root = list[index];
      if (!root?.display || root.display.actor === viewer) return i;
      if (display?.changes) addChanges(root.display, named(display.changes, display, root.display));
      else (root.notes ??= []).push(entry);
      return index;
    }

    const repeated = !included.has(entries[i]);
    if (repeated && (index < 0 || h?.tile || display?.global || !display?.changes || display.actor !== h?.actor)) return index;
    const play = list[index]?.display;
    if (!action || !play || plays.includes(i) || display?.play && !display.purchase || display?.title === 'Could not play') return i;
    if (display && (display.actor !== h?.actor || ends(display))) return i;
    const root = list[index];
    // The totals of another play with the same id say nothing about a play that has none.
    const measured = !!root.history?.effects;
    const saved = plays.flatMap(n => measured ? list[n].history?.effects ?? [] : payments(list[n]));
    if (display?.global) return saved.some(e => e.kind === 'global' && e.unit === display.global && e.amount > 0) ? index : i;
    if (play.card === 'Sell Patents' && display?.sale) {
      play.title = display.title;
      return index;
    }
    if (!display?.changes) {
      (root.notes ??= []).push(entry);
      return index;
    }

    if (!measured && silentGain.has(play.card ?? '') && / stole \d+ \w+ production from /.test(entry.text) &&
        display.changes.every(c => c.kind === 'production' && c.amount < 0)) return index;

    // A total is what the action came to, so a line that is part of it can hold more than the total. A counted gain
    // and loss can even cancel, which leaves no total at all.
    const missing = display.changes.filter(c => c.kind === 'tile' ? c.space !== root.history?.tile?.id :
      display.purchase || !(h?.counted && measured && ['stock', 'production', 'tr'].includes(c.kind)) &&
        !saved.some(e => repeated ? sameUnit(c, e) || paidFor(c, e) :
          (sameTotal(c, e) || c.kind === 'resource' && paidFor(c, e)) && Math.abs(e.amount) >= Math.abs(c.amount)));

    // The totals leave out what sits on cards, and cards that are bought or given up.
    if (measured && !missing.every(c => c.kind === 'resource' || c.kind === 'draw' && (c.amount < 0 || display.purchase))) return i;
    if (!measured && display.purchase) addChanges(play, payments(entry));
    addChanges(play, named(missing.map(c => c.kind === 'resource' && display.rival ? {...c, player: display.rival.color} : c), display, play));
    if (h?.tile && !h.action) placed.set(root, [...placed.get(root) ?? links(entries[index]), h.tile]);
    return index;
  }

  const shown: number[] = [];
  const visible = list.filter((entry, i) => {
    if (engineStep.test(entry.text)) {
      shown.push(-1);
      return false;
    }
    const at = place(entry, i);
    const line = namesCards(entry, list[i - 1], owner) ? list[shown[i - 1]] : undefined;

    // Another player's action never carries the names of your cards.
    const host = line?.display?.actor === list[i - 1]?.display?.actor ? line : undefined;
    if (host) (host.notes ??= []).push(entry);
    shown.push(host ? shown[i - 1] : at);
    return !host && at === i;
  });
  return {rows: visible, links: (entry: ActivityEntry) => placed.get(entry) ?? links(entry)};
}
