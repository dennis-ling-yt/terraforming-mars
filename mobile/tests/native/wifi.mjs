// Start explicitly for one approved device session only. The fixture, guest and
// observer stay on loopback. The Wi-Fi listener accepts the QA host seat only.
import {networkInterfaces} from 'node:os';
import {createServer} from 'node:http';
import {randomUUID} from 'node:crypto';
import {once} from 'node:events';
import {isIPv4} from 'node:net';
import {startPilot} from '../../cloudflare/test/stack.mjs';
import {projectTable} from './projects.mjs';
import {directorsTable} from './directors.mjs';

const wifi = process.argv[2] === '--wifi';
if (!wifi && process.argv[2] !== '--simulator') throw Error('Choose --wifi or --simulator');
const cases = new Map([
  ['opening', ['First landing', 'openingComplete']],
  ['projects', [projectTable, 'projectsComplete']],
  ['recovery', [projectTable, 'recoveryComplete']],
  ['shortfall', ['Director shortfall', 'shortfallComplete']],
  ['directors', [directorsTable, 'directorsComplete']],
  ['scoring', ['Last generation', 'scoringComplete']],
]);
const scenario = process.argv[3] ?? 'opening';
if (!cases.has(scenario)) throw Error('Unknown Wi-Fi scenario');
const recovery = scenario === 'recovery';
const [title, expected] = cases.get(scenario);
const privateAddress = ip => isIPv4(ip) && /^(10\.|192\.168\.|172\.(1[6-9]|2[0-9]|3[01])\.)/.test(ip);
const addr = wifi ? networkInterfaces().en0?.find(a => privateAddress(a.address))?.address : '127.0.0.1';
if (!addr) throw Error('Expected private Wi-Fi on en0');
const phone = wifi ? process.env.MARS_QA_PHONE_IP : addr;
if (wifi && (!privateAddress(phone) || phone === addr)) throw Error('Specify the approved iPhone private IPv4 address');
const stack = await startPilot({nativeDeal: recovery ? 'projects' : scenario, entry: recovery ? '../tests/native/wifi-recovery.mjs' : '../tests/native/wifi-worker.mjs'});
const post = async (path, data, authorization = '') => fetch(stack.url + path, {
  method:'POST', headers:{'Content-Type':'application/json', authorization},
  body:JSON.stringify(data), redirect:'error',
  // The change feed can wait 18s. Finish inside the app's 25s request budget.
  signal:AbortSignal.timeout(path === '/changes' ? 23000 : 10000),
});
let guest;
async function partner(path, data) {
  const r = await post(path, data, guest);
  if (!r.ok) throw Error('Guest setup failed');
  return r.json();
}

async function progress() {
  const r = await fetch(stack.url + '/qa', {signal: AbortSignal.timeout(10000)});
  if (!r.ok) throw Error('Unable to verify the planned decision');
  return r.json();
}

// Acknowledge the phone's own move with its original view. After the Mac
// plays, the user must still refresh to see the handoff, as in a real game.
async function handoff(id) {
  let state = await progress();
  for (let moves = 0; state.seat === 1; moves++) {
    if (scenario === 'opening' && state.revision === 6 && state.oceans === 2)
      return {...state, status: 'openingComplete'};
    if (moves >= 6 || !state.guestAction) throw Error('Unexpected guest sequence');
    const {requestId} = await partner('/view', {id});
    await partner('/move', {id, requestId, action: state.guestAction});
    const next = await progress();
    if (next.revision !== state.revision + 1) throw Error('Guest move did not advance');
    state = next;
  }
  if (state.status !== expected && !(state.status === 'turn' && state.seat === 0))
    throw Error('Wrong next decision');
  console.log('Verified through decision', state.revision);
  return state;
}

