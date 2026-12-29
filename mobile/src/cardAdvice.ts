import {cardNotes, missingProduction, printedRequirement} from './cardFacts.ts';
import {isProjectPicker, projectOffer, turnOptions} from './cardGuide.ts';
import {resources, tags} from './design.ts';
import type {Card, CardFacts, CardResult, Game, PlayCheck, PlayerView, Units} from './game.ts';
import {limits} from './turnGuide.ts';

type Unit = keyof Units;
type Target = NonNullable<CardFacts['targets']>;
type Increase = NonNullable<Card['increases']>[number];
type Condition = NonNullable<CardFacts['requirements']>[number];
export type CardHint = {text: string; icons: string[]; condition?: string; production?: boolean; detail: string; speech?: string;
  missing?: string; funds?: [string, string]};
type Consequence = CardHint & {kind: 'warning' | 'gain' | 'neutral'; payout?: [string, string]};
export type CardAdvice = {
  playable: boolean;
  label: string;
  blockers: CardHint[];
  consequence?: Consequence;
  warnings?: string[];
  conflictingResult?: boolean;
};

const losses = new Map<string, [Unit, number]>([
  ['Fish', ['plants', 1]], ['Birds', ['plants', 2]], ['Small Animals', ['plants', 1]],
  ['Herbivores', ['plants', 1]], ['Biomass Combustors', ['plants', 1]],
  ['Heat Trappers', ['heat', 2]], ['Cloud Seeding', ['heat', 1]],
]);
const transfers = new Map<string, Unit>([
  ['Energy Tapping', 'energy'], ['Power Supply Consortium', 'energy'],
  ['Asteroid Mining Consortium', 'titanium'], ['Great Escarpment Consortium', 'steel'],
]);

// Validate the Worker's direct steps without inferring an effect from a printed symbol.
const direct = new Map<string, Partial<Record<Increase['track'], number>>>([
  ['Asteroid', {temperature: 1}], ['Big Asteroid', {temperature: 2}], ['Deimos Down', {temperature: 3}],
  ['Deep Well Heating', {temperature: 1}], ['Lava Flows', {temperature: 2}], ['Nuclear Zone', {temperature: 2}],
  ['Nitrogen-Rich Asteroid', {temperature: 1}], ['Mining Expedition', {oxygen: 1}], ['Strip Mine', {oxygen: 2}],
  ['Comet', {temperature: 1, oceans: 1}], ['Giant Ice Asteroid', {temperature: 2, oceans: 2}],
  ['Towing A Comet', {oxygen: 1, oceans: 1}], ['Ice Asteroid', {oceans: 2}], ['Lake Marineris', {oceans: 2}],
  ['Artificial Lake', {oceans: 1}], ['Black Polar Dust', {oceans: 1}], ['Convoy From Europa', {oceans: 1}],
  ['Flooding', {oceans: 1}], ['Ice Cap Melting', {oceans: 1}], ['Imported Hydrogen', {oceans: 1}],
  ['Large Convoy', {oceans: 1}], ['Permafrost Extraction', {oceans: 1}], ['Subterranean Reservoir', {oceans: 1}],
]);

function validTarget(name: string, target: Target) {
  const loss = losses.get(name);
  const unit = loss?.[0] ?? transfers.get(name);
  return unit !== undefined && target.unit === unit && target.count === (loss?.[1] ?? 1) &&
    (target.gainFirst === undefined || target.gainFirst === false || (unit === 'energy' && target.gainFirst === true)) &&
    Object.keys(target).every(k => ['unit', 'count', 'eligible', 'onlySelf', 'gainFirst'].includes(k));
}

function prospectiveTarget(name: string, target: Target) {
  return target.onlySelf === false && !target.gainFirst && target.eligible >= 0 && validTarget(name, target);
}

