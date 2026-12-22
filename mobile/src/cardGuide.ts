import type {Card, PlayCheck, PlayerView, Prompt} from './game.ts';
import type {Draft} from './decisions.ts';

function turnOptions(view: PlayerView) {
  const p = view.waitingFor;
  return p?.type === 'or' && (p.title === 'Take your first action' || p.title === 'Take your next action')
    ? p.options : undefined;
}

export function projectCheck(view: PlayerView, name: string): PlayCheck | undefined {
  const options = turnOptions(view);
  if (!options) return;
  const hand = view.cardsInHand.find(c => c.name === name);
  if (!hand) return;
  const picker = options.find(o => o.type === 'projectCard' && o.title === 'Play project card');
  if (!picker) return hand.playCheck?.playable === false ? hand.playCheck : undefined;
  const choice = picker.cards?.find(c => c.name === name);
  if (!choice) return;
  const playable = !choice.isDisabled;
  return hand.playCheck?.playable === playable ? hand.playCheck : {playable, requirements: []};
}

export function actionStatus(view: PlayerView, name: string) {
  const offered = turnOptions(view)?.some(o => o.selectBlueCardAction && o.cards?.some(c => c.name === name && !c.isDisabled));
  if (offered) return 'Action ready';
  if (view.thisPlayer.actionsThisGeneration?.includes(name)) return 'Used this generation';
  return undefined;
}

export type CardSection = 'hand' | 'played';
export type CardOrder = 'original' | 'ready' | 'cost' | 'name';

export function orderCards<T extends {card: Card; ready: boolean; cost?: number}>(items: T[], order: CardOrder) {
  if (order === 'original') return items;
  return [...items].sort((a, b) => {
    if (order === 'ready') return Number(b.ready) - Number(a.ready);
    if (order === 'cost') return (a.cost ?? Infinity) - (b.cost ?? Infinity);
    return a.card.name.localeCompare(b.card.name, 'en');
  });
}

// Use the original option index, regardless of the order displayed in either tab.
// A shortcut only prepares a draft. Turn retains payment and final confirmation.
export function cardShortcut(view: PlayerView, section: CardSection, name: string, draft: Draft) {
  const options = turnOptions(view);
  if (!options) return;
  const project = section === 'hand';
  if (!(project ? view.cardsInHand : view.thisPlayer.tableau).some(card => card.name === name)) return;
  const index = options.findIndex(option =>
    (project ? option.type === 'projectCard' && option.title === 'Play project card'
      : option.type === 'card' && option.selectBlueCardAction) &&
    (option.max ?? 1) === 1 && (option.min ?? 1) <= 1 &&
    option.cards?.some(card => card.name === name && !card.isDisabled));
  if (index < 0) return;
  if (draft.index !== undefined && (draft.index !== index || draft.children?.[index]?.cards?.length)) {
    return {label: 'Resume turn', draft};
  }
  // Change can leave a nested selection and payment saved behind the action menu.
  if (draft.children?.[index]?.cards?.length) return {label: 'Resume turn', draft: {...draft, index}};
  return {
    label: project ? 'Play card' : 'Use action',
    draft: {...draft, index, children: {...draft.children, [index]: {cards: [name]}}},
  };
}

export function storedAmount(count: number, resource?: string) {
  const unit = resource === 'Science' ? 'science resource' : resource === 'Director' ? 'Director'
    : resource?.toLowerCase() || 'resource';
  return count + ' ' + unit + (count === 1 ? '' : 's');
}

// Match only complete, unambiguous option titles from the supported deck.
// Generic add-resource choices and variable spends do not identify a source.
const spends = new Map<string, [string, string, number]>([
  ['Remove 2 microbes to raise temperature 1 step', ['GHG Producing Bacteria', 'Microbes', 2]],
  ['Remove 2 microbes to raise oxygen level 1 step', ['Regolith Eaters', 'Microbes', 2]],
  ['Remove 3 microbes to increase your terraform rating 1 step', ['Nitrite Reducing Bacteria', 'Microbes', 3]],
  ['Remove a science resource from this card to draw a card', ['Olympus Conference', 'Science', 1]],
  ['Spend 1 science resource here to gain 1 standard resource', ['Applied Science', 'Science', 1]],
  ['Spend 1 science resource here to gain 1 resource on ANY CARD WITH A RESOURCE.', ['Applied Science', 'Science', 1]],
]);

export function storedChange(prompt: Prompt, view: PlayerView) {
  if (prompt.type === 'option' && typeof prompt.title === 'string') {
    const spend = spends.get(prompt.title);
    if (!spend) return;
    const [name, unit, amount] = spend;
    const count = view.thisPlayer.tableau.find(c => c.name === name)?.resources;
    return count !== undefined && count >= amount ? unit + ' · ' + count + ' → ' + (count - amount) : undefined;
  }
  if (prompt.type !== 'card' || prompt.min !== 0 || prompt.max !== 1 || prompt.buttonLabel !== 'Buy' ||
      typeof prompt.title === 'string' || prompt.title.message !== 'Would you like pay 12 M€ and one Director to play ${0}') return;
  const count = view.thisPlayer.tableau.find(c => c.name === 'Board of Directors')?.resources;
  return count && count > 0 ? 'Directors · ' + count + ' → ' + (count - 1) : undefined;
}

function requirementLabel(req: PlayCheck['requirements'][number]) {
  const {kind, current, target, max} = req;
  const unit = kind === 'temperature' ? '°C' : kind === 'oxygen' ? '%' : '';
  const name = unit ? '' : ' ' + (target !== 1 && kind.endsWith(' tag') ? kind + 's' : kind);
  const delta = Math.abs(target - current) / (kind === 'temperature' ? 2 : 1);
  const short = (max ? 'Max ' : 'Needs ') + target + unit + name;
  const gap = unit || kind === 'oceans' ? delta + (delta === 1 ? ' step' : ' steps') + (max ? ' over' : ' short') : '';
  return {short, detail: [short, 'Now ' + current + unit, !req.satisfied && gap].filter(Boolean).join(' · ')};
}

export function playLabels(check?: PlayCheck) {
  if (!check) return;
  const blockers: string[] = [];
  const details: string[] = [];
  check.requirements.forEach(req => {
    const {short, detail} = requirementLabel(req);
    details.push(detail);
    if (!req.satisfied && !check.playable) blockers.push(short);
  });
  if (!check.playable) {
    const other = [
      check.shortfall && check.shortfall + ' M€ short',
      check.reserveMissing && 'Missing required resources',
      check.combinedTagsMissing && 'Needs all tags',
    ].filter((v): v is string => typeof v === 'string');
    blockers.push(...other);
    details.push(...other);
  }
  return {label: check.playable ? 'Playable' : blockers.join(' · ') || 'Cannot play now', details};
}

export function nextCards(selected: string[], card: Card, max: number): string[] {
  if (!max || card.isDisabled) return selected;
  if (selected.includes(card.name)) return selected.filter(name => name !== card.name);
  if (max === 1) return [card.name];
  return selected.length < max ? [...selected, card.name] : selected;
}
