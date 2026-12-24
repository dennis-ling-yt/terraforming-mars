import {Table as Game} from '../worker.mjs';
import {deal} from '../../tests/native/projects.mjs';
export {default, Directory} from '../worker.mjs';

export class Table extends Game {
  static seatOrder = players => players;

  async initialize(...args) {
    const result = await super.initialize(...args);
    if (result.status !== 200) return result;
    const state = JSON.parse(this.sql.exec('SELECT state FROM game WHERE id=1').one().state);
    deal(state.saved, 'Corporation', [['Teractor'], ['CrediCor']]);
    deal(state.saved, 'Prelude', [['Donation', 'Power Generation'], ['Supply Drop', 'Biofuels']]);
    deal(state.saved, 'Project', [
      ['Media Archives', 'Mineral Deposit', 'Mine', 'Ice Asteroid'],
      ['Release of Inert Gases', 'Import of Advanced GHG', 'Giant Ice Asteroid'],
    ]);
    this.sql.exec('UPDATE game SET state=? WHERE id=1', JSON.stringify(state));
    return result;
  }
}
