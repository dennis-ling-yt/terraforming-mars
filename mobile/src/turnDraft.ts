import type {GestureResponderEvent} from 'react-native';
import type {Plan} from './moveFlow.ts';
import {layout} from './design.ts';
import {isProjectPicker, turnOptions, type CardSection} from './cardGuide.ts';
import type {Draft} from './decisions.ts';
import type {PlayerView, Prompt} from './game.ts';
import {turnKey} from './turnKey.ts';

export type TurnDraft = {step: number; draft: Draft; visited?: number[]; from?: CardSection; fromMars?: boolean; plan?: Plan};

export function tableKey(service: string, account: string, table: string) {
  return JSON.stringify([service, account, table]);
}

export function hasSeat({players, color, thisPlayer}: PlayerView) {
  return thisPlayer.color === color && players?.some(player => player.color === color && player.name === thisPlayer.name);
}

export function draftPrompt({game, waitingFor}: PlayerView) {
  return game?.phase === 'drafting' && waitingFor?.type === 'card' ? waitingFor : undefined;
}

// A ranked pack is a permutation of a private offer, unlike a single regular draft pick.
// Seat, generation and pack position must still describe the same active decision.
export function currentRankPack(view: PlayerView) {
  const prompt = view.waitingFor;
  if (prompt?.type !== 'rankPack' || !view.requestId || !hasSeat(view) || view.thisPlayer.needsToDraft === false ||
    view.game.phase !== 'drafting' || prompt.generation !== view.game.generation ||
    !Number.isSafeInteger(prompt.generation) || (prompt.generation ?? 0) < 2) return false;
  const {index = -1, total = 0, cards = []} = prompt;
  return Number.isSafeInteger(index) && Number.isSafeInteger(total) && index >= 0 && index < total &&
    cards.length >= 1 && cards.length <= 4 && cards.every(card => !!card.name && !card.isDisabled) &&
    new Set(cards.map(card => card.name)).size === cards.length;
}

export function validRanking(prompt: Prompt, order: string[]) {
  return new Set(order).size === order.length &&
    order.every(name => prompt.cards?.some(card => card.name === name && !card.isDisabled));
}

// Projected effects can refresh without changing the offer.
function cardTerms(prompt: Prompt) {
  return {...prompt, cards: prompt.cards?.map(({facts, increases, ...terms}) => terms)};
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
  private point?: Point;
  private scope: 'action' | 'target' = 'target';

  accept(touch = performance.now(), point?: Point) {
    const differentTarget = this.scope === 'target' && point && this.distance(point) > layout.tap / 2;
    if (this.recent(touch) && !differentTarget) return false;
    this.record(touch, point, 'action');
    return true;
  }

  // Counts a press that needs no answer, so the next one can still be its second tap.
  record(touch = performance.now(), point?: Point, scope: 'action' | 'target' = 'target') {
    this.scope = scope;
    this.last = touch;
    this.point = point && {pageX: point.pageX, pageY: point.pageY};
  }

  // Catch a second tap on the newly exposed surface without blocking a different target.
  captureRepeat = (event: GestureResponderEvent) => {
    return !!this.point && this.recent(pressTime(event)) && this.distance(event.nativeEvent) <= layout.tap / 2;
  };

  private distance({pageX, pageY}: Point) {
    return this.point ? Math.hypot(pageX - this.point.pageX, pageY - this.point.pageY) : 0;
  }

  private recent(touch = performance.now()) {
    return touch - this.last < 350;
  }
}

// Browsers spell the time of a press differently.
export function pressTime({nativeEvent}: {nativeEvent: {timestamp?: number; timeStamp?: number}}) {
  return nativeEvent.timestamp ?? nativeEvent.timeStamp;
}

// Shared by the submit button and the card details, whose buttons sit over it. Kept across
// decisions: an accepted move can show the next one under the same tap.
export const pressGuard = new PressGuard();

// Opening a game or choosing an action can put a confirmation under the same finger.
export function guardNextPress(choose: () => void) {
  return (event: GestureResponderEvent) => {
    pressGuard.record(pressTime(event), event.nativeEvent);
    choose();
  };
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
    if (!view.waitingFor || !view.requestId) return;
    if (view.waitingFor.type === 'rankPack') {
      const names = value.draft.cards;
      if (!currentRankPack(view) || !names?.length || !validRanking(view.waitingFor, names)) return;
    }
    const prompt = draftPrompt(view);
    if (prompt) {
      if (!hasSeat(view) || !Number.isSafeInteger(view.game.generation) || !view.draftedCards?.every(card => card.name)) return;
      const {min = 1, max = 1} = prompt;
      if (!Number.isSafeInteger(min) || !Number.isSafeInteger(max) || min < 0 || min > max) return;
      const names = value.draft.cards;

      // A partial pair can be resumed before it meets the submission minimum.
      if (!names?.length || names.length > max || new Set(names).size !== names.length) return;
      for (const name of names) {
        const offers = prompt.cards?.filter(card => card.name === name);
        if (offers?.length !== 1 || offers[0].isDisabled) return;
      }
    }
    return JSON.stringify([view.thisPlayer.name, decisionKey(view)]);
  }
}
