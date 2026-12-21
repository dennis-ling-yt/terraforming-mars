// Start explicitly for one approved device session only. The fixture, guest and
// observer stay on loopback. The Wi-Fi listener accepts the QA host seat only.
import {networkInterfaces} from 'node:os';
import {createServer} from 'node:http';
import {randomUUID} from 'node:crypto';
import {once} from 'node:events';
import {startPilot} from '../../cloudflare/test/stack.mjs';

const wifi = process.argv[2] === '--wifi';
if (!wifi && process.argv[2] !== '--simulator') throw Error('Choose --wifi or --simulator');
const addr = wifi ? networkInterfaces().en0?.find(a => a.family === 'IPv4' &&
  /^(10\.|192\.168\.|172\.(1[6-9]|2[0-9]|3[01])\.)/.test(a.address))?.address : '127.0.0.1';
if (!addr) throw Error('Expected private Wi-Fi on en0');
const stack = await startPilot({entry:'../tests/native/fixture.mjs'});
const post = async (path, data, authorization = '') => fetch(stack.url + path, {
  method:'POST', headers:{'Content-Type':'application/json', authorization},
  body:JSON.stringify(data), redirect:'error', signal:AbortSignal.timeout(10000),
});
let guest;
async function partner(path, data) {
  const r = await post(path, data, guest);
  if (!r.ok) throw Error('Guest setup failed');
  return r.json();
}

const routes = new Set(['/home', '/preferences', '/create', '/view', '/move', '/activity']);
let host, accepted = false, done = false;
const server = createServer(async (req, res) => {
  const reject = () => {res.writeHead(403); res.end();};
  try {
    const path = req.url;
    if (req.method !== 'POST' || req.headers.origin || !req.headers['content-type']?.startsWith('application/json') ||
        !(routes.has(path) || path === '/signup')) return reject();
    let raw = '';
    for await (const part of req) {
      raw += part;
      if (raw.length > 64000) return reject();
    }
    const data = JSON.parse(raw);
    if (path === '/signup') console.log('QA signup reached the Mac.');
    if (path === '/home' && !host) {
      res.writeHead(401, {'Content-Type':'application/json'});
      res.end(JSON.stringify({message:'Test session expired.'}));
      return;
    }
    if (path === '/signup') {
      if (data.name !== 'sol' || host) return reject();
    } else if (!host || req.headers.authorization !== host) return reject();
    const result = await post(path, data, req.headers.authorization);
    const response = await result.json();
    if (result.ok) {
      if (path === '/signup') {
        host = 'Bearer ' + response.token;
        console.log('QA signup accepted.');
      }
      if (path === '/create') await partner('/join', {id:response.id});
      if (path === '/move' && !accepted) {
        const opening = await partner('/view', {id:data.id});
        const responses = opening.waitingFor.options.map(o => ({
          type:'card', cards:o.cards.slice(0, o.min).map(c => c.name),
        }));
        await partner('/move', {id:data.id, requestId:opening.requestId, action:{type:'initialCards', responses}});
        accepted = true;
      }
      if (path === '/move') {
        const state = await (await fetch(stack.url + '/qa')).json();
        console.log('Accepted through decision', state.revision, 'oceans', state.oceans);
        if (state.revision === 6 && state.oceans === 2 && state.seat === 1) done = true;
      }
      if (path === '/activity' && done) console.log('Verified opening, two oceans, handoff and activity.');
    }
    res.writeHead(result.status, {'Content-Type':'application/json', 'Cache-Control':'no-store'});
    res.end(JSON.stringify(response));
  } catch {
    res.writeHead(500);
    res.end();
  }
});
async function stop() {
  server.close();
  server.closeAllConnections();
  await stack.close();
}
try {
  guest = 'Bearer ' + (await partner('/signup', {name:'luna', password:randomUUID()})).token;
  server.listen(wifi ? 38836 : 38835, addr);
  await once(server,'listening');
  console.log('QA partner ready', wifi ? 'on private Wi-Fi' : 'on loopback');
  for (const sig of ['SIGTERM','SIGINT']) process.once(sig, stop);
  setTimeout(stop, 15 * 60 * 1000).unref();
} catch {
  await stop();
  throw Error('Unable to start temporary QA partner');
}
