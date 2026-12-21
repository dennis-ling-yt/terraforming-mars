// Local measurement only. Both clients talk to the same temporary TLS listener.
// No Apple credentials, device registration, deployment, or system trust changes.
import {strict as assert} from 'node:assert';
import {execFile} from 'node:child_process';
import {once} from 'node:events';
import {generateKeyPairSync} from 'node:crypto';
import {createAPNs} from '../../server/apns.mjs';
import {payload} from '../../server/turns.mjs';
import {mkdtemp, readFile, rm, writeFile} from 'node:fs/promises';
import {connect, createSecureServer} from 'node:http2';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {promisify} from 'node:util';
import workerd from 'workerd';

const run = promisify(execFile);
const dir = await mkdtemp(join(tmpdir(), 'mars-transport-'));
const sockets = new Set();
const received = new Map();
const testMessage = payload('00'.repeat(32), 'test-table', 'turn');
const path = '/3/device/' + testMessage.token;
const serialized = JSON.stringify(testMessage.body);
let server;
try {
  // Pin the disposable listener certificate solely in the two clients below.
  await run('openssl', [
    'req', '-x509', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:prime256v1',
    '-nodes', '-days', '1', '-subj', '/CN=localhost', '-addext', 'subjectAltName=DNS:localhost,IP:127.0.0.1',
    '-keyout', 'test.key', '-out', 'test.pem',
  ], {cwd: dir});
  const cert = await readFile(join(dir, 'test.pem'));
  const key = await readFile(join(dir, 'test.key'));
  server = createSecureServer({cert, key, allowHTTP1: true, minVersion: 'TLSv1.2'}, async (req, res) => {
    let body = '';
    for await (const chunk of req) body += chunk;
    const client = req.headers.authorization ? 'sender' : 'worker';
    received.set(client, {
      version: req.httpVersion, tls: req.socket.getProtocol(),
      alpn: req.socket.alpnProtocol || 'none', method: req.method, body,
      topic: req.headers['apns-topic'], pushType: req.headers['apns-push-type'],
      correctPath: req.url === path,
    });
    res.writeHead(200);
    res.end();
  });
  server.on('connection', socket => {
    sockets.add(socket);
    socket.on('close', () => sockets.delete(socket));
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const url = 'https://127.0.0.1:' + server.address().port;
  // Exercise the existing APNs adapter, overriding only the connection target.
  // Use an ephemeral test key. The listener never logs any request headers.
  const provider = createAPNs({
    environment: 'development', bundleId: 'example.table',
    privateKey: generateKeyPairSync('ec', {namedCurve: 'prime256v1'}).privateKey,
    teamId: 'T'.repeat(10), keyId: 'K'.repeat(10),
    dial: (_host, options) => connect(url, {...options, ca: cert, servername: 'localhost'}),
  });
  try {
    assert.deepEqual(await provider.send(testMessage), {result: 'accepted'});
  } finally {
    provider.close();
  }
  assert.equal(received.get('sender')?.version, '2.0');

  await writeFile(join(dir, 'worker.mjs'), `
    export default {
      async test() {
        const r = await fetch("${url}${path}", {
          method: "POST", body: ${JSON.stringify(serialized)}, redirect: "manual",
          headers: {"content-type":"application/json", "apns-topic":"example.table", "apns-push-type":"alert"},
          signal: AbortSignal.timeout(5000),
        });
        if (r.status !== 200) throw Error("Unexpected local response");
      }
    };
  `);
  await writeFile(join(dir, 'test.capnp'), `
    using Workerd = import "/workerd/workerd.capnp";
    const config :Workerd.Config = (
      services = [
        (name = "probe", worker = (
          modules = [(name = "worker.mjs", esModule = embed "worker.mjs")],
          compatibilityDate = "2026-12-01",
          globalOutbound = "local"
        )),
        (name = "local", network = (allow = ["127.0.0.1/32"],
          tlsOptions = (trustedCertificates = [embed "test.pem"])))
      ]
    );`);
  await run(workerd.default, ['test', 'test.capnp'], {cwd: dir, timeout: 12000, env: {PATH: process.env.PATH}});
  for (const [id, name] of [['sender', 'Existing Node APNs sender'], ['worker', 'Local Worker fetch']]) {
    const request = received.get(id);
    assert.equal(request?.method, 'POST');
    assert.equal(request.correctPath, true);
    assert.equal(request.topic, 'example.table');
    assert.equal(request.pushType, 'alert');
    assert.equal(request.body, serialized);
    console.log(name + ' → HTTP/' + request.version + ', ' + request.tls + ', ALPN ' + request.alpn);
  }
  const h2 = received.get('worker').version === '2.0';
  console.log('Local Worker fetch meets the APNs HTTP/2 requirement: ' + (h2 ? 'yes' : 'no'));
  console.log('Hosted Worker behavior and phone delivery remain untested.');
  if (!h2 && process.argv.includes('--require-http2')) process.exitCode = 1;
} finally {
  server?.close();
  for (const socket of sockets) socket.destroy();
  await rm(dir, {recursive: true, force: true});
}
