import {CardRequirements} from '../../src/server/cards/requirements/CardRequirements.ts';

// For the supported deck, every printed condition is a score comparison.
// Use the engine's score, including tags, wilds and global modifiers, instead
// of reinterpreting display text. Never change the original card or input.
function check(requirement, descriptor, player, card) {
  const kind = descriptor.tag ? descriptor.tag + ' tag'
    : descriptor.production ? descriptor.production + ' production'
    : ['temperature', 'oxygen', 'oceans', 'greeneries', 'cities'].find(k => descriptor[k] !== undefined);
  if (!kind || typeof requirement.getScore !== 'function') return [];
  const score = requirement.getScore(player, card);
  const current = requirement.getGlobalValue?.(player) ?? score;
  // A positive requirements bonus lowers a minimum or raises a maximum.
  const target = requirement.count + current - score;
  return [{kind, current, target, max: requirement.max, satisfied: requirement.satisfies(player, card)}];
}

export function requirementScores(player, card, compiled = CardRequirements.compile(card.requirements)) {
  return compiled.requirements.flatMap((req, i) => check(req, card.requirements[i], player, card));
}

export function explainHand(player, view) {
  const menu = view.waitingFor;
  if (menu?.type !== 'or' || !['Take your first action', 'Take your next action'].includes(menu.title)) return;
  // Player.getActions omits the project option entirely for a zero-play hand.
  // No other prompt has this contract. Only annotate this seat's private hand.
  const picker = menu.options.find(o => o.type === 'projectCard' && o.title === 'Play project card');
  for (const model of view.cardsInHand) {
    const card = player.cardsInHand.find(c => c.name === model.name);
    const offered = picker?.cards.find(c => c.name === model.name);
    if (!card || (picker && !offered)) continue;
    const playable = !!offered && !offered.isDisabled;
    const descriptors = card.requirements ?? [];
    const compiled = CardRequirements.compile(descriptors);
    const requirements = requirementScores(player, card, compiled);
    const result = {playable, requirements};
    if (!playable) {
      const options = player.affordOptionsForCard(card);
      if (!player.canAfford(options)) {
        if (!player.canAfford({...options, cost: 0})) {
          result.reserveMissing = true;
        } else {
          // Ask the same public affordability check at lower whole-M€ prices.
          // Card-specific payment methods and resources reserved for play still apply.
          let low = 0;
          let high = options.cost;
          while (high - low > 1) {
            const cost = Math.floor((low + high) / 2);
            if (player.canAfford({...options, cost})) low = cost;
            else high = cost;
          }
          result.shortfall = options.cost - low;
        }
      }
      // A wild tag can satisfy individual requirements but only count once
      // across a combined check. Never identify a particular missing tag here.
      if (descriptors.length > 1 && descriptors.every(d => d.tag) &&
          requirements.every(r => r.satisfied) && !compiled.satisfies(player, card)) {
        result.combinedTagsMissing = true;
      }
    }
    model.playCheck = result;
  }
}
