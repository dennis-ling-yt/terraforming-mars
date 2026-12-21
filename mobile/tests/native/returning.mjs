// Only the returning simulator pair loads this entry. Move the isolated
// service clock once, after the payment commits and before the target choice.
import {Directory as Accounts} from './fixture.mjs';
export {default, Table} from './fixture.mjs';

const clock = Date.now;
let elapsed = 0;
Date.now = () => clock() + elapsed;

export class Directory extends Accounts {
  async route(path, token, body, address, invite) {
    const result = await super.route(path, token, body, address, invite);
    if (path === '/move' && body.action.response?.card === 'Asteroid') {
      elapsed = 31 * 86400000;
    }
    if (path === '/home' && elapsed) {
      const expected = {sol: 12, luna: 24};
      if (result.reminder !== expected[result.name]) throw Error('Reminder changed after sign-in');
    }
    return result;
  }
}
