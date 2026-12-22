// Run with Node 26. Start only loopback listeners, using separate development state.
import {spawn} from 'node:child_process';
import {mkdirSync, existsSync, realpathSync, symlinkSync} from 'node:fs';
import {relative, resolve} from 'node:path';
import {service} from '../server/index.mjs';

process.umask(0o077);
const mobileRoot = resolve(import.meta.dirname, '..');
const engineRoot = resolve(mobileRoot, '..');
const path = resolve(engineRoot, 'build/src/server/server.js');
if (!existsSync(path) || !existsSync(resolve(engineRoot, 'build/index.html'))) {
  throw Error('Build the engine first with npm run build in the repository root.');
}
const cwd = resolve(mobileRoot, '.local');
mkdirSync(cwd, {recursive: true});
// The engine resolves its web assets and SQLite database relative to its working directory.
// Share the built files while keeping the mobile database separate from the web server's.
for (const dir of ['build', 'assets']) {
  const source = resolve(engineRoot, dir);
  const link = resolve(cwd, dir);
  if (!existsSync(link)) {
    if (process.platform === 'win32') symlinkSync(source, link, 'junction');
    else symlinkSync(relative(cwd, source), link, 'dir');
  }
  if (realpathSync(link) !== realpathSync(source)) {
    throw Error('Unexpected asset directory at ' + link);
  }
}
const HOST = '127.0.0.1';
const PORT = String(Number(process.env.ENGINE_PORT || 38786));
const proc = spawn(process.execPath, [path], {
  cwd,
  env: {PATH: process.env.PATH, HOST, PORT},
  stdio: ['ignore', 'pipe', 'ignore'],
});
const {server} = service({
  filename: resolve(cwd, 'mobile.sqlite'),
  engine: 'http://' + HOST + ':' + PORT,
});
let started = false,
  stopping = false;
function stop(code) {
  if (stopping) return;
  stopping = true;
  process.exitCode = code;
  server.closeAllConnections();
  server.close();
  if (proc.exitCode === null && proc.signalCode === null) proc.kill();
}
const timer = setTimeout(() => {
  console.error('Game startup timed out.');
  stop(1);
}, 20000);
proc.stdout.on('data', (buf) => {
  if (!started && String(buf).includes('Server is ready.')) {
    started = true;
    clearTimeout(timer);
    server.listen(38787, HOST, () =>
      console.log('Terraformars is ready on loopback. Press Ctrl+C to stop.'),
    );
  }
});
proc.on('exit', () => {
  clearTimeout(timer);
  if (!stopping) {
    console.error('Game server stopped. Check the Node version and engine build.');
    stop(1);
  }
});
server.on('error', (err) => {
  console.error('Could not start the account service:', err.code);
  stop(1);
});
process.on('SIGTERM', () => stop(0));
process.on('SIGINT', () => stop(0));
