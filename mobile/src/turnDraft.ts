import type {GestureResponderEvent} from 'react-native';
import {needsPreview, type Plan} from './moveFlow.ts';
import {layout} from './design.ts';
import {isProjectPicker, turnOptions, type CardSection} from './cardGuide.ts';
import type {Draft} from './decisions.ts';
import {availablePick, draftPrompt} from './turnGuide.ts';
import {hasRequest, viewerSeat, type PlayerView, type Prompt} from './game.ts';
import {turnKey} from './turnKey.ts';

export type TurnDraft = {step: number; draft: Draft; visited?: number[]; from?: CardSection; fromMars?: boolean; plan?: Plan};

export function tableKey(service: string, account: string, table: string) {
  return JSON.stringify([service, account, table]);
}

export function hasActiveTurn(view: PlayerView) {
  return hasRequest(view) && view.game.phase === 'action' && view.thisPlayer.isActive === true && viewerSeat(view);
}

/** Whether a prompt from the server is a complete pack that can be ranked. */
export function validPack({type, index = -1, total = 0, generation, cards}: Prompt) {
  return type === 'rankPack' && Number.isSafeInteger(generation) && Number.isSafeInteger(index) && Number.isSafeInteger(total) &&
    index >= 0 && index < total && Array.isArray(cards) && cards.length >= 1 && cards.length <= 4 &&
    cards.every(card => typeof card?.name === 'string' && !!card.name.trim() && !card.isDisabled) && new Set(cards.map(card => card.name)).size === cards.length;
}

// The seat, generation and pack position must still describe the same active decision.
export function currentRankPack(view: PlayerView) {
  const {waitingFor: prompt, game, thisPlayer} = view;
  return !!prompt && validPack(prompt) && hasRequest(view) && viewerSeat(view) && thisPlayer.needsToDraft !== false &&
    game.phase === 'drafting' && prompt.generation === game.generation && game.generation >= 2;
}

export function validRanking(prompt: Prompt, order: string[]) {
  return new Set(order).size === order.length && order.every(name => availablePick(prompt, name));
}

// Projected effects can refresh without changing the offer.
function cardTerms(prompt: Prompt) {
  if (!Array.isArray(prompt.cards)) return prompt;
  return {...prompt, cards: prompt.cards.map(card => {
    if (!card) return card;
    const {facts, increases, ...terms} = card;
    return terms;
  })};
}

