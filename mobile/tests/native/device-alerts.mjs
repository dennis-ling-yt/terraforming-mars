// Operator-controlled QA partner. No startup path plays a phone move, changes
// the system clock, or contacts Apple. The phone never gets a control route.
import {createHash, randomUUID, X509Certificate} from 'node:crypto';
import {once} from 'node:events';
import {readFileSync} from 'node:fs';
import {createServer} from 'node:http';
import {createServer as httpsServer} from 'node:https';
import {isIPv4} from 'node:net';
import {networkInterfaces} from 'node:os';
import {createInterface} from 'node:readline';
import {pathToFileURL} from 'node:url';
import {startPilot} from '../../cloudflare/test/stack.mjs';
import {configuredAPNs, validDevice} from '../../server/apns.mjs';
import {payload, quiet} from '../../server/turns.mjs';

const bundleId = 'com.dennisling.marstable.qa';
const topic = {bundleId, environment: 'development'};
const hour = 3600000;
const start = Date.UTC(2099, 0, 1, 12);
const routes = new Set(['/signup', '/login', '/home', '/logout', '/preferences', '/device',
  '/view', '/join', '/move', '/mute', '/activity']);
const tableRoutes = new Set(['/view', '/join', '/move', '/mute', '/activity']);

function check(ok, message) {
  if (!ok) throw Error(message);
}

async function json(req) {
  const parts = [];
  let length = 0;
  for await (const part of req) {
    length += part.length;
    check(length <= 64000, 'Request too large');
    parts.push(part);
  }
  return JSON.parse(Buffer.concat(parts).toString());
}

function reply(res, status, body) {
  res.writeHead(status, {'Content-Type': 'application/json', 'Cache-Control': 'no-store'});
  res.end(JSON.stringify(body));
}

function privateIP(address) {
  return isIPv4(address) && /^(10\.|192\.168\.|172\.(1[6-9]|2[0-9]|3[01])\.)/.test(address);
}

function phoneServer(handler) {
  const {MARS_QA_PHONE_IP: phone, MARS_QA_MAC_IP: mac, MARS_QA_HOSTNAME: hostname,
    MARS_QA_TLS_CERT: certificate, MARS_QA_TLS_KEY: key} = process.env;
  check(privateIP(phone) && privateIP(mac) && phone !== mac, 'Expected two private IPv4 addresses');
  check(Object.values(networkInterfaces()).flat().some(i => i.address === mac && !i.internal),
    'Expected the Mac Wi-Fi address');
  const cert = readFileSync(certificate);
  check(hostname && new X509Certificate(cert).checkHost(hostname), 'QA HTTPS hostname mismatch');
  const server = httpsServer({cert, key: readFileSync(key), minVersion: 'TLSv1.2'}, (req, res) => {
    if (req.socket.remoteAddress !== phone || req.headers.host !== hostname + ':38837') {
      return reply(res, 403, {});
    }
    return handler(req, res);
  });
  return {server, address: mac, port: 38837};
}

function sandbox() {
  return configuredAPNs({
    MARS_ENABLE_APNS: 'yes', MARS_APNS_ENVIRONMENT: topic.environment, MARS_APNS_BUNDLE_ID: bundleId,
    MARS_APNS_KEY_PATH: process.env.MARS_QA_APNS_KEY_PATH, MARS_APNS_KEY_ID: process.env.MARS_QA_APNS_KEY_ID,
    MARS_APNS_TEAM_ID: process.env.MARS_QA_TEAM_ID,
  });
}

