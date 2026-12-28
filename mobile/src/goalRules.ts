import {playerName} from './computers.ts';
import {namedPlayerByColor, viewerSeat, type Game, type PlayerView, type Prompt} from './game.ts';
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

export function projection(name: string) {
  if (name === 'Miner') return 'production';
  if (name === 'Thermalist') return 'stored energy and heat production';
}

export function isProjected(game: Game, name: string) {
  if (!projection(name)) return false;
  // Miner and Thermalist include production until the final production phase.
  return game.phase !== 'end' && !(game.phase === 'production' &&
    game.temperature >= limits.temperature && game.oceans >= limits.oceans && game.oxygenLevel >= limits.oxygenLevel);
}

export function remaining(game: Game, action: GoalAction) {
  const goals = action === 'Claim' ? game.milestones : game.awards;
  return Math.max(0, slots[action] - goals.filter(g => g.playerName || g.color).length);
}

// Check the original offers before a shortcut can hide an invalid or ambiguous price.
export function sharedGoalCost(options: Prompt[] | undefined, action: GoalAction) {
  let cost: number | undefined;
  const names = new Set<string>();
  for (const group of options ?? []) {
    if (group?.type !== 'or' || !group.options?.some(item => item?.goal?.action === action)) continue;
    for (const item of group.options) {
      if (!item) continue;
      if (item.type !== 'option' || item.goal?.action !== action || typeof item.title !== 'string' ||
        !item.title.trim() || names.has(item.title) || !Number.isSafeInteger(item.goal.cost) ||
        item.goal.cost < 0 || (cost !== undefined && cost !== item.goal.cost)) return;
      names.add(item.title);
      cost = item.goal.cost;
    }
  }
  return cost;
}

export function fundingTitle(options: Prompt[] | undefined, option: Prompt, title: string) {
  if (option.type !== 'or' || !options?.includes(option)) return title;
  if (!title.startsWith('Fund an award (') || !title.endsWith(' M€)')) return title;
  const cost = sharedGoalCost(options, 'Fund');
  return cost !== undefined && title === `Fund an award (${cost} M€)` ? title : 'Fund an award';
}

// Follow the server's original indexes, even if the menu uses a different order.
// Never build a command here. The standard Turn confirmation owns that step.
export function goalChoice(view: PlayerView, action: GoalAction, goal: Goal) {
  const options = turnOptions(view);
  if (!uniqueViewer(view) || goal.scores.filter(entry => entry.color === view.color).length > 1 ||
      goal.playerName || goal.color || !remaining(view.game, action) || !view.requestId ||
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

function uniqueViewer(view: PlayerView) {
  return viewerSeat(view) && view.players.filter(p => p.color === view.color).length === 1;
}

export function scoreName(view: PlayerView, color: string, goal?: Goal) {
  const player = namedPlayerByColor(view, color);
  if (!player || goal && goal.scores.filter(score => score.color === color).length > 1) return color;
  return viewerSeat(view, player) ? 'You' : playerName(player.name);
}

export function viewerProgress(view: PlayerView, goal: Goal) {
  const scores = goal.scores.filter(score => score.color === view.color);
  if (scores.length === 1 && uniqueViewer(view)) return scores[0];
}

export function awardStanding(view: PlayerView, goal: Goal) {
  const mine = viewerProgress(view, goal);
  if (!mine || goal.scores.length !== view.players.length ||
      new Set(view.players.map(p => p.color)).size !== view.players.length ||
      !view.players.every(p => goal.scores.filter(score => score.color === p.color).length === 1)) return;
  const high = Math.max(...goal.scores.map(score => score.score));
  const leaders = goal.scores.filter(score => score.score === high);
  const label = leaders.length > 1 ? leaders.length + ' tied' : scoreName(view, leaders[0].color, goal);
  return mine.score + '  /  ' + label + ' · ' + high;
}
