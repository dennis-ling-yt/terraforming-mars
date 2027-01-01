import gateway, {Table as Game} from './qa-recovery-worker.mjs';
export {Directory} from './qa-recovery-worker.mjs';

// Keep platform alarms asleep while the test advances the table clock.
let now = Date.UTC(2099, 0, 1);
Date.now = () => now;

export class Table extends Game {
  initialize(id, title, players, ...args) {
    now = Date.UTC(2099, 0, 1);
    if (title === 'Paused') players[1].strategyVersion = 999;

    // The seats of this game stand in another order than its invitations.
    Table.seatOrder = title === 'Alike' ? seats => seats.toReversed() : seats => seats;
    return super.initialize(id, title, players, ...args);
  }

  rank() {
    this.ranks = (this.ranks ?? 0) + 1;
    return super.rank();
  }

  async fixture({at, meta, final, fire, forget, other, spoil, row, kept}) {
    if (at !== undefined) now = at;
    if (meta) this.sql.exec('UPDATE game SET meta=? WHERE id=1', JSON.stringify(meta));
    if (final) {
      // As in history-boundaries, resume at the last greenery with the same pending seat.
      const state = JSON.parse(this.sql.exec('SELECT state FROM game WHERE id=1').one().state);
      const {saved} = state;
      Object.assign(saved, {phase: 'production', oxygenLevel: 14, temperature: 8, first: saved.players[1].id});
      saved.players[0].plants = 8;
      for (const space of saved.board.spaces.filter(s => s.spaceType === 'ocean').slice(0, 9)) {
        space.tile = {tileType: 1};
      }
      state.version = 1;
      delete state.rules;
      delete state.resume;
      this.sql.exec('UPDATE game SET state=? WHERE id=1', JSON.stringify(state));
    }
    // As if the game ended before the service kept results.
    if (forget) this.sql.exec('DELETE FROM views WHERE id=2');
    // Another save of the same game, as after an ending that was played again.
    if (other) this.sql.exec("UPDATE game SET state = state || ' ' WHERE id=1");
    if (spoil) {
      this.sql.exec('UPDATE game SET state=? WHERE id=1', '{}');
      this.kept = undefined;
    }
    if (kept) return {ranks: this.ranks, kept: this.sql.exec('SELECT row FROM views WHERE id=2').toArray()[0]?.row};
    if (row) return this.sql.exec('SELECT state, meta FROM game WHERE id=1').one();
    if (fire) await this.alarm();
    return this.metadata();
  }
}

export default {
  async fetch(request, env) {
    if (new URL(request.url).pathname !== '/fixture') return gateway.fetch(request, env);
    const body = await request.json();
    return Response.json(await env.TABLE.getByName(body.id).fixture(body));
  },
};
