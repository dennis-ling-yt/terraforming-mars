import gateway, {Table as Game} from '../worker.mjs';
import {getBehaviorExecutor} from '../../../src/server/behavior/BehaviorExecutor.ts';
export {Directory} from '../worker.mjs';

let held = false;

export class Table extends Game {
  prepareSoon() {
    if (!held) super.prepareSoon();
  }
}

// Say whether this process has set up the rules.
function ready() {
  try {
    return !!getBehaviorExecutor();
  } catch {
    return false;
  }
}

export default {
  async fetch(request, env) {
    if (new URL(request.url).pathname !== '/ready') return gateway.fetch(request, env);
    ({held = held} = await request.json());
    return Response.json({ready: ready()});
  },
};