function ownLoss(hand: Card, choice: Card): Consequence | undefined {
  const {name} = hand;
  const target = hand.facts?.targets;
  const offered = choice.facts?.targets;
  if (!target || !offered || target.gainFirst !== offered.gainFirst ||
      ![target, offered].every(t => validTarget(name, t) && t.eligible === 1 && t.onlySelf === true)) return;
  if (transfers.has(name)) {
    return {kind: 'neutral', text: '', icons: [], detail: 'No net production change.'};
  }
  const {unit, count} = target;
  const label = unit === 'plants' ? 'plant' : unit;
  return {kind: 'warning', text: 'You −' + count, icons: [unit], production: true,
    detail: 'Only you can lose ' + label + ' production. Yours drops by ' + count + (count === 1 ? ' step.' : ' steps.')};
}

function verifiedStep(game: Game, step: Increase, other?: Increase) {
  const {track, requested, guaranteed} = step;
  if (other?.track !== track || other.requested !== requested || other.guaranteed !== guaranteed) return false;
  const key = track === 'oxygen' ? 'oxygenLevel' : track;
  const value = game[key];
  const steps = game.globalTracks?.[track]?.steps;
  const size = track === 'temperature' ? 2 : 1;
  return Array.isArray(steps) && steps.at(-1) === limits[key] && steps.includes(value) &&
    steps.every((n, i) => n === (track === 'temperature' ? -30 : 0) + i * size) &&
    guaranteed === Math.min(requested, (limits[key] - value) / size);
}

function capped(game: Game, hand: Card, choice: Card): Consequence | undefined {
  const {name, increases} = hand;
  const supported = direct.get(name);
  if (!supported || !Array.isArray(increases) || !Array.isArray(choice.increases) ||
      increases.length !== choice.increases.length || new Set(increases.map(s => s?.track)).size !== increases.length) return;
  const caps = increases.filter((s, i) => s && s.requested === supported[s.track] && s.guaranteed < s.requested &&
    verifiedStep(game, s, choice.increases?.[i]));
  if (!caps.length) return;
  caps.sort((a, b) => a.guaranteed / a.requested - b.guaranteed / b.requested);
  const {guaranteed, requested} = caps[0];
  const icons = caps.filter(s => s.guaranteed === guaranteed && s.requested === requested).map(s => s.track);
  const text = guaranteed + ' of ' + requested;
  if (name === 'Flooding') {
    return {kind: 'warning', text, icons,
      detail: 'All oceans are placed. No adjacent player loses credits. You still lose 1 VP.',
      speech: 'All nine oceans are placed. No adjacent player loses credits. You still lose 1 victory point.'};
  }
  let detail = caps.map(({track, guaranteed, requested}) => {
    const count = guaranteed + ' of ' + requested;
    if (track === 'oceans') return count + (requested === 1 ? ' ocean' : ' oceans') + ' can be placed.';
    if (track === 'oxygen') return 'Oxygen rises ' + count + (requested === 1 ? ' step.' : ' steps.');
    return 'Only ' + count + (requested === 1 ? ' temperature step' : ' temperature steps') + ' will count.';
  }).join(' ');
  if (name === 'Giant Ice Asteroid' && icons.length === 2 && guaranteed === 1) {
    detail = 'Place 1 ocean and raise temperature 1 step instead of 2 each.';
  }
  if (name === 'Giant Ice Asteroid' || name === 'Comet' || name === 'Deimos Down' || name === 'Mining Expedition') {
    detail += ' Plant removal stays optional.';
  }
  if (name === 'Strip Mine') detail += ' Production still changes.';
  if (name === 'Towing A Comet') detail += ' You still gain 2 plants.';
  return {kind: 'warning', text, icons, detail};
}

function payout(name: string, result?: CardResult) {
  if (!result || result.when !== 'play' || result.production !== false || result.limit || result.preservationBlocked ||
      !Number.isSafeInteger(result.amount) || result.amount < 0 || result.count !== result.amount) return;
  if (name === 'Media Archives' && result.unit === 'megacredits' && result.basis === 'events played') return result.amount;
  if (name === 'Greenhouses' && result.unit === 'plants' && result.basis === 'cities in play') return result.amount;
}

