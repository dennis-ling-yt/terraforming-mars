import {startPilot} from '../../cloudflare/test/stack.mjs';
const entry = process.argv[2] === 'Returning' ? '../tests/native/returning.mjs' : '../tests/native/fixture.mjs';
const stack = await startPilot({port:38835, entry});
console.log('QA service ready on loopback');
for (const signal of ['SIGTERM', 'SIGINT']) process.once(signal, async () => {
  await stack.close();
  process.exit(0);
});
