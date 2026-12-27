// Real mobile choices, beta routes and local Durable Object storage. Only the
// deal, time, lost responses and Apple transport are controlled by the test.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {randomBytes} from 'node:crypto';
import {group} from '../cloudflare/test/qa-group.mjs';
import {decide} from '../src/decisions.ts';
import {alertRecovery} from '../src/alertRecovery.ts';
import {messageText} from '../src/game.ts';
import {EXPIRED, restoreSession} from '../src/startup.ts';
import {SessionDrafts} from '../src/turnDraft.ts';

const start = Date.UTC(2099, 0, 1);
const day = 86400000;
const names = cards => cards.map(c => c.name);
const directors = v => v.thisPlayer.tableau.find(c => c.name === 'Board of Directors').resources;

function menu(view, name, type = 'projectCard') {
  const index = view.waitingFor.options.findIndex(o => o.type === type &&
    (type !== 'card' || o.selectBlueCardAction) && o.cards.some(c => c.name === name && !c.isDisabled));
  assert.ok(index >= 0, 'Unavailable ' + name);
  return {index, children: {[index]: {cards: [name], counts: {}}}};
}

async function table(t, title) {
  const {api, post, users, tokens, stack} = await group(t, ['sol', 'luna'], 'test/qa-long-game-worker.mjs');
  const {id} = await api(0, 'create', {title, friends: ['luna']});
  await api(1, 'join', {id});
  const view = seat => api(seat, 'view', {id});
  const activity = seat => api(seat, 'activity', {id, generation: 1});
  const clock = (at, fire = false) => api(null, 'qa-clock', {id, at, fire});
  const restart = async at => {
    await stack.restart();
    await clock(at);
  };
  function move(v, draft) {
    const {response, issue} = decide(v, v.waitingFor, draft);
    assert.ok(response, issue);
    return {id, requestId: v.requestId, action: response};
  }
  async function play(seat, draft) {
    const v = await view(seat);
    assert.ok(v.waitingFor && v.requestId, 'No choice for seat ' + seat);
    return api(seat, 'move', move(v, draft));
  }
  async function interrupted(seat, draft, at) {
    const cmd = move(await view(seat), draft);
    await api(seat, 'move', cmd, 504);
    const pending = await view(seat);
    await restart(at);
    await api(seat, 'move', cmd, 409);
    const resumed = await view(seat);
    assert.equal(resumed.requestId, pending.requestId);
    assert.deepEqual(resumed.waitingFor, pending.waitingFor);
    assert.deepEqual(resumed.recap, pending.recap);
    assert.deepEqual(names(resumed.cardsInHand), names(pending.cardsInHand));
    return resumed;
  }
  return {api, post, users, tokens, id, view, activity, clock, restart, move, play, interrupted};
}

async function begin(t) {
  const game = await table(t, 'Directors');
  const {play, interrupted, view, activity} = game;
  await play(0, {children: [{cards: ['CrediCor']}, {cards: ['Focused Organization', 'Recession']},
    {cards: ['Arctic Algae', 'Protected Habitats']}]});
  await play(1, {children: [{cards: ['Helion']}, {cards: ['Board of Directors', 'Mohole']},
    {cards: ['Asteroid']}]});
  const gain = await play(0, {cards: ['Focused Organization']});
  assert.equal(gain.waitingFor.type, 'resource');
  await play(0, {value: 'steel'});
  await interrupted(0, {cards: ['Recession']}, start);
  await play(1, {cards: ['Board of Directors']});
  const guest = await play(1, {cards: ['Mohole']});
  assert.deepEqual([guest.thisPlayer.megacredits, guest.thisPlayer.megacreditProduction,
    guest.thisPlayer.heat, directors(guest)], [34, -1, 3, 4]);

  const algae = await play(0, menu(await view(0), 'Arctic Algae'));
  assert.equal(algae.thisPlayer.plants, 1);
  await play(0, menu(algae, 'Protected Habitats'));
  const next = await interrupted(1, menu(await view(1), 'Asteroid'), start);
  assert.equal(next.game.temperature, -28);
  assert.equal((await view(0)).thisPlayer.plants, 1);
  // With the only opponent protected, Asteroid must skip the target picker.
  const offer = await interrupted(1, menu(next, 'Board of Directors', 'card'), start);
  assert.deepEqual(names(offer.waitingFor.cards), ['Great Aquifer']);
  assert.equal(offer.waitingFor.min, 0);
  assert.equal(offer.thisPlayer.megacredits, 20);
  assert.doesNotMatch(JSON.stringify(await activity(0)), /Great Aquifer/);
  return game;
}

test('discarding a private Prelude after restart costs nothing and returns the turn', async t => {
  const {interrupted, view, activity} = await begin(t);
  const guest = await interrupted(1, {cards: []}, start);
  assert.deepEqual([directors(guest), guest.thisPlayer.megacredits, guest.thisPlayer.heat, guest.game.oceans],
    [4, 20, 3, 0]);
  assert.equal(guest.waitingFor, undefined);
  const host = await view(0);
  assert.ok(host.waitingFor && host.requestId);
  assert.match(JSON.stringify(await activity(1)), /Great Aquifer/);
  assert.doesNotMatch(JSON.stringify([await activity(0), host.recap]), /Great Aquifer/);
});