function gain(hand: Card, choice: Card): Consequence | undefined {
  const amount = payout(hand.name, hand.facts?.result);
  if (amount === undefined || amount !== payout(choice.name, choice.facts?.result)) return;
  if (hand.name === 'Greenhouses') {
    if (amount === 0) return {kind: 'warning', text: 'Gain 0', icons: ['plants'], detail: 'No cities are in play. You gain zero plants.'};
    return;
  }
  const icons = ['megacredits'];
  if (amount === 0) return {kind: 'warning', text: 'Gain 0', icons,
    detail: 'No events played. This card pays 0 M€.', speech: 'No events have been played. You gain zero megacredits.'};
  const events = amount === 1 ? 'One event has been played.' : amount + ' events have been played.';
  const gain = 'You gain ' + amount + (amount === 1 ? ' megacredit.' : ' megacredits.');
  return {kind: 'gain', text: 'Gain ' + amount, icons, detail: events + ' ' + gain, payout: [
    amount + (amount === 1 ? ' event' : ' events') + ' played', 'Gain ' + amount + ' M€ now',
  ]};
}

// Older offers can still carry a matching full-track safeguard without a count.
export function projectWarnings(card: Card, legacy?: Game) {
  if (!Array.isArray(card.warnings)) return;
  const steps = direct.get(card.name);
  return card.warnings.filter(code => {
    if (code === 'decreaseOwnProduction' || code === 'selfTarget') return !losses.has(card.name) && !transfers.has(card.name);
    if (code === 'maxoceans') return !steps?.oceans || legacy?.oceans === limits.oceans;
    if (code === 'maxtemp') return !steps?.temperature || legacy?.temperature === limits.temperature;
    if (code === 'maxoxygen') return !steps?.oxygen || legacy?.oxygenLevel === limits.oxygenLevel;
    return true;
  });
}

export function offerWarnings(view: PlayerView, card: Card, projects?: ReadonlyMap<Card, CardAdvice>) {
  if (!card.warnings?.length) return;
  const advice = projects?.get(card);
  if (advice) return advice.warnings;
  if (!projects || card.isDisabled) return projectWarnings(card);

  // A Prelude can offer a standalone project without an action menu or hand checks.
  if (isProjectPicker(view.waitingFor) && view.waitingFor?.cards?.includes(card)) return card.warnings;
  const offer = projectOffer(view, card.name);
  const legacy = offer?.choice === card && !offer.hand.playCheck && !offer.hand.isDisabled &&
    view.thisPlayer.color === view.color && view.thisPlayer.isActive && view.game.phase === 'action' &&
    Number.isSafeInteger(card.calculatedCost) && card.comparison === undefined && offer.hand.comparison === undefined &&
    offer.hand.calculatedCost === card.calculatedCost;
  return projectWarnings(card, legacy ? view.game : undefined);
}

const signed = (value: number) => String(value).replace('-', '−');

function resourceHint(unit: Unit, current: number, count: number, production: boolean): CardHint {
  const text = signed(current);
  const name = unit === 'megacredits' ? 'megacredit' : unit === 'plants' ? 'plant' : unit;
  if (!production) {
    const label = count === 1 ? name : unit;
    return {text, icons: [unit], detail: current + ' of ' + count + ' ' + label + ' available.'};
  }
  const credits = unit === 'megacredits';
  const spoken = credits && current < 0 ? 'minus ' + ['zero', 'one', 'two', 'three', 'four', 'five'][-current] : current;
  const minimum = count - (credits ? 5 : 0);
  return {text: (credits && current > 0 ? '+' : '') + text, icons: [unit], production,
    missing: credits ? undefined : (minimum - current) + ' production',
    detail: 'Current ' + name + ' production ' + text + '. At least ' + signed(minimum) + ' needed.',
    speech: 'Current ' + name + ' production ' + spoken + '. At least ' + signed(minimum) + ' needed.'};
}

