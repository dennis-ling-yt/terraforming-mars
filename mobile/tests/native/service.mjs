import {startPilot} from '../../cloudflare/test/stack.mjs';
import {createHash} from 'node:crypto';

const scenario = process.argv[2];
const fixture = scenario === 'Alerts' ? 'alerts-worker' : scenario === 'Returning' ? 'returning' : 'fixture';
const stack = await startPilot({
  nativeDeal: scenario === 'Directors' ? 'directors' : scenario ? 'projects' : 'opening',
  port: 38835, entry: '../tests/native/' + fixture + '.mjs',
  inviteHash: scenario === 'Alerts' ? createHash('sha256').update('test').digest('hex') : undefined,
});
console.log('QA service ready on loopback');
for (const signal of ['SIGTERM', 'SIGINT']) process.once(signal, async () => {
  await stack.close();
  process.exit(0);
});