const routes = new Set(['/home', '/changes', '/preferences', '/create', '/view', '/preview', '/move', '/activity']);
if (recovery) routes.add('/login');
let recoveryStep = 'playing';
let offlineUntil = 0;
let host, table, creationTitle, guestJoined = false, done = false;
const server = createServer(async (req, res) => {
  const reject = () => {res.writeHead(403); res.end();};
  try {
    const path = req.url;
    if (req.socket.remoteAddress !== phone || req.method !== 'POST' || req.headers.origin ||
        !req.headers['content-type']?.startsWith('application/json') ||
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
    } else if (path === '/login') {
      if (data.name !== 'sol' || recoveryStep !== 'expired') return reject();
    } else if (!host || req.headers.authorization !== host) return reject();
    // Exercise both sides of a dropped reply. First lose an uncommitted
    // payment and one read. A second read must restore the original draft.
    const staged = data.action?.type === 'staged';
    const first = staged ? data.action.actions[0] : data.action;
    if (recovery && recoveryStep === 'playing' && path === '/move' && first?.response?.card === 'Asteroid') {
      recoveryStep = 'interrupted';
      res.destroy();
      return;
    }
    if (path === '/view' && recoveryStep === 'interrupted') {
      recoveryStep = 'retry';
      res.writeHead(503, {'Content-Type':'application/json', 'Cache-Control':'no-store'});
      res.end(JSON.stringify({message:'The table is still offline.'}));
      return;
    }
    if (path === '/move' && ['interrupted', 'retry'].includes(recoveryStep)) return reject();
    if (path === '/home' && recoveryStep === 'lost') {
      // Foregrounding can reconnect during launch. Keep the service down
      // for the entire outage, regardless of how many times iOS asks.
      offlineUntil = performance.now() + 5000;
      recoveryStep = 'offline';
    }
    if (path === '/home' && recoveryStep === 'offline' && performance.now() < offlineUntil) {
      console.log('Recovery lobby unavailable');
      res.writeHead(503, {'Content-Type':'application/json', 'Cache-Control':'no-store'});
      res.end(JSON.stringify({message:'Temporary outage'}));
      return;
    }
    if (path === '/create') {
      const generated = data.automatic === true && /^Mars [0-9A-F]{6}$/.test(data.title);
      if ((!generated && data.title !== title) || data.draft || data.open || data.computers?.length ||
          data.friends?.length !== 1 || data.friends[0] !== 'luna') return reject();
      creationTitle ??= data.title;
      if (creationTitle !== data.title) return reject();
    }
    if (path === '/changes' && data.id !== undefined && (!table || data.id !== table)) return reject();
    if (['/view', '/activity', '/preview', '/move'].includes(path) && (!table || data.id !== table)) return reject();
    if (['/move', '/preview'].includes(path) && done) return reject();
    // Leave the invitation visible until the host opens the game. The native
    // test checks the pending guest in the lobby before tapping Open.
    if (path === '/view' && !guestJoined) {
      await partner('/join', {id: table});
      guestJoined = true;
    }
    const result = await post(path, data, req.headers.authorization);
    const response = await result.json();
    if (path === '/home' && recoveryStep === 'offline' && result.status === 401) {
      console.log('Recovery session expired');
      recoveryStep = 'expired';
    }
    if (result.ok) {
      if (path === '/view' && recoveryStep === 'retry') {
        recoveryStep = 'restored';
        console.log('Verified fresh view before payment retry');
      }
      if (path === '/login') {
        host = 'Bearer ' + response.token;
        recoveryStep = 'resumed';
      }
      if (path === '/signup') {
        host = 'Bearer ' + response.token;
        console.log('QA signup accepted.');
      }
      if (path === '/create') table = response.id;
      // A staged payment already includes its target. The first fresh
      // view after sign-in must verify both without another phone move.
      if (path === '/move' || (path === '/view' && recoveryStep === 'resumed' && !done)) {
        const state = await handoff(table);
        if (recovery && state.revision === (staged ? 8 : 7) && recoveryStep === 'restored') {
          // The Worker accepted the Asteroid payment. Close only this
          // response socket, leaving the app uncertain about the result.
          recoveryStep = 'lost';
          console.log('Dropped committed payment reply');
          res.destroy();
          return;
        }
        // At revision 8 projectStep checks cash, titanium, heat, temperature
        // and both players' plants after the recovered target choice.
        done = recovery ? state.revision === 8 && recoveryStep === 'resumed' : state.status === expected;
        if (done && scenario !== 'opening') console.log('Verified', expected);
      }
      if (path === '/activity' && done && scenario === 'opening')
        console.log('Verified opening, two oceans, handoff and activity.');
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
  console.log('QA partner ready', wifi ? 'on private Wi-Fi' : 'on loopback', scenario);
  for (const sig of ['SIGTERM','SIGINT']) process.once(sig, stop);
  setTimeout(stop, 15 * 60 * 1000).unref();
} catch {
  await stop();
  throw Error('Unable to start temporary QA partner');
}
