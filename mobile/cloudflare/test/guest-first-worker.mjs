// Pick index zero in each Fisher-Yates draw so the first guest starts and
// the host sits last. Use the same interrupted initialization and deal.
import {seatOrder} from '../../server/turns.mjs';
import {Table as Match} from './qa-recovery-worker.mjs';
export {default, Directory} from './qa-recovery-worker.mjs';

export class Table extends Match {
  static seatOrder = players => seatOrder(players, {nextInt: () => 0});
}
