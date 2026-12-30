import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {emptyPayment} from '../../src/game.ts';
import {group} from './qa-group.mjs';
import {projectStep, projectTable} from '../../tests/native/projects.mjs';

// The short Recap keeps the three latest History rows without their separate heading.
const preview = entries => entries.slice(0, 3).reverse().map(({actor, ...entry}) => entry);

const card = (...cards) => ({type: 'card', cards});
const names = cards => cards.map(c => c.name);
const opening = view => ({type: 'initialCards', responses: view.waitingFor.options.map(o =>
  card(...names(o.cards.slice(0, o.min))))});

async function projectGame(t) {
  const game = await group(t, ['sol', 'luna']);
  const {api} = game;
  const {id} = await api(0, 'create', {title: projectTable, friends: ['luna']});
  await api(1, 'join', {id});
  const read = () => Promise.all([0, 1].map(seat => api(seat, 'view', {id})));
  return {...game, id, read};
}

test('two devices choosing different payments for the same card only pay once', async t => {
  const {api, post, users, tokens, id, read, stack} = await projectGame(t);
  for (let revision = 0; revision < 8; revision++) {
    const views = await read();
    const {seat, response} = projectStep(views, revision);
    await api(seat, 'move', {id, requestId: views[seat].requestId, action: response});
  }
  const second = tokens.length;
  tokens.push((await api(null, 'login', users[0])).token);
  const views = await read();
  const {requestId} = views[0];
  const other = await api(second, 'view', {id});
  assert.equal(other.requestId, requestId);
  assert.deepEqual(other.waitingFor, views[0].waitingFor);
  const {response} = projectStep(views, 8);
  const mixed = {id, requestId, action: response};
  const titaniumOnly = structuredClone(mixed);
  titaniumOnly.action.response.payment = {...emptyPayment(), megacredits: 24, titanium: 1};
  const results = await Promise.all([post(0, 'move', mixed), post(second, 'move', titaniumOnly)]);
  const statuses = results.map(r => r.status);
  assert.deepEqual([...statuses].sort(), [200, 409]);
  const paid = await results[statuses.indexOf(200)].json();
  const conflict = await results[statuses.indexOf(409)].json();
  assert.equal(conflict.message, 'This turn has changed. Refresh to continue.');
  const mixedWon = statuses[0] === 200;
  await stack.restart();
  await api(mixedWon ? second : 0, 'move', mixedWon ? titaniumOnly : mixed, 409);
  for (const v of [paid, await api(0, 'view', {id}), await api(second, 'view', {id})]) {
    const p = v.thisPlayer;
    assert.deepEqual([p.megacredits, p.steel, p.titanium, p.heat], mixedWon ? [3, 7, 3, 0] : [0, 8, 3, 1]);
    assert.equal(p.titaniumProduction, 1);
    assert.equal(p.tableau.filter(c => c.name === 'Space Elevator').length, 1);
    assert.deepEqual(names(v.cardsInHand), ['Mine']);
  }
  const guest = await api(1, 'view', {id});
  assert.ok(guest.requestId && guest.waitingFor);
});

test('project payments and target choices survive dropped replies and cold starts exactly once', async t => {
  const {api, stack, id, read} = await projectGame(t);
  for (let revision = 0; revision <= 13; revision++) {
    const views = await read();
    const {seat, response, status} = projectStep(views, revision);
    if (revision === 13) {
      assert.equal(status, 'projectsComplete');
      return;
    }
    const current = views[seat];
    if (revision === 7 || revision === 10) {
      assert.equal(current.waitingFor.sourceCard, revision === 7 ? 'Asteroid' : 'Hired Raiders');
      assert.deepEqual(current.waitingFor.options[response.index].loss, {
        target: views[1 - seat].color, resource: revision === 7 ? 'plants' : 'steel', amount: 2,
      });
      const activity = await api(seat, 'activity', {id, generation: 1});
      assert.deepEqual(current.recap, {sinceMove: false, entries: preview(activity)});
      assert.equal(current.turnWindow.scope, 'start');
      assert.deepEqual(current.turnWindow.entries.map(e => e.text), activity.reverse().map(e => e.text));
    }
    if (revision === 12) {
      const activity = await api(seat, 'activity', {id, generation: 1});
      assert.deepEqual(current.recap, {sinceMove: true, entries: preview(activity)});
      assert.deepEqual((await read())[seat].recap, current.recap);
    }
    const requestId = views[seat].requestId;
    const move = {id, requestId, action: response};
    if (revision === 8) {
      const short = structuredClone(move);
      short.action.response.payment.megacredits--;
      await api(seat, 'move', short, 400);
      const refreshed = await read();
      const retry = refreshed[seat];
      assert.equal(retry.requestId, requestId);
      assert.deepEqual(retry.waitingFor, views[seat].waitingFor);
      assert.deepEqual(retry.recap, current.recap);
      projectStep(refreshed, revision);
    }
    // Interrupt twice mid-effect, twice at a handoff and once after the blue-card action.
    if ([6, 8, 9, 11, 12].includes(revision)) {
      await api(seat, 'move', move, 504);
      const pending = await read();
      await stack.restart();
      await api(seat, 'move', move, 409);
      (await read()).forEach((v, i) => {
        assert.equal(v.requestId, pending[i].requestId);
        assert.deepEqual(v.waitingFor, pending[i].waitingFor);
        assert.deepEqual(v.recap, pending[i].recap);
      });
    } else {
      await api(seat, 'move', move);
    }
  }
});

