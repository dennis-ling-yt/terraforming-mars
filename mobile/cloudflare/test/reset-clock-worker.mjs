// Test fixture only. Simulate elapsed time on outstanding links without
// changing the device clock, session expiry or the password algorithm.
import {createDevices} from '../devices.mjs';
import gateway, {Directory as Accounts} from '../worker.mjs';
export {Table} from '../worker.mjs';

export class Directory extends Accounts {
  constructor(ctx, env) {
    super(ctx, env);
    this.devices = createDevices(this.sql, {environment:'development', bundleId:'test.app'});
  }
  countDevices() {
    return this.sql.exec('SELECT count(*) AS count FROM push_devices').one().count;
  }
  ageLinks(milliseconds) {
    this.sql.exec('UPDATE password_resets SET expires=expires-?', milliseconds);
  }
}
export default {
  async fetch(request, env) {
    if (new URL(request.url).pathname === '/count') {
      return Response.json(await env.DIRECTORY.getByName('friends').countDevices());
    }
    if (new URL(request.url).pathname === '/age') {
      await env.DIRECTORY.getByName('friends').ageLinks((await request.json()).milliseconds);
      return new Response(null, {status: 204});
    }
    return gateway.fetch(request, env);
  },
};
