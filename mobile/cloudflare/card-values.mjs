import {isIProjectCard} from '../../src/server/cards/IProjectCard.ts';
import {Counter} from '../../src/server/behavior/Counter.ts';
import {PRODUCTION_MINIMUMS} from '../../src/common/constants.ts';
import {Units} from '../../src/common/Units.ts';
import {Phase} from '../../src/common/Phase.ts';
import {newPrelude, newProjectCard} from '../../src/server/createCard.ts';
import {turnOptions} from '../src/cardGuide.ts';
import {isDirectorOffer} from '../src/decisions.ts';
import {visiblePoints} from '../src/standings.ts';
import {Server} from '../../src/server/models/ServerModel.ts';
import {requirementScores} from './explain-hand.mjs';

// Only visible cards are evaluated. No calls to play(), getActions(), or
// stateful legality checks. Those can draw, log or mutate live warnings.
function progress(player, card, played) {
  if (card.name === 'Advanced Ecosystems') {
    // All three printed tags must be possible at once. This is the same
    // distinct assignment used by Tags.playerHas, not three uses of a wild.
    const natural = card.requirements.filter(r => player.tags.count(r.tag, 'raw') > 0).length;
    const target = card.requirements.length;
    const wild = Math.min(target - natural, player.tags.count('wild'));
    const current = natural + wild;
    return [{kind: 'tag types', current, target, wild, max: false, satisfied: current === target}];
  }
  return requirementScores(player, card).map(r => {
    // Ecology Experts uses a sentinel bonus internally. The face still
    // shows its printed target. Don't turn the sentinel into an absurd
    // temperature, or apply the waiver to non-global conditions.
    if (played && ['oceans', 'oxygen', 'temperature'].includes(r.kind)) {
      const target = card.requirements[0][r.kind];
      return {...r, target, satisfied: r.max ? r.current <= target : r.current >= target};
    }
    if (player.lastCardPlayed === 'Ecology Experts' && player.tableau.has('Ecology Experts') &&
        ['oceans', 'oxygen', 'temperature'].includes(r.kind)) {
      return {...r, target: card.requirements[0][r.kind], waived: true};
    }
    return r;
  });
}

function losses(player, card) {
  if (card.name === 'Moss' || card.name === 'Nitrophilic Moss') {
    return [{unit: 'plants', stock: true, count: card.name === 'Moss' ? 1 : 2,
      current: player.plants, met: card.bespokeCanPlay(player)}];
  }
  return Object.entries(card.properties.behavior?.production ?? {}).flatMap(([unit, delta]) => {
    if (typeof delta !== 'number' || delta >= 0) return [];
    const current = player.production[unit];
    return [{unit, count: -delta, current, met: current + delta >= PRODUCTION_MINIMUMS[unit]}];
  });
}

function targets(player, card) {
  let loss = card.properties.behavior?.decreaseAnyProduction;
  if (card.name === 'Energy Tapping' || card.name === 'Power Supply Consortium') {
    // These cards gain first only if nobody has energy production.
    if (player.game.players.every(p => p.production.energy === 0)) {
      return {unit: 'energy', count: 1, eligible: 1, onlySelf: true, gainFirst: true};
    }
    loss = {type: 'energy', count: 1};
  }
  if (card.name === 'Asteroid Mining Consortium') loss = {type: 'titanium', count: 1};
  if (card.name === 'Great Escarpment Consortium') loss = {type: 'steel', count: 1};
  if (!loss || player.game.isSoloMode()) return;
  const {type: unit, count} = loss;
  const eligible = player.game.players.filter(p => p.canHaveProductionReduced(unit, count, player));
  return {unit, count, eligible: eligible.length, onlySelf: eligible.length === 1 && eligible[0] === player};
}

function directIncreases(player, card, board) {
  const {game} = player;
  const {global, ocean} = card.properties.behavior ?? {};
  const placement = card.name === 'Flooding' ? {} : ocean;
  const increases = [];
  function add(track, requested, current, size = 1) {
    const steps = board.globalTracks?.[track]?.steps;
    const value = track === 'oxygen' ? board.oxygenLevel : board[track];
    if (!Number.isSafeInteger(requested) || requested <= 0 || value !== current ||
        !Array.isArray(steps) || steps.at(-1) !== game.max[track] || !steps.includes(current)) return;
    const remaining = (game.max[track] - current) / size;
    if (!Number.isSafeInteger(remaining) || remaining < 0) return;
    const guaranteed = Math.min(requested, remaining);
    if (track === 'oceans' && guaranteed) {
      const spaces = placement.on === 'land' ? game.board.getAvailableSpacesOnLand(player, undefined, false)
        : game.board.getAvailableSpacesForOcean(player);
      if (spaces.length < guaranteed) return;
    }
    increases.push({track, requested, guaranteed});
  }
  if (global?.temperature) add('temperature', global.temperature, game.getTemperature(), 2);
  if (global?.oxygen) add('oxygen', global.oxygen, game.getOxygenLevel());
  if (!placement || placement.firstPlayerPlaces) return increases;

  // An oxygen reward can raise temperature enough to queue a competing ocean.
  const crosses = (track, bonus, from, rise) => game.globalParameterTracks[track].some(
    b => b.bonus === bonus && from < b.value && b.value <= from + rise);
  const extra = crosses('oxygen', 'temperature', game.getOxygenLevel(), global?.oxygen ?? 0) ? 1 : 0;
  const rise = 2 * ((global?.temperature ?? 0) + extra);
  if (!crosses('temperature', 'ocean', game.getTemperature(), rise)) {
    add('oceans', placement.count ?? 1, game.board.getOceanSpaces().length);
  }
  return increases;
}

