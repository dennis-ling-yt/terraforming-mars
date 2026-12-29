// A local-only build. No Wrangler account, provider credentials or remote bindings.
import {build} from 'esbuild';
import {createHash} from 'node:crypto';
import {mkdir, readFile, writeFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {resolve} from 'node:path';
import {gameConfig} from '../src/game.ts';

export const root = fileURLToPath(new URL('.', import.meta.url));
export const output = resolve(root, '../.local/cloudflare');

// The rules consult the original loader for undo snapshots, maintenance and
// statistics. The pilot owns persistence, disables undo, and never starts those
// services. Fail on any new dependency on them instead of importing Node drivers.
const storageAdapters = {
  name: 'table-storage',
  setup(builder) {
    builder.onLoad({filter: /[\\/]src[\\/]server[\\/]database[\\/](GameLoader|Database)\.ts$/}, ({path}) => {
      const database = path.endsWith('Database.ts');
      return {contents: database
        ? 'export class Database { static getInstance() { return {saveGameResults() {}} } }'
        : 'export class GameLoader { static getInstance() { return {async saveGame(g) {g.lastSaveId++}, completeGame() {}, mark() {}} } }'};
    });
  },
};

// No table can hold a card from an expansion that `gameConfig` turns off. Leave those cards
// out: reading and compiling the Worker is most of the wait after a quiet period.
const {expansions} = gameConfig(['A', 'B'], false);
const cardManifests = {
  name: 'card-manifests',
  setup(builder) {
    builder.onLoad({filter: /[\\/]src[\\/]server[\\/]cards[\\/].*CardManifests?\.ts$/}, async ({path}) => {
      const source = await readFile(path, 'utf8');
      const manifests = [...source.matchAll(/^export const (\w+) = new ModuleManifest\(\{\s*module: '(\w+)'/gm)];
      if (!manifests.length) throw Error('No module name in ' + path);
      if (manifests.some(([,, module]) => module === 'base' || expansions[module] !== false)) return;
      return {loader: 'ts', contents: "import {ModuleManifest} from '../ModuleManifest';\n" +
        manifests.map(([, name, module]) => `export const ${name} = new ModuleManifest({module: '${module}'});`).join('\n')};
    });
  },
};

export async function bundle(dest = output, entry = 'worker.mjs') {
  await mkdir(dest, {recursive: true});
  const outfile = resolve(dest, 'worker.mjs');
  const {metafile, outputFiles: [{text}]} = await build({
    metafile: true,
    write: false,
    absWorkingDir: root,
    entryPoints: [entry],
    outfile,
    bundle: true,
    format: 'esm',
    platform: 'neutral',
    mainFields: ['module', 'main'],
    target: 'es2022',
    external: ['cloudflare:workers', 'node:crypto'],
    minify: true,
    plugins: [storageAdapters, cardManifests],
    define: {
      'process.env.SERVER_ID': 'undefined',
      'process.env.STATS_ID': 'undefined',
      'process.env.MAX_GAME_DAYS': 'undefined',
      'process.env.THROW_STATE_ERRORS': 'undefined',
    },
  });

  // Views kept on disk belong to the code that made them.
  await writeFile(outfile, text.replace('MARS_BUILD_ID', createHash('sha256').update(text).digest('hex')));
  return Object.keys(metafile.inputs);
}

export async function configure(dest, port = 38789, testStep, inviteHash, qaDelivery = false, resetHostHash, nativeDeal) {
  if (nativeDeal !== undefined && !['opening', 'projects', 'directors', 'shortfall', 'scoring'].includes(nativeDeal))
    throw Error('Unknown local native deal');
  if (resetHostHash !== undefined && !/^[a-f0-9]{64}$/.test(resetHostHash)) throw Error('Expected a host digest');
  if (inviteHash !== undefined && !/^[a-f0-9]{64}$/.test(inviteHash)) throw Error("Expected a test digest");
  if (testStep && !['prepare','verify'].includes(testStep)) throw Error('Unknown test stage');
  if (!Number.isInteger(port) || port < 1024 || port > 65535) throw Error('Invalid loopback port');
  if (qaDelivery && (!inviteHash || testStep)) throw Error('Expected isolated beta QA service');
  await mkdir(resolve(dest, 'data'), {recursive: true, mode: 0o700});
  await writeFile(resolve(dest, 'local.capnp'), `using Workerd = import "/workerd/workerd.capnp";
const local :Workerd.Config = (
  services = [
    (name = "mars", worker = (
      modules = [(name = "worker.mjs", esModule = embed "worker.mjs")],
      compatibilityDate = "2026-12-01",
      durableObjectNamespaces = [
        (className = "Directory", uniqueKey = "mars-directory", enableSql = true),
        (className = "Table", uniqueKey = "mars-table", enableSql = true)
      ],
      durableObjectStorage = (localDisk = "disk"),
      bindings = [
        ${nativeDeal ? '(name = "QA_NATIVE_DEAL", text = "' + nativeDeal + '"),' : ''}
        ${resetHostHash ? '(name = "MARS_RESET_HOST_HASH", text = "' + resetHostHash + '"),' : ''}
        ${qaDelivery ? '(name = "QA_DELIVERY", service = "qa-delivery"),' : ''}
        ${inviteHash ? '(name = "MARS_INVITE_HASH", text = "' + inviteHash + '"),' : '(name = "MARS_LOCAL", text = "pilot"),'}
        ${testStep ? '(name = "STEP", text = "' + testStep + '"),' : ''}
        (name = "DIRECTORY", durableObjectNamespace = (className = "Directory")),
        (name = "TABLE", durableObjectNamespace = (className = "Table"))
      ]
    )),
    ${qaDelivery ? '(name = "qa-delivery", external = (address = "unix:delivery.sock", http = ())),' : ''}
    (name = "disk", disk = (path = "data", writable = true))
  ],
  sockets = [${testStep ? '' : '(name = "http", address = "127.0.0.1:' + port + '", http = (), service = "mars")'}]
);
`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  await bundle();
  await configure(output);
}
