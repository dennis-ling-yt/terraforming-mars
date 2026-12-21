import type {PlayerView, Prompt} from './game.ts';

function placements(prompt: Prompt): string[][] {
  if (prompt.type === 'space') return [prompt.spaces ?? []];
  return prompt.options?.flatMap(placements) ?? [];
}

// The engine generates fresh request IDs when restoring a game. Retain an
// unsubmitted opening draft only when every option and price is identical.
export function turnKey(v: PlayerView): string {
  if (v.waitingFor?.type === 'initialCards') {
    return JSON.stringify([v.color, v.thisPlayer.cardCost, v.waitingFor]);
  }
  // Rebuild both the mounted form and its saved draft if legal spaces change
  // on refresh, even when the service reuses the request ID.
  const spaces = v.waitingFor && placements(v.waitingFor);
  if (spaces?.length) return JSON.stringify([v.requestId, spaces]);
  return v.requestId ?? 'waiting';
}