test('a lost create reply can be retried across sessions and restarts without duplicate invitations', async t => {
  const {api, users, tokens, stack} = await group(t);
  const form = {title: 'Weekend', friends: ['east', 'south'], draft: false};
  const body = {...form, requestId: randomUUID()};
  await api(0, 'create', body, 504);
  await stack.restart();
  tokens[0] = (await api(null, 'login', users[0])).token;
  const [original] = (await api(0, 'home')).games;
  const retry = await api(0, 'create', {requestId: body.requestId, title: ' Weekend ', friends: ['East', 'South']});
  assert.equal(retry.id, original.id);
  for (const change of [{title: 'Monday'}, {draft: true}, {friends: ['south', 'east']}])
    await api(0, 'create', {...body, ...change}, 409);
  for (const requestId of [null, '', 123, 'x'.repeat(200)]) await api(0, 'create', {...form, requestId}, 400);
  for (const seat of [0, 1, 2]) {
    const {games} = await api(seat, 'home');
    assert.equal(games.length, 1);
    assert.equal(games[0].id, original.id);
    assert.equal(games[0].joined, seat === 0);
  }

  // The same host can deliberately create an identical game. Concurrent
  // submissions of that second intent must still publish just one new table.
  const second = {...form, requestId: randomUUID()};
  const simultaneous = await Promise.all(Array.from({length: 5}, () => api(0, 'create', second)));
  assert.ok(simultaneous.every(game => game.id === simultaneous[0].id && game.id !== original.id));
  assert.equal((await api(1, 'home')).games.length, 2);
  const other = await api(1, 'create', {...body, friends: ['west']});
  assert.notEqual(other.id, original.id);
  // Legacy clients without an intent ID retain their original behavior.
  assert.notEqual((await api(0, 'create', form)).id, (await api(0, 'create', form)).id);
});

test('an interrupted table initialization resumes before publishing invitations', async t => {
  const accounts = ['west', 'east', 'south'];
  const {api, stack} = await group(t, accounts, 'test/guest-first-worker.mjs');
  const body = {title: 'Interrupted setup', friends: accounts.slice(1), requestId: randomUUID()};
  await api(0, 'create', body, 500);
  assert.equal((await api(1, 'home')).games.length, 0);
  await stack.restart();
  await api(0, 'create', {...body, draft: true}, 409);
  const game = await api(0, 'create', body);
  assert.deepEqual(await api(0, 'create', body), game);
  const invites = (await api(1, 'home')).games;
  assert.deepEqual(invites.map(g => g.id), [game.id]);
  assert.equal(invites[0].host, 'west');
  assert.deepEqual(invites[0].names, accounts.map((name, i) => ({name, joined: Number(i === 0)})));
  await api(1, 'view', game, 403);
  await api(1, 'join', game);
  await api(2, 'join', game);
  const order = ['east', 'south', 'west'];
  for (const i of [1, 2, 0]) {
    const view = await api(i, 'view', game);
    assert.equal(view.thisPlayer.name, accounts[i]);
    assert.deepEqual(view.players.map(p => p.name), order);
    await api(i, 'move', {...game, requestId: view.requestId, action: opening(view)});
  }
  const first = await api(1, 'view', game);
  assert.equal(first.game.phase, 'preludes');
  assert.equal(first.waitingFor.type, 'card');
  assert.deepEqual(names(first.preludeCardsInHand), ['Great Aquifer', 'Donation']);
  await stack.restart();
  assert.deepEqual(await api(0, 'create', body), game);
  assert.equal((await api(1, 'view', game)).requestId, first.requestId);
  for (const i of [0, 1, 2]) assert.equal((await api(i, 'home')).games[0].turn, i === 1);
});

