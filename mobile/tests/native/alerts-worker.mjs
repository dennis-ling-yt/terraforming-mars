// Local beta service for the simulator. No Apple keys or remote bindings.
import gateway from '../../cloudflare/worker.mjs';
import {createDevices} from '../../cloudflare/devices.mjs';
import {Directory as Returning, Table as Match} from './returning.mjs';

export class Table extends Match {
  fire() { return super.alarm(); }
}

export class Directory extends Returning {
  homeReads = {sol: 0, luna: 0};

  constructor(ctx, env) {
    super(ctx, env);
    this.sql.exec('CREATE TABLE IF NOT EXISTS deliveries (token TEXT, title TEXT, link TEXT)');
    this.devices = createDevices(this.sql, {
      environment: 'production', bundleId: 'com.dennisling.marstable.qa',
      prepare: async () => async ({token, body}) => {
        this.sql.exec('INSERT INTO deliveries VALUES (?,?,?)', token, body.aps.alert.title, body.body.table);
        return {result: 'accepted'};
      },
    });
  }

  async route(...args) {
    const result = await super.route(...args);
    const [path, , body] = args;
    if (path === '/home') this.homeReads[result.name]++;
    if (path === '/move' && body.action.response?.card === 'Space Elevator') {
      // Start the count at the handoff to the guest. Old notifications for
      // this same table must never satisfy the check for the next host turn.
      this.sql.exec('DELETE FROM deliveries');
    }
    return result;
  }

  async progress() {
    const step = await super.progress();
    return {...step, homeReads: this.homeReads, hostAlerts: this.devices.any('sol'), guestAlerts: this.devices.any('luna')};
  }

  async tap(token) {
    const step = await this.progress();
    if (step.revision !== 12 || step.seat !== 0 || !step.hostAlerts || step.guestAlerts) return null;
    const {game} = this.sql.exec('SELECT DISTINCT game FROM memberships').one();
    const table = this.table(game);
    // The local service clock jumped 31 days. Drive the real alarm handler
    // twice and require one turn notification addressed to the returning phone.
    await table.fire();
    await table.fire();
    const delivery = this.sql.exec('SELECT token, title, link FROM deliveries').one();
    if (delivery.token !== token || delivery.title !== 'Your turn' || delivery.link !== game) {
      throw Error('Alert did not reach the returning host');
    }
    return {table: delivery.link};
  }
}

export default {
  async fetch(request, env) {
    const path = new URL(request.url).pathname;
    const directory = env.DIRECTORY.getByName('friends');
    if (path === '/qa') {
      const {response, ...step} = await directory.progress();
      return Response.json(step, {headers: {'Cache-Control': 'no-store'}});
    }
    if (path === '/qa/tap' && request.method === 'POST') {
      const data = await directory.tap(await request.text());
      return data ? Response.json(data) : new Response(null, {status: 204});
    }
    return gateway.fetch(request, env);
  },
};
