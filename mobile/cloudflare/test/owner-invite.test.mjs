import {test} from 'node:test';
import assert from 'node:assert/strict';
import {setInviteWord} from '../owner-invite.mjs';

test('the host changes the active word and sees it only after both capitalizations work', async () => {
  let old, next, probes = 0, shown = 0;
  await setInviteWord({
    request: async (url, options) => {
      if (url.endsWith('/health')) return Response.json({service:'mars-table', release:'beta-4'});
      const body = JSON.parse(options.body);
      assert.ok(!('password' in body));
      probes++;
      if (!old) old = body.invite;
      if (probes === 2) return Response.json({}, {status:403});
      if (probes > 2) assert.ok(body.invite.toLowerCase() === next);
      return Response.json({message:'Use a password of 12–128 characters.'}, {status:400});
    },
    publish: word => {
      assert.ok(/^[a-z]{4,5}$/.test(word) && word !== old);
      next = word;
    },
    pause: async () => {},
    display: word => {
      assert.ok(word === next && probes === 4);
      shown++;
    },
  });
  assert.equal(shown, 1);
});

test('the host never sees an unverified invite word', async () => {
  let shown = false;
  await assert.rejects(setInviteWord({
    request: async url => url.endsWith('/health')
      ? Response.json({service:'mars-table',release:'beta-4'})
      : Response.json({}, {status:403}),
    publish: () => {},
    pause: async () => {},
    display: () => { shown = true; },
  }), /Activation/);
  assert.equal(shown, false);
});
