import assert from 'node:assert/strict';
import {mkdtemp, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {after, before, test} from 'node:test';
import {activityEntry, recapPreview} from '../../server/log.mjs';
import {deal} from '../../tests/native/projects.mjs';
import {bundle} from '../build.mjs';

let engine, dir, initial;
before(async () => {
  dir = await mkdtemp(join(tmpdir(), 'mars-results-'));
  await bundle(dir, 'engine.mjs');
  engine = await import(join(dir, 'worker.mjs'));
  initial = engine.create(['Sol', 'Luna']);
});
after(async () => {
  if (dir) await rm(dir, {recursive: true, force: true});
});

const group = {turn: '1:6', action: '1:7', actor: 'red'};
const player = {type: 2, value: 'red'};
const card = value => ({type: 3, value});
const amount = {type: 1, value: '2'};
const steel = {type: 15, value: 'steel'};
const root = {message: '${0} played ${1}', data: [player, card('Mine')]};
const gain = {message: '${0} gained ${1}${2} because of ${3}', data: [player, amount, steel, card('Mine')]};
const tr = {message: '${0} gained ${1}:i:tr: from ${2}', data: [player, amount, card('Mine')]};
const bonus = {message: '${0} gained ${1}${2}', data: [player, amount, steel]};
const roles = rows => rows.map(row => row.history?.role);

function project(lines, {pending, placements, tile} = {}) {
  const state = structuredClone(initial);
  const rows = {};
  const start = state.saved.gameLog.length;
  for (const {history = group, ...line} of lines) {
    if (history) rows[state.saved.gameLog.length] = history;
    state.saved.gameLog.push({...line, timestamp: 42});
  }
  state.history = {version: 1, rows, pending, placements};
  if (tile) state.saved.board.spaces.find(s => s.id === tile.id).tile = tile;
  return engine.inspect(state, true).log.slice(start);
}

test('only the five public action templates lead explicitly sourced stock, production and TR gains', () => {
  for (const message of [
    root.message,
    '${0} played ${1} [ ${2} ]',
    '${0} used ${1} standard project',
    '${0} used ${1} action',
    '${0} took the first action of ${1} corporation',
  ]) {
    const data = message.includes('${2}') ? [...root.data, {type: 18, value: '4:r:mc:'}] : root.data;
    const production = {...gain, data: [player, amount, {...steel, type: 16}, card('Mine')]};
    const rows = project([{message, data, history: {...group, cost: 4}}, gain, production, tr]);
    assert.deepEqual(roles(rows), ['action', 'result', 'result', 'result'], message);
    const entry = activityEntry(rows[0], [{color: 'red', name: 'Sol'}]);
    assert.deepEqual(entry.history, {...group, cost: 4, role: 'action'});
    assert.equal(entry.parts.find(part => part.card).card, 'Mine');
  }
});

test('pass and end turn discard stale grouping fields and interrupt matching results', () => {
  for (const message of ['${0} passed', '${0} ended turn']) {
    const rows = project([root, gain, {message, data: [player]}, tr]);
    for (const key of ['actor', 'turn', 'action', 'role']) assert.equal(rows[2].history?.[key], undefined, key);
    assert.deepEqual(roles(rows), ['action', 'result', undefined, undefined]);
  }
});

test('private, incomplete and unrecognized starts cannot authorize a later gain', () => {
  for (const line of [
    {...root, playerId: 'owner'},
    {...root, history: null},
    {...root, history: {...group, actor: 'green'}},
    {...root, history: {...group, action: ''}},
    {...root, history: {...group, turn: undefined}},
    {...root, data: [{...player, type: 0}, card('Mine')]},
    {...root, data: [player, {type: 0, value: 'Mine'}]},
    {...root, message: '${0} used ${1} action with ${2}'},
  ]) {
    assert.deepEqual(roles(project([line, gain])), [undefined, undefined]);
  }
  const rows = project([root, gain], {pending: group});
  assert.deepEqual(rows.map(row => row.history), [{actor: 'red'}, {actor: 'red'}]);
});

test('an interruption keeps earlier results but never resumes the run, even after filtering', () => {
  for (const line of [
    bonus,
    {...bonus, data: [player, amount, {...steel, value: 'megacredits'}]},
    {...gain, playerId: 'owner'},
    {...gain, history: null},
    {...gain, history: {...group, action: '1:8'}},
    {...gain, history: {...group, turn: '1:7:1'}},
    {...gain, history: {...group, actor: 'green'}},
    {...gain, data: [{...player, value: 'green'}, ...gain.data.slice(1)]},
    {...gain, data: [player, amount, steel, card('Mining Area')]},
    {...gain, data: [player, amount, steel, {type: 0, value: 'Mine'}]},
    {...gain, data: [player, amount, {...steel, type: 17}, card('Mine')]},
    {...gain, message: '${0} lost ${1}${2} because of ${3}'},
    {...tr, data: [player, amount, card('Other')]},
    {...tr, data: [player, amount, {type: 0, value: 'Mine'}]},
  ]) {
    const rows = project([root, gain, line, tr]);
    assert.deepEqual(roles(rows), ['action', 'result', undefined, undefined], JSON.stringify(line));
    if (line.playerId) {
      assert.equal(rows[2].history, undefined);
      const view = {id: 'rival', color: 'blue', players: [{tableau: [{}]}], game: {generation: 1}};
      const recap = recapPreview(engine.turnWindowFor(view, rows, {turnCuts: {blue: null}, tail: []}));
      assert.deepEqual(roles(recap.entries), ['action', 'result', undefined]);
      assert.deepEqual(recap.entries.at(-1).history, group);
    }
  }
});

test('a reused action starts afresh, but repeated cards invalidate every result for that ID', () => {
  const other = {...root, data: [player, card('Fish')]};
  const fish = {...tr, data: [player, amount, card('Fish')]};
  assert.deepEqual(roles(project([root, gain, other, fish, tr])), ['action', 'result', 'action', 'result', undefined]);
  assert.deepEqual(roles(project([root, gain, other, fish, root, tr])),
    ['action', undefined, 'action', undefined, 'action', undefined]);
});

test('placements require an exact live link and an explicit tile card for multiple starts', () => {
  const id = initial.saved.board.spaces.find(s => s.spaceType === 'ocean').id;
  const link = {id, event: '1:8:' + id};
  const record = {event: link.event, source: 'Great Aquifer', actor: 'red', tileType: 1};
  const tile = {id, tileType: 1};
  const ocean = {
    message: '${0} ${1} ${2} at ${3}',
    data: [player, {type: 0, value: 'placed'}, {type: 0, value: 'ocean tile'}, {type: 13, value: id}],
    history: {...group, tile: link},
  };
  const aquifer = {...root, data: [player, card(record.source)]};
  const read = (lines, placement = record, board = tile) =>
    roles(project(lines, {placements: {[id]: placement}, tile: board}));
  assert.deepEqual(read([aquifer, ocean, bonus, ocean]), ['action', 'result', undefined, undefined]);
  for (const line of [
    {...ocean, message: '${0} moved ${2} at ${3}'},
    {...ocean, data: [player, {type: 0, value: 'removed'}, ...ocean.data.slice(2)]},
    {...ocean, data: [...ocean.data.slice(0, 3), {type: 0, value: id}]},
    {...ocean, data: [...ocean.data.slice(0, 3), {type: 13, value: 'other'}]},
    {...ocean, history: group},
  ]) {
    assert.deepEqual(read([aquifer, line]), ['action', undefined]);
  }
  for (const change of [{event: 'old'}, {source: undefined}, {source: 'Mine'}, {actor: 'green'}, {tileType: 2}]) {
    assert.deepEqual(read([aquifer, ocean], {...record, ...change}), ['action', undefined]);
  }
  assert.deepEqual(roles(project([aquifer, ocean])), ['action', undefined]);
  assert.deepEqual(read([aquifer, ocean, root]), ['action', undefined, 'action']);
  assert.deepEqual(read([aquifer, root, ocean], {...record, source: 'Mine'}), ['action', 'action', undefined]);
  const malformed = {...ocean, history: {...group, tile: {...link, event: 8}}};
  assert.deepEqual(read([aquifer, malformed], {...record, event: 8}), ['action', undefined]);
  assert.deepEqual(read([aquifer, ocean], record, {...tile, card: 'Mine'}), ['action', undefined]);
  assert.deepEqual(read([root, aquifer, ocean], record, {...tile, card: 'Mine'}), ['action', 'action', undefined]);
  assert.deepEqual(read([root, aquifer, ocean], record, {...tile, card: record.source}), ['action', 'action', 'result']);
});

test('Great Aquifer replay resolves its first ocean before a steel bonus breaks the chain', () => {
  let state = structuredClone(initial);
  const pick = (...cards) => ({type: 'card', cards});
  const play = (seat, cmd) => {
    state = JSON.parse(JSON.stringify(engine.play(state, seat, cmd)));
  };
  deal(state.saved, 'Corporation', [['CrediCor'], ['Helion']]);
  deal(state.saved, 'Prelude', [['Great Aquifer', 'Donation'], ['Biofuels', 'Power Generation']]);
  for (const seat of [0, 1]) {
    const {options} = engine.inspect(state).views[seat].waitingFor;
    play(seat, {type: 'initialCards', responses: options.map(o => pick(...o.cards.slice(0, o.min).map(c => c.name)))});
  }
  const start = engine.inspect(state).log.length;
  play(0, pick('Great Aquifer'));
  const first = engine.inspect(state).views[0];
  const steelOcean = first.game.spaces.find(s => s.spaceType === 'ocean' && s.bonus.includes(1));
  play(0, {type: 'space', spaceId: steelOcean.id});
  const pending = engine.inspect(state, true);
  assert.ok(state.tail.length);
  assert.ok(pending.log.slice(start).every(line => !line.history?.role && !line.history?.action));
  const drawOcean = first.game.spaces.find(s => s.spaceType === 'ocean' && s.bonus.includes(3));
  play(0, {type: 'space', spaceId: drawOcean.id});
  const snapshot = structuredClone(state);
  const {log, views} = engine.inspect(state, true);
  assert.deepEqual(state, snapshot);
  assert.ok(engine.inspect(state).log.every(line => !line.history));
  const rows = log.slice(start);
  assert.equal(rows[0].data[1].value, 'Great Aquifer');
  assert.equal(rows[2].message, bonus.message);
  assert.equal(rows[2].data[2].value, 'steel');
  assert.deepEqual(roles(rows.slice(0, 4)), ['action', 'result', undefined, undefined]);
  assert.equal(rows[1].history.tile.id, steelOcean.id);
  assert.equal(rows[3].history.tile.id, drawOcean.id);
  assert.ok(rows.some(row => row.playerId === views[0].id));
  for (const view of views) {
    const visible = rows.filter(row => !row.playerId || row.playerId === view.id);
    const cut = {length: start, generation: view.game.generation, boundary: crypto.randomUUID()};
    const recap = recapPreview(engine.turnWindowFor(view, log, {turnCuts: {[view.color]: cut}, tail: []}));
    assert.deepEqual(recap.entries, visible.slice(-3).map(row => activityEntry(row, view.players, true)));
  }
});
