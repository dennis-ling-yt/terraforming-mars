import worker, {Directory as Accounts} from '../worker.mjs';
export {Table} from '../worker.mjs';

const files = {
  async get(key, type) {
    if (key === 'terraformars-ios-9/manifest') return {manifest: '{"runtimeVersion":"terraformars-ios-7"}', signature: 'signed'};
    if (key === 'terraformars-ios-7/manifest' && type === 'json') {
      const asset = {hash: 'c'.repeat(43), key: 'e'.repeat(64), url: this.origin + '/ios/' + 'a'.repeat(64)};
      return {manifest: JSON.stringify({id: '65354c31-5970-433c-afb1-e331af061765', runtimeVersion: 'terraformars-ios-7', launchAsset: asset, assets: []}), signature: 'signed'};
    }
    if (key === 'terraformars-ios-7/' + 'a'.repeat(64)) return new Response('asset').body;
    if (key.endsWith('b'.repeat(64))) throw Error('quota');
    return null;
  },
};

export class Directory extends Accounts {
  expire() {
    for (const record of this.grants.values()) record.expires = Date.now();
  }
}

export default {
  async fetch(request, env) {
    if (new URL(request.url).pathname === '/expire') {
      await env.DIRECTORY.getByName('friends').expire();
      return new Response();
    }
    if (request.headers.has('x-test-disabled')) return worker.fetch(request, env);
    if (new URL(request.url).pathname === '/ios/publish') {
      const signer = {fetch: async (url, init) => {
        const valid = url === 'https://signer.internal/pilot' && init.method === 'POST' && !init.body &&
          init.headers.Authorization === 'Bearer local.test.fixture';
        return valid ? Response.json({revision: 1}) : new Response(null, {status: 403});
      }};
      return worker.fetch(request, {...env, MARS_UPDATES: files, MARS_UPDATE_USERS: 'river', OTA_SIGNER: signer});
    }
    if (new URL(request.url).pathname === '/ios/releases') {
      const signer = {fetch: async (url, init) => {
        if (url !== 'https://signer.internal/releases' || Object.keys(init.headers).length !== 2) return new Response(null,{status:403});
        return Response.json({revision:1, internal:'private', packageDigest:await new Response(init.body).text()});
      }};
      return worker.fetch(request, {...env, MARS_UPDATES:files, MARS_UPDATE_USERS:'*', OTA_SIGNER:signer});
    }
    const users = request.headers.has('x-test-friends') ? '*' : request.headers.has('x-test-revoke') ? 'another' : 'river';
    return worker.fetch(request, {...env, MARS_UPDATES: {...files, origin: new URL(request.url).origin}, MARS_UPDATE_USERS: users});
  },
};
