// Only bundled by local recovery and multiplayer tests. Arrange known choices in an otherwise
// normal new table. Swap cards with their original owners to conserve the deck.
import gateway, {Table as Game} from '../worker.mjs';
import {deal, dealProjects, projectTable} from '../../tests/native/projects.mjs';
export {Directory} from '../worker.mjs';

export class Table extends Game {
  // The scripted deal and moves refer to specific accounts by seat.
  static seatOrder = players => players;

  async initialize(...args) {
    const result = await super.initialize(...args);
    if (result.status !== 200) return result;
    const state = JSON.parse(this.sql.exec('SELECT state FROM game WHERE id=1').one().state);
    if (args[1] === projectTable) {
      dealProjects(state.saved);
      this.sql.exec('UPDATE game SET state=? WHERE id=1', JSON.stringify(state));
    } else if (args[1] === 'Multiplayer') {
      const n = state.saved.players.length;
      const corporations = ['CrediCor', 'Helion', 'Interplanetary Cinematics', 'Teractor', 'Saturn Systems'];
      const preludes = [
        ['Great Aquifer', 'Donation'], ['Mining Operations', 'Supply Drop'], ['Biofuels', 'Power Generation'],
        ['Allied Bank', 'Metals Company'], ['Mohole', 'Orbital Construction Yard'],
      ];
      deal(state.saved, 'Corporation', corporations.slice(0, n).map(name => [name]));
      deal(state.saved, 'Prelude', preludes.slice(0, n));
      deal(state.saved, 'Project', [['Asteroid', 'Hired Raiders']]);
      this.sql.exec('UPDATE game SET state=? WHERE id=1', JSON.stringify(state));
    } else if (state.saved.players.length === 3) {
      deal(state.saved, 'Corporation',
        [['CrediCor'], ['Helion'], ['Interplanetary Cinematics']]);
      deal(state.saved, 'Prelude', [
        ['Great Aquifer', 'Donation'], ['Mining Operations', 'Power Generation'],
        ['Allied Bank', 'Metals Company'],
      ]);
      this.sql.exec('UPDATE game SET state=? WHERE id=1', JSON.stringify(state));
    }
    // Simulate an interrupted RPC after the table exists but before the
    // directory can publish its seats. A second initialize will return 409.
    if (args[1] === 'Interrupted setup') return {status: 500, data: {message: 'Test interruption'}};
    return result;
  }
}

export default {
  async fetch(request, env) {
    const response = await gateway.fetch(request, env);
    // The commit has finished, but the client never gets its response body.
    if (request.headers.has('x-qa-lost-reply') && response.ok) return new Response(null, {status: 504});
    return response;
  },
};
