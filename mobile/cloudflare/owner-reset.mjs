// Host-only Mac utility. Neither the host key nor player links go to stdout.
import {createHash, randomBytes} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {mkdirSync, readFileSync, lstatSync, writeFileSync} from 'node:fs';
import {homedir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';

const origin = 'https://mars-table-beta.dennislingyt.workers.dev';
const folder = join(homedir(), 'Library', 'Application Support', 'Terraformars');
const file = join(folder, 'reset-host');
const hash = input => createHash('sha256').update(input).digest('hex');
const random = () => randomBytes(32).toString('hex');

function hostKey() {
  const stat = lstatSync(file);
  if (!stat.isFile() || stat.uid !== process.getuid() || (stat.mode & 0o077)) throw Error();
  const value = readFileSync(file, 'utf8');
  if (!/^[a-f0-9]{64}$/.test(value)) throw Error();
  return value;
}

// Explicit, one-time provisioning. Ordinary issuance never calls Wrangler.
function setup() {
  const env = {...process.env, CI:'1', WRANGLER_SEND_METRICS:'false'};
  // Use the active Wrangler login. Confirm this is an existing deployment
  // before provisioning anything on the Mac or in Cloudflare.
  const check = spawnSync('wrangler', ['deployments','list','--name','mars-table-beta','--json'], {
    env, encoding:'utf8', stdio:['ignore','pipe','ignore'], timeout:30000,
  });
  if (check.status !== 0 || !JSON.parse(check.stdout)?.length) throw Error();
  mkdirSync(folder, {recursive: true, mode: 0o700});
  try {
    writeFileSync(file, random(), {mode: 0o600, flag: 'wx'});
  } catch (e) {
    if (e.code !== 'EEXIST') throw e;
  }
  const result = spawnSync('wrangler', ['secret','put','MARS_RESET_HOST_HASH','--name','mars-table-beta'], {
    input: hash(hostKey()) + '\n', stdio: ['pipe','ignore','ignore'], timeout: 120000,
    env,
  });
  if (result.status !== 0) throw Error();
  console.log('Reset authorization configured. Keep this Mac’s host key private.');
}

function copy(link) {
  const result = spawnSync('/usr/bin/pbcopy', [], {input: link, stdio:['pipe','ignore','ignore'], timeout: 5000});
  if (result.status !== 0) throw Error();
}

export async function manage(action, input, {request = fetch, key = hostKey, clipboard = copy} = {}) {
  if (!['issue', 'revoke'].includes(action) || !/^[a-z0-9_]{3,20}$/i.test(input ?? '')) throw Error();
  const name = input.toLowerCase();
  const code = action === 'issue' ? random() : undefined;
  const response = await request(origin + '/reset/' + action, {
    method: 'POST', redirect: 'error', signal: AbortSignal.timeout(15000),
    headers: {'Content-Type':'application/json', 'Authorization':'Bearer ' + key()},
    body: JSON.stringify({name, hash: code ? hash(code) : undefined}),
  });
  if (!response.ok) throw Error();
  const result = await response.json();
  if (result.name !== name) throw Error();
  if (code) {
    if (!Number.isSafeInteger(result.expires) || result.expires <= Date.now()) throw Error();
    clipboard(origin + '/reset#' + code);
    return 'Link copied for @' + name + '. Share privately. Expires ' + new Date(result.expires).toLocaleString() + '.';
  }
  return 'No active link for @' + name + '.';
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [action, name, ...extra] = process.argv.slice(2);
  try {
    if (action === 'setup' && !name) setup();
    else if (['issue', 'revoke'].includes(action) && name && !extra.length) console.log(await manage(action, name));
    else throw Error();
  } catch {
    console.error('Reset operation not confirmed. Check setup, username and connection. Reissue to replace a lost link.');
    process.exitCode = 1;
  }
}