test('three players resume two tables through lost replies, draft changes and a research payment', async t => {
  const {api, users, tokens, stack} = await group(t);
  const {id} = await api(0, 'create', {title: 'Draft', friends: ['east', 'south'], draft: true});
  const {id: side} = await api(1, 'create', {title: 'Weekend', friends: ['west']});
  const view = (seat, table = id) => api(seat, 'view', {id: table});
  const all = () => Promise.all(users.map((_, i) => view(i)));
  const current = async seat => (await api(seat, 'home')).games.find(g => g.id === id);
  const move = (seat, {requestId}, action, status) => api(seat, 'move', {id, requestId, action}, status);
  const action = async (seat, input) => move(seat, await view(seat), input);
  await Promise.all([api(1, 'join', {id}), api(2, 'join', {id}), api(0, 'join', {id: side})]);
  await api(0, 'mute', {id: side, muted: true});
  const other = await view(0, side);
  const setup = await all();
  await move(0, other, opening(other), 409);
  await Promise.all([move(0, setup[0], opening(setup[0]), 504), move(2, setup[2], opening(setup[2]))]);
  await stack.restart();
  await move(0, setup[0], opening(setup[0]), 409);
  assert.equal((await view(1)).requestId, setup[1].requestId);
  await move(1, setup[1], opening(setup[1]));

  await action(0, card('Great Aquifer'));
  const ocean = await view(0);
  const place = {type: 'space', spaceId: ocean.waitingFor.spaces[0]};
  await move(0, ocean, place, 504);
  await stack.restart();
  await move(0, ocean, place, 409);
  const second = await view(0);
  assert.equal(second.game.oceans, 1);
  assert.notEqual(second.requestId, ocean.requestId);
  await move(0, second, {type: 'space', spaceId: second.waitingFor.spaces[0]});
  await action(0, card('Donation'));
  for (const [seat, choices] of [[1, ['Mining Operations', 'Power Generation']], [2, ['Allied Bank', 'Metals Company']]])
    for (const choice of choices) await action(seat, card(choice));
  async function pass(seat) {
    const data = await view(seat);
    const index = data.waitingFor.options.findIndex(o => o.buttonLabel === 'Pass');
    assert.ok(index >= 0);
    await move(seat, data, {type: 'or', index, response: {type: 'option'}});
  }
  for (const seat of [0, 1, 2]) await pass(seat);

  const draft = await all();
  assert.ok(draft.every(v => v.game.generation === 2 && v.game.phase === 'drafting'));
  const generations = await Promise.all([1, 2].map(generation => api(0, 'activity', {id, generation})));
  assert.deepEqual(draft[0].recap, {
    sinceMove: true, entries: preview([...generations[1], ...generations[0]]),
  });
  const rollover = await api(2, 'activity', {id, generation: 2});
  assert.equal(rollover.at(-1).text, 'Generation 2');
  assert.deepEqual(draft[2].recap, {sinceMove: true, entries: preview(rollover)});
  assert.deepEqual(draft[2].turnWindow.entries.map(e => e.text), rollover.reverse().map(e => e.text));
  const pick = v => card(v.waitingFor.cards[0].name);
  await move(0, draft[0], pick(draft[0]));
  const change = await view(0);
  assert.equal(change.waitingFor.optional, true);
  const replacement = pick(change);
  await move(0, change, replacement, 504);
  await stack.restart();
  assert.equal((await current(0)).turn, false);
  assert.equal((await current(1)).turn, true);
  assert.deepEqual(names((await view(0)).draftedCards), replacement.cards);
  await move(0, change, replacement, 409);
  await Promise.all([1, 2].map(i => move(i, draft[i], pick(draft[i]))));
  for (const count of [3, 2]) {
    const round = await all();
    assert.ok(round.every(v => v.waitingFor.cards.length === count && !v.waitingFor.optional));
    await Promise.all(round.map((v, i) => move(i, v, pick(v))));
  }
  const research = await all();
  assert.ok(research.every(v => v.game.phase === 'research' && v.waitingFor.cards.length === 4));
  assert.equal(new Set(research.flatMap(v => names(v.waitingFor.cards))).size, 12);
  const purchase = pick(research[1]);
  await move(1, research[1], purchase, 504);
  await move(0, research[0], card());
  const payment = await view(1);
  assert.equal(payment.waitingFor.type, 'payment');
  const history = await api(1, 'activity', {id, generation: 1});
  await stack.restart();
  await api(1, 'logout');
  await api(1, 'home', {}, 401);
  tokens[1] = (await api(null, 'login', users[1])).token;
  const resumed = await all();
  assert.equal(resumed[0].requestId, undefined);
  assert.equal(resumed[1].requestId, payment.requestId);
  assert.equal(resumed[2].requestId, research[2].requestId);
  assert.deepEqual(names(resumed[2].waitingFor.cards), names(research[2].waitingFor.cards));
  assert.deepEqual(await api(1, 'activity', {id, generation: 1}), history);
  const pay = {type: 'payment', payment: {...emptyPayment(), heat: 3}};
  await move(1, payment, pay, 504);
  await move(2, research[2], card());
  await stack.restart();
  await move(1, payment, pay, 409);
  const paid = await view(1);
  assert.equal(paid.thisPlayer.heat, payment.thisPlayer.heat - 3);
  assert.deepEqual(names(paid.cardsInHand), purchase.cards);
  assert.equal(paid.game.phase, 'action');
  assert.equal(paid.game.oceans, 2);
  for (const seat of [1, 2, 0]) await pass(seat);
  await stack.restart();
  assert.ok((await all()).every(v => v.game.generation === 3 && v.game.phase === 'drafting'));
  assert.equal((await view(0, side)).requestId, other.requestId);
  const lobby = (await api(0, 'home')).games;
  assert.equal(lobby.length, 2);
  assert.ok(lobby.find(g => g.id === side && g.muted && g.turn && g.generation === 1));
  assert.ok(lobby.find(g => g.id === id && !g.muted && g.turn && g.generation === 3));
  await api(0, 'move', {id: side, requestId: other.requestId, action: opening(other)});
});

