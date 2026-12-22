import type {Draft} from './decisions.ts';
import type {PlayerView} from './game.ts';
import {turnKey} from './turnKey.ts';

export type TurnDraft = {step: number; draft: Draft; visited?: number[]};

// A server can update legal choices in the same request. Opening prompts
// already include every option and price in turnKey and may rotate IDs.
export function decisionKey(view: PlayerView) {
  if (view.waitingFor?.type === 'initialCards') return turnKey(view);
  return JSON.stringify([view.requestId, view.color, view.thisPlayer.name, view.waitingFor]);
}

// Private selections live only in this signed-in app session. Reopening a table
// must load a fresh server view before it can match a saved selection.
export class SessionDrafts {
  private entries = new Map<string, {key: string; value: TurnDraft}>();

  private key(view: PlayerView) {
    return JSON.stringify([view.thisPlayer.name, view.color, view.requestId, decisionKey(view)]);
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
