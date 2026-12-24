import assert from 'node:assert/strict';
import {mkdtemp, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {after, before, test} from 'node:test';
import {pathToFileURL} from 'node:url';
import {emptyPayment} from '../../src/game.ts';
import {deal} from '../../tests/native/projects.mjs';
import {bundle} from '../build.mjs';

let dest, engine;
before(async () => {
  dest = await mkdtemp(join(tmpdir(), 'terraformars-values-'));
  await bundle(dest, 'engine.mjs');
  engine = await import(pathToFileURL(join(dest, 'worker.mjs')).href);
});
after(() => rm(dest, {recursive: true, force: true}));

test('real deals retain one-time production through cold starts and later opposing tags', () => {
  const pack = [
    [['CrediCor'], ['PhoboLog']],
    [['Donation', 'Supply Drop'], ['Biofuels', 'Power Generation']],
    [['Toll Station', 'AI Central'], ['Satellites']],
  ];
  const card = (...cards) => ({type: 'card', cards});
  const cold = state => JSON.parse(JSON.stringify(state));
  let state = engine.create(['Sol','Luna']);
  const play = (seat, cmd) => {state = cold(engine.play(cold(state), seat, cmd));};
  const read = seat => engine.inspect(cold(state)).views[seat];
  const turn = (seat, title, response) => {
    const index = read(seat).waitingFor.options.findIndex(o => o.title === title);
    assert.ok(index >= 0, title);
    play(seat, {type:'or', index, response});
  };
  const project = (seat, name, price) => turn(seat, 'Play project card',
    {type:'projectCard', card:name, payment:{...emptyPayment(), megacredits:price}});
  ['Corporation', 'Prelude', 'Project'].forEach((type,i) => deal(state.saved,type,pack[i]));
  const offer = read(0);
  const ai = cards => cards.find(c => c.name === 'AI Central');
  assert.equal(ai(offer.dealtProjectCards).facts.opening, true);
  assert.deepEqual(ai(offer.dealtProjectCards).facts, ai(offer.waitingFor.options.at(-1).cards).facts);
  assert.equal(ai(offer.dealtProjectCards).facts.requirements[0].current, 0);
  assert.equal(JSON.stringify(read(1)).includes('AI Central'), false);
  for (const seat of [0,1]) play(seat, {type:'initialCards', responses:pack.map(h => card(...h[seat]))});
  for (const seat of [0,1]) for (const name of pack[1][seat]) play(seat, card(name));
  const toll = cards => cards.find(c => c.name === 'Toll Station');
  assert.equal(toll(read(0).cardsInHand).facts.result.amount, 1);
  const before = read(0).thisPlayer.megacreditProduction;
  project(0, 'Toll Station',12);
  assert.equal(read(0).thisPlayer.megacreditProduction, before + 1);
  turn(0, 'Pass for this generation', {type:'option'});
  project(1, 'Satellites', 10);
  const after = read(0);
  assert.equal(after.players.find(p => p.name === 'Luna').tags.space, 2);
  const fact = toll(after.thisPlayer.tableau).facts;
  assert.equal(fact.result.when,'played');
  assert.equal(fact.result.amount,1);
  assert.equal(toll(read(1).players.find(p => p.name === 'Sol').tableau).facts.result.amount,1);
  const legacy = cold(state);
  delete legacy.recordedOutcomes;
  assert.equal(toll(engine.inspect(legacy).views[0].thisPlayer.tableau).facts,undefined);
});

const choose = (...cards) => ({type:'card', cards});
const cold = state => JSON.parse(JSON.stringify(state));
const view = state => engine.inspect(cold(state)).views[0];
const move = (state, action) => cold(engine.play(cold(state), 0, action));
function turn(state, title, response) {
  const index = view(state).waitingFor.options.findIndex(o => o.title === title);
  assert.ok(index >= 0, title);
  return move(state, {type:'or', index, response});
}

function opening(corporation, preludes, projects, draw) {
  let state = engine.create(['Sol', 'Luna']);
  const pack = [[[corporation], ['PhoboLog']], [preludes, ['Biofuels', 'Power Generation']], [projects, []]];
  deal(state.saved, 'Corporation', pack[0]);
  deal(state.saved, 'Prelude', pack[1]);
  if (draw) {
    deal(state.saved, 'Prelude', [preludes, [...pack[1][1], draw]]);
    const cards = state.saved.players[1].dealtPreludeCards;
    const pile = state.saved.preludeDeck.drawPile;
    [cards[2], pile[pile.length - 1]] = [pile.at(-1), cards[2]];
  }
  deal(state.saved, 'Project', pack[2]);
  for (const seat of [0,1]) {
    state = cold(engine.play(state, seat, {type:'initialCards', responses:pack.map(h => choose(...h[seat]))}));
  }
  for (const seat of [0,1]) for (const name of pack[1][seat]) state = cold(engine.play(state, seat, choose(name)));
  return state;
}

test('Ganymede forecasts and stores net TR before and after the Preservation Program skip', () => {
  const name = 'Terraforming Ganymede';
  const state = opening('CrediCor', ['Preservation Program', 'Donation'], [name, 'Release of Inert Gases']);
  const project = (s, card, cost) => turn(s, 'Play project card',
    {type:'projectCard', card, payment:{...emptyPayment(), megacredits:cost}});
  for (const skipped of [true, false]) {
    const current = skipped ? state : project(state, 'Release of Inert Gases', 14);
    const before = view(current);
    const amount = skipped ? 0 : 1;
    const forecast = before.cardsInHand.find(c => c.name === name).facts.result;
    assert.equal(forecast.amount, amount);
    assert.equal(!!forecast.preservationBlocked, skipped);
    const after = view(project(current, name, 33)).thisPlayer;
    assert.equal(after.terraformRating - before.thisPlayer.terraformRating, amount);
    assert.deepEqual(after.tableau.find(c => c.name === name).facts.result, {...forecast, when:'played'});
  }
});

test('a Director fizzle is visible before paying and never records an unplayed effect', () => {
  const name = 'Industrial Complex';
  const state = opening('Helion', ['Board of Directors', 'Mohole'],
    ['Mine','Lichen','Fish','Toll Station','Solar Power','Space Elevator'], name);
  const offer = turn(state, 'Perform an action from a played card', choose('Board of Directors'));
  const prompt = view(offer).waitingFor;
  assert.deepEqual(prompt.director, {spendable:27, shortfall:3, discarded:true});
  assert.ok(prompt.cards[0].warnings.includes('preludeFizzle'));
  assert.equal(prompt.cards[0].facts?.result, undefined);
  assert.equal(JSON.stringify(engine.inspect(offer).views[1]).includes(name), false);
  const actions = [choose(name), {type:'payment', payment:{...emptyPayment(), megacredits:12}}];
  assert.equal(engine.preview(offer, 0, actions).player.megacredits, 27);
  const after = move(offer, {type:'staged', actions});
  for (const [s, cash, directors] of [[after, 27, 3], [move(offer, choose()), 24, 4]]) {
    const player = view(s).thisPlayer;
    assert.equal(player.megacredits, cash);
    assert.equal(player.tableau.find(c => c.name === 'Board of Directors').resources, directors);
    assert.equal(player.tableau.some(c => c.name === name), false);
    assert.equal(s.recordedOutcomes?.find(r => r.name === name), undefined);
  }
});

test('a Director Prelude records the same result on a separate payment, staged payment or automatic payment', () => {
  const name = 'Industrial Complex';
  const offer = corp => turn(opening(corp, ['Board of Directors', 'Mohole'], [], name),
    'Perform an action from a played card', choose('Board of Directors'));
  const helion = offer('Helion');
  assert.deepEqual(view(helion).waitingFor.director, {spendable:45, shortfall:0, discarded:false});
  const actions = [choose(name), {type:'payment', payment:{...emptyPayment(), megacredits:9, heat:3}}];
  const paying = move(helion, actions[0]);
  assert.equal(paying.recordedOutcomes, undefined);
  for (const state of [move(paying, actions[1]), move(helion, {type:'staged', actions}), move(offer('CrediCor'), choose(name))]) {
    const player = view(state).thisPlayer;
    assert.equal(state.recordedOutcomes.length, 1);
    assert.equal(player.megacreditProduction, 1);
    assert.deepEqual(player.tableau.find(c => c.name === name).facts.result,
      {when:'played', unit:'production types', amount:5});
  }
});