test('score sharing is per table, survives restart and never changes on a create retry', async t => {
  const {api, stack} = await group(t, ['sol', 'luna']);
  const base = {title: 'Visibility', friends: ['luna']};
  for (const showVP of ['none', true, null, 'public']) await api(0, 'create', {...base, showVP}, 400);
  const tables = [];
  for (const shared of [false, true]) {
    const body = {...base, requestId: randomUUID(), ...(shared ? {showVP: 'all'} : {})};
    const {id} = await api(0, 'create', body);
    const showVP = shared ? 'all' : 'yours';
    assert.equal((await api(0, 'create', {...body, showVP})).id, id);
    await api(0, 'create', {...body, showVP: shared ? 'yours' : 'all'}, 409);
    await api(1, 'join', {id});
    tables.push({id, shared});
  }
  await stack.restart();
  for (const {id, shared} of tables) {
    for (const seat of [0, 1]) {
      const view = await api(seat, 'view', {id});
      const other = view.players.find(p => p.color !== view.color);
      assert.equal(view.game.gameOptions.showVP, shared ? 'all' : 'yours');
      assert.equal(view.thisPlayer.victoryPointsBreakdown.total, 20);
      assert.equal(other.victoryPointsBreakdown.total, shared ? 20 : 0);
      assert.equal(other.cardsInHand, undefined);
    }
  }
});

test('a computer can start ahead of the host without changing the solo lobby or private seat on retry', async t => {
  const {api, stack} = await group(t, ['west'], 'test/guest-first-worker.mjs');
  const body = {title: 'Solo shuffle', friends: [], computers: ['hard'], requestId: randomUUID()};
  const game = await api(0, 'create', body);
  const home = (await api(0, 'home')).games[0];
  assert.equal(home.host, 'west');
  assert.equal(home.solo, true);
  assert.equal(home.muted, true);
  assert.deepEqual(home.names.map(p => p.joined), [1, 1]);
  assert.equal(home.names[1].computer, 'hard');
  const view = await api(0, 'view', game);
  assert.equal(view.thisPlayer.name, 'west');
  assert.equal(view.players[0].computer, 'hard');
  assert.equal(view.players[1].name, 'west');
  assert.equal(view.marker, '1:2');
  await stack.restart();
  assert.deepEqual(await api(0, 'create', body), game);
  const restored = await api(0, 'view', game);
  assert.equal(restored.requestId, view.requestId);
  assert.deepEqual(restored.dealtProjectCards, view.dealtProjectCards);
  assert.equal(restored.players[0].name, home.names[1].name);
  assert.equal(restored.players[1].name, 'west');
});
