import {startPilot} from '../../cloudflare/test/stack.mjs';
const stack = await startPilot({port:38835, entry:'../tests/native/fixture.mjs'});
console.log('QA service ready on loopback');
for (const signal of ['SIGTERM', 'SIGINT']) process.once(signal, async () => {
  await stack.close();
  process.exit(0);
});
