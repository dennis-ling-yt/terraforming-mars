import {resetPage} from './reset-page.mjs';
import {authorizedHost, resetKey} from './passwords.mjs';
import {check, respond, unwrap} from './protocol.mjs';
import {download, pilot, releases} from './updates.mjs';
import {inviteWord, normalizeInvite} from '../src/invite.ts';
export {Directory} from './directory.mjs';
export {Table} from './table.mjs';

async function readBody(request) {
  check(request.method === 'POST' && request.headers.get('content-type')?.split(';')[0].trim() === 'application/json',
    'JSON POST required.');
  const decoder = new TextDecoder();
  let size = 0, text = '';
  for await (const chunk of request.body ?? []) {
    size += chunk.byteLength;
    check(size <= 64000, 'Request too large.', 413);
    text += decoder.decode(chunk, {stream: true});
  }
  let body;
  try { body = JSON.parse(text + decoder.decode()); } catch { check(false, 'Invalid body.'); }
  check(body && typeof body === 'object' && !Array.isArray(body), 'Invalid body.');
  return body;
}

export default {
  async fetch(request, env) {
    const headers = new Headers({'Cache-Control': 'no-store'});
    const origin = request.headers.get('origin');
    if (origin === 'http://127.0.0.1:8090') {
      headers.set('Access-Control-Allow-Origin', origin);
      headers.set('Access-Control-Allow-Headers', 'authorization,content-type');
      headers.set('Access-Control-Allow-Methods', 'POST, OPTIONS');

      // The app sets its clock by this.
      headers.set('Access-Control-Expose-Headers', 'Date');
    }
    if (request.method === 'OPTIONS') return new Response(null, {status: 204, headers});
    const path = new URL(request.url).pathname;
    if (path === '/reset' && ['GET', 'HEAD'].includes(request.method)) return resetPage(request.method);
    if (['GET', 'HEAD'].includes(request.method) && path === '/join') {
      headers.set('Referrer-Policy', 'no-referrer');
      headers.set('Content-Security-Policy', "default-src 'none'");
      return new Response(request.method === 'HEAD' ? null :
        'Open the original link in Terraformars or paste it into My games. Sign in before joining.', {headers});
    }
    if (path === '/.well-known/apple-app-site-association' && env.MARS_APP_ID && request.method === 'GET') {
      return Response.json({applinks:{details:[{appIDs:[env.MARS_APP_ID], components:[{'/':'/join'}]}]}}, {headers});
    }
    if (path === '/ios/releases') return releases(request, env);
    if (path === '/ios/plan' || path === '/ios/publish') return pilot(request, env);
    if (!origin && request.method === 'GET' && path.startsWith('/ios/')) {
      return download(request, env);
    }
    const {status, data} = await respond(async () => {
      if (path === '/health' && request.method === 'GET') {
        return {service: 'mars-table', release: env.MARS_RELEASE ?? 'local'};
      }
      if (path.startsWith('/reset/')) {
        headers.delete('Access-Control-Allow-Origin');
        headers.set('Cache-Control', 'private, no-store');
        check(resetKey(env.MARS_RESET_HOST_HASH), 'Password recovery is unavailable.', 503);
        if (path === '/reset/issue' || path === '/reset/revoke') {
          const token = request.headers.get('Authorization')?.match(/^Bearer ([0-9a-f]{64})$/)?.[1];
          check(!origin && await authorizedHost(token, env.MARS_RESET_HOST_HASH), 'Host authorization required.', 403);
          const {name, hash} = await readBody(request);
          return unwrap(await env.DIRECTORY.getByName('friends').manageReset(path.slice(7), name, hash));
        }
        check(path === '/reset/details' || path === '/reset/save', 'Unknown route.', 404);
        check(!origin || origin === new URL(request.url).origin, 'Origin unavailable.', 403);
      } else {
        check(!origin || headers.has('Access-Control-Allow-Origin'), 'Origin unavailable.', 403);
      }
      if (path === '/ios/grant') headers.set('Cache-Control', 'private, no-store');
      const body = await readBody(request);
      const token = request.headers.get('Authorization')?.match(/^Bearer (\S+)$/)?.[1] ?? '';
      let invite;
      if (path === '/signup' && env.MARS_LOCAL !== 'pilot') {
        const code = normalizeInvite(body.invite);
        delete body.invite;
        if (code) {
          const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(code))).toHex();
          // Read the binding from this deployment, not from a long-lived object.
          if (hash === env.MARS_INVITE_HASH) {
            invite = inviteWord(code) ? {kind: 'word'} : {kind: 'single', hash};
          }
        }
      }
      const address = request.headers.get('CF-Connecting-IP') ?? 'local';
      const users = path === '/ios/grant' && env.MARS_UPDATES && !env.MARS_LOCAL ? env.MARS_UPDATE_USERS : undefined;
      return unwrap(await env.DIRECTORY.getByName('friends').request(path, token, body, address, invite, users));
    });
    return Response.json(data, {status, headers});
  },
};
