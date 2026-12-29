// Local fixtures only. Use the upstream test database and the real game,
// engine input handlers, server models and mobile response encoder.
const assert = require('node:assert/strict');
const {setTestGameLoader} = require('../../tests/testing/setup.ts');
const {
  addCity, addGreenery, maxOutOceans, setOxygenLevel, setTemperature, testGame,
} = require('../../tests/TestingUtils.ts');
const {GameCards} = require('../../src/server/GameCards.ts');
const {DEFAULT_GAME_OPTIONS} = require('../../src/server/game/GameOptions.ts');
const {Server} = require('../../src/server/models/ServerModel.ts');
const {Phase} = require('../../src/common/Phase.ts');
const {newCard} = require('../../src/server/createCard.ts');
const {gameConfig, messageText} = require('../src/game.ts');
const {decide} = require('../src/decisions.ts');
const {buttonTitle} = require('../src/buttonTitle.ts');
const {promptTitle} = require('../src/promptWords.ts');
const {phonePrompt} = require('../server/turns.mjs');
const {raw} = require('./rawPrompt.ts');

// There is no game registry or storage in this test process.
setTestGameLoader({async saveGame(game) { game.lastSaveId++; }});

const {players, initialDraft, boards, randomFirstPlayer, seed, ...config} = gameConfig(['Aster', 'Birch']);
const options = {...DEFAULT_GAME_OPTIONS, ...config, boardName: boards[0], initialDraftVariant: initialDraft};
const cards = new GameCards(options);
const projects = cards.getProjectCards();
const corporations = cards.getCorporationCards();
const preludes = cards.getPreludeCards();
// Buffer Gas only appears in solo 63 TR mode. Sell Patents is a separate menu item.
const standards = cards.getStandardProjects().filter(c => c.name !== 'Buffer Gas');
const wire = value => JSON.parse(JSON.stringify(value));
const names = list => list.map(c => c.name);
function view(player) {
  const model = wire(Server.getPlayerModel(player));
  phonePrompt(model.waitingFor);
  return model;
}
const prompt = player => view(player).waitingFor;
const inputs = new Map();
let submissions = 0;

function record(response) {
  inputs.set(response.type, (inputs.get(response.type) || 0) + 1);
  if (response.response) record(response.response);
  for (const part of response.responses || []) record(part);
}

// The live engine also fills in names and amounts that its source does not show.
function readsPlain(part, v) {
  assert.doesNotMatch(promptTitle(part, v), raw);
  part.options?.forEach(option => readsPlain(option, v));
}

function submit(player, draft) {
  const v = view(player);
  assert.ok(v.waitingFor, 'the requested seat must have a pending decision');
  const result = decide(v, v.waitingFor, draft);
  assert.ok(result.response, messageText(v.waitingFor.title) + ' — ' + result.issue);
  readsPlain(v.waitingFor, v);
  const label = buttonTitle(v.waitingFor, draft, v);
  // “Select” is the app’s own word once a card is picked.
  if (label !== 'Select') assert.doesNotMatch(label, raw);
  player.process(wire(result.response));
  submissions++;
  record(result.response);
  return result.response;
}

function branch(index, draft) {
  assert.ok(index >= 0, 'required choice missing from action menu');
  return {index, children: {[index]: draft}};
}

// A fixed legal path through each follow-up. Where a card allows a choice,
// select the first option. Choose a rival's target over one's own.
function answer(o, player) {
  switch (o.type) {
    case 'or':
      return branch(0, answer(o.options[0], player));
    case 'and':
      return {children: o.options.map(part => answer(part, player))};
    case 'projectCard':
    case 'card': {
      const candidates = o.cards.filter(c => !c.isDisabled);
      if (o.showOwner) candidates.sort((a, b) => Number(player.tableau.has(a.name)) - Number(player.tableau.has(b.name)));
      const count = o.max === 0 ? 0 : Math.max(1, o.min ?? 1);
      return {cards: names(candidates.slice(0, count))};
    }
    case 'space': return {value: o.spaces[0]};
    case 'player': return {value: o.players.find(color => color !== player.color) ?? o.players[0]};
    case 'resource': return {value: o.include[0]};
    case 'payment': return {counts: {}};
    case 'amount':
    case 'option': return {};
    default: assert.fail('unexpected follow-up ' + o.type + ' ' + messageText(o.title));
  }
}

