const {test} = require('node:test');
const assert = require('node:assert/strict');
const {Server} = require('../../src/server/models/ServerModel.ts');
const {projects, preludes, newCard, fixture, view, setup, playPrelude, names, submit, prompt, branch} = require('./qa-cards-engine.cjs');
const {PlayedCards} = require('../../src/server/cards/PlayedCards.ts');
const {setTemperature, addCity} = require('../../tests/TestingUtils.ts');
const {explainCards, explainPrompt, recordPlay} = require('../cloudflare/card-values.mjs');
const {explainHand} = require('../cloudflare/explain-hand.mjs');
const {cardNotes} = require('../src/cardFacts.ts');
const {directorPreview} = require('../src/director.ts');
const {decide} = require('../src/decisions.ts');
const {buttonTitle} = require('../src/buttonTitle.ts');

function players() {
  const trio = fixture('AI Central');
  for (const p of trio.slice(1)) {
    p.playedCards = new PlayedCards();
    p.cardsInHand = [];
    p.preludeCardsInHand = [];
  }
  return trio;
}
function showing(p, state = {}) {
  const rendered = Server.getPlayerModel(p);
  explainHand(p, rendered);
  explainCards(p, rendered, state);
  return JSON.parse(JSON.stringify(rendered));
}
const find = (cards, name) => cards.find(c => c.name === name);
const add = (player, ...names) => names.forEach(name => player.playedCards.push(newCard(name)));

test('all supported conditions have one live result in both private hand and payment picker', () => {
  const [, p, q] = players();
  add(p, 'Research');
  p.cardsInHand = projects.filter(c => c.name !== 'Research').map(c => newCard(c.name));
  p.preludeCardsInHand = preludes.map(c => newCard(c.name));
  const outside = showing(p);
  assert.equal(outside.cardsInHand.filter(c => c.facts?.requirements).length, 74);
  assert.equal(outside.cardsInHand.some(c => c.playCheck), false);
  assert.equal(find(outside.cardsInHand, 'AI Central').facts.requirements[0].current, 2);
  p.preludeCardsInHand = [];
  p.takeAction();
  const before = view(p);
  const turn = showing(p);
  assert.deepEqual(view(p), before);
  const picker = turn.waitingFor.options.find(o => o.title === 'Play project card');
  for (const card of projects.filter(c => c.requirements.length)) {
    const hand = find(turn.cardsInHand, card.name);
    const pay = find(picker.cards, card.name);
    assert.deepEqual(pay.facts, hand.facts, card.name);
    assert.deepEqual(find(outside.cardsInHand, card.name).facts, hand.facts, card.name);
    assert.ok(cardNotes(pay).length, card.name);
  }
  assert.deepEqual(showing(q).cardsInHand, []);
  assert.equal(JSON.stringify(showing(q)).includes('AI Central'), false);
});

test('one wild counts once across three tag types and global modifiers retain their real scales', () => {
  const [game, p] = players();
  add(p, 'Research Coordination', 'Lichen', 'Adaptation Technology');
  setTemperature(game, -10);
  p.cardsInHand = ['Advanced Ecosystems','Arctic Algae','Nitrophilic Moss','Cloud Seeding'].map(newCard);
  p.plants = 0;
  const hand = () => showing(p).cardsInHand;
  const ecosystems = () => find(hand(),'Advanced Ecosystems').facts.requirements[0];
  assert.deepEqual(ecosystems(), {kind:'tag types', current:2, target:3, wild:1, max:false, satisfied:false});
  add(p, 'Fish');
  assert.equal(ecosystems().satisfied, true);
  assert.deepEqual(find(hand(),'Arctic Algae').facts.requirements[0],
    {kind:'temperature', target:-8, current:-10, max:true, satisfied:true});
  const moss = find(hand(),'Nitrophilic Moss');
  assert.equal(moss.facts.losses[0].met, false);
  assert.equal(moss.facts.requirements[0].satisfied, true);
  assert.match(cardNotes(moss)[1].text, /Lose 2 plants · Have 0/);
  p.plants = 1;
  add(p, 'Viral Enhancers');
  assert.equal(find(hand(),'Nitrophilic Moss').facts.losses[0].met, true);
  add(p,'Ecology Experts');
  p.lastCardPlayed = 'Ecology Experts';
  const cloud = find(hand(),'Cloud Seeding');
  assert.equal(cloud.facts.requirements[0].target, 3);
  assert.match(cardNotes(cloud)[0].detail, /Waived by Ecology Experts/);
  assert.equal(ecosystems().waived, undefined);
  const preview = {type:'projectCard', cards:[{name:'Cloud Seeding'}]};
  explainPrompt(p, preview);
  assert.deepEqual(preview.cards,[{name:cloud.name, facts:cloud.facts}]);
  assert.deepEqual(Object.keys(preview),['type','cards']);
});