function requirement(req: Condition): CardHint | undefined {
  const {current, target, kind, max} = req;
  if (req.waived || req.satisfied !== false || typeof max !== 'boolean' || typeof kind !== 'string' ||
      !Number.isSafeInteger(current) || !Number.isSafeInteger(target) || (max ? current <= target : current >= target)) return;
  const text = signed(current);
  if (kind === 'temperature' || kind === 'oxygen') {
    const suffix = kind === 'temperature' ? '°' : '%';
    const unit = kind === 'temperature' ? ' degrees Celsius' : ' percent';
    return {text: text + suffix, icons: [kind],
      detail: 'Current ' + kind + ' ' + text + unit + '. ' + (max ? 'Maximum ' : 'Minimum ') + signed(target) + unit + '.'};
  }
  if (current < 0 || target < 0) return;
  const count = current + ' of ' + target + ' ';
  if (kind === 'tag types' && target === 3) {
    return {text: current + '/3', icons: ['tag-plant', 'tag-animal', 'tag-microbe'],
      detail: count + 'tag types required. Plant, animal and microbe.'};
  }
  if (kind.endsWith(' tag')) {
    const tag = kind.slice(0, -4);
    if (!Object.hasOwn(tags, tag)) return;
    const label = tag === 'jovian' || tag === 'earth' ? tags[tag].label : tag;
    const missing = max ? undefined : (target - current) + (target - current === 1 ? ' tag' : ' tags');
    return {text, icons: ['tag-' + tag], missing, detail: count + label + (target === 1 ? ' tag.' : ' tags.')};
  }
  if (kind.endsWith(' production')) {
    const unit = kind.slice(0, -11);
    if (Object.hasOwn(resources, unit)) {
      return {text, icons: [unit], production: true, detail: count + kind + (target === 1 ? ' step.' : ' steps.')};
    }
  }
  if (kind === 'oceans' || kind === 'cities' || kind === 'greeneries') {
    const icon = kind === 'cities' ? 'city' : kind === 'greeneries' ? 'greenery' : kind;
    const label = target === 1 ? (kind === 'oceans' ? 'ocean' : icon) : kind;
    return {text, icons: [icon], detail: max ? current + ' ' + kind + '. Maximum ' + target + '.' : count + label + '.'};
  }
}

export function deficiencies({facts, name}: Card, check?: PlayCheck) {
  const result: CardHint[] = [];
  for (const req of facts?.requirements ?? check?.requirements ?? []) {
    const verified = check?.requirements.find(r => r.kind === req.kind);
    if (verified && (verified.satisfied !== req.satisfied || verified.current !== req.current ||
        verified.target !== req.target || verified.max !== req.max)) continue;
    const hint = requirement(req);
    if (hint) result.push({...hint, condition: printedRequirement(req)});
  }
  if (check?.combinedTagsMissing && !facts?.requirements?.some(r => r.kind === 'tag types')) {
    result.push({text: 'Tags', icons: [], detail: 'The required tags must all be present together.'});
  }
  for (const loss of facts?.losses ?? []) {
    const {current, count, unit} = loss;
    const floor = !loss.stock && unit === 'megacredits' ? -5 : 0;
    if (loss.met !== false || !Object.hasOwn(resources, unit) || !Number.isSafeInteger(current) ||
        !Number.isSafeInteger(count) || count <= 0 || current < floor || current - count >= floor) continue;
    result.push(resourceHint(unit, current, count, !loss.stock));
  }
  const target = facts?.targets;
  if (target?.eligible === 0 && prospectiveTarget(name, target)) {
    result.push({text: 'No target', icons: [], detail: missingProduction(target)});
  }
  return result;
}

// Opening choices can show current requirements without claiming a card can be played.
export function openingConditions(card: Card) {
  return card.facts?.opening ? deficiencies(card) : [];
}

