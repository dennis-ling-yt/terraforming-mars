import type {Card, Game, GlobalTrack, PlayerView, Prompt} from './game.ts';

export function completeOffer(cards?: Card[]): cards is Card[] {
  return Array.isArray(cards) && cards.length > 0 && cards.every(card =>
    typeof card?.name === 'string' && card.name.trim() && (card.isDisabled === undefined || typeof card.isDisabled === 'boolean')) &&
    new Set(cards.map(card => card.name)).size === cards.length;
}

export function singleCardChoice({min = 1, max = 1}: Prompt) {
  return min === 1 && max === 1;
}

export function draftPrompt({game, waitingFor}: PlayerView) {
  return game?.phase === 'drafting' && waitingFor?.type === 'card' ? waitingFor : undefined;
}

export function availablePick(prompt: Prompt, name: string) {
  const offers = prompt.cards?.filter(card => card.name === name);
  return offers?.length === 1 && !offers[0].isDisabled;
}

export function isStandardPicker(prompt: Prompt) {
  return prompt.type === 'projectCard' &&
    (typeof prompt.title === 'string' ? prompt.title : prompt.title?.message) === 'Standard projects';
}

// Match the original server options, independent of order and interpolated cost.
// Only decorate the turn menu. Card-specific branches can have similar labels.
export function turnAction(menu: Prompt, option: Prompt) {
  if (menu.type !== 'or' || (menu.title !== 'Take your first action' && menu.title !== 'Take your next action')) {
    return undefined;
  }
  const title = typeof option.title === 'string' ? option.title : option.title?.message;
  switch (option.type) {
    case 'projectCard': return isStandardPicker(option) ? 'standard' : 'project';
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

export const fastModeRule = 'Take two actions every turn, or pass for the generation.';

/** True when `menu` is the menu after the first action of a Fast mode turn and offers Pass. */
export function secondActionOrPass(view: PlayerView, menu: Prompt) {
  return view.game?.gameOptions?.fastModeOption === true && menu.title === 'Take your next action' &&
    view.thisPlayer?.actionsTakenThisRound === 1 && !!menu.options?.some(option => option && turnAction(menu, option) === 'pass');
}

// The mobile ruleset uses Tharsis. Keep the client independent of server imports.
// Compare these values against the engine in turnGuide.test.ts.
export const limits = {temperature: 8, oxygenLevel: 14, oceans: 9};

export function marsComplete(game: Pick<Game, 'temperature' | 'oxygenLevel' | 'oceans'>) {
  return game.temperature >= limits.temperature && game.oxygenLevel >= limits.oxygenLevel && game.oceans >= limits.oceans;
}

const parameters = ['temperature', 'oxygen', 'oceans'] as const;
const rewardNames = new Map([['heatproduction', 'Heat production'], ['ocean', 'Ocean'], ['temperature', '+2°C']]);
export const signed = (value: number) => (value > 0 ? '+' : '') + String(value).replace('-', '−');
const stepCount = (count: number) => count + (count === 1 ? ' step' : ' steps');

const validTrack = (track?: GlobalTrack) => Array.isArray(track?.steps) && track.steps.length > 0 &&
  track.steps.every((step, i) => Number.isFinite(step) && (i === 0 || step > track.steps[i - 1])) &&
  Array.isArray(track.bonuses) && track.bonuses.every(b => Number.isFinite(b?.value) && typeof b.bonus === 'string');

// Text and cell states for the scales on the Mars tab. Steps and rewards come from the
// server. Undefined unless all three tracks arrive intact; the tab then prints plain numbers.
export function globalScales(game: Pick<Game, 'phase' | 'temperature' | 'oxygenLevel' | 'oceans' | 'globalTracks'>) {
  const tracks = game.globalTracks;
  if (!tracks || !parameters.every(key => validTrack(tracks[key]))) return;
  const values = {temperature: game.temperature, oxygen: game.oxygenLevel, oceans: game.oceans};
  if (!parameters.every(key => Number.isFinite(values[key]))) return;
  const stepsLeft = (key: typeof parameters[number]) => tracks[key].steps.filter(step => step > values[key]).length;
  return parameters.map(key => {
    const {steps, bonuses} = tracks[key];
    const value = values[key];
    const max = Math.max(...steps);
    const left = stepsLeft(key);
    const oceans = key === 'oceans';
    const rewards = bonuses.filter(b => steps.includes(b.value)).map(({value: step, bonus}) => {
      const distance = steps.filter(other => other > value && other <= step).length;
      // World Government raises one step in the solar phase, and only these two bonuses still apply.
      const blocked = bonus === 'ocean' ? !stepsLeft('oceans') : bonus === 'temperature' ? !stepsLeft('temperature')
        : game.phase === 'solar' && distance === 1;
      const state = step <= value ? 'reached' as const : blocked ? 'unavailable' as const : 'ahead' as const;
      return {step, bonus, state, distance, name: rewardNames.get(bonus) ?? 'Reward'};
    });
    const next = rewards.filter(r => r.state === 'ahead').sort((a, b) => a.distance - b.distance)[0];
    const position = steps.indexOf(value);
    // An ocean place stands for the ocean that fills it, so zero has none.
    const cells = (oceans ? steps.slice(1) : steps).map((step, i) => {
      const current = !oceans && step === value;
      const reward = rewards.find(r => r.step === step && r.state === 'ahead') ?? rewards.find(r => r.step === step);
      const end = step === steps[0] || step === max;
      // A number can be wider than its cell, except at the ends. Keep it clear of the current step's outline.
      const beside = Math.abs(i - position) === 1;
      const number = !oceans && (current || end || (reward && !beside))
        ? key === 'temperature' ? signed(step) : String(step) : undefined;
      return {step, taken: step <= value, current, number, reward};
    });
    const title = {temperature: 'Temperature', oxygen: 'Oxygen', oceans: 'Oceans'}[key];
    const status = !left ? 'Complete' : (oceans ? left : stepCount(left)) + ' left';
    const unit = {temperature: ' degrees Celsius', oxygen: ' percent', oceans: ''}[key];
    return {
      key, title, status, cells,
      value: {temperature: signed(value) + '°C', oxygen: value + '%', oceans: value + ' / ' + max}[key],
      next: next && next.name + ' in ' + stepCount(next.distance),
      label: [title + ' ' + value + ' of ' + max + unit + ', ' + status.toLowerCase(),
        ...rewards.map(r => r.name + ' at ' + r.step + ', ' + (r.state === 'ahead' ? 'in ' + stepCount(r.distance) : r.state)),
      ].join('. ') + '.',
    };
  });
}
export type GlobalScale = NonNullable<ReturnType<typeof globalScales>>[number];

// This order is for display only. Drafts and moves use server option indexes.
export const actionPriority: Record<TurnAction, number> = {
  claim: 10, plants: 20, heat: 30, activate: 40, project: 50,
  fund: 60, standard: 70, sell: 80, end: 100, pass: 110,
};

export function orderedChoices(prompt: Prompt, color: string) {
  return (prompt.options ?? []).flatMap((option, index) => {
    if (!option) return [];
    const action: TurnAction | undefined = turnAction(prompt, option);
    const ownLoss = option.loss?.target === color;
    const finish = action === 'end' || action === 'pass';
    return [{option, index, action, ownLoss, finish, priority: action ? actionPriority[action] : ownLoss ? 95 : 90}];
  }).sort((a, b) => a.priority - b.priority);
}
