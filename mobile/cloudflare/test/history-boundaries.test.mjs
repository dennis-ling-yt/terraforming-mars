import assert from 'node:assert/strict';
import {mkdtemp, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {after, before, test} from 'node:test';
import {activityEntry} from '../../server/log.mjs';
import {groups} from '../../src/activityGroups.ts';
import {emptyPayment} from '../../src/game.ts';
import {deal} from '../../tests/native/projects.mjs';
import {bundle} from '../build.mjs';

let engine, dir;
before(async () => {
  dir = await mkdtemp(join(tmpdir(), 'mars-history-'));
  await bundle(dir, 'engine.mjs');
  engine = await import(join(dir, 'worker.mjs'));
});
after(async () => {
  if (dir) await rm(dir, {recursive: true, force: true});
});

const pick = (...cards) => ({type: 'card', cards});
const choose = (index, response = {type: 'option'}) => ({type: 'or', index, response});

function game(corporation = 'CrediCor', first = 'Donation') {
  let state = engine.create(['Sol', 'Luna']);
  const pack = [
    [[corporation], ['Helion']],
    [[first, 'Supply Drop'], ['Biofuels', 'Power Generation']],
    [['Research', 'Mine', 'Fish', 'Birds'], ['Satellites']],
  ];
  const play = (cmd, seat = 0) => {
    state = JSON.parse(JSON.stringify(engine.play(state, seat, cmd)));
  };
  const read = () => engine.inspect(state, true);
  const prompt = () => read().views[0].waitingFor;
  const place = () => play({type: 'space', spaceId: prompt().spaces[0]});
  ['Corporation', 'Prelude', 'Project'].forEach((kind, i) => deal(state.saved, kind, pack[i]));
  for (const seat of [0, 1]) play({type: 'initialCards', responses: pack.map(hand => pick(...hand[seat]))}, seat);
  play(pick(first));
  if (first === 'Donation') {
    play(pick('Supply Drop'));
    for (const name of pack[1][1]) play(pick(name), 1);
  }
  return {state, play, read, prompt, place};
}

test('Project Eden keeps its origin and action across a discard prompt and three placements', () => {
  const {read, prompt, play, place} = game('CrediCor', 'Project Eden');
  play(choose(prompt().options.findIndex(option => option.title === 'Discard 3 cards')));
  assert.equal(prompt().type, 'card');
  play(pick('Fish', 'Birds', 'Mine'));
  for (let i = 0; i < 3; i++) {
    play(choose(0));
    if (i === 0) {
      const ocean = read().views[0].game.spaces.find(space => space.spaceType === 'ocean' && space.bonus.includes(3));
      play({type: 'space', spaceId: ocean.id});
    } else place();
  }
  const {views, log} = read();
  const eden = log.find(row => row.data[1]?.value === 'Project Eden');
  const tiles = views[1].game.spaces.filter(space => space.placement);
  assert.equal(tiles.length, 3);
  assert.ok(tiles.every(space => space.placement.source === 'Project Eden'));
  assert.ok(eden.history.action);
  const placements = log.filter(row => row.history?.tile);
  assert.equal(placements.length, 3);
  assert.ok(placements.every(row => row.history.action === eden.history.action));
  assert.notEqual(placements[0].history.turn, placements[1].history.turn);
});

test('the forced first action of Tharsis Republic includes its city', () => {
  const {read, play, place} = game('Tharsis Republic');
  play(choose(0));
  place();
  const {log} = read();
  const city = log.find(row => row.history?.tile);
  const first = log.find(row => row.message.includes('took the first action'));
  assert.ok(city.history.action);
  assert.equal(first.history?.action, city.history.action);
});

test('a private draw separates public actions even after hiding the named draw from a rival', () => {
  const {read, play, prompt} = game();
  for (const [card, megacredits] of [['Research', 11], ['Mine', 4]]) {
    const index = prompt().options.findIndex(option => option.title === 'Play project card');
    play(choose(index, {type: 'projectCard', card, payment: {...emptyPayment(), megacredits}}));
  }
  const {log, views} = read();
  const rows = log.slice(log.findIndex(row => row.history?.cost === 11));
  assert.ok(rows.some(row => row.playerId === views[0].id));
  const rival = rows.filter(row => !row.playerId).map(row => activityEntry(row, views[1].players)).reverse();
  assert.deepEqual(rival.map(row => row.history?.role), [undefined, 'action', undefined, 'action']);
  assert.notEqual(rival[1].history.turn, rival[3].history.turn);
  assert.deepEqual(groups(rival).map(({root, results}) => [root, ...results]), rival.map(row => [row]));
});

test('a final greenery keeps its placing player and is no played card', () => {
  const {state, read, play} = game();
  Object.assign(state.saved, {phase: 'production', oxygenLevel: 14, temperature: 8});
  state.saved.players[0].plants = 8;
  for (const space of state.saved.board.spaces.filter(s => s.spaceType === 'ocean').slice(0, 9)) {
    space.tile = {tileType: 1};
  }
  state.version = 1;
  delete state.rules;
  delete state.resume;
  const {views} = read();
  const spaceId = views[0].waitingFor.options[0].spaces[0];
  play(choose(0, {type: 'space', spaceId}));
  const placement = read().log.find(row => row.history?.tile);
  assert.equal(placement.history.actor, views[0].color);
  assert.ok(placement.history.action);
  assert.equal(placement.history.role, undefined);
});