function turn(player, draft) {
  const start = player.actionsTakenThisGame;
  const response = submit(player, draft);
  const game = player.game;
  for (let i = 0; player.actionsTakenThisGame === start; i++) {
    assert.ok(i < 30, 'action did not settle after 30 follow-ups');
    const seat = game.players.find(p => p.getWaitingFor());
    assert.ok(seat, 'no player can resolve the unfinished action');
    submit(seat, answer(prompt(seat), seat));
  }
  assert.equal(player.actionsTakenThisGame, start + 1);
  assert.equal(game.deferredActions.length, 0);
  assert.ok(game.activePlayer.getWaitingFor(), 'next turn did not start');
  return response;
}

function menu(player, type, name, counts = {}) {
  const o = prompt(player);
  assert.equal(o.type, 'or');
  const index = o.options.findIndex(part => part.type === type &&
    (type !== 'card' || part.selectBlueCardAction) &&
    part.cards.some(c => !c.isDisabled && c.name === name));
  assert.ok(index >= 0, 'not offered as ' + type + ': ' + name);
  const card = o.options[index].cards.find(c => c.name === name);
  const command = turn(player, branch(index, {cards: [name], counts})).response;
  if (type === 'projectCard') {
    assert.equal(command.card, name);
    if (!Object.keys(counts).length) assert.equal(command.payment.megacredits, card.calculatedCost);
  } else {
    assert.deepEqual(command.cards, [name]);
  }
  return command;
}

function project(player, name, counts) {
  assert.ok(names(player.cardsInHand).includes(name));
  assert.ok(!player.playedCards.has(name));
  const command = menu(player, 'projectCard', name, counts);
  assert.ok(player.playedCards.has(name));
  assert.ok(!names(player.cardsInHand).includes(name));
  assert.equal(view(player).thisPlayer.tableau.filter(c => c.name === name).length, 1);
  return command;
}

function activate(player, name) {
  assert.ok(!player.actionsThisGeneration.has(name));
  menu(player, 'card', name);
  assert.ok(player.actionsThisGeneration.has(name));
  assert.ok(!names(player.getPlayableActionCards()).includes(name), 'action available twice in a generation');
}

// Skip the shuffle, use the standard seeded test RNG and change deals by
// swapping cards in place. Every enabled card still has a single copy.
function setup(corp, prelude, hand = ['Mineral Deposit', 'Lichen', 'Fish']) {
  const [game, p, q] = testGame(2, {...options, skipInitialShuffling: true, skipInitialCardSelection: false});
  function deal(field, deck, desired) {
    const piles = [p[field], q[field], deck.drawPile];
    desired.forEach((hand, seat) => hand.forEach((name, index) => {
      const pile = piles.find(cards => cards.some(c => c.name === name));
      assert.ok(pile, name);
      const slot = pile.findIndex(c => c.name === name);
      [pile[slot], piles[seat][index]] = [piles[seat][index], pile[slot]];
    }));
  }
  const preludeNames = [prelude, prelude === 'Donation' ? 'Allied Bank' : 'Donation'];
  const partnerCards = ['Supply Drop', 'Power Generation', 'Mining Operations'].filter(n => n !== prelude).slice(0, 2);
  deal('dealtCorporationCards', game.corporationDeck, [[corp], [corp === 'Helion' ? 'CrediCor' : 'Helion']]);
  deal('dealtPreludeCards', game.preludeDeck, [preludeNames, partnerCards]);
  deal('dealtProjectCards', game.projectDeck, [hand]);
  for (const seat of [p, q]) {
    const {type, options} = prompt(seat);
    assert.equal(type, 'initialCards');
    assert.deepEqual(options.map(o => o.cards.length), [2, 4, 10]);
    const children = options.map((o, i) => ({cards: names(o.cards.slice(0, [1, 2, 3][i]))}));
    submit(seat, {children});
  }
  assert.equal(game.phase, Phase.PRELUDES);
  assert.ok(p.tableau.has(corp));
  assert.deepEqual(names(p.preludeCardsInHand), preludeNames);
  return [game, p, q];
}

