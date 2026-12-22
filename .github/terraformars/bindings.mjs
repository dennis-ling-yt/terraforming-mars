import {readFileSync, writeFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {authorize} from './release.mjs';

function checkObjects(bindings) {
  for (const name of ['Directory', 'Table']) {
    const object = bindings.find(item => item.name === name.toUpperCase());
    if (object?.class_name !== name || (object.script_name && object.script_name !== 'mars-table-beta')) {
      throw Error('Check Durable Object targets');
    }
  }
}

export function checkBindings(bindings, namespace, env, after = false) {
  const find = name => bindings.find(binding => binding.name === name);
  checkObjects(bindings);
  for (const name of ['DIRECTORY', 'TABLE']) {
    if (find(name)?.type !== 'durable_object_namespace') throw Error('Check Durable Object bindings');
  }
  const kv = find('MARS_UPDATES');
  const adding = !after && env.BIND_UPDATES === 'true';
  if (!namespace && !kv && !adding) return;
  if (!/^[a-f0-9]{32}$/.test(namespace) || find('MARS_UPDATE_USERS')?.type !== 'secret_text') {
    throw Error('Check the protected update namespace and Worker membership secret');
  }
  if (adding) {
    if (kv || !authorize('review', env)) throw Error('Owner approval required for a missing binding');
  } else if (kv?.type !== 'kv_namespace' || kv.namespace_id !== namespace) {
    throw Error('Refusing to replace, remove or unexpectedly add the update binding');
  }
}

export function render(config, namespace) {
  checkObjects(config.durable_objects.bindings);
  if (config.name !== 'mars-table-beta' || config.kv_namespaces) throw Error('Unexpected Worker config');
  return namespace ? {...config, kv_namespaces: [{binding: 'MARS_UPDATES', id: namespace}]} : config;
}

async function activeBindings() {
  const {CLOUDFLARE_ACCOUNT_ID: account, CLOUDFLARE_API_TOKEN: token} = process.env;
  if (!/^[a-f0-9]{32}$/.test(account) || !token) throw Error('Missing Worker access');
  async function get(path) {
    const url = 'https://api.cloudflare.com/client/v4/accounts/' + account + '/workers/scripts/mars-table-beta/';
    const res = await fetch(url + path, {headers: {Authorization: 'Bearer ' + token},
      redirect: 'error', signal: AbortSignal.timeout(15000)});
    if (!res.ok) throw Error('Cannot inspect deployment');
    const data = await res.json();
    if (!data.success) throw Error('Cannot inspect bindings');
    return data.result;
  }
  const {deployments} = await get('deployments');
  const versions = deployments[0].versions;
  const id = versions[0].version_id;
  if (versions.length !== 1 || versions[0].percentage !== 100 || !/^[0-9a-f-]{36}$/.test(id)) {
    throw Error('Expected a single active Worker version');
  }
  return (await get('versions/' + id)).resources.bindings;
}

export async function verifyBindings(read, namespace, env, delay = 5000) {
  for (let attempt = 1; ; attempt++) {
    try {
      return checkBindings(await read(), namespace, env, true);
    } catch (error) {
      if (attempt === 6) throw error;
      await new Promise(resolve => setTimeout(resolve, delay));
    }
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const namespace = process.env.MARS_KV_NAMESPACE;
  if (process.argv[2] === 'verify') {
    await verifyBindings(activeBindings, namespace, process.env);
  } else {
    checkBindings(await activeBindings(), namespace, process.env);
    const path = 'wrangler.beta.jsonc';
    const config = render(JSON.parse(readFileSync(path)), namespace);
    if (namespace) writeFileSync(path, JSON.stringify(config));
  }
}