function blockers(view: PlayerView, hand: Card, choice: Card | undefined, check: PlayCheck) {
  const result = deficiencies(hand, check);
  if (check.reserveMissing) {
    const before = result.length;
    for (const unit of Object.keys(resources) as Unit[]) {
      const count = choice?.reserveUnits?.[unit];
      const current = view.thisPlayer[unit];
      if (count && Number.isSafeInteger(count) && Number.isSafeInteger(current) && current >= 0 && current < count) {
        result.push(resourceHint(unit, current, count, false));
      }
    }
    if (before === result.length) result.push({text: 'Reserve', icons: [], detail: 'Missing required resources.'});
  }
  const {shortfall} = check;
  const cost = hand.calculatedCost;
  if (shortfall && Number.isSafeInteger(shortfall) && shortfall > 0 && (cost === undefined || shortfall <= cost)) {
    const speech = shortfall + ' more ' + (shortfall === 1 ? 'megacredit' : 'megacredits') + ' needed.';
    let funds: CardHint['funds'];
    if (cost !== undefined) {
      const usable = cost - shortfall;
      const label = view.thisPlayer.megacredits === usable ? 'Available' : 'Usable for this card';
      // The reader shows the price right above these.
      funds = [label + ' ' + usable + ' M€', 'Still needed ' + shortfall + ' M€'];
    }
    result.push({text: '−' + shortfall, icons: ['megacredits'], funds, detail: funds?.join(' · ') ?? speech, speech});
  }
  return result;
}

function spoken(hint: CardHint) {
  return hint.speech ?? hint.detail;
}

// Only objects from this view can describe the current decision. A retained reader must resolve its card again.
export function projectAdvice(view: PlayerView, card: Card, current: boolean): CardAdvice | undefined {
  const {game, thisPlayer, color} = view;
  const options = game.gameOptions;
  if (!current || !view.requestId || game.phase !== 'action' || thisPlayer.isActive !== true || thisPlayer.color !== color ||
      view.players.length < 2 || !view.players.some(p => p.color === color && p.name === thisPlayer.name) ||
      options?.boardName !== 'Tharsis' || !options.expansions || Object.entries(options.expansions).some(
        ([name, enabled]) => enabled && !['corpera', 'prelude', 'prelude2'].includes(name))) return;
  const offer = projectOffer(view, card.name);
  if (!offer) return;
  const {hand, picker, choice} = offer;
  const check = hand.playCheck;
  const cost = hand.calculatedCost;
  if ((card !== hand && card !== choice) || !check || typeof check.playable !== 'boolean' || !Array.isArray(check.requirements) ||
      hand.isDisabled || hand.comparison !== undefined || hand.facts?.owner !== undefined || hand.facts?.opening ||
      (cost !== undefined && (!Number.isSafeInteger(cost) || cost < 0))) return;
  if (picker && (!choice || (picker.max ?? 1) !== 1 || (picker.min ?? 1) > 1 ||
      choice.calculatedCost !== cost || choice.comparison !== undefined || choice.facts?.owner !== undefined ||
      choice.facts?.opening || (choice.isDisabled ?? false) !== !check.playable ||
      (choice.playCheck && choice.playCheck.playable !== check.playable))) return;

  // A fresh board value may exist without an offer. When both exist, do
  // not let the two views of a project advertise contradictory outcomes.
  const held = hand.facts?.result;
  const offered = choice?.facts?.result;
  const conflictingResult = !!choice && (held?.when !== offered?.when || held?.unit !== offered?.unit ||
    held?.amount !== offered?.amount || held?.count !== offered?.count || held?.basis !== offered?.basis ||
    held?.production !== offered?.production || held?.limit !== offered?.limit ||
    held?.preservationBlocked !== offered?.preservationBlocked);
  // The engine omits the picker entirely when every project is blocked.
  if (!check.playable) {
    const reasons = blockers(view, hand, choice, check);
    return {playable: false, conflictingResult, blockers: reasons, label: ['Blocked.', ...reasons.map(spoken)].join(' '),
      warnings: projectWarnings(choice ?? hand)};
  }
  if (!choice || cost === undefined || check.shortfall || check.reserveMissing || check.combinedTagsMissing ||
      check.requirements.some(r => r.satisfied !== true) || hand.facts?.losses?.some(l => l.met !== true)) return;
  const consequence = ownLoss(hand, choice) ?? capped(game, hand, choice) ?? (conflictingResult ? undefined : gain(hand, choice));
  const label = ['Playable.', consequence?.kind === 'warning' && 'Warning.', consequence && spoken(consequence)]
    .filter(Boolean).join(' ');
  const warnings = projectWarnings(choice, !hand.increases && !choice.increases ? game : undefined);
  return {playable: true, label, blockers: [], consequence, warnings, conflictingResult};
}

