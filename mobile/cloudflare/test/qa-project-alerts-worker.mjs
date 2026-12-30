// Run in an isolated workerd process with a synthetic clock and fake APNs.
import {Directory as Accounts} from '../directory.mjs';
import {Table as DealtTable} from './qa-recovery-worker.mjs';
import {createDevices} from '../devices.mjs';
import {unwrap} from '../protocol.mjs';
import {projectStep, projectTable} from '../../tests/native/projects.mjs';

const hour = 3600000;
const start = Date.UTC(2099, 0, 1);
const players = ['sol', 'luna'];
let time = start;
Date.now = () => time;

export class Table extends DealtTable {
  setTime(at) { time = at; }
  due() { return this.ctx.storage.getAlarm(); }
  fire() { return super.alarm(); }
}

export class Directory extends Accounts {
  constructor(ctx, env) {
    super(ctx, env);
    this.sql.exec('CREATE TABLE IF NOT EXISTS sent (name TEXT, title TEXT, link TEXT, at INTEGER)');
    this.devices = createDevices(this.sql, {
      environment:'production', bundleId:'test.app',
      prepare: async () => async ({token, body}) => {
        const {name} = this.sql.exec('SELECT name FROM sessions s JOIN push_devices d ON s.digest=d.session WHERE d.token=?',
          token).one();
        this.sql.exec('INSERT INTO sent VALUES (?,?,?,?)', name, body.aps.alert.title, body.body.table, Date.now());
        return {result:'accepted'};
      },
    });
  }

  setTime(at) { time = at; }
  history() { return this.sql.exec('SELECT * FROM sent ORDER BY rowid').toArray(); }
  async seed() {
    const profile = {version:1, enabled:false, reminder:12, sleep:false, zone:'UTC'};
    for (const name of players) {
      const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(name))).toHex();
      this.sql.exec('INSERT INTO users VALUES (?,?,?,?)', name, '', '', JSON.stringify(profile));
      this.sql.exec('INSERT INTO sessions VALUES (?,?,?)', digest, name, start + 30 * 24 * hour);
    }
  }
}

export default {
  async test(ctrl, env) {
    const directory = env.DIRECTORY.getByName('friends');
    const api = async (seat, path, data = {}) => unwrap(await directory.request(path, players[seat], data));
    const prepare = env.STEP === 'prepare';
    if (prepare) {
      await directory.seed();
      for (const seat of [0, 1]) await api(seat, '/device', {device: {
        environment:'production', bundleId:'test.app', token:crypto.getRandomValues(new Uint8Array(32)).toHex(),
      }});
      const {id} = await api(0, '/create', {title:projectTable, friends:['luna']});
      await api(1, '/join', {id});
    }
    const [{id}] = (await api(0, '/home')).games;
    const table = env.TABLE.getByName(id);
    const fire = async (at) => {
      await directory.setTime(at);
      await table.setTime(at);
      await table.fire();
      await table.fire(); // duplicate alarm must not resend
    };
    const views = () => Promise.all([0, 1].map(i => api(i, '/view', {id})));
    const turn = 'Your turn';
    const reminder = 'Still your turn';
    // Joining starts the guest's opening. After that, only handoffs create
    // immediate alerts. The host pauses at Asteroid's target for 12 hours.
    // The guest finishes the Raiders target immediately.
    const events = [
      [0, 'luna', turn, start],
      [2, 'sol', turn, start], [4, 'luna', turn, start], [6, 'sol', turn, start],
      [7, 'sol', reminder, start + 12 * hour],
      [9, 'luna', turn, start + 12 * hour], [12, 'sol', turn, start + 12 * hour],
    ];
    async function verify(revision, at) {
      const expected = events.filter(([step,,,when]) => step <= revision && when <= at);
      const sent = await directory.history();
      if (sent.length !== expected.length)
        throw Error('Expected ' + expected.length + ' alerts at step ' + revision + ', got ' + sent.length);
      expected.forEach(([,name,title,when], i) => {
        const event = sent[i];
        if (event.name !== name || event.title !== title || event.link !== id || event.at !== when)
          throw Error('Wrong notification at step ' + revision + ', event ' + i);
      });
    }
    const resume = start + 12 * hour;
    if (prepare) {
      await fire(start);
      await verify(0, start);
    } else {
      if (await table.due() !== resume) throw Error('Asteroid target lost its reminder');
      await fire(resume - 1);
      await verify(7, resume - 1);
      await fire(resume);
      await verify(7, resume);
    }
    const at = prepare ? start : resume;
    for (let i = prepare ? 0 : 7; i < (prepare ? 7 : 13); i++) {
      const current = await views();
      const {seat, response} = projectStep(current, i);
      const {marker} = await api(seat, '/move', {id, requestId:current[seat].requestId, action:response});
      // The open app starts watching the result right away.
      unwrap(await table.seat('/changes', players[seat], undefined, {marker}));
      await fire(at);
      await verify(i + 1, at);
    }
    if (prepare) return;
    projectStep(await views(), 13);
    await api(0, '/mute', {id, muted:true});
    await fire(resume + 24 * hour);
    await verify(13, resume + 24 * hour);
    if (await table.due() !== null) throw Error('Muted table still scheduled a reminder');
  },
};
