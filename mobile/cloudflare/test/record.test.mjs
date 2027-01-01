import assert from 'node:assert/strict';
import {mkdtemp, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {after, before, test} from 'node:test';
import {emptyPayment} from '../../src/game.ts';
import {deal} from '../../tests/native/projects.mjs';
import {bundle} from '../build.mjs';
import {group, opening} from './qa-group.mjs';

let engine, dir;
before(async () => {
  dir = await mkdtemp(join(tmpdir(), 'mars-record-'));
  await bundle(dir, 'test/record-game.mjs');
  engine = await import(join(dir, 'worker.mjs'));
});
after(() => rm(dir, {recursive: true, force: true}));

// A reader with just the text. Keep every position, including both sides of a correction.
function read(text) {
  function merge(old, patch) {
    if (!patch || typeof patch !== 'object' || Array.isArray(patch)) return patch;
    const entries = new Map(Object.entries(old ?? {}));
    for (const [name, value] of Object.entries(patch)) {
      if (value === null) entries.delete(name);
      else entries.set(name, merge(entries.get(name), value));
    }
    return Object.fromEntries(entries);
  }
  const {start, decisions} = JSON.parse(text);
  let n = start.after, position = start.state;
  const positions = [position];
  for (const line of decisions) {
    if (line.missing === undefined) assert.equal(line.n, ++n);
    else n += line.missing;
    position = merge(position, line.changes ?? {});
    positions.push(position);
  }
  return positions;
}

function store(t) {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  const query = (sql, ...params) => db.prepare(sql).all(...params);
  return {
    query,
    sql: {exec(sql, ...params) {
      const rows = query(sql, ...params);
      return Object.assign(rows, {toArray: () => rows.slice()});
    }},
    transactionSync(run) {
      db.exec('BEGIN');
      try {
        run();
        db.exec('COMMIT');
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
    },
    writes: () => query('SELECT total_changes() AS n')[0].n,
  };
}

function fixWorld(t) {
  let ids = 0, words = 1, clock = Date.UTC(2099, 0, 1);
  t.mock.method(Date, 'now', () => clock);
  t.mock.method(crypto, 'randomUUID', () => '00000000-0000-4000-8000-' + (ids++).toString(16).padStart(12, '0'));
  t.mock.method(crypto, 'getRandomValues', list => list.map(() => words++ * 2654435761));
  return seconds => {
    clock = Date.UTC(2099, 0, 1) + seconds * 1000 + 123;
    if (!seconds) { ids = 0; words = 1; }
  };
}

const names = ['__proto__', 'constructor', 'atlas', 'Atlas · Normal CPU', 'Nova · Easy CPU'];
const card = (...cards) => ({type: 'card', cards});
const cold = state => JSON.parse(JSON.stringify(state));
const offered = cards => Object.fromEntries(cards.map(c => [c.name, true]));
const mapSpace = s => s.a9 ?? ({c01: 'Ganymede', c02: 'Phobos'})[s.id];

function expected(views, offers) {
  const {game, players} = views[0];
  const owner = color => players.find(p => p.color === color).name;
  const goals = list => Object.fromEntries(list.filter(g => g.color).map(g => [g.name, g.playerName]));
  const tiles = game.spaces.filter(s => s.tileType !== undefined || s.color).map(s => {
    const kind = s.tileType === undefined ? 'claimed' : engine.tileTypeToString[s.tileType];
    return [mapSpace(s), s.color ? kind + ', ' + owner(s.color) : kind];
  });
  return {
    generation: game.generation, phase: game.phase, temperature: game.temperature, oxygen: game.oxygenLevel, oceans: game.oceans,
    order: players.map(p => p.name), passed: game.passedPlayers.map(owner), turn: players.find(p => p.isActive).name,
    milestones: goals(game.milestones), awards: goals(game.awards), tiles: Object.fromEntries(tiles),
    players: Object.fromEntries(views.map((view, seat) => {
      const {thisPlayer: p, waitingFor: prompt} = view;
      if (game.phase !== 'research' || !prompt) offers[seat] = [];
      else if (prompt.type === 'card') offers[seat] = prompt.cards;
      const corporation = p.tableau.find(c => engine.cardInfo(c.name).type === 'corporation') ?? view.pickedCorporationCard[0];
      return [p.name, {
        ...(corporation && {corporation: corporation.name}), TR: p.terraformRating,
        stock: {'M€': p.megacredits, steel: p.steel, titanium: p.titanium, plants: p.plants, energy: p.energy, heat: p.heat},
        production: {'M€': p.megacreditProduction, steel: p.steelProduction, titanium: p.titaniumProduction,
          plants: p.plantProduction, energy: p.energyProduction, heat: p.heatProduction},
        hand: offered(view.cardsInHand), preludes: offered(view.preludeCardsInHand),
        drafted: offered([...view.draftedCards, ...offers[seat]]),
        played: Object.fromEntries(p.tableau.map(c => [c.name, c.resources ?? 0])),
        tags: Object.fromEntries(Object.entries(p.tags).filter(([, n]) => n)),
      }];
    })),
  };
}

function scores(players) {
  const sorted = players.slice().sort((a, b) =>
    b.victoryPointsBreakdown.total - a.victoryPointsBreakdown.total || b.megacredits - a.megacredits);
  return Object.fromEntries(players.map(p => {
    const {total, terraformRating, milestones, awards, greenery, city, victoryPoints, detailsCards} = p.victoryPointsBreakdown;
    const place = sorted.findIndex(s => s.victoryPointsBreakdown.total === total && s.megacredits === p.megacredits) + 1;
    return [p.name, {place, total, TR: terraformRating, milestones, awards, greenery, cities: city, cardPoints: victoryPoints,
      cards: Object.fromEntries(detailsCards.filter(c => c.victoryPoint).map(c => [c.cardName, c.victoryPoint])),
      byGeneration: p.victoryPointsByGeneration}];
  }));
}

function privacy(text, state) {
  for (const id of [state.saved.id, state.saved.spectatorId, ...state.saved.players.map(p => p.id), ...state.requestIds]) {
    if (id) assert.ok(!text.includes(id));
  }
  assert.doesNotMatch(text, /[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}|"(?:id|color|seed|requestId|drawPile|rng|account|device)":/i);
  assert.doesNotMatch(text, /\b(?:red|blue|green|yellow|black|purple|orange|pink|bronze)\b/);
}

function playOne(state, seat, view, forced) {
  const commands = forced ? [forced] : engine.choices(view, 'normal', engine.newStrategyVersion('normal'));
  for (const cmd of commands.slice(0, 64)) {
    try {
      return engine.play(state, seat, cmd);
    } catch (error) {
      if (forced || error.status !== 400) throw error;
    }
  }
  assert.fail('No choice at decision ' + state.revision);
}

const advisor = 'World Government Advisor';
const project = (view, name, cost) => ({
  type: 'or', index: view.waitingFor.options.findIndex(o => o.type === 'projectCard'),
  response: {type: 'projectCard', card: name, payment: {...emptyPayment(), megacredits: cost}},
});

for (const [mode, draft, fast] of [
  ['without draft', false, false], ['with draft', true, false], ['with Stack Ranking', 'stack', false],
  ['in Fast mode', true, true], ['with World Government Advisor', false, false],
]) {
  test('only the text rebuilds every decision by five players ' + mode, t => {
    const clock = fixWorld(t);
    const storage = store(t);
    let state = engine.create(names, draft, 'yours', fast);
    const special = mode.includes(advisor);
    if (special) {
      deal(state.saved, 'Corporation', [['Helion']]);
      deal(state.saved, 'Prelude', [[advisor, 'Donation']]);
      deal(state.saved, 'Project', [['Land Claim', 'Research Outpost']]);
    }
    const positions = [], actors = [], offers = names.map(() => []);
    let views, repick, claim, solar = false, paid = false, elapsed = 0;
    for (;;) {
      views = engine.inspect(state).views;
      const position = expected(views, offers);
      positions.push(position);
      if (position.phase === 'end') break;
      assert.ok(state.revision < 1500);
      let seat = views.findIndex(v => v.waitingFor && !v.waitingFor.optional);
      let forced;
      if (draft === true && !repick && views[0].waitingFor?.optional && position.phase === 'drafting') {
        seat = 0;
        const {drafted} = position.players[names[0]];
        forced = card(views[0].waitingFor.cards.find(c => !Object.hasOwn(drafted, c.name)).name);
        repick = state.revision + 1;
      }
      const view = views[seat];
      const {waitingFor: prompt} = view;
      if (prompt.type === 'payment' && position.phase === 'research') {
        assert.ok(offers[seat].length);
        paid = true;
      }
      if (special && seat === 0 && position.generation === 1) {
        if (prompt.type === 'initialCards') forced = {type: 'initialCards', responses: [
          card('Helion'), card(advisor, 'Donation'), card('Land Claim', 'Research Outpost')]};
        if (position.phase === 'action' && prompt.type === 'or') {
          const hand = position.players[names[0]].hand;
          if (hand['Land Claim']) forced = project(view, 'Land Claim', 1);
          else if (hand['Research Outpost']) forced = project(view, 'Research Outpost', 18);
          else if (!solar) {
            forced = {type: 'or', index: prompt.options.findIndex(o => o.selectBlueCardAction), response: card(advisor)};
          }
        }
        if (prompt.title === 'Select space for claim') claim = prompt.spaces[0];
        if (prompt.title === 'Select space for claim' || prompt.title === 'Select place next to no other tile for city') {
          forced = {type: 'space', spaceId: claim};
        }
        if (position.phase === 'solar') solar = true;
      }
      actors.push(view.thisPlayer.name);
      clock(state.revision + 1);
      const start = performance.now();
      state = playOne(state, seat, view, forced);
      if (state.revision % 5 === 0 || state.saved.phase === 'end') {
        const writes = storage.writes();
        assert.equal(engine.saveRecord(storage, state), true);
        assert.equal(storage.writes() - writes, writes ? 2 : 3);
        state = cold(state);
      }
      elapsed += performance.now() - start;
    }
    const writes = storage.writes();
    const text = engine.copyGame(storage, state, draft === 'stack');
    t.diagnostic(state.revision + ' decisions, ' + Buffer.byteLength(text) + ' bytes, ' +
      (elapsed / state.revision).toFixed(3) + ' ms per decision including play and saves');
    assert.equal(storage.writes(), writes);
    privacy(text, state);
    const data = JSON.parse(text);
    assert.equal(data.format, 'terraformars-game');
    assert.equal(data.version, 1);
    assert.match(data.about, /JSON Merge Patch/);
    assert.equal(data.complete, true, data.incomplete);
    assert.ok(!('history' in data) && !('incomplete' in data));
    assert.deepEqual(data.game, {started: new Date(state.saved.gameLog[0].timestamp).toISOString(), map: 'Tharsis',
      draft: draft === 'stack' ? 'stack ranking' : draft ? 'on' : 'off', fastMode: fast,
      expansions: ['Corporate Era', 'Prelude', 'Prelude 2'], players: names});
    assert.deepEqual(Object.keys(data.spaces).sort(), views[0].game.spaces.map(mapSpace).sort());
    assert.equal(data.spaces.A1, 'land, 2 steel');
    assert.equal(data.spaces.A2, 'ocean, 2 steel');
    assert.equal(data.spaces.B2, 'land, volcanic, steel');
    assert.equal(data.spaces.E3, 'land, reserved for Noctis City, 2 plant');
    assert.deepEqual(data.result, scores(views[0].players));
    assert.equal(data.start.after, 0);
    assert.equal(data.decisions.length, state.revision);
    const rebuilt = read(text);
    const lines = text.split('\n').map(s => s.trim().replace(/,$/, '')).filter(s => s.startsWith('{"n":'));
    assert.deepEqual(lines.map(s => JSON.parse(s)), data.decisions);
    assert.deepEqual(rebuilt[0], positions[0]);
    for (const [i, d] of data.decisions.entries()) {
      assert.equal(d.player, actors[i]);
      assert.equal(d.gen, positions[i].generation);
      assert.equal(d.at, i + 1);
      assert.ok(d.did);
      assert.deepEqual(rebuilt[i + 1], positions[i + 1], 'decision ' + d.n + ' ' + d.did);
      for (const [space, old] of Object.entries(positions[i].tiles)) {
        const next = positions[i + 1].tiles[space];
        if (old !== next) assert.equal(d.changes.tiles[space], next ?? null);
      }
    }
    assert.ok(data.decisions[0].from.length >= 16);
    if (draft === 'stack') {
      const locks = data.decisions.filter(d => d.did.startsWith('Rank pack '));
      assert.ok(locks.some(d => !('changes' in d)) && locks.some(d => d.changes?.phase === 'research'));
      for (const d of locks) assert.ok(d.from.every(name => d.did.includes(name)));
    }
    if (draft === true) {
      const d = data.decisions[repick - 1];
      assert.ok(d.from.length && Object.values(d.changes.players[names[0]].drafted).includes(null));
      for (const name of names.slice(2, 4)) assert.ok(data.decisions.some(d => d.did.includes(name)));
    }
    if (special) {
      assert.ok(solar && data.decisions.some(d => d.did.includes('World Government Terraforming')));
      const space = mapSpace(views[0].game.spaces.find(s => s.id === claim));
      assert.ok(rebuilt.some(s => s.tiles[space] === 'claimed, __proto__'));
      assert.equal(rebuilt.at(-1).tiles[space], 'city, __proto__');
      assert.ok(paid);
    }
    assert.ok(rebuilt.some(s => Object.values(s.players).some(p => Object.values(p.played).some(n => n > 0))));
  });
}

test('a patch replaces and removes tiles, removes a card and changes a pick without losing unusual names', t => {
  const state = engine.create(names);
  const game = engine.Game.deserialize(cold(state.saved));
  const [one, two] = game.players;
  const [a, b] = game.board.spaces.filter(s => s.spaceType === 'land');
  a.tile = b.tile = {tileType: 0};
  a.player = one;
  b.player = two;
  const [old, pick] = one.dealtProjectCards;
  one.cardsInHand.push(old);
  two.draftedCards.push(old);
  const before = () => engine.recorder.before(game, state, 0, opening(engine.inspect(state).views[0]));
  const note = before();
  a.tile = {tileType: 2};
  delete b.tile;
  delete b.player;
  one.cardsInHand.pop();
  two.draftedCards[0] = pick;
  const result = {revision: 1};
  engine.recorder.after(game, state, result, note);
  const storage = store(t);
  assert.equal(engine.saveRecord(storage, result), true);
  const rows = storage.query('SELECT text FROM record ORDER BY id');
  const [head, start, decisions] = rows.map(row => JSON.parse(row.text));
  const [first, last] = read(JSON.stringify({start, decisions}));
  assert.deepEqual(last, head.state);
  assert.equal(first.tiles[game.board.A9[b.id]], 'greenery, constructor');
  assert.deepEqual(last.tiles, {[game.board.A9[a.id]]: 'city, __proto__'});
  assert.deepEqual(last.players.__proto__.hand, {});
  assert.deepEqual(last.players.constructor.drafted, {[pick.name]: true});
  two.draftedCards.push(pick);
  assert.throws(before, /repeat/);
});

test('equal points rank by M€, and players equal in both share a place', t => {
  const state = engine.create(names);
  state.saved.players.forEach((p, i) => {p.megaCredits = [3, 9, 9, 0, 3][i];});
  const {result} = JSON.parse(engine.copyGame(store(t), cold(state)));
  assert.equal(new Set(names.map(name => result[name].total)).size, 1);
  assert.deepEqual(names.map(name => result[name].place), [3, 1, 1, 5, 3]);
});

function finish(state, save) {
  const seats = state.saved.players.map(() => ({computer: 'normal', strategyVersion: 1}));
  while (state.saved.phase !== 'end') {
    const next = engine.advance(state, seats, 20);
    assert.ok(next.state.revision > state.revision && next.status !== 'paused');
    state = next.state;
    save(state);
    state = cold(state);
  }
  return state;
}

test('a broken start, head or batch yields only the final position and public history', t => {
  fixWorld(t);
  const storage = store(t);
  const state = finish(engine.create(names, true), s => assert.ok(engine.saveRecord(storage, s)));
  state.saved.gameLog.push({message: 'Private note', playerId: state.saved.players[0].id, data: []});
  const copy = () => engine.copyGame(storage, state);
  const good = copy();
  const end = read(good).at(-1);
  assert.equal(JSON.parse(good).complete, true);
  const rows = storage.query('SELECT * FROM record ORDER BY id');
  const fallback = () => {
    const text = copy();
    privacy(text, state);
    const data = JSON.parse(text);
    assert.equal(data.complete, false);
    assert.match(data.incomplete, /^There is no usable record.*final state/);
    assert.ok(!text.includes(':SP'));
    assert.deepEqual(data.start, {after: state.revision, state: end});
    assert.deepEqual(data.decisions, []);
    assert.ok(data.history.every(line => !line.startsWith('You bought') && !line.startsWith('Good luck')));
    assert.ok(!text.includes('Private note'));
    for (const name of names.slice(2, 4)) assert.ok(data.history.some(line => line.includes(name)));
  };
  for (const {id, text} of rows.slice(0, 4)) {
    storage.query('DELETE FROM record WHERE id=?', id);
    fallback();
    storage.query('INSERT INTO record VALUES (?,?)', id, '{');
    fallback();
    storage.query('UPDATE record SET text=? WHERE id=?', text, id);
  }
  for (const damage of [{changes: {extra: 1}}, {n: 2}]) {
    const lines = JSON.parse(rows[2].text);
    Object.assign(lines[0], damage);
    storage.query('UPDATE record SET text=? WHERE id=?', JSON.stringify(lines), rows[2].id);
    fallback();
  }
  storage.query('DROP TABLE record');
  fallback();
  assert.deepEqual(storage.query("SELECT name FROM sqlite_schema WHERE name='record'"), []);
});

test('recording, no recorder and a throwing hook all leave exactly the same game saves', t => {
  const reset = fixWorld(t);
  const start = engine.create(names, 'stack');
  function run(broken, at) {
    reset(0);
    const storage = store(t), saves = [], failures = [];
    const mocks = [];
    if (broken === 'off') {
      for (const method of ['before', 'after']) mocks.push(t.mock.method(engine.recorder, method, () => {}));
    } else if (broken) {
      const original = engine.recorder[broken];
      mocks.push(t.mock.method(engine.recorder, broken, (game, state, ...args) => {
        if (state.revision === at - 1) throw Error('Lost note');
        return original(game, state, ...args);
      }));
    }
    const began = performance.now();
    const state = finish(cold(start), s => {
      saves.push(JSON.stringify(s));
      if (!engine.saveRecord(storage, s)) failures.push(s.revision);
      assert.equal(JSON.stringify(s), saves.at(-1));
      assert.equal(engine.saveRecord(storage, s), true);
    });
    const elapsed = performance.now() - began;
    for (const mock of mocks) mock.mock.restore();
    const text = engine.copyGame(storage, state, true);
    if (!broken) t.diagnostic(state.revision + ' decisions, ' + Buffer.byteLength(text) + ' bytes, ' +
      (elapsed / state.revision).toFixed(3) + ' ms per decision including computers, play and saves');
    return {saves, failures, data: JSON.parse(text), positions: read(text)};
  }
  const good = run();
  assert.ok(good.data.complete);
  assert.deepEqual(good.failures, []);
  assert.deepEqual(run('off').saves, good.saves);
  for (const [method, at] of [['before', 1], ['before', 25], ['after', 25]]) {
    const {saves, failures, data, positions} = run(method, at);
    assert.deepEqual(saves, good.saves);
    assert.equal(failures.length, 1);
    assert.equal(data.complete, false);
    if (at === 1) {
      assert.equal(data.start.after, 1);
      assert.match(data.incomplete, /after decision 1/);
      assert.ok(data.history.length);
      assert.deepEqual(positions, good.positions.slice(1));
    } else {
      assert.equal(data.decisions[at - 1].missing, 1);
      assert.match(data.incomplete, /1 decision.*24 and 26/);
      assert.deepEqual(positions, good.positions);
    }
  }
});

const failHead = "CREATE TRIGGER fail BEFORE INSERT ON record WHEN NEW.id=-1 BEGIN SELECT RAISE(ABORT,'lost'); END";

test('a failed transaction leaves earlier rows, a skipped save leaves a gap, and a correction takes no decision', t => {
  fixWorld(t);
  const storage = store(t);
  const start = engine.create(names);
  const batches = [];
  const state = finish(start, s => batches.push(s));
  const save = s => assert.ok(engine.saveRecord(storage, s));
  const rows = () => storage.query('SELECT * FROM record ORDER BY id');
  save(batches[0]);
  const first = rows();
  storage.query(failHead);
  assert.equal(engine.saveRecord(storage, batches[1]), false);
  assert.deepEqual(rows(), first);
  storage.query('DROP TRIGGER fail');
  save(batches[3]);
  const head = JSON.parse(rows()[0].text);
  head.state.temperature = -100;
  storage.query('UPDATE record SET text=? WHERE id=-1', JSON.stringify(head));
  const last = JSON.parse(rows().at(-1).text);
  last.at(-1).changes = {...last.at(-1).changes, temperature: -100};
  storage.query('UPDATE record SET text=? WHERE id=?', JSON.stringify(last), head.revision);
  for (const s of batches.slice(4, -1)) save(s);
  const text = engine.copyGame(storage, state);
  const data = JSON.parse(text);
  assert.equal(data.complete, false);
  assert.match(data.incomplete, /changed without a recorded decision after decision/);
  assert.deepEqual(data.decisions.filter(d => 'missing' in d).map(d => d.missing),
    [batches[2].revision - batches[0].revision, 0, state.revision - batches.at(-2).revision]);
  assert.deepEqual(read(text).at(-1), expected(engine.inspect(state).views, []));
  assert.equal(data.decisions[0].n, 1);
  assert.equal(data.decisions.at(-2).n, batches.at(-2).revision);
});

test('a missing, unreadable or later head starts again before the next accepted decision', t => {
  fixWorld(t);
  for (const damage of ['DELETE FROM record WHERE id=-1', "UPDATE record SET text='{' WHERE id=-1", undefined]) {
    const storage = store(t);
    const start = engine.create(names);
    const first = engine.play(start, 0, opening(engine.inspect(start).views[0]));
    const second = engine.play(first, 1, opening(engine.inspect(first).views[1]));
    assert.ok(engine.saveRecord(storage, second));
    if (damage) storage.query(damage);
    const next = engine.play(cold(first), 2, opening(engine.inspect(first).views[2]));
    assert.ok(engine.saveRecord(storage, next));
    const state = finish(next, s => assert.ok(engine.saveRecord(storage, s)));
    const data = JSON.parse(engine.copyGame(storage, state));
    assert.equal(data.start.after, 1);
    assert.equal(data.decisions[0].player, names[2]);
    assert.equal(data.decisions.length, state.revision - 1);
  }
});

for (const failure of ['batched note', 'single note', 'transaction']) {
  test('a rollback drops the old choice even if the next ' + failure + ' fails', t => {
    fixWorld(t);
    const storage = store(t);
    let state = engine.create(names, 'stack');
    while (!state.ballot) {
      const views = engine.inspect(state).views;
      const seat = views.findIndex(v => v.waitingFor && !v.waitingFor.optional);
      state = playOne(state, seat, views[seat]);
    }
    const {views} = engine.inspect(state);
    const old = playOne(state, 0, views[0]);
    assert.ok(engine.saveRecord(storage, old));
    const discarded = JSON.parse(engine.copyGame(storage, old, true)).decisions.at(-1).did;
    if (failure === 'transaction') storage.query(failHead);
    else t.mock.method(engine.recorder, 'before', () => {throw Error('Lost note');}, {times: 1});
    const failed = playOne(cold(state), 1, views[1]);
    const separate = failure !== 'batched note';
    if (separate) assert.equal(engine.saveRecord(storage, failed), false);
    if (failure === 'transaction') storage.query('DROP TRIGGER fail');
    const next = playOne(failed, 2, views[2]);
    assert.equal(engine.saveRecord(storage, next), separate);
    const text = engine.copyGame(storage, next, true);
    const data = JSON.parse(text);
    assert.ok(!text.includes(discarded));
    assert.equal(data.complete, false);
    assert.equal(data.start.after, failed.revision);
  });
}

test('service saves only accepted moves, survives restart and copies only for joined players at the end', async t => {
  const people = ['west', 'east', 'south'];
  const {api, stack} = await group(t, people, 'test/speed-worker.mjs');
  await api(null, 'fixture', {timers: false, seed: 0.6});
  const {id} = await api(0, 'create', {title: 'Record', friends: ['east']});
  const fixture = data => api(null, 'fixture', {id, ...data});
  const row = () => fixture({row: true});
  const query = (...query) => fixture({query});
  const rows = () => query('SELECT * FROM record ORDER BY id');
  const report = async () => (await fixture({count: true})).logs.filter(([event]) => event.event === 'record_failed');
  const copy = async () => (await api(0, 'record', {id})).text;
  const view = seat => api(seat, 'view', {id});
  const move = (seat, requestId, action, status) => api(seat, 'move', {id, requestId, action}, status);
  await api(null, 'record', {id}, 401);
  await api(2, 'record', {id}, 404);
  await api(1, 'record', {id}, 403);
  await api(0, 'record', {id}, 409);
  assert.ok(!('copy' in await view(0)));
  await api(1, 'join', {id});
  const state = JSON.parse((await row()).state);
  deal(state.saved, 'Corporation', [['CrediCor'], ['Helion']]);
  deal(state.saved, 'Prelude', [['Great Aquifer', 'Donation'], ['Mohole', 'Supply Drop']]);
  const seats = state.saved.players.map(p => people.indexOf(p.name));
  await fixture({replace: {state: JSON.stringify(state)}});
  const start = await row();
  const [one, two] = seats;
  const v = await view(one);
  await move(one, v.requestId, {type: 'or', index: 99, response: {type: 'option'}}, 400);
  await move(one, v.requestId, {type: 'initialCards', responses: []}, 400);
  await fixture({lost: {game: true}});
  await move(one, v.requestId, opening(v), 500);
  assert.deepEqual(await row(), start);
  assert.deepEqual(await query("SELECT name FROM sqlite_schema WHERE name='record'"), []);
  await move(one, v.requestId, opening(v));
  await move(one, v.requestId, opening(v), 409);
  const earlier = await row();
  const other = await view(two);
  await move(two, other.requestId, opening(other));
  const {requestId} = await view(one);
  const first = card('Great Aquifer');
  const staged = actions => move(one, requestId, {type: 'staged', actions}, 400);
  const preview = actions => api(one, 'preview', {id, requestId, actions});
  const place = async actions => ({type: 'space', spaceId: (await preview(actions)).prompt.spaces[0]});
  const before = await rows();
  await staged([first, {type: 'space', spaceId: 'bad'}]);
  assert.deepEqual(await rows(), before);
  assert.deepEqual(await report(), []);
  const actions = [first, await place([first])];
  actions.push(await place(actions));
  await move(one, requestId, {type: 'staged', actions});
  assert.deepEqual((await rows()).map(r => r.id), [-1, 0, 1, 2, 5]);
  await fixture({replace: earlier});
  await move(two, other.requestId, opening(other));
  assert.deepEqual((await rows()).map(r => r.id), [-1, 0, 2]);
  await fixture({replace: start});
  await move(one, v.requestId, opening(v));
  await move(two, other.requestId, opening(other));
  await move(one, (await view(one)).requestId, {type: 'staged', actions});
  await stack.restart();
  await api(null, 'fixture', {timers: false});
  const afterRestart = await rows();
  assert.deepEqual(afterRestart.map(r => r.id), [-1, 0, 1, 2, 5]);

  async function step() {
    const game = JSON.parse((await row()).state);
    const views = engine.computerViews(game, [0, 1]);
    const i = views.findIndex(v => v.waitingFor && !v.waitingFor.optional);
    for (const cmd of engine.choices(views[i], 'normal')) {
      try {
        engine.play(game, i, cmd);
      } catch (error) {
        if (error.status === 400) continue;
        throw error;
      }
      return move(seats[i], game.requestIds[i], cmd);
    }
    assert.fail('No legal move');
  }

  await query('ALTER TABLE record RENAME TO earlier');
  await query('CREATE TABLE record (id INTEGER PRIMARY KEY, text TEXT CHECK (id != -1))');
  await step();
  assert.deepEqual(await rows(), []);
  assert.deepEqual(await report(), [[{service: 'mars-table', event: 'record_failed', game: id}]]);
  await query('DROP TABLE record');
  await query('ALTER TABLE earlier RENAME TO record');
  await fixture({lost: {older: true}});
  await step();
  assert.deepEqual(await rows(), afterRestart);
  let answer = await step();
  assert.equal(answer.game.phase === 'end', false);
  assert.ok(!('copy' in answer));
  const unfinished = await row();
  while (answer.game.phase !== 'end') answer = await step();
  assert.equal(answer.copy, true);
  assert.equal((await view(0)).copy, true);
  const ended = await row();
  const final = JSON.parse(ended.state);
  const recorded = await rows();
  const text = await copy();
  privacy(text, final);
  assert.ok(!text.includes(id));
  assert.equal(await copy(), text);
  assert.deepEqual(await row(), ended);
  assert.deepEqual(await rows(), recorded);
  const data = JSON.parse(text);
  assert.equal(data.start.after, 0);
  assert.equal(data.complete, false);
  assert.deepEqual(data.decisions.filter(d => 'missing' in d).map(d => d.missing), [2]);
  assert.deepEqual(data.decisions.slice(0, 7).map(d => d.n), [1, 2, 3, 4, 5, undefined, 8]);
  assert.equal(data.decisions.at(-1).n, final.revision);
  assert.deepEqual(read(text).at(-1), expected(engine.inspect(final).views, []));

  for (const mixed of [{...ended, meta: unfinished.meta}, {...unfinished, meta: ended.meta}]) {
    await fixture({replace: mixed});
    await api(0, 'record', {id}, 409);
    assert.ok(!('copy' in await view(0)));
  }
  await fixture({replace: ended});
  const cutoff = recorded.at(-3).id;
  await query('DELETE FROM record WHERE id>?', cutoff);
  await query('UPDATE record SET text=? WHERE id=-1',
    JSON.stringify({revision: cutoff, state: read(text).at(-3)}));
  const late = JSON.parse(await copy());
  assert.equal(late.decisions.at(-1).missing, 2);
  assert.equal(late.decisions.at(-2).n, cutoff);

  await query('DROP TABLE record');
  const old = await copy();
  privacy(old, final);
  assert.ok(!old.includes(id));
  assert.equal(JSON.parse(old).start.after, final.revision);
  assert.deepEqual(JSON.parse(old).decisions, []);
  assert.ok(JSON.parse(old).history.length);
  assert.deepEqual(await query("SELECT name FROM sqlite_schema WHERE name='record'"), []);
  await fixture({replace: unfinished});
  await api(0, 'record', {id}, 409);
  answer = await step();
  while (answer.game.phase !== 'end') answer = await step();
  const resumed = JSON.parse(await copy());
  assert.equal(resumed.start.after, 8);
  assert.ok(resumed.history.length);
  assert.equal(resumed.decisions[0].n, 9);
  assert.equal((await report()).length, 1);
});
