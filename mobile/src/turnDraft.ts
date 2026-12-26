import type {Plan} from './moveFlow.ts';
import {isProjectPicker, turnOptions, type CardSection} from './cardGuide.ts';
import type {Draft} from './decisions.ts';
import type {PlayerView, Prompt} from './game.ts';
import {turnKey} from './turnKey.ts';

export type TurnDraft = {step: number; draft: Draft; visited?: number[]; from?: CardSection; plan?: Plan};

// Projected effects can refresh without changing the offer.
function cardTerms(prompt: Prompt) {
  return {...prompt, cards: prompt.cards?.map(({facts, increases, ...terms}) => terms)};
}

// A server can update legal choices in the same request. Opening prompts
// already include every option and price in turnKey and may rotate IDs.
export function decisionKey(view: PlayerView) {
  const {requestId, color, thisPlayer, game, waitingFor} = view;
  if (waitingFor?.type === 'initialCards') return turnKey(view);

  if (game?.phase === 'drafting' && waitingFor?.type === 'card') {
    const picks = view.draftedCards?.map(card => card.name);
    const decision = [requestId, color, thisPlayer.name, game.phase, game.generation, picks, cardTerms(waitingFor)];

    // A rebuilt prompt can reorder fields. The order of the pack and picks identifies the round.
    return JSON.stringify(decision, (_, value) => {
      if (!value || typeof value !== 'object' || Array.isArray(value)) return value;
      return Object.fromEntries(Object.keys(value).sort().map(key => [key, value[key]]));
    });
  }

  const options = turnOptions(view)?.map(option => isProjectPicker(option) ? cardTerms(option) : option);
  const prompt = options ? {...waitingFor, options} : waitingFor;
  return JSON.stringify([requestId, color, thisPlayer.name, prompt]);
}

// Rejects the second press of a double tap. A touch carries its own time, so a busy app
// cannot stretch or shrink the gap. Presses without a touch use the same clock.
export class PressGuard {
  private last = -Infinity;

  accept(touch?: number) {
    const now = touch ?? performance.now();
    if (now - this.last < 350) return false;
    this.last = now;
    return true;
  }

  // Counts a press that needs no answer, so the next one can still be its second tap.
  record(touch?: number) {
    this.last = touch ?? performance.now();
  }
}

// Browsers spell the time of a press differently.
export function pressTime({nativeEvent}: {nativeEvent: {timestamp?: number; timeStamp?: number}}) {
  return nativeEvent.timestamp ?? nativeEvent.timeStamp;
}

// Shared by the submit button and the card details, whose buttons sit over it. Kept across
// decisions: an accepted move can show the next one under the same tap.
export const pressGuard = new PressGuard();

// Private selections live only in this signed-in app session. Reopening a table
// must load a fresh server view before it can match a saved selection.
export class SessionDrafts {
  private entries = new Map<string, {key: string; value: TurnDraft}>();

  private key(view: PlayerView) {
    return JSON.stringify([view.thisPlayer.name, decisionKey(view)]);
  }

  save(table: string, view: PlayerView, value: TurnDraft) {
    if (view.waitingFor && view.requestId) {
      this.entries.set(table, {key: this.key(view), value});
    }
  }

  restore(table: string, view: PlayerView) {
    const entry = this.entries.get(table);
    if (entry && view.waitingFor && view.requestId && entry.key === this.key(view)) return entry.value;
    this.entries.delete(table);
    return undefined;
  }

  clear() {
    this.entries.clear();
  }
}
