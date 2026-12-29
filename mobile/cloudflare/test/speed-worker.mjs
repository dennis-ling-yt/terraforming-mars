import gateway, {Directory, Table as Game} from '../worker.mjs';
import {Game as Rules} from '../../../src/server/Game.ts';
export {Directory};

let restores = 0;
const {deserialize} = Rules;
Rules.deserialize = (...args) => {
  restores++;
  return deserialize.apply(Rules, args);
};

// Lose chosen calls and writes, and note how each batch ran.
export class Table extends Game {
  runs = [];
  lost = {};

  async noted(run, call) {
    this.runs.push(run);
    const from = this.revision();
    const before = restores;
    try {
      return await call();
    } finally {
      Object.assign(run, {choices: this.revision() - from, restores: restores - before});
    }
  }

  revision() {
    const row = this.sql.exec("SELECT json_extract(state, '$.revision') AS revision FROM game").toArray()[0];
    return row?.revision ?? 0;
  }

  take(kind) {
    const lost = this.lost[kind];
    delete this.lost[kind];
    return lost;
  }

  seat(path, name, profile, body, careful) {
    if (path !== '/move' && path !== '/retry-computer') return super.seat(path, name, profile, body, careful);
    return this.noted({path, careful}, () => {
      const lost = this.take('call');
      if (lost === 'throw') throw Error('Lost');
      if (lost) return {status: lost, data: {message: 'Lost'}};
      return super.seat(path, name, profile, body, careful);
    });
  }

  alarm(info) {
    return this.noted({path: 'alarm', retry: !!info?.isRetry}, () => super.alarm(info));
  }

  persist(...args) {
    if (this.take('write')) throw Error('Lost');
    return super.persist(...args);
  }

  async fixture({lost, computers}) {
    Object.assign(this.lost, lost);
    if (computers) {
      const table = this.metadata();
      for (const player of table.players) Object.assign(player, {computer: 'normal', strategyVersion: 1});
      table.computerStatus = 'playing';
      this.sql.exec('UPDATE game SET meta=? WHERE id=1', JSON.stringify(table));
      await this.ctx.storage.setAlarm(Date.now());
    }
    return this.runs;
  }
}

export default {
  async fetch(request, env) {
    if (new URL(request.url).pathname !== '/fixture') return gateway.fetch(request, env);
    const {id, ...body} = await request.json();
    return Response.json(await env.TABLE.getByName(id).fixture(body));
  },
};