test('live formulas count self, visible opponents, cities and exchange limits in the correct contexts', () => {
  const [,p,q] = players();
  add(q,'Space Elevator','Asteroid Mining','Research Network','Comet');
  add(p,'Vesta Shipyard','Research Coordination','Asteroid');
  addCity(q, 'c01');
  p.cardsInHand = ['Toll Station','Satellites','Terraforming Ganymede','Worms','Martian Rails',
    'Energy Saving','Greenhouses','Media Archives','Insulation','Commercial District','Nitrogen-Rich Asteroid'].map(newCard);
  const rendered = showing(p);
  const preview = name => find(rendered.cardsInHand,name).facts.result;
  assert.equal(preview('Toll Station').amount, 2);
  assert.equal(preview('Satellites').amount, 3);
  assert.equal(preview('Terraforming Ganymede').amount, 3);
  assert.equal(preview('Worms').amount, 1);
  assert.equal(preview('Martian Rails').amount, 2);
  assert.equal(preview('Energy Saving').amount, 3);
  assert.equal(preview('Greenhouses').amount, 3);
  assert.equal(preview('Media Archives').amount, 2);
  assert.equal(preview('Insulation').amount, p.production.heat);
  assert.equal(find(rendered.cardsInHand,'Commercial District').facts.dependsOn, 'placement');
  assert.equal(preview('Nitrogen-Rich Asteroid').amount, 1);
  add(p,'Lichen','Grass');
  assert.equal(find(showing(p).cardsInHand,'Nitrogen-Rich Asteroid').facts.result.amount,4);
});

test('record one-shot outcomes only on acceptance, keep actual old values, hide opponent scores', () => {
  const [game,p,q] = players();
  add(q,'Space Elevator','Asteroid Mining');
  p.cardsInHand = [newCard('Toll Station')];
  const commit = recordPlay(p, {type:'or', response:{type:'projectCard',card:'Toll Station'}}, {});
  assert.deepEqual(commit({}), {});
  const before = p.production.megacredits;
  p.playCard(p.cardsInHand[0]);
  const state = JSON.parse(JSON.stringify(commit({})));
  assert.equal(p.production.megacredits - before, 2);
  add(q,'Phobos Space Haven');
  const score = newCard('Search For Life');
  score.resourceCount = 2;
  p.playedCards.push(score);
  const mine = showing(p, state).thisPlayer.tableau;
  assert.equal(find(mine,'Toll Station').facts.result.amount,2);
  assert.equal(find(mine,'Toll Station').facts.result.when,'played');
  assert.equal(find(showing(p).thisPlayer.tableau,'Toll Station').facts, undefined);
  assert.equal(find(mine,score.name).facts.result.amount,3);
  const seen = () => showing(q,state).players.find(x => x.color === p.color).tableau;
  assert.equal(find(seen(),score.name).facts.result, undefined);
  assert.equal(find(seen(),'Toll Station').facts.result.amount,2);
  game.gameOptions.showVP = 'all';
  assert.equal(find(seen(),score.name).facts.result.amount,3);
});

