// Loaded only by the local phone partner. Keep platform alarms asleep and
// let the operator advance the two object clocks without changing iOS time.
import gateway, {Directory as Accounts} from '../../cloudflare/worker.mjs';
import {Table as Match} from '../../cloudflare/test/qa-recovery-worker.mjs';
import {createDevices} from '../../cloudflare/devices.mjs';

let now = Date.UTC(2099, 0, 1, 12);
Date.now = () => now;

export class Table extends Match {
  setTime(at) { now = at; }
  fire() { return super.alarm(); }
  async state() {
    const table = this.metadata();
    const seat = table.players[1];
    const ready = this.plan(table).sent.find(job => job.name === seat.name);
    const revision = JSON.parse(this.sql.exec('SELECT state FROM game WHERE id=1').one().state).revision;
    return {revision, joined: seat.joined, pending: !!seat.pending, muted: seat.muted,
      due: await this.ctx.storage.getAlarm(), ready: ready?.kind ?? null};
  }
}

export class Directory extends Accounts {
  constructor(ctx, env) {
    super(ctx, env);
    this.devices = createDevices(this.sql, {
      environment: 'development', bundleId: 'com.dennisling.marstable.qa',
      prepare: async () => async (payload, signal) => {
        // The Mac signs with its real clock. The key never enters workerd.
        const result = await env.QA_DELIVERY.fetch('http://qa.invalid/send', {
          method: 'POST', body: JSON.stringify(payload), signal, redirect: 'manual',
        });
        if (!result.ok) throw Error('QA transport unavailable');
        return result.json();
      },
    });
  }

  setTime(at) { now = at; }
  status() {
    const {enabled, reminder, sleep, zone} = this.profile('luna');
    return {enabled, reminder, sleep, zone, otherEnabled: this.devices.any('terra')};
  }
}

export default {
  async fetch(request, env) {
    if (!env.QA_DELIVERY || !env.MARS_INVITE_HASH) return new Response(null, {status: 403});
    if (new URL(request.url).pathname !== '/qa/control') return gateway.fetch(request, env);
    if (request.method !== 'POST') return new Response(null, {status: 405});
    const {id, at, fire} = await request.json();
    const directory = env.DIRECTORY.getByName('friends');
    const table = env.TABLE.getByName(id);
    if (Number.isSafeInteger(at)) {
      await directory.setTime(at);
      await table.setTime(at);
    }
    if (fire) await table.fire();
    return Response.json({...await directory.status(), ...await table.state()});
  },
};
