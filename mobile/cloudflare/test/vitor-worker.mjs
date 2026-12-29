import {Table as Game} from '../worker.mjs';
import {deal} from '../../tests/native/projects.mjs';
export {default, Directory} from '../worker.mjs';

export class Table extends Game {
  static seatOrder = players => players;

  async persist(table, state, actor, proof) {
    if (state?.revision === 0) {
      deal(state.saved, 'Corporation', [['Vitor'], ['Helion']]);
      deal(state.saved, 'Prelude', [['Donation', 'Supply Drop'], ['Business Empire', 'Power Generation']]);
    }
    if (state?.revision === 6) {
      // Recreate the pilot's saved first action with no award slots left.
      state.saved.fundedAwards = state.saved.awards.slice(0, 3).map(name => ({name, playerId: state.saved.players[1].id}));
      state.requestIds[0] = 'old-turn';
      table.generation = state.saved.generation = state.resume.generation = 2;
    }
    // The new deal is not the one that was proved.
    return super.persist(table, state, actor, state?.revision === 0 ? undefined : proof);
  }
}
