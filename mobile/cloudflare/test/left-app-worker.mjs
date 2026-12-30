// Run in an isolated workerd process with a synthetic clock and fake APNs.
import {Directory as Accounts} from '../directory.mjs';
import {createDevices} from '../devices.mjs';
import {unwrap} from '../protocol.mjs';
import {Table as Game} from '../table.mjs';

const start = Date.UTC(2099, 0, 1);
let time = start;
Date.now = () => time;

export class Table extends Game {
  // The host makes the first decision after both players finish setup.
  static seatOrder = players => players;
  setTime(at) { time = at; }
  due() { return this.ctx.storage.getAlarm(); }
  fire() { return super.alarm(); }
}

const digest = async name => new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(name))).toHex();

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

  history(game) { return this.sql.exec('SELECT title, at FROM sent WHERE game=?', game).toArray(); }

  async seed() {
    const profile = {version: 1, enabled: false, reminder: 12, sleep: false, zone: 'UTC'};
    for (const name of ['host', 'guest']) {
      this.sql.exec('INSERT INTO users VALUES (?,?,?,?)', name, '', '', JSON.stringify(profile));
      this.sql.exec('INSERT INTO sessions VALUES (?,?,?)', await digest(name), name, start + 86400000);
    }
  }

  // Settings are saved here, but no table hears about the new version.
  loseSettingsUpdate(name) {
    const profile = this.profile(name);
    profile.version++;
    this.sql.exec('UPDATE users SET profile=? WHERE name=?', JSON.stringify(profile), name);
  }
}

function expect(condition, message) {
  if (!condition) throw Error(message);
}

export default {
  async test(ctrl, env) {
    const directory = env.DIRECTORY.getByName('friends');
    const api = async (name, path, data = {}) => unwrap(await directory.request(path, name, data));
    await directory.seed();
    await api('host', '/device', {device: {
      environment: 'development', bundleId: 'test.app',
      token: crypto.getRandomValues(new Uint8Array(32)).toHex(),
    }});

    async function deal(title) {
      const {id} = await api('host', '/create', {title, friends: ['guest']});
      await api('guest', '/join', {id});
      return {id, table: env.TABLE.getByName(id)};
    }
    async function setup(name, id) {
      const {requestId, waitingFor} = await api(name, '/view', {id});
      const responses = waitingFor.options.map(o => ({type: 'card', cards: o.cards.slice(0, o.min).map(c => c.name)}));
      return api(name, '/move', {id, requestId, action: {type: 'initialCards', responses}});
    }
    async function advance(table, at) {
      await directory.setTime(at);
      await table.setTime(at);
      await table.fire();
      await table.fire(); // A duplicate alarm must not resend.
    }

    const scenarios = {
      // The host's own move leads to their next decision, but they leave before seeing it.
      async left() {
        const {id, table} = await deal('Left');
        await setup('guest', id);
        expect((await setup('host', id)).waitingFor, 'Missing host decision');
        await advance(table, start);
        expect(!(await directory.history(id)).length, 'Alerted before the app could confirm');
        const due = await table.due();
        expect(due > start && due <= start + 60000, 'No prompt alert scheduled');
        await advance(table, due);
        const sent = await directory.history(id);
        expect(sent.length === 1 && sent[0].title === 'Your turn', 'Lost the alert for an unseen decision');
        expect(await table.due() === due + 12 * 3600000, 'Reminder must follow the alert');
      },
      // The open app starts watching the new decision right after the move.
      async open() {
        const {id, table} = await deal('Open');
        await setup('guest', id);
        const old = (await api('host', '/view', {id})).marker;
        const {marker} = await setup('host', id);
        expect((await api('host', '/changes', {id, marker: old})).changed, 'Missing change');
        expect(await table.due() < start + 3600000, 'An older screen confirmed the new decision');
        const watch = api('host', '/changes', {id, marker});
        for (let i = 0; i < 50 && await table.due() < start + 3600000; i++) await new Promise(r => setTimeout(r, 20));
        expect(await table.due() === start + 12 * 3600000, 'Reminder must follow the confirmed decision');
        await advance(table, start + 3600000);
        expect(!(await directory.history(id)).length, 'Alerted for a decision already on screen');
        await directory.computerChanged(id); // End the wait.
        await watch;
      },
      async stale() {
        const {id, table} = await deal('Stale');
        await setup('host', id);
        await directory.loseSettingsUpdate('host');
        await setup('guest', id);
        await advance(table, start);
        expect((await directory.history(id)).length === 1, 'A missed settings update silenced the alert');
      },
    };
    const failures = [];
    for (const [name, run] of Object.entries(scenarios)) {
      await directory.setTime(start);
      try { await run(); } catch (error) { failures.push(name + ': ' + error.message); }
    }
    if (failures.length) throw Error(failures.join('; '));
  },
};
