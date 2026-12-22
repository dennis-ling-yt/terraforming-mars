import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {readdir, readFile} from 'node:fs/promises';
import {createServer} from 'node:http';
import {extname, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import workerd from 'workerd';
import {bundle, configure, output} from './build.mjs';

export function serve(cwd, stdio = 'inherit') {
  // Own the runtime directly so signals and exit events reach the listener.
  return spawn(workerd.default, ['serve', 'local.capnp'], {cwd, stdio, env: {PATH: process.env.PATH}});
}

// Serve only the exported app. In particular, never serve the sibling database.
async function preview() {
  const root = resolve(output, '../pilot-web');
  const types = {'.html': 'text/html', '.js': 'text/javascript', '.png': 'image/png', '.jpg': 'image/jpeg', '.ttf': 'font/ttf'};
  const assets = new Map();
  for (const file of await readdir(root, {recursive: true, withFileTypes: true})) {
    const type = types[extname(file.name)];
    if (!type || !file.isFile()) continue;
    const path = resolve(file.parentPath, file.name);
    assets.set(path.slice(root.length), {path, type});
  }
  if (!assets.has('/index.html')) throw Error('Export the Expo pilot preview first.');
  const web = createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://127.0.0.1:8090');
      const file = assets.get(url.pathname === '/' ? '/index.html' : decodeURIComponent(url.pathname));
      if (file && req.method === 'GET') {
        const body = await readFile(file.path);
        res.writeHead(200, {'Content-Type': file.type, 'Cache-Control': 'no-store'});
        return res.end(body);
      }
    } catch { /* Missing or malformed asset. */ }
    res.writeHead(404);
    res.end();
  });
  web.listen(8090, '127.0.0.1');
  await once(web, 'listening');
  return web;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  process.umask(0o077);
  await bundle();
  await configure(output);
  const web = process.argv.includes('--preview') ? await preview() : undefined;
  const proc = serve(output, ['ignore', 'inherit', 'pipe']);
  proc.stderr.pipe(process.stderr);
  let ready = false;
  proc.stderr.on('data', chunk => {
    if (ready || !chunk.toString().includes('Listening on http://127.0.0.1:38789')) return;
    ready = true;
    if (web) console.log('Open http://127.0.0.1:8090 in two tabs to try both seats.');
    console.log('Use test accounts only. Alerts are simulated. Press Control+C to stop.');
  });
  for (const sig of ['SIGINT', 'SIGTERM']) process.once(sig, () => proc.kill(sig));
  proc.once('exit', code => {
    web?.close();
    process.exitCode = code ?? 0;
  });
}
