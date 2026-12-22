import {Table as Game} from '../worker.mjs';
export {default, Directory} from '../worker.mjs';

// Hold snapshots across a commit, then lose the table's reply to Directory.
export class Table extends Game {
  committed = Promise.withResolvers();
  held = 0;

  async seat(path, name, profile, body) {
    const result = await super.seat(path, name, profile, body);
    if (path === '/summary' && result.data.game.title === 'Unavailable') return {status: 500, data: {}};
    if (path === '/summary' || (path === '/view' && body.hold)) {
      this.held++;
      await this.committed.promise;
    }
    if (path === '/move' && result.status === 200) {
      this.committed.resolve();
      return {status: 500, data: {}};
    }
    if (path === '/view' && body.probe) result.data.held = this.held;
    return result;
  }
}