test('a 36-day game resumes payment after sign-in expiry, then finishes two oceans and an exchange', async t => {
  const {api, post, users, tokens, id, clock, restart, move, view, interrupted, play} = await begin(t);
  const device = {environment: 'production', bundleId: 'test.app', token: randomBytes(32).toString('hex')};
  await api(1, 'preferences', {reminder: 24, sleep: false, zone: 'UTC'});
  await api(1, 'device', {device});
  let localName = null;
  const history = alertRecovery({
    read: async () => localName,
    write: async name => { localName = name; },
  });
  const active = await api(1, 'home');
  assert.equal(active.enabled, true);
  await history.remember(active.name);
  const first = {game: id, title: 'Still your turn', at: start + day};
  assert.deepEqual(await clock(first.at - 1, true), {due: first.at, events: []});
  await restart(first.at);
  assert.deepEqual(await clock(first.at, true), {due: null, events: [first]});
  const chooseAt = start + 29.5 * day;
  assert.deepEqual(await clock(chooseAt, true), {due: null, events: [first]});
  const payment = await interrupted(1, {cards: ['Great Aquifer']}, chooseAt);
  assert.equal(payment.waitingFor.type, 'payment');
  assert.equal(payment.waitingFor.amount, 12);
  const drafts = new SessionDrafts();
  const split = {counts: {heat: 3}};
  drafts.save(id, payment, {step: 0, draft: split});
  const cmd = move(payment, split);
  assert.deepEqual([cmd.action.payment.megacredits, cmd.action.payment.heat], [9, 3]);
  const expiry = start + 30 * day;
  await restart(expiry - 1);
  assert.deepEqual(drafts.restore(id, await view(1)), {step: 0, draft: split});
  assert.deepEqual(await clock(expiry), {due: chooseAt + day, events: [first]});
  await api(1, 'move', cmd, 401);
  const startup = await restoreSession({
    read: async () => tokens[1],
    load: async () => {
      const response = await post(1, 'home', {});
      assert.equal(response.status, 401);
      return response.status === 401 ? EXPIRED : response.json();
    },
    forget: async () => { tokens[1] = undefined; },
  });
  assert.equal(startup.state, 'expired');
  assert.equal(tokens[1], undefined);

  // The pending alarm must retire without sending to the expired installation.
  const resume = start + 32 * day;
  await restart(resume);
  assert.deepEqual(await clock(resume, true), {due: null, events: [first]});
  for (const seat of [0, 1]) {
    tokens[seat] = (await api(null, 'login', users[seat])).token;
    const home = await api(seat, 'home');
    assert.equal(home.enabled, false);
    assert.equal(await history.matches(home), seat === 1);
    assert.deepEqual(home.games.map(g => [g.id, g.turn]), [[id, seat === 1]]);
  }
  const restored = await view(1);
  assert.equal(restored.requestId, payment.requestId);
  assert.deepEqual(restored.waitingFor, payment.waitingFor);
  assert.deepEqual([directors(restored), restored.thisPlayer.megacredits, restored.thisPlayer.heat], [4, 20, 3]);
  const returning = await api(1, 'home');
  assert.equal(await history.restore(returning, async () => device,
    registration => api(1, 'device', {device: registration}), () => true), true);
  const reconnected = await api(1, 'home');
  assert.equal(reconnected.enabled, true);
  assert.equal(await history.matches(reconnected), false);
  assert.deepEqual([reconnected.sleep, reconnected.reminder], [false, 24]);
  const events = [first, {game: id, title: 'Still your turn', at: resume}];
  assert.deepEqual(await clock(resume, true), {due: null, events});
  assert.deepEqual(await clock(resume, true), {due: null, events});

  const ocean = await interrupted(1, split, resume);
  assert.equal(ocean.waitingFor.type, 'space');
  assert.deepEqual([directors(ocean), ocean.thisPlayer.megacredits, ocean.thisPlayer.heat], [3, 11, 0]);
  assert.equal(drafts.restore(id, ocean), undefined);
  const second = await interrupted(1, {value: '04'}, resume);
  assert.equal(second.game.oceans, 1);
  assert.equal(second.thisPlayer.steel, 2);
  assert.ok(!second.waitingFor.spaces.includes('04'));
  const nextDay = resume + day;
  await restart(nextDay);
  events.push({game: id, title: 'Still your turn', at: nextDay});
  assert.deepEqual(await clock(nextDay, true), {due: null, events});
  const finish = await interrupted(1, {value: '06'}, nextDay);
  assert.equal(finish.game.oceans, 2);
  assert.equal(finish.thisPlayer.terraformRating, 23);
  assert.equal(finish.cardsInHand.length, 1);
  assert.equal(directors(finish), 3);
  assert.equal(finish.waitingFor, undefined);
  assert.deepEqual(await clock(nextDay + 2 * day, true), {due: null, events});

  // The two oceans belong to luna. Both must trigger sol's Arctic Algae exactly once.
  const host = await view(0);
  assert.equal(host.thisPlayer.plants, 5);
  assert.equal(host.thisPlayer.steel, 1);
  assert.equal(host.cardsInHand.length, 1);
  const exchange = await play(0, menu(host, 'Focused Organization', 'card'));
  assert.equal(exchange.waitingFor.type, 'and');
  const discard = {children: [{value: 'steel'}, {cards: names(host.cardsInHand)}]};
  // The engine processes the resource before the card. If the card choice
  // is incomplete, the entire exchange must roll back, including its log.
  const incomplete = move(exchange, discard);
  incomplete.action.responses[1].cards = [];
  const before = await api(0, 'activity', {id, generation: 1});
  await api(0, 'move', incomplete, 400);
  await restart(nextDay + 2 * day);
  const unchanged = await view(0);
  assert.equal(unchanged.requestId, exchange.requestId);
  assert.equal(unchanged.thisPlayer.steel, 1);
  assert.deepEqual(names(unchanged.cardsInHand), names(host.cardsInHand));
  assert.deepEqual(await api(0, 'activity', {id, generation: 1}), before);
  const replace = await interrupted(0, discard, nextDay + 2 * day);
  assert.equal(replace.waitingFor.type, 'resource');
  assert.equal(replace.thisPlayer.steel, 0);
  assert.equal(replace.cardsInHand.length, 1);
  assert.notDeepEqual(names(replace.cardsInHand), names(host.cardsInHand));
  await clock(nextDay + 3 * day);
  const done = await interrupted(0, {value: 'titanium'}, nextDay + 3 * day);
  assert.equal(done.thisPlayer.titanium, 1);
  assert.equal(done.thisPlayer.plants, 5);
  assert.equal(done.waitingFor.type, 'or');
});