function playPrelude(p, name) {
  assert.equal(prompt(p).type, 'card');
  turn(p, {cards: [name]});
  assert.ok(p.tableau.has(name), name + ' fizzled');
  assert.ok(!names(p.preludeCardsInHand).includes(name));
}

const early = new Set([
  'ArchaeBacteria', 'Arctic Algae', 'Colonizer Training Camp', 'Cupola City', 'Designed Microorganisms',
  'Domed Crater', 'Dust Seals', 'Extreme-Cold Fungus', 'Natural Preserve', 'Search For Life',
  'Electro Catapult', 'Martian Survey', 'Psychrophiles',
]);

// Deliberately synthetic midgame. Grant production, stock, tags and map
// prerequisites without acquiring each supporting card in previous rounds.
// Eligibility and all subsequent choices still go through the live engine.
function fixture(name, extraHand = []) {
  const [game, p, q] = testGame(2, {...options, skipInitialShuffling: true});
  game.phase = Phase.ACTION;
  for (const seat of [p, q]) {
    for (const resource of ['megacredits', 'steel', 'titanium', 'energy', 'heat', 'plants']) {
      seat.production[resource] = 5;
      seat.stock[resource] = 15;
    }
    seat.megaCredits = 100;
  }
  if (name === 'Urbanized Area') {
    const land = game.board.getAdjacentSpaces(game.board.getSpaceOrThrow('09')).filter(s => s.spaceType === 'land');
    game.addCity(p, land[0]);
    game.addCity(q, land.find(s => s !== land[0] && !game.board.getAdjacentSpaces(land[0]).includes(s)));
  } else {
    addGreenery(p);
    addCity(q);
    addCity(p);
  }
  const low = early.has(name);
  maxOutOceans(q, low ? 2 : 6);
  const needsFour = name === 'Farming' || name === 'Mangrove';
  setTemperature(game, low ? -30 : needsFour ? 4 : 2);
  setOxygenLevel(game, low ? 0 : name === 'Birds' ? 13 : 12);
  game.someoneHasRemovedOtherPlayersPlants = true;
  const hand = [...new Set([name, ...extraHand, 'Moss', 'Ice Asteroid', 'Sponsors', 'Mine', 'Vesta Shipyard'])];
  const support = [
    'Research', 'Trans-Neptune Probe', 'Gene Repair', 'AI Central', 'Medical Lab', 'Physics Complex',
    'Development Center', 'Breathing Filters', 'Power Plant', 'Solar Power', 'Lichen', 'Fish',
    'Psychrophiles', 'Space Elevator', 'Asteroid Mining', 'Acquired Company', 'Lunar Beam', 'Cartel',
  ];
  const rival = ['Birds', 'Tardigrades'];
  if (name === 'Toll Station') rival.push('Space Station');
  if (name === 'Media Archives') rival.push('Technology Demonstration');
  for (const [seat, list] of [[p, support], [q, rival]]) {
    seat.dealtProjectCards = [];
    seat.cardsInHand = [];
    for (const cardName of list.filter(n => !hand.includes(n))) {
      const card = newCard(cardName);
      seat.playedCards.push(card);
      if (card.resourceType) card.resourceCount = 5;
    }
  }
  p.cardsInHand = hand.map(n => newCard(n));
  const available = projects.filter(card => !hand.includes(card.name) && !p.tableau.has(card.name) && !q.tableau.has(card.name));
  game.projectDeck.drawPile.splice(0, game.projectDeck.drawPile.length, ...available.map(card => newCard(card.name)));
  return [game, p, q];
}

function report() {
  return {submissions, inputs: Object.fromEntries(inputs)};
}

module.exports = {
  projects, corporations, preludes, standards, fixture, setup, playPrelude, view, prompt, names, submit,
  branch, answer, turn, menu, project, activate, report, newCard, options,
};
