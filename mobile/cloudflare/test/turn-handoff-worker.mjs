// Exercise the device API and real alarm path without contacting Apple.
import {Directory as Accounts} from '../directory.mjs';
import {createDevices} from '../devices.mjs';
import {unwrap} from '../protocol.mjs';
import {Table as Game} from '../table.mjs';

// This scenario specifically exercises a handoff to the host.
export class Table extends Game {
  static seatOrder = players => players;
}

const account = name => new TextEncoder().encode(name);
const digest = async name => new Uint8Array(await crypto.subtle.digest('SHA-256', account(name))).toHex();

function opening(id, view) {
  return {id, requestId: view.requestId, action: {
    type: 'initialCards', responses: view.waitingFor.options.map(o => ({
      type: 'card', cards: o.cards.slice(0, o.min).map(card => card.name),
    })),
  }};
}

export class Directory extends Accounts {
  constructor(ctx, env) {
    super(ctx, env);
    this.sql.exec('CREATE TABLE IF NOT EXISTS deliveries (title TEXT, link TEXT, target TEXT)');
    this.devices = createDevices(this.sql, {
      environment: 'development', bundleId: 'test.app',
      prepare: async () => async ({body, table}) => {
        this.sql.exec('INSERT INTO deliveries VALUES (?,?,?)', body.aps.alert.title, body.body.table, table);
        return {result: 'accepted'};
      },
    });
  }

  deliveryHistory() {
    return this.sql.exec('SELECT * FROM deliveries').toArray();
  }

  async seed() {
    for (const name of ['host', 'guest']) {
      const profile = {version: 1, enabled: false, reminder: 0, sleep: false, zone: 'UTC'};
      this.sql.exec('INSERT INTO users VALUES (?,?,?,?)', name, '', '', JSON.stringify(profile));
      this.sql.exec('INSERT INTO sessions VALUES (?,?,?)', await digest(name), name, Date.now() + 60000);
    }
  }
}

export default {
  async test(ctrl, env) {
    const directory = env.DIRECTORY.getByName('friends');
    const api = async (name, path, data = {}) => unwrap(await directory.request(path, name, data));
    if (env.STEP === 'prepare') {
      await directory.seed();
      await api('host', '/device', {device: {
        environment: 'development', bundleId: 'test.app',
        token: crypto.getRandomValues(new Uint8Array(32)).toHex(),
      }});
      if (!(await api('host', '/home')).enabled) throw Error('Push opt-in missing');
      const {id} = await api('host', '/create', {title: 'Link check', friends: ['guest']});
      await api('guest', '/join', {id});
      await api('host', '/move', opening(id, await api('host', '/view', {id})));
      if ((await directory.deliveryHistory()).length) throw Error('Unexpected alert for host setup');
      return;
    }
    const {id} = (await api('guest', '/home')).games[0];
    const move = opening(id, await api('guest', '/view', {id}));
    await api('guest', '/move', move);
    const duplicate = await directory.request('/move', 'guest', move);
    if (duplicate.status !== 409) throw Error('Duplicate action accepted');
    const view = await api('host', '/view', {id});
    if (view.game.phase !== 'preludes' || !view.waitingFor) throw Error('Missing host decision');
    for (let i = 0; i < 60 && !(await directory.deliveryHistory()).length; i++) {
      await new Promise(resolve => setTimeout(resolve, 100));
    }
    const history = await directory.deliveryHistory();
    if (history.length !== 1 || history[0].title !== 'Your turn' ||
      history[0].target !== id || history[0].link !== id) throw Error('Invalid handoff alert');
    await api('host', '/device', {device: null});
    if ((await api('host', '/home')).enabled) throw Error('Could not opt out');
  },
};