test('all 16 variable gains and actions and all 21 variable scores are annotated in their relevant contexts', () => {
  const [,p] = players();
  const all = [...projects,...preludes];
  const variable = all.filter(c => [c.properties.behavior,c.properties.action].some(op =>
    [op?.production, op?.stock].some(units => Object.values(units ?? {}).some(v => typeof v === 'object'))) ||
    ['Terraforming Ganymede', 'Nitrogen-Rich Asteroid', 'Industrial Complex'].includes(c.name));
  assert.equal(variable.length,16);
  p.cardsInHand = variable.map(c => newCard(c.name));
  const hand = showing(p).cardsInHand;
  for (const card of variable) {
    const item = find(hand,card.name);
    assert.ok(Number.isFinite(item.facts?.result?.amount),card.name);
    assert.ok(cardNotes(item).some(n => n.tone === 'result'), card.name);
  }
  p.cardsInHand = [];
  const dynamic = all.filter(c => typeof c.properties.victoryPoints === 'object' || c.properties.victoryPoints === 'special');
  assert.equal(dynamic.length,21);
  for (const c of dynamic) {
    const instance = newCard(c.name);
    if (instance.resourceType) instance.resourceCount = 3;
    p.playedCards.push(instance);
  }
  const tableau = showing(p).thisPlayer.tableau;
  for (const c of dynamic) {
    const item = find(tableau,c.name);
    if (c.properties.victoryPoints.nextToThis) {
      assert.equal(item.facts?.dependsOn, 'placement',c.name);
    } else {
      assert.equal(item.facts?.result?.amount,p.tableau.get(c.name).getVictoryPoints(p),c.name);
      assert.equal(item.facts.result.when,'points',c.name);
    }
  }
});

test('a copy uses current production counts and a gain-first forced loss is not marked impossible', () => {
  const [,p,q] = players();
  add(p,'Medical Lab','Mine','Power Plant','Steelworks','Robinson Industries');
  const prompt = {type:'card', buttonLabel:'Copy', cards:[{name:'Medical Lab'}]};
  explainPrompt(p,prompt);
  assert.equal(prompt.cards[0].facts.result.when,'copy');
  assert.equal(prompt.cards[0].facts.result.amount,2);
  p.production.energy = q.production.energy = 0;
  p.cardsInHand = [newCard('Energy Tapping'), newCard('Cloud Seeding')];
  p.production.heat = q.production.heat = 0;
  const model = showing(p);
  assert.equal(model.cardsInHand[0].facts.targets.gainFirst, true);
  assert.equal(model.cardsInHand[1].facts.targets.eligible,0);
  assert.deepEqual(find(model.thisPlayer.tableau,'Robinson Industries').facts.lowest,['energy','heat']);
});

function drawDirectorOffer(name, cash, heat = 0, ocean = false) {
  const [g, p, q] = setup(heat ? 'Helion' : 'CrediCor', 'Board of Directors');
  for (const seat of [p, q]) for (const n of names(seat.preludeCardsInHand)) playPrelude(seat, n);
  const deck = g.preludeDeck.drawPile;
  const piles = [deck, g.preludeDeck.discardPile, ...g.players.map(player => player.dealtPreludeCards)];
  const pile = piles.find(cards => cards.some(c => c.name === name));
  const index = pile.findIndex(c => c.name === name);
  [pile[index], deck[deck.length - 1]] = [deck.at(-1), pile[index]];
  p.megaCredits = cash;
  p.heat = heat;
  if (ocean) {
    g.addOcean(p.opponents[0], g.board.getAvailableSpacesForOcean(p).find(space =>
      g.board.getAdjacentSpaces(space).some(adjacent => adjacent.spaceType === 'ocean')));
  }
  const action = prompt(p).options.findIndex(o => o.selectBlueCardAction);
  submit(p, branch(action, {cards: ['Board of Directors']}));
  const original = view(p);
  const model = showing(p);
  assert.deepEqual(view(p), original, 'A preview must not change the live card, balance or selection');
  const offer = model.waitingFor;
  assert.equal(offer.cards[0].name, name);
  const preview = directorPreview(offer, model);
  assert.equal(decide(model, offer, {}).pending, true);
  assert.equal(buttonTitle(offer, {cards:[name]}, model), preview.paidLabel);
  return {p, offer, preview, original};
}

