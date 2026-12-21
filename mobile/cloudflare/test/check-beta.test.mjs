import {test} from 'node:test';
import assert from 'node:assert/strict';
import {checkBeta} from '../check-beta.mjs';

const live = {service: 'mars-table', release: 'expected'};
const headers = {'Cache-Control': 'no-store'};

test('the beta smoke check sends a single public health request with a timeout', async () => {
  let calls = 0;
  await checkBeta(live.release, async (url, options) => {
    calls++;
    assert.equal(url, 'https://mars-table-beta.dennislingyt.workers.dev/health');
    assert.deepEqual(Object.keys(options).sort(), ['redirect', 'signal']);
    assert.equal(options.redirect, 'error');
    assert.ok(options.signal instanceof AbortSignal);
    return Response.json(live, {headers});
  });
  assert.equal(calls, 1);
});

test('the check fails for stale, wrong, cacheable, unavailable and malformed responses', async () => {
  for (const response of [
    Response.json({...live, release: 'previous'}, {headers}),
    Response.json({...live, service: 'other'}, {headers}),
    Response.json(live),
    Response.json(live, {headers, status: 503}),
    new Response('unavailable', {headers}),
  ]) {
    await assert.rejects(checkBeta(live.release, async () => response));
  }
});
