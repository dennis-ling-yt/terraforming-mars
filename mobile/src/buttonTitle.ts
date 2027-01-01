import {child, decide, isDirectorOffer, pairedAmount, playerTargets, resourceChoice, selectedProject, type Draft} from './decisions.ts';
import {directorPreview} from './director.ts';
import {cardName, messageText, playerLabel, type PlayerView, type Prompt, type Units} from './game.ts';
import {generic, promptLabel, promptTitle} from './promptWords.ts';
import {turnAction} from './turnGuide.ts';

/**
 * Names a prompt's answer on its button, with the amounts and names the player chose.
 *
 * Stands apart from `decisions.ts`, which the game service loads for its computer players without any wording.
 */
export function buttonTitle(prompt: Prompt, draft: Draft, view?: PlayerView): string {
  if (prompt.type === 'or' && draft.index !== undefined && prompt.options?.[draft.index]) {
    const choice = prompt.options[draft.index];
    const action = turnAction(prompt, choice);
    if (action === 'pass') return 'Pass for this generation';
    if (action === 'end') return 'End this turn';
    if (action === 'heat') return messageText(choice.title);
    if (choice.type === 'option' && !choice.goal) {
      const targeted = typeof choice.title !== 'string' && choice.title.data.some((d) => d.type === 2);
      if (prompt.sourceCard || choice.loss || (view && targeted)) {
        return promptTitle(choice, view) || promptLabel(choice, view);
      }
    }
    return buttonTitle(choice, child(draft, draft.index), view);
  }
  if (prompt.type === 'projectCard' && view && draft.cards?.length) {
    const chosen = selectedProject(prompt, draft);
    if (chosen) return (chosen.name.endsWith(':SP') ? 'Build ' : 'Play ') + cardName(chosen.name);
  }
  if (prompt.type === 'resource' && draft.value && prompt.include?.some(item => item === draft.value))
    return resourceChoice(prompt, draft.value as keyof Units);
  if (prompt.type === 'and' && prompt.options?.every((part, i) =>
    view && decide(view, part, child(draft, i)).response)) {
    const quantity = pairedAmount(prompt, draft);
    if (quantity !== undefined && prompt.options[1]?.type === 'resource') {
      return 'Spend ' + quantity + (quantity === 1 ? ' floater' : ' floaters') + ' · ' +
        resourceChoice(prompt.options[1], child(draft, 1).value as keyof Units, quantity);
    }
    const [first, second] = prompt.options;
    if (prompt.options.length === 2 && first.type === 'resource' && first.title === 'Select resource to discard' &&
        second.type === 'card' && second.title === 'Select card to discard' && child(draft, 1).cards?.length) {
      return buttonTitle(first, child(draft, 0), view) + ' and ' + child(draft, 1).cards?.join(', ');
    }
    return prompt.options.map((part, i) => part.type === 'card' && part.title === 'Select card to discard'
      ? 'Discard ' + child(draft, i).cards?.join(', ') : buttonTitle(part, child(draft, i), view)).join(' · ');
  }
  if (prompt.type === 'player' && view && !draft.value) return 'Choose player';
  if (prompt.type === 'player' && view && draft.value && (!prompt.players || playerTargets(prompt).includes(draft.value))) {
    return `${promptLabel(prompt, view)} · ${playerLabel(view, draft.value)}`;
  }
  if (prompt.goal && typeof prompt.title === 'string') {
    return `${prompt.goal.action} ${prompt.title} · ${prompt.goal.cost} M€`;
  }
  if (prompt.type === 'card') {
    const n = draft.cards?.length ?? 0;
    if (prompt.purchaseCost !== undefined) {
      if (!n) return 'Buy no cards';
      return `Buy ${n} ${n === 1 ? 'card' : 'cards'} for ${n * prompt.purchaseCost} M€`;
    }
    if (prompt.buttonLabel === 'Sell' && prompt.title === 'Sell patents' && n) {
      return `Sell ${n} ${n === 1 ? 'patent' : 'patents'} for ${n} M€`;
    }
    // Board of Directors offers a single optional Prelude. An empty answer discards it.
    if (isDirectorOffer(prompt)) {
      if (view && draft.cards === undefined) return 'Choose an outcome';
      if (!n) return 'Discard Prelude';
      return view ? directorPreview(prompt, view).paidLabel : 'Play for 12 M€ + 1 Director';
    }
    if (n === 1 && prompt.selectBlueCardAction) return 'Use ' + draft.cards![0];
    if (n && generic.has(prompt.buttonLabel?.trim().toLowerCase() ?? '')) return 'Select';
  }
  return promptLabel(prompt, view);
}
