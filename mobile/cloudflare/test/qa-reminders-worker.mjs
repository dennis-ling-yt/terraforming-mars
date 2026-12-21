// No listener, external service or push credentials. Keep alarm timestamps far
// in the future and invoke the real Table alarm handler at deterministic times.
// Date.now is replaced only within this test process, including its objects.
import {Directory as Accounts} from '../directory.mjs';
import {Table as Game} from '../table.mjs';
import {createDevices} from '../devices.mjs';
import {unwrap} from '../protocol.mjs';

const hour = 3600000;
const start = Date.UTC(2099, 2, 7, 2, 30); // Friday 9:30 pm in New York
const wake = Date.UTC(2099, 2, 9, 12); // Monday 8 am after Sunday's spring forward
let time = start;
Date.now = () => time;

function expect(condition, message) {
  if (!condition) throw Error(message);
}

export class Table extends Game {
  setTime(at) { time = at; }
  due() { return this.ctx.storage.getAlarm(); }
  fire() { return super.alarm(); }
}

export class Directory extends Accounts {
  constructor(ctx, env) {
    super(ctx, env);
    this.sql.exec('CREATE TABLE IF NOT EXISTS sent (game TEXT, title TEXT, at INTEGER)');
    this.devices = createDevices(this.sql, {
      environment: 'development', bundleId: 'test.app',
      prepare: async () => async ({table, body}) => {
        this.sql.exec('INSERT INTO sent VALUES (?,?,?)', table, body.aps.alert.title, Date.now());
        return {result: 'accepted'};
      },
    });
  }

  setTime(at) { time = at; }

  async seed() {
    const profile = {version: 1, enabled: false, reminder: 24, sleep: true, zone: 'UTC'};
    for (const name of ['host', 'guest']) {
      const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(name))).toHex();
      this.sql.exec('INSERT INTO users VALUES (?,?,?,?)', name, '', '', JSON.stringify(profile));
      this.sql.exec('INSERT INTO sessions VALUES (?,?,?)', digest, name, start + 30 * 24 * hour);
    }
  }

  history() {
    return this.sql.exec('SELECT * FROM sent ORDER BY rowid').toArray();
  }

  // The directory recorded acceptance but the table never got a reply.
  async deliver(job) {
    const receipt = await super.deliver(job);
    if (this.drop && receipt.accepted) {
      this.drop = false;
      throw Error('Simulated lost receipt');
    }
    return receipt;
  }

  dropNextReply() { this.drop = true; }
}

export default {
  async test(ctrl, env) {
    const directory = env.DIRECTORY.getByName('friends');
    const api = async (path, data = {}) => unwrap(await directory.request(path, 'guest', data));
    const prepare = env.STEP === 'prepare';
    if (prepare) {
      await directory.seed();
      await api('/preferences', {reminder: 48, sleep: true, zone: 'America/New_York'});
      await api('/device', {device: {environment: 'development', bundleId: 'test.app',
        token: crypto.getRandomValues(new Uint8Array(32)).toHex()}});
      for (const title of ['pending', 'answered', 'muted', 'late'])
        unwrap(await directory.request('/create', 'host', {title, friends: ['guest']}));
    }
    const {games} = await api('/home');
    expect(games.length === 4, 'Missing table membership');
    const ids = Object.fromEntries(games.map(g => [g.title, g.id]));
    const tables = Object.fromEntries(games.map(g => [g.title, env.TABLE.getByName(g.id)]));
    const advance = async at => {
      await directory.setTime(at);
      for (const table of Object.values(tables)) await table.setTime(at);
    };
    const {pending, answered, muted, late} = tables;
    if (prepare) {
      for (const title of ['pending', 'answered', 'muted']) await api('/join', {id: ids[title]});
      await directory.dropNextReply();
      let lost = false;
      try { await pending.fire(); } catch { lost = true; }
      expect(lost && await pending.due() === start + 60000, 'Recovery alarm missing after lost acceptance');
      await answered.fire();
      await muted.fire();
      expect(await answered.due() === wake && await muted.due() === wake, 'Wrong 48-hour reminder across DST');
      await advance(start + 30000);
      await api('/mute', {id: ids.muted, muted: true});
      expect(await muted.due() === null, 'Mute left a reminder scheduled');
      expect((await directory.history()).length === 3, 'Wrong number of initial deliveries');
      return;
    }
    await advance(start + 60000);
    expect(await pending.due() === start + 60000, 'Lost recovery alarm across process exit');
    await pending.fire();
    expect(await pending.due() === wake, 'Recovered receipt has the wrong reminder time');
    expect((await directory.history()).length === 3, 'Recovered acceptance caused a duplicate alert');

    await advance(start + hour / 2); // 10 pm, exactly at the quiet-hour boundary
    await api('/join', {id: ids.late});
    expect(await late.due() === Date.UTC(2099, 2, 7, 13), 'Quiet evening turn was not deferred to 8 am');
    const {requestId, waitingFor} = await api('/view', {id: ids.answered});
    const responses = waitingFor.options.map(o => ({type: 'card', cards: o.cards.slice(0, o.min).map(c => c.name)}));
    await api('/move', {id: ids.answered, requestId, action: {type: 'initialCards', responses}});
    expect(await answered.due() === null, 'Answered turn left a reminder scheduled');

    // At +48 hours it is 10:30 pm locally, and the delayed first notification
    // also missed its scheduled day. Both must respect current quiet hours.
    await advance(start + 48 * hour);
    for (const table of Object.values(tables)) await table.fire();
    expect(await pending.due() === wake && await late.due() === wake, 'Late wakeup ignored quiet hours');
    await advance(wake - 1);
    await pending.fire();
    await late.fire();
    expect((await directory.history()).length === 3, 'Sent a notification before quiet hours ended');
    await advance(wake);
    await pending.fire();
    await late.fire();
    expect(await pending.due() === null, 'Reminder repeated');
    expect(await late.due() === wake + 48 * hour, 'Reminder was measured from a missed initial alert');
    await advance(wake + 48 * hour);
    for (const table of Object.values(tables)) await table.fire();
    await advance(wake + 96 * hour);
    for (const table of Object.values(tables)) await table.fire();
    const events = await directory.history();
    const expected = [
      ['pending', 'Your turn', start], ['answered', 'Your turn', start], ['muted', 'Your turn', start],
      ['pending', 'Still your turn', wake], ['late', 'Your turn', wake], ['late', 'Still your turn', wake + 48 * hour],
    ];
    expect(events.length === expected.length, 'Extra or missing deliveries');
    expected.forEach(([name, title, at], i) => {
      const event = events[i];
      expect(event.game === ids[name] && event.title === title && event.at === at, 'Wrong alert for ' + name);
    });
    for (const table of Object.values(tables)) expect(await table.due() === null, 'Unnecessary alarm');
  },
};
