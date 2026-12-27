import type {Game, PlayerView, Prompt} from './game.ts';
import type {Draft} from './decisions.ts';
import {turnOptions} from './cardGuide.ts';
import {limits} from './turnGuide.ts';

type Goal = Game['milestones'][number];
type GoalAction = NonNullable<Prompt['goal']>['action'];

// The mobile setup fixes Tharsis and its standard milestones and awards.
// Only render scores, eligibility, and prices supplied by the engine.
export const slots = {Claim: 3, Fund: 3};

export function milestoneTarget(game: Game, name: string) {
  switch (name) {
    case 'Terraformer': return game.gameOptions.expansions.turmoil ? '26 TR' : '35 TR';
    case 'Mayor': return '3 cities';
    case 'Gardener': return '3 greeneries';
    case 'Builder': return '8 building tags';
    case 'Planner': return '16 cards';
  }
}

export function goalRule(game: Game, name: string) {
  switch (name) {
    case 'Terraformer': return 'Reach ' + milestoneTarget(game, name) + '.';
    case 'Mayor': return 'Own 3 city tiles.';
    case 'Gardener': return 'Own 3 greenery tiles.';
    case 'Builder': return 'Have 8 building tags in play.';
    case 'Planner': return 'Have 16 cards in your hand.';
    case 'Landlord': return 'Most tiles owned, excluding oceans.';
    case 'Banker': return 'Have the most M€ production.';
    case 'Scientist': return 'Have the most science tags in play.';
    case 'Thermalist': return 'Have the most heat.';
    case 'Miner': return 'Most steel and titanium combined.';
  }
}

export function goalDescription(option: Prompt, view: PlayerView) {
  if (!option.goal) return;
  return (typeof option.title === 'string' && goalRule(view.game, option.title)) || option.goal.description;
}

export function isProjected(game: Game, name: string) {
  if (name !== 'Miner' && name !== 'Thermalist') return false;
  // Miner and Thermalist include production until the final production phase.
  return game.phase !== 'end' && !(game.phase === 'production' &&
    game.temperature >= limits.temperature && game.oceans >= limits.oceans && game.oxygenLevel >= limits.oxygenLevel);
}

export function remaining(game: Game, action: GoalAction) {
  const goals = action === 'Claim' ? game.milestones : game.awards;
  return Math.max(0, slots[action] - goals.filter(g => g.playerName || g.color).length);
}

// Follow the server's original indexes, even if the menu uses a different order.
// Never build a command here. The standard Turn confirmation owns that step.
export function goalChoice(view: PlayerView, action: GoalAction, goal: Goal) {
  const options = turnOptions(view);
  if (goal.playerName || goal.color || !remaining(view.game, action) || !view.requestId ||
      view.game.phase !== 'action' || !options || view.waitingFor?.optional) return;
  let choice: {cost: number; draft: Draft} | undefined;
  for (const [index, group] of options.entries()) {
    if (group?.type !== 'or' || !group.options?.every(item => !item || item.goal?.action === action)) continue;
    for (const [nested, option] of group.options.entries()) {
      if (option?.title !== goal.name) continue;
      if (choice || option.type !== 'option' || !option.goal || !Number.isSafeInteger(option.goal.cost) || option.goal.cost < 0) return;
      choice = {cost: option.goal.cost, draft: {index, children: {[index]: {index: nested}}}};
    }
  }
  return choice;
}

export function scoreName(view: PlayerView, color: string) {
  return color === view.color ? 'You' : view.players.find(p => p.color === color)?.name ?? color;
}

export function awardStanding(view: PlayerView, goal: Goal) {
  const mine = goal.scores.find(score => score.color === view.color);
  if (!mine || goal.scores.length !== view.players.length) return;
  const high = Math.max(...goal.scores.map(score => score.score));
  const leaders = goal.scores.filter(score => score.score === high);
  const label = leaders.length > 1 ? leaders.length + ' tied' : scoreName(view, leaders[0].color);
  return mine.score + '  /  ' + label + ' · ' + high;
}