for (const [parameter, title, expected] of [
  ['temperature', 'Increase temperature', -28],
  ['oxygenLevel', 'Increase oxygen', 1],
  ['oceans', 'Add an ocean', 1],
]) {
  test('World Government Advisor raises ' + parameter + ' without paying a Terraforming Deal bonus', async t => {
    const {play, view, interrupted} = await table(t, 'Advisors');
    const belt = 'Main Belt Asteroids';
    const science = 'Applied Science';
    const advisor = 'World Government Advisor';
    await play(0, {children: [{cards: ['CrediCor']}, {cards: [belt, science]}, {cards: []}]});
    await play(1, {children: [{cards: ['Helion']}, {cards: ['Terraforming Deal', advisor]}, {cards: ['Asteroid']}]});
    await play(0, {cards: [belt]});
    await play(0, {cards: [science]});
    await play(1, {cards: ['Terraforming Deal']});
    const guest = await play(1, {cards: [advisor]});
    assert.deepEqual([guest.thisPlayer.terraformRating, guest.thisPlayer.megacredits], [22, 43]);

    const host = await play(0, menu(await view(0), belt, 'card'));
    const stock = (v, name) => v.thisPlayer.tableau.find(c => c.name === name).resources;
    assert.deepEqual([stock(host, belt), stock(host, science), host.thisPlayer.titanium], [1, 6, 1]);
    const choice = await interrupted(0, menu(host, science, 'card'), start);
    const convert = parameter !== 'temperature';
    const branch = choice.waitingFor.options.findIndex(o =>
      messageText(o.title, choice).includes(convert ? 'ANY CARD' : 'standard resource'));
    assert.ok(branch >= 0, 'Missing science conversion');
    const target = await interrupted(0, {index: branch}, start);
    assert.equal(target.waitingFor.type, convert ? 'card' : 'resource');
    const result = await interrupted(0, convert ? {cards: [belt]} : {value: 'steel'}, start);
    assert.deepEqual([stock(result, belt), stock(result, science), result.thisPlayer.titanium, result.thisPlayer.steel],
      convert ? [2, 5, 2, 0] : [1, 5, 1, 1]);
    assert.equal(result.waitingFor, undefined);

    const solar = await interrupted(1, menu(await view(1), advisor, 'card'), start);
    assert.equal(solar.game.phase, 'solar');
    const index = solar.waitingFor.options.findIndex(o => messageText(o.title, solar) === title);
    assert.ok(index >= 0, title);
    const change = await interrupted(1, {index, children: {[index]: {value: '04'}}}, start);
    assert.equal(change.game.phase, 'action');
    assert.equal(change.game[parameter], expected);
    assert.deepEqual([change.thisPlayer.terraformRating, change.thisPlayer.megacredits, change.thisPlayer.steel],
      [22, 43, 0]);
    // Ordinary terraforming immediately afterward must still earn TR and the 2 M€ bonus.
    const asteroid = await interrupted(1, menu(change, 'Asteroid'), start);
    assert.deepEqual([asteroid.thisPlayer.terraformRating, asteroid.thisPlayer.megacredits], [23, 31]);
    assert.ok((await view(0)).waitingFor);
  });
}