// A server can update legal choices in the same request. Opening prompts
// already include every option and price in turnKey and may rotate IDs.
export function decisionKey(view: PlayerView) {
  const {requestId, color, thisPlayer, game, waitingFor} = view;
  if (waitingFor?.type === 'initialCards') return turnKey(view);

  const draft = waitingFor?.type === 'rankPack' ? waitingFor : draftPrompt(view);
  if (draft) {
    const picks = view.draftedCards?.map(card => card.name);
    const decision = [requestId, color, thisPlayer.name, game.phase, game.generation, picks, cardTerms(draft)];
    if (draft.type === 'rankPack') decision.push(currentRankPack(view) ? 'active' : 'inactive');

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

type Point = {pageX: number; pageY: number};

// Rejects the second press of a double tap. A touch carries its own time, so a busy app
// cannot stretch or shrink the gap. Presses without a touch use the same clock.
export class PressGuard {
  private last = -Infinity;
  private offset = 0;
  private switchOffset = 0;
  private switched = -Infinity;
  private point?: Point;
  private scope: 'action' | 'target' = 'target';

  accept(touch?: number, point?: Point, start = touch) {
    if ((start ?? performance.now() + this.switchOffset) - this.switched < 350) return false;
    const differentTarget = this.scope === 'target' && point && this.distance(point) > layout.tap / 2;
    if (this.recent(start) && !differentTarget) return false;
    this.record(touch, point, 'action');
    return true;
  }

  // Keep the tap's clock and coordinates until the new table replaces the current one.
  acceptSwitch(touch = performance.now() + this.offset, point?: Point, start = touch) {
    if (!this.accept(touch, point, start)) return;
    const {offset, point: tap} = this;
    this.switchOffset = offset;
    return () => this.protectDecision(offset, tap);
  }

  // A watch can put Submit under a finger already reaching for Next game.
  protectDecision(offset = this.offset, point = this.point) {
    this.record(performance.now() + offset, point, 'action');
    this.switched = this.last;
    this.switchOffset = offset;
  }

  // Counts a press that needs no answer, so the next one can still be its second tap.
  record(touch?: number, point?: Point, scope: 'action' | 'target' = 'target') {
    const now = performance.now();
    this.scope = scope;
    this.last = touch ?? now + this.switchOffset;
    this.offset = Number.isFinite(this.last) ? this.last - now : 0;
    this.point = point && {pageX: point.pageX, pageY: point.pageY};
  }

  // Catch a second tap on the newly exposed surface without blocking a different target.
  captureRepeat = (event: GestureResponderEvent) => {
    return !!this.point && this.recent(pressTime(event)) && this.distance(event.nativeEvent) <= layout.tap / 2;
  };

  recent(touch = performance.now() + this.switchOffset) {
    return touch - this.last < 350;
  }

  private distance({pageX, pageY}: Point) {
    return this.point ? Math.hypot(pageX - this.point.pageX, pageY - this.point.pageY) : 0;
  }
}

// Web radios and tabs can send the document keyup directly.
export function pressTime({nativeEvent, timeStamp}: {nativeEvent: {timestamp?: number; timeStamp?: number}; timeStamp?: number}) {
  return nativeEvent?.timestamp ?? nativeEvent?.timeStamp ?? timeStamp;
}

// Pressability fires press-in again when the finger returns to the button.
export function pressContact(event: GestureResponderEvent) {
  const key = 'key' in event.nativeEvent ? event.nativeEvent.key : undefined;
  return {time: pressTime(event), keyboard: key !== undefined, enter: key === 'Enter'};
}

// Web clicks lack touch history. An accessibility click can follow a cancelled press.
export function pointerPress({nativeEvent: touch, touchHistory}: GestureResponderEvent) {
  return !!touchHistory?.touchBank[touch.identifier] || (touch.pageX !== undefined && !('detail' in touch && touch.detail === 0));
}

export function pressStart(event: GestureResponderEvent, start?: ReturnType<typeof pressContact>) {
  const touch = event.nativeEvent;
  const began = pointerPress(event) || start?.keyboard ? start?.time : undefined;
  return event.touchHistory?.touchBank[touch.identifier]?.startTimeStamp ?? began ?? pressTime(event);
}

// Shared by the submit button and the card details, whose buttons sit over it. Kept across
// decisions: an accepted move can show the next one under the same tap.
export const pressGuard = new PressGuard();

// Opening a game or choosing an action can put a confirmation under the same finger.
export function guardNextPress(choose: () => void, visit?: {live: boolean}) {
  return (event: GestureResponderEvent) => {
    if (visit && !visit.live) return;
    pressGuard.record(pressTime(event), event.nativeEvent);
    choose();
  };
}

// The last view of recently opened games, held in memory only. A view is replaced whole or removed, never changed.
// Nothing may be sent from one before the service has confirmed it.
export class KeptGames {
  private readonly views = new Map<string, PlayerView>();

  // `table` is from `tableKey`. A view without a seat removes the one from before.
  keep(table: string, view: PlayerView) {
    this.views.delete(table);
    if (!viewerSeat(view)) return;
    this.views.set(table, view);
    const [oldest] = this.views.keys();
    if (this.views.size > 5) this.views.delete(oldest);
  }

  read(table: string) {
    return this.views.get(table);
  }

  drop(table: string) {
    this.views.delete(table);
  }

  retain(tables: ReadonlyArray<string>) {
    for (const table of this.views.keys()) if (!tables.includes(table)) this.views.delete(table);
  }

  clear() {
    this.views.clear();
  }
}

// Private selections live only in this signed-in app session. Reopening a table
// must load a fresh server view before it can match a saved selection.
export class SessionDrafts {
  private entries = new Map<string, {key: string; value: TurnDraft}>();

  save(table: string, view: PlayerView, value: TurnDraft) {
    const key = this.key(view, value);
    if (key) this.entries.set(table, {key, value});
    else this.entries.delete(table);
  }

  // A pending plan would start a preview as soon as StagedMove mounts.
  canSwitch(table: string, view?: PlayerView) {
    const entry = this.entries.get(table);
    if (!entry) return true;
    const {plan} = entry.value;
    if (plan && needsPreview(plan)) return false;
    return !view || entry.key === this.key(view, entry.value);
  }

  restore(table: string, view: PlayerView) {
    const entry = this.entries.get(table);
    if (entry && entry.key === this.key(view, entry.value)) return entry.value;
    this.entries.delete(table);
    return undefined;
  }

  clear() {
    this.entries.clear();
  }

  private key(view: PlayerView, value: TurnDraft) {
    if (!view.waitingFor || !hasRequest(view) || !viewerSeat(view)) return;
    if (view.waitingFor.type === 'rankPack') {
      const names = value.draft.cards;
      if (!currentRankPack(view) || !names?.length || !validRanking(view.waitingFor, names)) return;
    }
    const prompt = draftPrompt(view);
    if (prompt) {
      if (!Number.isSafeInteger(view.game.generation) || !view.draftedCards?.every(card => card.name)) return;
      const {min = 1, max = 1} = prompt;
      if (!Number.isSafeInteger(min) || !Number.isSafeInteger(max) || min < 0 || min > max) return;
      const names = value.draft.cards;

      // A partial pair can be resumed before it meets the submission minimum.
      if (!names?.length || names.length > max || new Set(names).size !== names.length) return;
      if (!names.every(name => availablePick(prompt, name))) return;
    }
    return JSON.stringify([view.thisPlayer.name, decisionKey(view)]);
  }
}
