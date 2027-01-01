import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {mkdtemp, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {after, before, test} from 'node:test';
import {setTimeout as delay} from 'node:timers/promises';
import {pathToFileURL} from 'node:url';
import {deal as arrange} from '../../tests/native/projects.mjs';
import {bundle} from '../build.mjs';
import {group} from './qa-group.mjs';

const PASS = 'Pass for this generation';
const END = 'End Turn';
const FIRST = 'Take your first action';
const NEXT = 'Take your next action';

let engine, restarted, directory;
before(async () => {
  directory = await mkdtemp(join(tmpdir(), 'mars-fast-'));
  await bundle(directory, 'test/computer-game.mjs');
  const url = pathToFileURL(join(directory, 'worker.mjs')).href;
  engine = await import(url);
  restarted = await import(url + '?restart');
});
after(() => rm(directory, {recursive: true, force: true}));

const cold = state => JSON.parse(JSON.stringify(state));
const card = (...cards) => ({type: 'card', cards});
const option = index => ({type: 'or', index, response: {type: 'option'}});
const words = title => title?.message ?? title;
const rows = view => view.waitingFor.options.map(o => words(o.title));
const views = (state, seats) => engine.inspect(state, true, seats).views;
const atMenu = view => [FIRST, NEXT].includes(words(view.waitingFor?.title));

const name = dealt => dealt.name ?? dealt;
const opening = ({dealtCorporationCards, dealtPreludeCards, dealtProjectCards}) => ({type: 'initialCards', responses: [
  card(name(dealtCorporationCards[0])), card(...dealtPreludeCards.slice(0, 2).map(name)), card(...dealtProjectCards.slice(0, 3).map(name))]});

// Every seat has the money for a standard project and three cards to sell. No Prelude takes them away.
function deal(count, corporation = 'CrediCor') {
  let state = cold(engine.create(Array.from({length: count}, (_, i) => 'Seat' + i), false, 'yours', true));
  arrange(state.saved, 'Corporation', [corporation, 'Helion', 'Ecoline', 'Teractor', 'PhoboLog'].slice(0, count).map(name => [name]));
  arrange(state.saved, 'Prelude', [
    ['Donation', 'Power Generation'], ['Mining Operations', 'Supply Drop'], ['Biofuels', 'Great Aquifer'],
    ['Allied Bank', 'Metals Company'], ['Mohole', 'Orbital Construction Yard'],
  ].slice(0, count));
  for (const [seat, p] of state.saved.players.entries()) state = engine.play(state, seat, opening(p));
  return state;
}

// The same game with the option off.
function twinOf(state) {
  const twin = cold(state);
  twin.saved.gameOptions.fastModeOption = false;
  return twin;
}

function answer(state, seat, allowed = () => true) {
  for (const action of engine.choices(views(state, [seat])[seat], 'normal').filter(allowed)) {
    try {
      return engine.play(state, seat, action);
    } catch (error) {
      if (error.status !== 400) throw error;
    }
  }
  throw Error('No legal choice');
}

// Answers for everyone until a seat's view fits.
function until(state, fits) {
  for (let i = 0; i < 400; i++) {
    const seat = views(state).findIndex(fits);
    if (seat >= 0) return {state, seat};
    state = answer(state, state.requestIds.findIndex(Boolean));
  }
  throw Error('No such prompt');
}
const firstMenu = state => until(state, v => v.game.phase === 'action' && words(v.waitingFor?.title) === FIRST);

const sale = view => {
  const index = rows(view).indexOf('Sell patents');
  return {type: 'or', index, response: card(view.waitingFor.options[index].cards[0].name)};
};

// One whole action, with its further questions. Sells a card when the seat has one.
function act(state, seat) {
  const view = views(state)[seat];
  const names = rows(view);
  state = names.includes('Sell patents') ? engine.play(state, seat, sale(view)) :
    answer(state, seat, a => ![PASS, END].includes(names[a.index]));
  for (let v; (v = views(state)[seat]).waitingFor && !atMenu(v);) state = answer(state, seat);
  return state;
}
const pass = (state, seat) => engine.play(state, seat, option(rows(views(state)[seat]).indexOf(PASS)));
const passed = (state, seat) => views(state)[seat].game.passedPlayers.includes(views(state)[seat].color);

for (const count of [2, 3, 5]) {
  test('a turn of ' + count + ' players is two actions, an action and a pass, or a pass', () => {
    const {state, seat} = firstMenu(deal(count));
    const {color, waitingFor} = views(state)[seat];
    assert.ok(waitingFor.options.some(o => o.title === PASS));
    assert.ok(passed(pass(state, seat), seat));

    const one = act(state, seat);
    const twin = act(twinOf(state), seat);
    const menu = views(one)[seat];
    const names = rows(views(twin)[seat]);
    assert.equal(menu.waitingFor.title, NEXT);
    assert.equal(menu.thisPlayer.actionsTakenThisRound, 1);
    assert.ok(names.includes(END) && names.includes(PASS));
    assert.deepEqual(rows(menu), names.filter(name => name !== END));
    assert.equal(one.turnCuts[color], state.turnCuts[color]);

    // The menu that a normal game had here is refused, and the prompt stays.
    const end = names.indexOf(END);
    for (const index of [end, 99, -1, 1.5]) assert.throws(() => engine.play(one, seat, option(index)), {status: 400});
    assert.deepEqual(views(one)[seat], menu);
    assert.equal(rows(menu)[end], names[end + 1]);
    assert.notEqual(answer(one, seat, a => a.index === end).revision, one.revision);

    // A restart between the two actions.
    const again = restarted.inspect(cold(one), true).views[seat];
    assert.deepEqual(again.waitingFor, menu.waitingFor);
    assert.equal(again.requestId, menu.requestId);

    const two = act(cold(one), seat);
    assert.ok(!passed(two, seat) && !views(two)[seat].waitingFor);
    assert.notEqual(two.turnCuts[color], one.turnCuts[color]);
    const added = Object.keys(two.history.rows).filter(i => !(i in one.history.rows)).map(i => two.history.rows[i]);
    assert.ok(added.length && added.every(row => row.turn === one.history.last.turn && row.actor === color));

    const out = pass(one, seat);
    assert.ok(passed(out, seat));
    assert.notEqual(out.turnCuts[color], one.turnCuts[color]);
  });
}

test('the last player left acts until they pass', () => {
  let {state, seat} = firstMenu(deal(3));
  for (let i = 0; i < 2; i++) ({state, seat} = firstMenu(pass(state, seat)));
  for (const taken of [1, 2, 3]) {
    state = act(state, seat);
    const menu = views(state)[seat];
    assert.equal(menu.thisPlayer.actionsTakenThisRound, taken);
    assert.ok(rows(menu).includes(PASS) && !rows(menu).includes(END));
  }
  assert.notEqual(views(pass(state, seat))[seat].game.phase, 'action');
});

test('a corporation\'s required first action is the first of the two, and can be passed', () => {
  const dealt = deal(2, 'Tharsis Republic');
  const {state, seat} = until(dealt, v => words(v.waitingFor?.options?.[0].title)?.startsWith('Take first action of'));
  assert.equal(rows(views(state)[seat])[1], PASS);
  assert.ok(passed(pass(state, seat), seat));
  const take = state => {
    state = engine.play(state, seat, option(0));
    while (!atMenu(views(state)[seat])) state = answer(state, seat);
    return views(state)[seat];
  };
  const menu = take(state);
  assert.equal(menu.waitingFor.title, NEXT);
  assert.equal(menu.thisPlayer.actionsTakenThisRound, 1);
  assert.deepEqual(rows(menu), rows(take(twinOf(state))).filter(name => name !== END));
});

test('no card in a phone game changes the number of actions in a turn', () => {
  const {saved} = engine.create(['A', 'B', 'C', 'D', 'E'], false, 'yours', true);
  const cards = [saved.preludeDeck, saved.projectDeck].flatMap(deck => deck.drawPile)
    .concat(saved.players.flatMap(p => [...p.dealtPreludeCards, ...p.dealtProjectCards]));
  assert.ok(cards.length > 200);
  for (const name of ['Head Start', 'Mars Maths', 'Tool with the First Order (VIII)']) assert.ok(!cards.includes(name));
});

test('a save must say if it is a Fast mode game', () => {
  const state = deal(2);
  for (const value of [undefined, null, 'true', 1, 0, {}]) {
    const bad = cold(state);
    bad.saved.gameOptions.fastModeOption = value;
    assert.throws(() => engine.inspect(cold(bad)), {status: 503});
    assert.throws(() => engine.play(cold(bad), 0, option(0)), {status: 503});
  }
  const {saved, warnings, tail, requestIds, revision} = state;
  const pilot = {version: 1, saved, warnings, tail, requestIds, revision};
  assert.throws(() => engine.inspect(cold(pilot)), {status: 503});
  engine.inspect(twinOf(pilot));
});

test('a computer weighs a second Fast mode action like a first one, and other games as before', () => {
  let differs = 0;
  let ends = 0;
  for (const fast of [true, false]) {
    for (let game = 0; game < 2; game++) {
      let state = engine.create(['A', 'B', 'C'], false, 'yours', fast);
      while (state.saved.phase !== 'end') {
        const seat = state.requestIds.findIndex(Boolean);
        if (seat < 0) break;
        const view = views(state, [seat])[seat];
        const first = {...view, thisPlayer: {...view.thisPlayer, actionsTakenThisRound: 0}};
        for (const level of ['easy', 'normal', 'hard']) {
          const [picked, expected] = [view, first].map(v => JSON.stringify(engine.choices(v, level, engine.newStrategyVersion(level))));
          if (fast || level !== 'hard') assert.equal(picked, expected);
          else if (picked !== expected) differs++;
        }
        const [{index}] = engine.choices(view, 'hard', 3);
        if (atMenu(view) && rows(view)[index] === END) ends++;
        state = answer(state, seat);
      }
    }
  }
  assert.ok(differs && ends);
});

for (const levels of [
  ['easy', 'normal'],
  ['hard', 'hard'],
  ['hard', 'normal', 'easy'],
  ['hard', 'hard', 'hard', 'hard'],
  ['normal', 'normal', 'normal', 'normal', 'normal'],
]) {
  test('computers finish Fast mode games without a short turn: ' + levels.join(', '), () => {
    const {Game, Server, create, choices, newStrategyVersion} = engine;
    for (let i = 0; i < 4; i++) {
      const game = Game.deserialize(create(levels.map((_, seat) => 'Seat' + seat), i % 2 === 0, 'yours', true).saved);
      let turn;
      for (let step = 0; step < 3000 && game.phase !== 'end'; step++) {
        const seat = game.players.findIndex(p => p.getWaitingFor() && !p.getWaitingFor().optional);
        const p = game.players[seat];
        const {title, options} = p.getWaitingFor();
        const [action] = choices(Server.getPlayerModel(p), levels[seat], newStrategyVersion(levels[seat]));
        const required = words(options?.[0].title)?.startsWith?.('Take first action of');
        if (title === FIRST || title === NEXT || required) {
          if (turn?.player !== p || turn.generation !== game.generation || title === FIRST) {
            assert.ok(!turn || turn.passed || turn.alone || turn.actions === 2, JSON.stringify({...turn, player: undefined}));
            turn = {player: p, generation: game.generation, actions: 0};
          }
          turn.alone ||= game.getPassedPlayers().length === levels.length - 1;
          const picked = options[action.index].title;
          assert.notEqual(picked, END);
          if (picked === PASS) turn.passed = true;
          else turn.actions++;
        }
        p.process(action);
      }
      assert.equal(game.phase, 'end');
    }
  });
}

const form = extra => ({friends: ['east'], title: 'Mars', requestId: randomUUID(), ...extra});
const listed = async (api, seat, id) => {
  const {games, pending = []} = await api(seat, 'home');
  return [...games, ...pending].find(game => game.id === id);
};

test('a creation takes Fast mode as a boolean, repeats with the same value only, and lists it for every seat', async t => {
  const {api} = await group(t, undefined, undefined, {pilot: true});
  assert.equal((await api(0, 'home')).supportsFastMode, true);
  for (const fastMode of ['yes', 1, 0, null, {}]) {
    await api(0, 'create', form({fastMode}), 400);
    await api(0, 'open', form({open: 1, fastMode}), 400);
  }
  assert.equal((await api(0, 'home')).games.length, 0);
  for (const extra of [{}, {computers: ['normal']}, {showVP: 'all'}]) {
    for (const fastMode of [true, false]) {
      const body = form({...extra, fastMode});
      const {id} = await api(0, 'create', body);
      assert.equal((await api(0, 'create', body)).id, id);
      await api(0, 'create', {...body, fastMode: !fastMode}, 409);
      const unsaid = await api(0, 'create', {...body, fastMode: undefined}, fastMode ? 409 : 200);
      if (!fastMode) assert.equal(unsaid.id, id);
      for (const seat of [0, 1]) assert.equal((await listed(api, seat, id)).fastMode, fastMode || undefined);
      assert.equal((await listed(api, 1, id)).joined, false);
      assert.equal((await api(0, 'view', {id})).game.gameOptions.fastModeOption, fastMode);
    }
  }
});

for (const fastMode of [true, undefined]) {
  test('a link game keeps the choice of its host, Fast mode ' + !!fastMode, async t => {
    const {api} = await group(t, undefined, undefined, {pilot: true});
    const {id} = await api(0, 'open', form({friends: [], open: 2, automatic: true, fastMode}));
    const {link} = await api(0, 'link', {id});
    await api(1, 'claim', {link});
    for (const seat of [0, 1]) assert.equal((await listed(api, seat, id)).fastMode, fastMode);
    await api(2, 'claim', {link});
    for (const seat of [0, 1, 2]) {
      assert.equal((await listed(api, seat, id)).fastMode, fastMode);
      assert.equal((await api(seat, 'view', {id})).game.gameOptions.fastModeOption, !!fastMode);
    }
  });
}

// Answers for both people until one of them is at the first menu of a turn. Each keeps three cards.
async function toFirstMenu({api, post}, id) {
  for (let i = 0; i < 200; i++) {
    for (const seat of [0, 1]) {
      const view = await api(seat, 'view', {id});
      if (view.game.phase === 'action' && words(view.waitingFor?.title) === FIRST) return {seat, view};
      if (!view.waitingFor) continue;
      for (const action of view.waitingFor.type === 'initialCards' ? [opening(view)] : engine.choices(view, 'normal')) {
        const response = await post(seat, 'move', {id, requestId: view.requestId, action});
        if (response.ok) break;
        assert.equal(response.status, 400);
      }
    }
  }
  throw Error('No turn');
}

test('a stale or crafted move after the first action changes nothing, and only the next player is alerted', async t => {
  const table = await group(t, ['west', 'east'], 'test/qa-recovery-worker.mjs', {pilot: true});
  const {api, stack} = table;
  for (const seat of [0, 1]) {
    await api(seat, 'simulation', {zone: 'UTC', enabled: true});
    await api(seat, 'preferences', {zone: 'UTC', reminder: 24, sleep: false});
  }
  const {id} = await api(0, 'create', form({title: 'Multiplayer', fastMode: true}));
  await api(1, 'join', {id});
  const {seat, view} = await toFirstMenu(table, id);
  const other = 1 - seat;
  const alerts = async seat => (await api(seat, 'home')).simulatedAlerts.length;
  const before = [await alerts(seat), await alerts(other)];
  const waiting = await api(other, 'view', {id});

  const first = {id, requestId: view.requestId, action: sale(view)};
  const menu = await api(seat, 'move', first);
  assert.equal(menu.waitingFor.title, NEXT);
  assert.ok(!rows(menu).includes(END));
  await api(seat, 'move', first, 409);
  await api(seat, 'move', {id, requestId: view.requestId, action: sale(menu)}, 409);
  for (const index of [99, -1]) await api(seat, 'move', {id, requestId: menu.requestId, action: option(index)}, 400);
  assert.deepEqual(await api(seat, 'view', {id}), menu);
  assert.equal((await api(other, 'view', {id})).requestId, waiting.requestId);
  assert.deepEqual([await alerts(seat), await alerts(other)], before);

  await stack.restart();
  assert.deepEqual(await api(seat, 'view', {id}), menu);
  assert.ok(!(await api(seat, 'move', {id, requestId: menu.requestId, action: sale(menu)})).waitingFor);
  assert.deepEqual([await alerts(seat), await alerts(other)], [before[0], before[1] + 1]);
});

for (const run of [
  {fastMode: true, route: 'home', expected: undefined},
  {fastMode: true, route: 'view', expected: undefined},
  {fastMode: false, route: 'home', expected: 'playing'},
  {fastMode: false, route: 'view', expected: 'playing'},
]) {
  test('computers left without an alarm by an older service ' + JSON.stringify(run), async t => {
    const {api} = await group(t, ['west'], 'test/speed-worker.mjs');
    const {id} = await api(0, 'create', {title: 'Stopped', friends: [], computers: ['normal', 'hard'], fastMode: run.fastMode});
    const table = async () => JSON.parse((await api(null, 'fixture', {id, row: true})).meta);
    const settle = async (polls = 100) => {
      for (let i = 0; i < polls && (await table()).computerStatus === 'playing'; i++) await delay(20);
      return table();
    };
    const dealt = await settle();
    assert.equal(dealt.computerStatus, undefined);
    await api(null, 'fixture', {id, replace: {meta: JSON.stringify({...dealt, computerStatus: 'playing'})}});
    await api(0, run.route, {id});
    assert.equal((await settle(run.expected ? 15 : 100)).computerStatus, run.expected);
  });
}

test('the actions of a turn are one wait, and every answer counts, with Fast mode as without', async t => {
  const table = await group(t, ['west', 'east'], 'test/response-time-worker.mjs', {pilot: true});
  const {api} = table;
  for (const fastMode of [true, false]) {
    const {id} = await api(0, 'create', form({title: 'Multiplayer', fastMode}));
    await api(1, 'join', {id});
    const {view, seat} = await toFirstMenu(table, id);
    assert.equal(view.game.gameOptions.fastModeOption, fastMode);
    const other = 1 - seat;
    const start = Date.UTC(2099, 0, 1);
    const clock = async at => {
      const {players} = await api(null, 'fixture', {id, at: start + at});
      return ['west', 'east'].map(name => players.find(p => p.name === name).responseTime);
    };
    const before = await clock(1000);
    const menu = await api(seat, 'move', {id, requestId: view.requestId, action: sale(view)});
    const one = await clock(4000);
    assert.deepEqual(one[seat], {...before[seat], responses: before[seat].responses + 1});
    assert.deepEqual(one[other], before[other]);
    await api(seat, 'move', {id, requestId: menu.requestId, action: sale(menu)});
    const two = await clock(9000);
    assert.deepEqual(two[seat], {elapsedMs: before[seat].elapsedMs + start + 4000 - before[seat].startedAt, responses: before[seat].responses + 2});
    assert.deepEqual(two[other], {...before[other], startedAt: start + 4000});
  }
});
