import gateway from '../worker.mjs';
import {getBehaviorExecutor} from '../../../src/server/behavior/BehaviorExecutor.ts';
export {Directory, Table} from '../worker.mjs';

// Say whether this process has set up the rules.
function ready() {
  try {
    return !!getBehaviorExecutor();
  } catch {
    return false;
  }
}

export default {
  fetch: (request, env) => new URL(request.url).pathname === '/ready' ? Response.json({ready: ready()}) : gateway.fetch(request, env),
};