function explainIncreases(player, view, held) {
  const {game} = player;
  const {boardName, expansions} = game.gameOptions;
  const picker = turnOptions(view)?.find(o => o.type === 'projectCard' && o.title === 'Play project card');
  if (!picker || !view.thisPlayer.isActive || view.color !== player.color || game.activePlayer !== player ||
      game.phase !== Phase.ACTION || view.game.phase !== game.phase ||
      game.isSoloMode() || boardName !== 'Tharsis' || Object.entries(expansions).some(
        ([name, enabled]) => enabled && !['corpera', 'prelude', 'prelude2'].includes(name))) return;
  for (const hand of view.cardsInHand) {
    if (hand.playCheck?.playable !== true || hand.isDisabled || hand.comparison !== undefined) continue;
    const choice = picker.cards.find(c => c.name === hand.name);
    const card = held.get(hand.name)?.card;
    if (!card || !choice || choice.isDisabled || !Number.isSafeInteger(hand.calculatedCost) ||
        choice.calculatedCost !== hand.calculatedCost) continue;
    const increases = directIncreases(player, card, view.game);
    if (increases.length) hand.increases = choice.increases = increases;
  }
}

function basis(rule) {
  if (rule.tag) return (rule.others ? 'rival ' : '') + rule.tag + ' tags';
  if (rule.cities) return rule.cities.where === 'onmars' ? 'cities on Mars' : 'cities in play';
  if (rule.eventsPlayed) return 'events played';
  if (rule.resourcesHere) return 'resources here';
}

// Let Counter handle events, opposing wilds, self inclusion and rounding.
// Ask a second time without the multiplier for an explanatory count.
function counted(player, card, rule, when, unit, production = false) {
  const counter = new Counter(player, card);
  const context = when === 'points' ? 'vps' : 'default';
  const amount = counter.count(rule, context);
  const count = counter.count({...rule, each: undefined, per: undefined}, context);
  return {when, unit, amount, production, count, basis: basis(rule)};
}

function variableUnits(player, card, operation, when) {
  for (const box of ['production', 'stock']) {
    for (const [unit, rule] of Object.entries(operation?.[box] ?? {})) {
      if (typeof rule === 'object') return counted(player, card, rule, when, unit, box === 'production');
    }
  }
}

function onPlay(player, card) {
  switch (card.name) {
    case 'Nitrogen-Rich Asteroid': {
      const count = player.tags.count('plant');
      return {when: 'play', unit: 'plants', production: true, amount: count >= 3 ? 4 : 1,
        count, basis: 'plant tags'};
    }
    case 'Terraforming Ganymede': {
      const amount = card.computeTr(player).tr;
      const blocked = player.preservationProgram && player.game.phase === Phase.ACTION && player.trThisGeneration === 0;
      return blocked ? {when: 'play', unit: 'TR', amount: amount - 1, preservationBlocked: true}
        : {when: 'play', unit: 'TR', amount};
    }
    case 'Industrial Complex':
      return {when: 'play', unit: 'production types', amount: Units.keys.filter(k => player.production[k] < 1).length};
    case 'Insulation':
      return {when: 'play', unit: 'megacredits', production: true, amount: player.production.heat, limit: true};
    default:
      return variableUnits(player, card, card.properties.behavior, 'play');
  }
}

