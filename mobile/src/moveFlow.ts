import {cardShortcut, type CardSection} from './cardGuide.ts';
import {fundingTitle} from './goalRules.ts';
import type {Draft} from './decisions.ts';
import type {Action, PlayerView, Prompt, PublicPlayer, Space} from './game.ts';
import {cardName} from './game.ts';
import {promptTitle} from './promptWords.ts';

export type Preview = {
  spaces?: Space[];
  prompt?: Prompt;
  placements?: PlayerView['placements'];
  player?: Partial<PublicPlayer>;
  boundary?: 'draw' | 'handoff';
};
// A preview cannot commit anything. Only a transient failure warrants
// replaying the exact same choices against the same turn.
export function previewRecovery(status?: number) {
  if (status === 401) return 'signin';

  // Reading the game again finds out whether the service still shows it, and closes it if not.
  if (status === 403 || status === 404 || status === 409) return 'refresh';
  if (status && status >= 400 && status < 500 && status !== 408 && status !== 429) return 'revise';
  return 'retry';
}

export type PreviewRecovery = ReturnType<typeof previewRecovery>;
export type Plan = {
  name: string;
  actions: Action[];
  // Each read-only reply and its draft belong to exactly one prefix of actions.
  steps: (Preview & {draft: Draft; summary?: string})[];
};
export type Route = {from: CardSection; name: string; draft: Draft; conflict?: string; resume: boolean};

export function needsPreview(plan: Plan) {
  return plan.steps.length < plan.actions.length;
}

export function selectedAction(prompt: Prompt, draft: Draft, view: PlayerView) {
  if (prompt.type === 'or' && draft.index !== undefined && prompt.options?.[draft.index]) {
    const option = prompt.options[draft.index];
    return cardName(draft.children?.[draft.index]?.cards?.[0] ?? '') || fundingTitle(prompt.options, option, promptTitle(option, view));
  }
  return draft.cards?.[0] || promptTitle(prompt, view);
}

export function cardRoute(view: PlayerView, from: CardSection, name: string, current: Draft) {
  // Build a fresh selection from the current legal menu. An active move needs
  // a specific resume/replace decision, never an implicit transfer of costs.
  const fresh = cardShortcut(view, from, name, {});
  if (!fresh || !view.waitingFor) return;
  const sameMenu = current.index !== undefined && current.index === fresh.draft.index;
  const selected = current.index === undefined ? undefined : current.children?.[current.index]?.cards?.[0];
  const resume = sameMenu && selected === name;
  const occupied = current.index !== undefined && (!sameMenu || !!selected);
  const route: Route = {
    name, from, resume, draft: resume ? current : fresh.draft,
    conflict: !resume && occupied ? selectedAction(view.waitingFor, current, view) || 'current move' : undefined,
  };
  return {label: resume ? 'Resume ' + name : fresh.label, route};
}

export function revisePlan(plan: Plan, draft: Draft): Plan {
  const last = plan.steps[plan.steps.length - 1];
  return {...plan, steps: [...plan.steps.slice(0, -1), {...last, draft}]};
}

export function previousStep(plan: Plan): Plan | undefined {
  if (plan.steps.length < 2) return;
  return {...plan, actions: plan.actions.slice(0, -1), steps: plan.steps.slice(0, -1)};
}

export function queueStep(plan: Plan, response: Action, summary?: string): Plan {
  const last = plan.steps[plan.steps.length - 1];
  return {...plan, actions: [...plan.actions, response], steps: [...plan.steps.slice(0, -1), {...last, summary}]};
}

export function projectedView(view: PlayerView, plan: Plan) {
  const {prompt, player, spaces, placements, boundary} = plan.steps[plan.steps.length - 1];
  const thisPlayer = {...view.thisPlayer, ...player};

  // An old step cannot restore spaces removed by a newer table view.
  const live = spaces && prompt && new Set(view.game.spaces.map(space => space.id));
  const game = spaces ? {...view.game, spaces: live && spaces.some(s => !live.has(s.id))
    ? spaces.filter(s => live.has(s.id)) : spaces} : view.game;
  return {...view, thisPlayer, waitingFor: prompt, game,
    placements: prompt && !boundary && plan.steps.length === plan.actions.length ? placements : undefined,
    players: view.players.map(p => p.color === view.color ? {...p, ...player} : p)};
}
