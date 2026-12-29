import assert from 'node:assert/strict';
import {mkdtemp, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {after, before, test} from 'node:test';
import {emptyPayment} from '../../src/game.ts';
import {deal} from '../../tests/native/projects.mjs';
import {bundle} from '../build.mjs';

let engine, dir, game, restores = 0;
before(async () => {
  dir = await mkdtemp(join(tmpdir(), 'mars-live-'));
  await bundle(dir, 'test/computer-game.mjs');
  engine = await import(join(dir, 'worker.mjs'));
  const {deserialize} = engine.Game;
  engine.Game.deserialize = (...args) => {
    restores++;
    return game = deserialize.apply(engine.Game, args);
  };
});
after(() => rm(dir, {recursive: true, force: true}));

const cold = value => JSON.parse(JSON.stringify(value));
function count(fn) {
  const from = restores;
  const result = fn();
  return {result, restores: restores - from};
}

// The same deck, IDs, boundaries and log times on every run.
function fixWorld(t) {
  let ids = 0;
  let words = 1;
  t.mock.method(Date, 'now', () => Date.UTC(2099, 0, 1));
  t.mock.method(crypto, 'randomUUID', () => '00000000-0000-4000-8000-' + (ids++).toString(16).padStart(12, '0'));
  t.mock.method(crypto, 'getRandomValues', list => list.map(() => words++ * 2654435761));
  return () => {ids = 0; words = 1;};
}

const levels = ['easy', 'normal', 'hard'];
const strategy = computer => ({computer, strategyVersion: engine.newStrategyVersion(computer)});

function playOn(state, players, limit, careful) {
  const saves = new Map();
  const batches = [];
  for (;;) {
    const {revision} = state;
    const {result, restores} = count(() => engine.advance(cold(state), players, limit, careful));
    assert.notEqual(result.status, 'paused');
    state = result.state;

    // Whatever watched one command is gone from the game that stays in memory.
    assert.ok(!game.players.some(p => Object.hasOwn(p, 'pay')));
    if (state.revision > revision) batches.push({choices: state.revision - revision, restores});
    saves.set(state.revision, JSON.stringify(state));
    if (result.status === 'playing') continue;
    if (state.saved.phase === 'end') return {saves, batches, state};
    const seat = players.findIndex((p, i) => !p.computer && state.requestIds[i]);
    const [view] = engine.computerViews(cold(state), [seat]);
    state = engine.play(cold(state), seat, engine.choices(view, 'normal')[0], undefined, careful);
  }
}

// The restores of the careful batches are those the service made on these games before it kept games in memory.
for (const {title, draft, person, seats, before} of [
  {title: 'a game between a person and two computers', draft: false, person: true, seats: 3, before: 262},
  {title: 'five computers that choose at once', draft: true, person: false, seats: 5, before: 466},
  {title: 'four computers in a Stack Ranking draft', draft: 'stack', person: false, seats: 4, before: 599},
]) {
  test(title + ' leaves the same saves whether computers continue on one game or restore every time', t => {
    const reset = fixWorld(t);
    const players = Array.from({length: seats}, (_, i) => person && i === 0 ? {} : strategy(levels[i % 3]));
    const start = cold(engine.create(players.map((_, i) => 'Seat' + i), draft));
    reset();
    const careful = playOn(start, players, 60, true);
    assert.ok(careful.batches.every(b => b.choices <= 12));
    assert.equal(careful.batches.reduce((n, b) => n + b.restores, 0), before);
    for (const {limit, largest} of [{limit: 12, largest: 12}, {largest: 60}]) {
      reset();
      const live = playOn(start, players, limit);
      assert.ok(live.batches.every(b => b.restores === 1));
      assert.ok(person || live.batches.some(b => b.choices === largest));
      for (const [revision, save] of live.saves) {
        if (careful.saves.has(revision)) assert.equal(save, careful.saves.get(revision), 'revision ' + revision);
      }
      assert.equal(live.state.revision, careful.state.revision);
    }
  });
}

const card = (...cards) => ({type: 'card', cards});

// A seat ready to play Asteroid without a target, or Research Outpost and then its space.
function outpost() {
  let state = engine.create(['sol', 'luna']);
  const pack = [[['CrediCor'], ['Helion']], [['Donation', 'Supply Drop'], ['Mohole', 'Power Generation']], [['Research Outpost', 'Asteroid'], []]];
  ['Corporation', 'Prelude', 'Project'].forEach((kind, i) => deal(state.saved, kind, pack[i]));
  state = cold(state);
  for (const i of [0, 1]) state = engine.play(state, i, {type: 'initialCards', responses: pack.map(hands => card(...hands[i]))});
  for (const i of [0, 1]) for (const name of pack[1][i]) state = engine.play(state, i, card(name));
  const {options} = engine.computerViews(state, [0])[0].waitingFor;
  const project = (name, megacredits) => ({type: 'or', index: options.findIndex(o => o.title === 'Play project card'),
    response: {type: 'projectCard', card: name, payment: {...emptyPayment(), megacredits}}});
  const build = project('Research Outpost', 18);
  const {prompt} = engine.preview(state, 0, [build]);
  return {state: cold(state), asteroid: project('Asteroid', 14), build, place: {type: 'space', spaceId: prompt.spaces[0]}};
}

test('a move restores once, a staged move twice, and a careful one before every step', () => {
  const {state, asteroid, build, place} = outpost();
  for (const {actions, expected} of [
    {actions: [asteroid], expected: 2},
    {actions: [build, place], expected: 3},
  ]) {
    const staged = {type: 'staged', actions};
    assert.equal(count(() => engine.play(cold(state), 0, staged)).restores, 2);
    assert.equal(count(() => engine.play(cold(state), 0, staged, undefined, true)).restores, expected);
  }
  assert.equal(count(() => engine.play(cold(state), 0, asteroid)).restores, 1);
});

test('a preview, a rejected command or a failed computer view never reaches the next move', t => {
  const reset = fixWorld(t);
  const {state, build, place} = outpost();
  reset();
  const expected = JSON.stringify(engine.play(cold(state), 0, build));
  const used = {
    preview: s => engine.preview(s, 0, [build, place]),
    rejection: s => assert.throws(() => engine.play(s, 0, {...build, response: {...build.response, payment: emptyPayment()}}), {status: 400}),
    'required requests': s => engine.requiredRequests(s),
    'computer view': s => {
      const {getPlayerModel} = engine.Server;
      engine.Server.getPlayerModel = player => {
        player.megacredits = 0;
        throw Error('Interrupted');
      };
      assert.throws(() => engine.computerViews(s, [0]), {message: 'Interrupted'});
      engine.Server.getPlayerModel = getPlayerModel;
    },
  };
  for (const [name, use] of Object.entries(used)) {
    const same = cold(state);
    engine.warm(same);
    use(same);
    reset();
    assert.equal(JSON.stringify(engine.play(same, 0, build)), expected, name);
  }
});

test('a discarded card is dealt again without what its last owner was warned about', () => {
  let {state} = outpost();
  const {saved} = state;
  saved.temperature = 8;

  // The other seat starts the next generation, so nobody looks at the dealt card before the save.
  saved.first = saved.players[1].id;
  saved.projectDeck.discardPile = [];
  saved.projectDeck.drawPile.length = 7;
  state = cold(state);
  const both = {live: state, cold: state};
  const step = (seat, choose) => {
    for (const kind of ['live', 'cold']) {
      const [view] = engine.computerViews(cold(both[kind]), [seat]);
      both[kind] = engine.play(kind === 'live' ? both.live : cold(both.cold), seat, choose(view.waitingFor));
    }
    assert.deepEqual(both.live.warnings, both.cold.warnings);
  };
  const option = (title, response) => ({options}) => ({type: 'or', index: options.findIndex(o => o.title === title), response});
  step(0, option('Sell patents', card('Asteroid')));
  assert.deepEqual(both.live.saved.projectDeck.discardPile, ['Asteroid']);
  step(0, option('Pass for this generation', {type: 'option'}));
  step(1, option('Pass for this generation', {type: 'option'}));
  const megacredits = Math.min(3, both.live.saved.players[1].megaCredits);
  step(0, () => card());
  step(1, () => card('Asteroid'));
  step(1, () => ({type: 'payment', payment: {...emptyPayment(), megacredits}}));
  assert.equal(both.live.saved.phase, 'action');
  assert.deepEqual(both.live.saved.players[1].cardsInHand, ['Asteroid']);
});