// Capture the resolved one-shot formula only if an accepted command really
// moved this card to its owner's tableau. A later copy does not rewrite it.
// Older games without this optional metadata keep the printed explanation.
export function recordPlay(player, cmd, state) {
  while (cmd?.type === 'or') cmd = cmd.response;
  const input = player.getWaitingFor();
  // A Director selection can pause at a separate payment. The replay tail
  // retains the selection until the payment resolves, including after restart.
  const previous = cmd?.type === 'payment' && input?.amount === 12 && player.tableau.has('Board of Directors')
    ? state.tail?.at(-1) : undefined;
  const deferred = previous?.cmd.type === 'card' && previous.cmd.cards.length === 1 &&
      player.game.players[previous.seat] === player ? newPrelude(previous.cmd.cards[0]) : undefined;
  const name = cmd?.type === 'projectCard' ? cmd.card : cmd?.type === 'card' ? cmd.cards?.[0] : deferred?.name;
  const card = name && !player.tableau.has(name) && (deferred ?? player.cardsInHand.find(c => c.name === name) ??
    player.preludeCardsInHand.find(c => c.name === name) ?? input?.cards?.find?.(c => c.name === name));
  const effect = card?.properties && onPlay(player, card);
  const beforeTR = player.terraformRating;
  return next => {
    let records = state.recordedOutcomes;
    if (effect && !effect.limit && player.tableau.has(name)) {
      const result = {...effect, when: 'played'};
      if (effect.unit === 'TR') result.amount = player.terraformRating - beforeTR;
      records = [...(records ?? []), {color: player.color, name, result}];
    }
    if (records?.length) next.recordedOutcomes = records;
    return next;
  };
}

function resultFor(owner, card, played, scores, records, copying) {
  const {action, behavior, victoryPoints: vp} = card.properties;
  if (copying) return variableUnits(owner, card, behavior, 'copy');
  if (!played) {
    const effect = onPlay(owner, card);
    if (effect) return effect;
  } else {
    const record = records?.find(r => r.color === owner.color && r.name === card.name);
    if (record) return record.result;
  }
  if (card.name === 'Power Infrastructure') {
    return {when: 'action', unit: 'megacredits', amount: owner.energy, limit: true};
  }
  if (card.name === 'Floating Trade Hub' && played) {
    return {when: 'action', unit: 'resources', amount: card.resourceCount, limit: true};
  }
  const repeat = variableUnits(owner, card, action, 'action');
  if (repeat) return repeat;
  if (!scores) return;
  // A tile's score is unknowable until a specific placement is made.
  if (vp?.nextToThis && !owner.game.board.getSpaceByTileCard(card.name)) return;
  if (vp?.resourcesHere || vp === 'special') {
    // Before play, resources can come from triggers. Don't promise zero.
    if (!played) return;
    return {when: 'points', unit: 'VP', amount: card.getVictoryPoints(owner),
      count: card.resourceCount, basis: 'resources here'};
  }
  if (typeof vp === 'object') {
    const value = counted(owner, card, vp, 'points', 'VP');
    if (vp.nextToThis) value.basis = vp.oceans ? 'adjacent oceans' : 'adjacent cities';
    return value;
  }
}

// Board of Directors charges 12 M€ before checking the drawn Prelude again.
// For the six paid Preludes, run that check on private stock and a fresh card.
// In these decks Helion heat has the same value for both payments.
function explainDirector(player, offer) {
  const model = offer.cards[0];
  const card = newPrelude(model.name);
  const fee = -(card?.startingMegaCredits ?? 0);
  const spendable = player.spendableMegacredits();
  let discarded = !!model.warnings?.includes('preludeFizzle');
  let shortfall = 0;
  if (fee > 0) {
    const after = Object.create(player);
    after.stock = Object.create(player.stock);
    const cash = Math.min(12, player.megaCredits);
    after.megaCredits -= cash;
    after.heat -= 12 - cash;
    discarded = !card.canPlay(after);
    // Ocean placement income may cover part or all of Aquifer Turbines.
    if (discarded) {
      do {
        after.megaCredits++;
        shortfall++;
      } while (shortfall < fee && !card.canPlay(after));
    }
  }
  offer.director = {spendable, shortfall, discarded};
  if (discarded && !model.warnings?.includes('preludeFizzle')) {
    model.warnings = [...(model.warnings ?? []), 'preludeFizzle'];
  }
}

// The board shows a current comparison, never what a player paid in the past.
function quote(owner, card, model, played, offer = false) {
  if (!card || !isIProjectCard(card) || !Number.isInteger(card.cost)) return;
  const price = offer ? model.calculatedCost : owner.getCardCost(card);
  if (!offer && price !== model.calculatedCost) model.comparison = price;
  if (price < card.cost) {
    const savings = [];
    for (const effect of owner.tableau) {
      const amount = effect.getCardDiscount?.(owner,card);
      if (amount > 0) savings.push({name:effect.name,amount});
    }
    if (savings.length) model.savings = savings;
  }
  if (!played && card.cost >= 20 && owner.tableau.has('CrediCor')) model.rebates = [{name:'CrediCor',amount:4}];
}

