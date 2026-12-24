import worker, {Directory as Accounts, Table as Game} from './open-worker.mjs';
import {createDevices} from '../devices.mjs';

export class Directory extends Accounts {
  constructor(ctx, env) {
    super(ctx, {...env, MARS_APP_ID: 'test.app'});
    this.devices = createDevices(this.sql, {
      environment: 'development', bundleId: 'test.app',
      prepare: async () => async () => ({result: 'accepted'}),
    });
  }

  receipts() {
    return this.sql.exec(`SELECT name, kind FROM push_receipts r JOIN sessions s ON r.session=s.digest
      WHERE accepted IS NOT NULL`).toArray();
  }
}

export class Table extends Game {
  // Drive the real alarm manually without waiting through the backoff.
  plan(table, actor) {
    return {...super.plan(table, actor), due: null};
  }

  async tick() {
    const table = this.metadata();
    for (const job of table.jobs) if (job.retryAt) job.retryAt = 0;
    await this.persist(table);
    await this.alarm();
    return this.metadata().jobs.find(job => job.name === 'sol');
  }
}

export default {
  async fetch(request, env) {
    const path = new URL(request.url).pathname;
    if (path.startsWith('/tick/')) return Response.json(await env.TABLE.getByName(path.slice(6)).tick());
    if (path === '/receipts') return Response.json(await env.DIRECTORY.getByName('friends').receipts());
    return worker.fetch(request, env);
  },
};
