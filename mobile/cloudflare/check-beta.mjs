// A read-only smoke check. Never send credentials or follow a redirect.
import {readFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';

export async function checkBeta(release, request = fetch) {
  const response = await request('https://mars-table-beta.dennislingyt.workers.dev/health', {
    redirect: 'error', signal: AbortSignal.timeout(10000),
  });
  if (response.status !== 200) throw Error('Health check returned HTTP ' + response.status);
  if (response.headers.get('cache-control') !== 'no-store') throw Error('Unexpected health cache policy');
  const data = await response.json();
  if (data.service !== 'mars-table' || !release || data.release !== release) {
    throw Error('Unexpected service or release');
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const config = JSON.parse(await readFile(new URL('./wrangler.beta.jsonc', import.meta.url), 'utf8'));
  const release = config.vars.MARS_RELEASE;
  await checkBeta(release);
  console.log('Terraformars ' + release + ' health check passed.');
}
