import {Directory as Accounts} from '../directory.mjs';
import {createDevices} from '../devices.mjs';
import {unwrap} from '../protocol.mjs';
export {Table} from '../table.mjs';

export class Directory extends Accounts {
  constructor(ctx, env) {
    super(ctx,env);
    this.sql.exec('CREATE TABLE IF NOT EXISTS sent (title TEXT)');
    this.devices = createDevices(this.sql,{
      environment:'development', bundleId:'test.app',
      prepare: async () => async ({body}) => {
        this.sql.exec('INSERT INTO sent VALUES (?)',body.aps.alert.title);
        return {result:'accepted'};
      },
    });
  }

  history() {
    return this.sql.exec('SELECT title FROM sent ORDER BY rowid').toArray().map(r=>r.title);
  }

  async example() {
    for (const name of ['river','brook']) {
      const profile = {version:1, enabled:true, reminder:2/3600, sleep:false, zone:'UTC'};
      this.sql.exec('INSERT INTO users VALUES (?,?,?,?)',name,'','',JSON.stringify(profile));
      this.sql.exec('INSERT INTO sessions VALUES (?,?,?)',name,name,Date.now()+60000);
    }
    this.devices.register('brook',{device:{
      token:crypto.getRandomValues(new Uint8Array(32)).toHex(),environment:'development',bundleId:'test.app',
    }});
    const {id} = await this.create('river',{title:'Alarm integration',friends:['brook']});
    unwrap(await this.table(id).seat('/join','brook',this.profile('brook'),{}));
  }
}

export default {
  async test(ctrl,env) {
    const directory = env.DIRECTORY.getByName('friends');
    if (env.STEP==='prepare') await directory.example();
    const expected = env.STEP==='prepare' ? 'Your turn' : 'Your turn,Still your turn';
    for (let i=0;i<65;i++) {
      const sent = await directory.history();
      if (sent.join(',')===expected) return;
      await new Promise(resolve=>setTimeout(resolve,100));
    }
    throw Error('Dispatch history mismatch');
  },
};
