// Run in an isolated workerd process with a synthetic clock and fake APNs.
import {Directory as Accounts} from '../directory.mjs';
import {createDevices} from '../devices.mjs';
import {unwrap} from '../protocol.mjs';
import {Table as Game} from '../table.mjs';

const start = Date.UTC(2099, 0, 1);
Date.now = () => start;

export class Table extends Game {
  // The host makes the first decision after both players finish setup.
  static seatOrder = players => players;
  fire() { return super.alarm(); }
}

const digest = async name => new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(name))).toHex();

export class Directory extends Accounts {
  constructor(ctx, env) {
    super(ctx, env);
    this.sql.exec('CREATE TABLE IF NOT EXISTS sent (title TEXT)');
    this.devices = createDevices(this.sql, {
      environment: 'development', bundleId: 'test.app',
      prepare: async () => async ({body}) => {
        this.sql.exec('INSERT INTO sent VALUES (?)', body.aps.alert.title);
        return {result: 'accepted'};
      },
    });
  }

  history() { return this.sql.exec('SELECT title FROM sent').toArray(); }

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

export default {
  async test(ctrl, env) {
    const directory = env.DIRECTORY.getByName('friends');
    const api = async (name, path, data = {}) => unwrap(await directory.request(path, name, data));
    await directory.seed();
    await api('host', '/device', {device: {
      environment: 'development', bundleId: 'test.app',
      token: crypto.getRandomValues(new Uint8Array(32)).toHex(),
    }});

    const {id} = await api('host', '/create', {title: 'Missed settings', friends: ['guest']});
    await api('guest', '/join', {id});
    const table = env.TABLE.getByName(id);
    async function setup(name) {
      const {requestId, waitingFor} = await api(name, '/view', {id});
      const responses = waitingFor.options.map(o => ({type: 'card', cards: o.cards.slice(0, o.min).map(c => c.name)}));
      await api(name, '/move', {id, requestId, action: {type: 'initialCards', responses}});
    }
    await setup('host');
    await directory.loseSettingsUpdate('host');
    await setup('guest');
    await table.fire();
    await table.fire(); // The first alarm repairs the settings. The second delivers.
    await table.fire(); // A duplicate alarm must not resend.
    const sent = await directory.history();
    if (sent.length !== 1 || sent[0].title !== 'Your turn') throw Error('Expected one turn alert, got ' + sent.length);
  },
};
