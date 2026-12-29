import {computerViews, play} from './engine.mjs';
import {needsAction} from '../server/turns.mjs';
import {choices} from './computer.mjs';

// Never reuse a game mutated by a rejection. The next choice is then resolved
// from the last accepted envelope, exactly like a human submission.
function answer(state, index, view, seat, careful) {
  // A saved table keeps its original policy through upgrades and restarts.
  if (seat.strategyVersion !== 1 && !(seat.computer === 'hard' && [2, 3].includes(seat.strategyVersion))) return;
  for (const cmd of choices(view, seat.computer, seat.strategyVersion).slice(0, 32)) {
    try {
      return play(state, index, cmd, undefined, careful);
    } catch (error) {
      if (error.status !== 400) throw error;
    }
  }
}

// Synchronous batches share the table's atomic commit. Capture simultaneous
// private views together so a later pick cannot react to an earlier one.
// Nearly every pass settles within 60 choices, at a fraction of the CPU limit. A careful batch
// is small and restores the game before every choice, for a table whose last batch was lost.
export function advance(state, players, limit = 60, careful = false) {
  let remaining = careful ? Math.min(limit, 12) : limit;
  for (;;) {
    const ids = state.requestIds;
    const indices = players.flatMap((p, i) => p.computer && ids[i] ? [i] : []);
    if (!indices.length) return {state};
    let category = 'projection';
    let version;
    try {
      const views = computerViews(state, indices, careful);
      const pending = indices.flatMap((index, i) => needsAction(views[i]) ? [{index, view: views[i]}] : []);
      if (!pending.length) return {state};
      if (remaining < pending.length) return {state, status: 'playing'};
      for (const {index, view} of pending) {
        if (state.requestIds[index] !== ids[index]) continue;
        category = view.waitingFor.type;
        version = players[index].strategyVersion;
        const next = answer(state, index, view, players[index], careful);
        if (!next) return {state, status: 'paused', category, version};
        state = next;
        remaining--;
      }
    } catch {
      // Keep the last accepted move. Never log private cards or error text.
      return {state, status: 'paused', category, version};
    }
  }
}
