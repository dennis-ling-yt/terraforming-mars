// Test-only entry. The HTTP gateway never accepts sub-hour reminders or exposes
// internal table RPC. Use two seconds here to exercise a real workerd alarm.
import {unwrap} from '../protocol.mjs';
export {Directory, Table} from '../worker.mjs';

export default {
  async test(ctrl, env) {
    const table = env.TABLE.getByName('alarm-test');
    const profile = {version: 1, enabled: true, reminder: 2 / 3600, sleep: false, zone: 'UTC'};
    const call = async (name, path, data = {}) => unwrap(await table.seat(path, name, profile, data));
    const history = async name => (await call(name, '/summary')).alerts.map(a => a.kind).join(',');
    if (env.STEP === 'prepare') {
      const players = ['alex','blair'].map(name => ({name,profile}));
      unwrap(await table.initialize('test', 'Simulated reminders', players, false));
      await call('blair','/join');
      const view = await call('blair','/view');
      const responses = view.waitingFor.options.map(o => ({
        type:'card', cards:o.cards.slice(0,o.min).map(c => c.name),
      }));
      await call('blair','/move',{requestId:view.requestId, action:{type:'initialCards',responses}});
      if (await history('alex') !== 'turn' || await history('blair') !== 'turn') throw Error('Missing initial alert');
    } else {
      // The alarm should fire even before any HTTP or table request arrives.
      await new Promise(resolve => setTimeout(resolve, 2900));
      if (await history('alex') !== 'reminder,turn') throw Error('Missing scheduled reminder');
      if (await history('blair') !== 'turn') throw Error('Reminder sent after the decision was answered');
    }
  },
};
