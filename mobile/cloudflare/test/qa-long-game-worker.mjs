// Only loaded by the loopback long-game tests. Future dates keep the platform
// alarm asleep while the tests drive the real alarm handler at exact times.
import gateway, {Directory as Accounts, Table as Game} from './qa-recovery-worker.mjs';
import {createDevices} from '../devices.mjs';
import {deal} from '../../tests/native/projects.mjs';
import {dealDirectors} from '../../tests/native/directors.mjs';

let now = Date.UTC(2099, 0, 1);
Date.now = () => now;

export class Directory extends Accounts {
  constructor(ctx, env) {
    super(ctx, env);
    this.sql.exec('CREATE TABLE IF NOT EXISTS events (game TEXT, title TEXT, at INTEGER)');
    this.devices = createDevices(this.sql, {
      environment: 'production', bundleId: 'test.app',
      prepare: async () => async ({table, body}) => {
        this.sql.exec('INSERT INTO events VALUES (?,?,?)', table, body.aps.alert.title, now);
        return {result: 'accepted'};
      },
    });
  }

  setTime(at) { now = at; }
  history() { return this.sql.exec('SELECT * FROM events ORDER BY rowid').toArray(); }
}

export class Table extends Game {
  async initialize(...args) {
    const result = await super.initialize(...args);
    if (result.status !== 200) return result;
    const state = JSON.parse(this.sql.exec('SELECT state FROM game WHERE id=1').one().state);
    if (args[1] === 'Advisors') {
      deal(state.saved, 'Corporation', [['CrediCor'], ['Helion']]);
      deal(state.saved, 'Prelude', [
        ['Main Belt Asteroids', 'Applied Science'], ['Terraforming Deal', 'World Government Advisor'],
      ]);
      deal(state.saved, 'Project', [[], ['Asteroid']]);
    } else {
      dealDirectors(state.saved);
    }
    this.sql.exec('UPDATE game SET state=? WHERE id=1', JSON.stringify(state));
    return result;
  }

  // The open app starts watching each accepted move right away.
  async seat(path, name, profile, body) {
    const result = await super.seat(path, name, profile, body);
    if (path === '/move' && result.status === 200) {
      await super.seat('/changes', name, undefined, {marker: result.data.marker});
    }
    return result;
  }

  setTime(at) { now = at; }
  fire() { return super.alarm(); }
  due() { return this.ctx.storage.getAlarm(); }
}

export default {
  async fetch(request, env) {
    if (new URL(request.url).pathname !== '/qa-clock') return gateway.fetch(request, env);
    const {id, at, fire} = await request.json();
    const directory = env.DIRECTORY.getByName('friends');
    const table = env.TABLE.getByName(id);
    await directory.setTime(at);
    await table.setTime(at);
    if (fire) await table.fire();
    return Response.json({due: await table.due(), events: await directory.history()});
  },
};