// One private socket in the temporary workerd directory. Only an explicitly
// armed command can consume one send. Never forward arbitrary payloads.
function deliveryGate(send) {
  let permit;
  const used = new Set();
  const server = createServer(async (req, res) => {
    try {
      const incoming = await json(req);
      const ticket = permit;
      check(req.method === 'POST' && req.url === '/send' && ticket && !ticket.attempted, 'Not armed');
      const expected = payload(ticket.token, ticket.table, ticket.kind);
      check(incoming.token === ticket.token && incoming.table === ticket.table &&
        JSON.stringify(incoming.body) === JSON.stringify(expected.body), 'Wrong QA delivery');
      ticket.attempted = true;
      used.add(ticket.kind);
      ticket.result = await send(expected);
      reply(res, 200, ticket.result);
    } catch {
      reply(res, 403, {});
    }
  });
  return {
    server,
    async fire(kind, table, token, run) {
      check(!permit && token && !used.has(kind), 'No active device or this send was already attempted');
      const ticket = {kind, table, token};
      permit = ticket;
      try {
        await run();
        check(ticket.result?.result === 'accepted', 'No confirmed provider acceptance. Stop and inspect.');
      } finally {
        permit = undefined;
      }
    },
  };
}

export async function partner({physical = false} = {}) {
  const invite = 'test'; // Only a disposable local fixture.
  const host = {name: 'sol', password: randomUUID()};
  let stack, server, provider, hostToken, id, phoneToken;
  let at = start, expired = false, closed = false, turnAccepted = false;
  const gate = deliveryGate(async message => {
    if (!physical) return {result: 'accepted'};
    provider ??= sandbox();
    return provider.send(message);
  });

  async function post(path, body = {}, authorization = '') {
    const r = await fetch(stack.url + path, {
      method: 'POST', headers: {'Content-Type': 'application/json', authorization},
      body: JSON.stringify(body), signal: AbortSignal.timeout(18000), redirect: 'error',
    });
    return {status: r.status, data: await r.json()};
  }
  async function call(path, body, authorization = '') {
    const {status, data} = await post(path, body, authorization);
    check(status === 200, 'Local QA request failed');
    return data;
  }
  const hostAPI = (path, body) => call(path, body, 'Bearer ' + hostToken);
  async function move(action) {
    const {requestId, waitingFor} = await hostAPI('/view', {id});
    check(requestId && waitingFor, 'Partner has no decision');
    await hostAPI('/move', {id, requestId, action});
  }
  const cards = (...cards) => ({type: 'card', cards});
  async function prepareGame() {
    const table = await hostAPI('/create', {title: 'Orbital exchange', friends: ['luna'], requestId: randomUUID()});
    id = table.id;
    await move({type: 'initialCards', responses: [
      cards('Helion'), cards('Supply Drop', 'Mohole'), cards('Asteroid', 'Space Elevator', 'Mine'),
    ]});
  }

  const servePhone = async (req, res) => {
    const path = req.url;
    const reject = () => reply(res, 403, {message: 'Unavailable in this QA session.'});
    try {
      if (req.method !== 'POST' || req.headers.origin || !routes.has(path) ||
          req.headers['content-type']?.split(';')[0] !== 'application/json') return reject();
      const body = await json(req);
      if (['/signup', '/login'].includes(path) && !['luna', 'terra'].includes(body.name)) return reject();
      if (tableRoutes.has(path) && (!id || body.id !== id)) return reject();
      if (path === '/device' && body.device !== null && !validDevice(body.device, topic)) return reject();
      const {status, data} = await post(path, body, req.headers.authorization);
      if (status === 200) {
        if (path === '/signup' && body.name === 'luna') await prepareGame();
        if (path === '/device') phoneToken = body.device?.token.toLowerCase();
        if (path === '/logout') phoneToken = undefined;
      }
      reply(res, status, data);
    } catch {
      reply(res, 500, {message: 'QA partner unavailable.'});
    }
  };

  async function control(fire = false) {
    check(id, 'Create the disposable luna account first');
    return call('/qa/control', {id, at, fire});
  }

  async function command(name) {
    check(!closed, 'Service closed');
    const state = await control();
    if (name === 'status') return state;
    if (name === 'expire') {
      check(!expired && state.revision === 2 && state.enabled && !state.otherEnabled,
        'Finish the opening and enable notifications for luna first');
      at += 31 * 24 * hour;
      expired = true;
      const after = await control();
      check(!after.enabled, 'Session did not expire');
      hostToken = (await call('/login', host)).token;
      return after;
    }
    check(expired, 'Expire the original sessions first');
    if (name === 'checkExpiredAlarm' && !physical) {
      // Only in the loopback rehearsal. The seat can still have a scheduled
      // turn after its session expires. Run the alarm with the gate unarmed
      // and fail even on an attempted provider request.
      check(state.pending && !state.enabled && !state.otherEnabled, 'Expected no active registration');
      let attempts = 0;
      const count = () => attempts++;
      gate.server.on('request', count);
      try {
        const after = await control(true);
        check(attempts === 0, 'Expired session reached the notification transport');
        return after;
      } finally {
        gate.server.off('request', count);
      }
    }
    if (name === 'handoff') {
      check(state.revision === 2 && state.joined, 'Expected a completed opening');
      await move(cards('Supply Drop'));
      await move(cards('Mohole'));
      const after = await control();
      check(after.revision === 4 && after.pending, 'Expected a pending phone decision');
      return after;
    }
    if (name === 'night' || name === 'day') {
      const target = name === 'night';
      for (let i = 0; i < 26 && quiet(at, state.zone) !== target; i++) at += hour;
      return control();
    }
    if (name === 'advance') {
      check(turnAccepted && state.reminder > 0, 'Expected an accepted turn with reminders enabled');
      at += state.reminder * hour;
      return control();
    }
    check(name === 'turn' || name === 'reminder', 'Unknown command');
    check(state.revision === 4 && state.pending && state.enabled && !state.otherEnabled &&
      !state.muted && (!state.sleep || !quiet(at, state.zone)), 'No eligible phone turn');
    check((name === 'reminder') === turnAccepted && state.ready === name && state.due !== null && state.due <= at,
      'Notification is not due');
    await gate.fire(name, id, phoneToken, () => control(true));
    if (name === 'turn') turnAccepted = true;
    return control();
  }

  async function close() {
    if (closed) return;
    closed = true;
    if (server?.listening) {
      server.close();
      server.closeAllConnections();
    }
    provider?.close();
    await stack?.close();
  }
  try {
    const front = physical ? phoneServer(servePhone) :
      {server: createServer(servePhone), address: '127.0.0.1', port: 0};
    server = front.server;
    stack = await startPilot({entry: '../tests/native/device-alerts-worker.mjs',
      inviteHash: createHash('sha256').update(invite).digest('hex'), qaDelivery: gate.server});
    hostToken = (await call('/signup', {...host, invite})).token;
    server.listen(front.port, front.address);
    await once(server, 'listening');
    return {command, close, port: server.address().port};
  } catch {
    await close();
    throw Error('Unable to prepare the private QA listener');
  }
}

async function main() {
  const mode = process.argv[2];
  check(mode === '--approved-device' || mode === '--rehearsal', 'Select a QA mode');
  const physical = mode === '--approved-device';
  const session = await partner({physical});
  const input = createInterface({input: process.stdin, terminal: false});
  const finish = () => input.close();
  const timer = setTimeout(finish, 20 * 60 * 1000);
  for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, finish);
  try {
    console.log(physical ? 'QA HTTPS ready on the private Mac address' : 'Loopback rehearsal ready on port ' + session.port);
    for await (const line of input) {
      const name = line.trim();
      if (name === 'quit') break;
      try {
        const {revision, pending, enabled, otherEnabled, muted, sleep, reminder, ready, due} = await session.command(name);
        console.log({revision, pending, enabled, otherEnabled, muted, sleep, reminder, ready, scheduled: due !== null});
        if (['turn', 'reminder'].includes(name)) console.log(physical ? 'Apple accepted the request' : 'Simulated acceptance');
      } catch {
        console.log('QA step failed or unavailable. Check status before continuing.');
      }
    }
  } finally {
    clearTimeout(timer);
    await session.close();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(() => { console.error('QA partner stopped. Check the local configuration.'); process.exitCode = 1; });
}
