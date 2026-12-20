import type {PlayerView} from './game.ts';

// The engine generates fresh request IDs when restoring a game. Retain an
// unsubmitted opening draft only when every option and price is identical.
export function turnKey(v: PlayerView): string {
  if (v.waitingFor?.type === 'initialCards') {
    return JSON.stringify([v.color, v.thisPlayer.cardCost, v.waitingFor]);
  }
  return v.requestId ?? 'waiting';
}
