import worker, {Directory as Accounts} from '../worker.mjs';
export {Table} from '../worker.mjs';

export class Directory extends Accounts {
  async alarmProbe(table, attempts) {
    const prior = this.beta;
    this.beta = true;
    try {
      return await this.deliver({table, name: 'sol', attempts});
    } finally {
      this.beta = prior;
    }
  }
  disable(value) {
    this.beta = value;
  }
  expire() {
    this.sql.exec('UPDATE open_games SET expires=0');
  }
  fail(when) {
    this.when = when;
  }
  table(id) {
    const table = super.table(id);
    if (!this.when) return table;
    const when = this.when;
    this.when = undefined;
    return {
      initialize: async (...args) => {
        if (when === 'after') await table.initialize(...args);
        throw Error('Interrupted creation');
      },
    };
  }
}
export default {
  async fetch(request, env) {
    const path = new URL(request.url).pathname;
    if (path === '/disable' || path === '/enable') {
      await env.DIRECTORY.getByName('friends').disable(path === '/disable');
      return new Response();
    }
    if (path.startsWith('/alarm/'))
      return Response.json(
        await env.DIRECTORY.getByName('friends').alarmProbe(
          path.slice(7),
          Number(new URL(request.url).searchParams.get('attempts'))
        )
      );
    if (['/expire', '/after', '/before'].includes(path)) {
      const directory = env.DIRECTORY.getByName('friends');
      if (path === '/expire') await directory.expire();
      else await directory.fail(path.slice(1));
      return new Response();
    }
    return worker.fetch(request, env);
  },
};