test('Director previews both sides of each extra fee and agrees with the resolved turn', () => {
  const fees = {'Industrial Complex': 18, 'Main Belt Asteroids': 5, 'Business Empire': 6,
    'Aquifer Turbines': 3, 'Huge Asteroid': 5, 'Galilean Mining': 5};
  assert.deepEqual(names(preludes.filter(card => card.startingMegaCredits < 0)).sort(), Object.keys(fees).sort());
  for (const [name, fee] of Object.entries(fees)) {
    const total = 12 + fee;
    for (const cash of new Set([12, Math.max(12, fee), total - 1, total])) {
      const {p, offer, preview} = drawDirectorOffer(name, cash);
      const discarded = cash < total;
      assert.deepEqual(offer.director, {spendable: cash, shortfall: total - cash, discarded});
      assert.equal(!!offer.cards[0].warnings?.includes('preludeFizzle'), discarded);
      assert.equal(preview.discarded, discarded);
      assert.equal(preview.paidLabel, discarded ? 'Spend 12 M€ + 1 Director' : 'Play for ' + total + ' M€ + 1 Director');
      assert.equal(preview.balance, discarded ? cash + ' → ' + (cash + 3) + ' M€' : undefined);
      assert.equal(preview.warning, discarded ? (total - cash) + ' M€ short of the ' + total + ' M€ needed to play.' : undefined);
      submit(p, {cards: [name]});
      if (prompt(p)?.type === 'space') submit(p, {value: prompt(p).spaces[0]});
      assert.equal(p.tableau.has(name), !discarded, name);
      assert.equal(p.playedCards.get('Board of Directors').resourceCount, 3);
      assert.equal(p.megaCredits, discarded ? cash + 3 : 0, name);
    }
  }
});

test('Director counts only spendable heat and keeps the free discard available on a short payment', () => {
  const name = 'Industrial Complex';
  const {p, preview, original} = drawDirectorOffer(name, 20, 10);
  assert.equal(preview.balance, '20 M€ + 10 heat available');
  assert.equal(preview.paidLabel, 'Play for 30 M€ + 1 Director');
  assert.deepEqual(directorPreview(original.waitingFor, original), preview);
  submit(p, {cards: [name]});
  submit(p, {counts: {heat: 7}});
  submit(p, {counts: {heat: 3}});
  assert.deepEqual([p.megaCredits, p.heat, p.tableau.has(name)], [0, 0, true]);
  const short = drawDirectorOffer(name, 19, 10);
  assert.equal(short.preview.balance, '29 → 32 M€ including heat');
  submit(short.p, {cards: []});
  assert.deepEqual([short.p.megaCredits, short.p.heat, short.p.playedCards.get('Board of Directors').resourceCount],
    [19, 10, 4]);
});

test('Director includes possible ocean income without predicting a hidden placement reward', () => {
  const name = 'Aquifer Turbines';
  const {p, offer, preview, original} = drawDirectorOffer(name, 13, 0, true);
  assert.equal(offer.director.shortfall, 0);
  assert.match(preview.placement, /ocean space/);
  assert.match(directorPreview(original.waitingFor, original).warning, /ocean bonus/);
  submit(p, {cards: [name]});
  submit(p, {value: prompt(p).spaces[0]});
  assert.equal(p.megaCredits, 0);
  assert.equal(p.tableau.has(name), true);
  const short = drawDirectorOffer(name, 12, 0, true);
  assert.equal(short.offer.director.shortfall, 1);
  submit(short.p, {cards: [name]});
  assert.equal(short.p.tableau.has(name), false);
  assert.equal(short.p.megaCredits, 15);
});