export function explainCards(player, view, state) {
  const opening = view.waitingFor?.type === 'initialCards';
  const scores = new Set(view.players.filter(p => visiblePoints(view, p)).map(p => p.color));
  const owners = new Map();
  const held = new Map();
  function facts(owner, card, played, copying = false) {
    const f = {};
    if (card.requirements?.length) f.requirements = progress(owner, card, played);
    if (played && card.name === 'Robinson Industries') {
      const min = Math.min(...Units.keys.map(k => owner.production[k]));
      f.lowest = Units.keys.filter(k => owner.production[k] === min);
    }
    if (!played) {
      const costs = losses(owner, card);
      if (costs.length) f.losses = costs;
      const reduction = targets(owner, card);
      if (reduction) f.targets = reduction;
      if (card.name === 'Robotic Workforce') f.dependsOn = 'copy';
      if (card.name === 'Recession' && !opening) {
        f.recession = owner.opponents.map(p => ({
          name: p.name, cash: Math.min(5, p.megaCredits),
          atMinimum: p.production.megacredits <= PRODUCTION_MINIMUMS.megacredits,
        }));
      }
    }
    const result = resultFor(owner, card, played, scores.has(owner.color), state.recordedOutcomes, copying);
    if (result) f.result = result;
    else if (card.properties.victoryPoints?.nextToThis && scores.has(owner.color)) f.dependsOn = 'placement';
    if (!Object.keys(f).length) return;
    if (played) f.owner = owner === player ? 'You' : owner.name;
    else if (opening) f.opening = true;
    return f;
  }
  // Only look up owners through the already projected public tableau.
  for (const seat of view.players) {
    const owner = player.game.players.find(p => p.color === seat.color);
    if (!owner) continue;
    for (const model of seat.tableau) {
      const card = owner.tableau.get(model.name);
      if (!card) continue;
      quote(owner, card, model, true);
      const value = facts(owner, card, true);
      if (value) model.facts = value;
      owners.set(card.name, {owner, card, value});
    }
  }
  // Some projections reuse the public tableau, others deserialize a copy.
  if (!view.players.includes(view.thisPlayer)) for (const model of view.thisPlayer.tableau) {
    const shown = owners.get(model.name);
    if (shown?.owner === player) {
      quote(player, shown.card, model, true);
      if (shown.value) model.facts = shown.value;
    }
  }
  function annotate(model, copying = false, offer = false) {
    const board = owners.get(model.name);
    if (board) {
      const value = copying ? facts(board.owner, board.card, true, true) : board.value;
      if (value) model.facts = value;
      return;
    }
    if (!held.has(model.name)) {
      const card = newProjectCard(model.name);
      held.set(model.name, {card, value:card && facts(player, card, false)});
    }
    const {card, value} = held.get(model.name);
    if (!opening) quote(player, card, model, false, offer);
    if (value) {
      // Keep requirement and loss notes, but a discarded Prelude gives
      // compensation in place of its printed benefit.
      if (model.warnings?.includes('preludeFizzle') && value.result) {
        model.facts = {...value};
        delete model.facts.result;
      } else model.facts = value;
    }
  }
  for (const cards of [view.dealtProjectCards, view.dealtPreludeCards, view.cardsInHand, view.draftedCards, view.preludeCardsInHand]) {
    for (const model of cards) annotate(model);
  }
  function visit(prompt) {
    if (prompt && isDirectorOffer(prompt)) explainDirector(player, prompt);
    for (const model of prompt?.cards ?? []) {
      annotate(model, prompt.buttonLabel === 'Copy', prompt.type === 'projectCard');
      if (prompt.type === 'projectCard' && prompt.title === 'Standard projects') {
        const project = player.game.standardProjects.find(c => c.name === model.name);
        if (!project || project.name === 'Sell Patents') continue;
        const source = player.tableau.get('ThorGate');
        const amount = source?.getStandardProjectDiscount?.(player, project);
        if (amount > 0 && project.cost - amount === model.calculatedCost) {
          model.savings = [{name: source.name, amount}];
        }
        const rebates = [];
        if (player.tableau.has('Standard Technology')) rebates.push({name:'Standard Technology', amount:3});
        if (player.tableau.has('CrediCor') && project.cost >= 20) rebates.push({name:'CrediCor',amount:4});
        if (rebates.length) model.rebates = rebates;
      }
    }
    for (const option of prompt?.options ?? []) visit(option);
  }
  visit(view.waitingFor);
  explainIncreases(player, view, held);
}

// The caller blocks draws, unknown cards and handoffs before reaching
// this point. Use the actor's model for exactly the same owner/VP rules,
// and return no game summary or extra cards with the projected prompt.
export function explainPrompt(player, prompt) {
  const containsCards = input => input.cards?.length || input.options?.some(containsCards);
  if (!containsCards(prompt)) return;
  const view = Server.getPlayerModel(player);
  view.waitingFor = prompt;
  explainCards(player, view, {});
}
