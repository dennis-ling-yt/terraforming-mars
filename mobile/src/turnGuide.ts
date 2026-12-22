import type {Game, Prompt} from './game.ts';

// Match the original server options, independent of order and interpolated cost.
// Only decorate the turn menu. Card-specific branches can have similar labels.
export function turnAction(menu: Prompt, option: Prompt) {
  if (menu.type !== 'or' || (menu.title !== 'Take your first action' && menu.title !== 'Take your next action')) {
    return undefined;
  }
  const title = typeof option.title === 'string' ? option.title : option.title.message;
  switch (option.type) {
    case 'projectCard': return title === 'Standard projects' ? 'standard' : 'project';
    case 'card':
      if (option.selectBlueCardAction) return 'activate';
      if (title === 'Sell patents') return 'sell';
      break;
    case 'space':
      if (title === 'Convert ${0} plants into greenery') return 'plants';
      break;
    case 'or':
      if (option.options?.[0]?.goal?.action === 'Claim') return 'claim';
      if (option.options?.[0]?.goal?.action === 'Fund') return 'fund';
      break;
    case 'option':
      if (title === 'End Turn') return 'end';
      if (title === 'Pass for this generation') return 'pass';
      if (title === 'Convert 8 heat into temperature') return 'heat';
      break;
  }
  return undefined;
}

export type TurnAction = NonNullable<ReturnType<typeof turnAction>>;
type Tracks = Pick<Game, 'temperature' | 'oxygenLevel' | 'oceans'>;

// The mobile ruleset uses Tharsis. Keep the client independent of server imports.
// Compare these values against the engine in turnGuide.test.ts.
export const limits = {temperature: 8, oxygenLevel: 14, oceans: 9};
const thresholds = [
  ['temperature', -24, '+1 heat production'],
  ['temperature', -20, '+1 heat production'],
  ['temperature', 0, 'Place an ocean'],
  ['oxygenLevel', 8, '+2°C'],
] as const;

export function trackBonuses(game: Tracks) {
  return thresholds.map(([track, value, reward]) => {
    const temperature = track === 'temperature';
    const steps = Math.max(0, (value - game[track]) / (temperature ? 2 : 1));
    const blocked = steps > 0 && ((value === 0 && game.oceans >= limits.oceans) ||
      (!temperature && game.temperature >= limits.temperature));
    return {track, value, reward, steps, blocked, label: value + (temperature ? '°C' : '% O₂')};
  });
}

// Only forecast deterministic conversions. A card or placement can have more
// effects than its title suggests. The server still applies all track bonuses.
export function conversionBonus(kind: TurnAction, game: Tracks) {
  if (kind !== 'plants' && kind !== 'heat') return;
  const bonuses = trackBonuses(game);
  const track = kind === 'plants' ? 'oxygenLevel' : 'temperature';
  const next = bonuses.find(b => b.track === track && b.steps === 1 && !b.blocked);
  if (!next) return;
  const chained = kind === 'plants' && bonuses.find(b => b.track === 'temperature' && b.steps === 1 && !b.blocked);
  return next.label + ' → ' + next.reward + (chained ? ' → ' + chained.reward : '');
}

// This order is for display only. Drafts and moves use server option indexes.
export const actionPriority: Record<TurnAction, number> = {
  claim: 10, plants: 20, heat: 30, activate: 40, project: 50,
  fund: 60, standard: 70, sell: 80, end: 100, pass: 110,
};

export function orderedChoices(prompt: Prompt, color: string) {
  return (prompt.options ?? []).map((option, index): {option: Prompt; index: number; action?: TurnAction; ownLoss: boolean; finish: boolean; priority: number} => {
    const action: TurnAction | undefined = turnAction(prompt, option);
    const ownLoss = option.loss?.target === color;
    const finish = action === 'end' || action === 'pass';
    return {option, index, action, ownLoss, finish, priority: action ? actionPriority[action] : ownLoss ? 95 : 90};
  }).sort((a, b) => a.priority - b.priority);
}