// Only the two objects from the same offer share an explanation. A preview or another prompt cannot borrow it.
export function currentProjects(view: PlayerView, current: boolean) {
  if (!current) return;
  const results = new Map<Card, CardAdvice>();
  const options = turnOptions(view);
  if (!options) return results;
  const picker = options.find(isProjectPicker);
  for (const card of view.cardsInHand) {
    const advice = projectAdvice(view, card, current);
    if (!advice) continue;
    results.set(card, advice);
    const choice = picker?.cards?.find(c => c.name === card.name);
    if (choice) results.set(choice, advice);
  }
  return results;
}

// Raw facts remain available for inspecting recorded results and unrelated effects.
export function visibleCardNotes(card: Card, advice?: CardAdvice) {
  const {name, facts} = card;
  if (facts?.result?.when === 'played') return cardNotes(card);
  const blocked = advice?.playable === false;
  const target = facts?.targets;
  const hideTarget = target && (!prospectiveTarget(name, target) || (blocked && target.eligible === 0));
  const hideGain = name === 'Media Archives' || (name === 'Greenhouses' && !payout(name, facts?.result));
  if (!blocked && !hideTarget && !hideGain) return cardNotes(card);
  const requirements: Condition[] = facts?.requirements ?? card.playCheck?.requirements ?? [];
  return cardNotes({...card, facts: {
    ...facts,
    requirements: blocked ? requirements.filter(r => r.satisfied || r.waived) : facts?.requirements,
    losses: blocked ? facts?.losses?.filter(l => l.met) : facts?.losses,
    targets: hideTarget ? undefined : facts?.targets,
    result: hideGain ? undefined : facts?.result,
  }});
}

// A board count remains useful while waiting, drafting, or short on cash.
// It conveys no permission to play. Never invent a count from a visible log.
export function boardResult(card: Card, fresh: boolean, advice?: CardAdvice) {
  const r = card.facts?.result;
  if (!r || !Number.isSafeInteger(r.amount) || ((!fresh || advice?.conflictingResult) && r.when !== 'played')) return;
  if (!['play', 'played', 'action', 'points', 'copy'].includes(r.when) ||
      (!Object.hasOwn(resources, r.unit) && !['TR', 'VP', 'production types', 'resources'].includes(r.unit)) ||
      (r.when === 'points') !== (r.unit === 'VP') ||
      (r.count !== undefined && (!Number.isSafeInteger(r.count) || r.count < 0)) ||
      (r.basis !== undefined && typeof r.basis !== 'string') ||
      [r.production, r.limit, r.preservationBlocked].some(value => value !== undefined && typeof value !== 'boolean')) return;
  const money = card.name === 'Media Archives';
  const plants = card.name === 'Greenhouses';
  if ((money || plants) && r.when !== 'played' && payout(card.name, r) === undefined) return;
  const unit = r.unit === 'megacredits' ? 'M€' : r.unit === 'plants' && r.amount === 1 ? 'plant' :
    r.unit === 'production types' ? 'types' : r.unit;
  const prefix = r.when === 'played' ? 'On play' : r.when === 'copy' ? 'Copy' :
    r.when === 'action' ? 'Action' : 'Now';
  const amount = r.unit === 'production types' ? r.amount + ' prod. → 1' :
    (r.limit ? 'Up to ' : '') + r.amount + ' ' + unit + (r.production ? ' prod.' : '');
  const compact = prefix + ' · ' + amount;
  // The playable advice already describes these two payouts in the reader.
  const explained = (money || plants) && advice?.consequence?.text === 'Gain ' + r.amount;
  const hidden = r.when === 'play' && (money || (plants && !r.amount));
  const count = r.count === 1 ? (money ? 'event' : 'city') : (money ? 'events' : 'cities');
  const detail = hidden && !explained ? 'Current value · ' + amount + ' from ' + r.count + ' ' + count : undefined;
  return {compact, detail, explained};
}
