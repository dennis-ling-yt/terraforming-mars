// From the repository root with engine and mobile dependencies installed:
// node --import tsx --test mobile/tests/qa-cards.test.cjs
//
// This runs the engine and mobile decision encoder in process. It exercises
// one deterministic path per card, not every branch or the native renderer.
const assert = require('node:assert/strict');
const {test, after} = require('node:test');
const {
  projects, corporations, preludes, standards, fixture, setup, playPrelude, view, prompt, names,
  branch, turn, menu, project, activate, report, submit,
} = require('./qa-cards-engine.cjs');
const {setTemperature} = require('../../tests/TestingUtils.ts');
const {ALL_MODULE_MANIFESTS} = require('../../src/server/cards/AllManifests.ts');
const {isIActionCard} = require('../../src/server/cards/ICard.ts');
const {decide, lossPreview} = require('../src/decisions.ts');
const {buttonTitle} = require('../src/buttonTitle.ts');
const {messageText} = require('../src/game.ts');
const expected = require('./qa-cards-outcomes.cjs');
const {standardProjects} = require('../src/effects.ts');
const data = require('../src/card-data.json');
const all = [...projects, ...corporations, ...preludes];
const checked = {projects: 0, corporations: 0, preludes: 0, actions: 0, initialActions: 0, standards: 0};
const hasFirstAction = card => card.initialAction !== undefined && card.initialActionText !== undefined;

test('card choices use the resolved loss and distinguish self, opponent and skip', () => {
  const players = [{name: 'Alex', color: 'red', plants: 4}, {name: 'Ben', color: 'blue', plants: 2}];
  const game = {color: 'red', players};
  const attack = (target) => ({
    title: {message: 'Remove ${0} plants from ${1}', data: [{type: 1, value: 2}, {type: 2, value: target}]},
    type: 'option', buttonLabel: 'Remove plants', loss: {target, resource: 'plants', amount: 2},
  });
  const prompt = {sourceCard: 'Asteroid', title: '', type: 'or', buttonLabel: 'Save',
    options: [attack('red'), attack('blue'), {type: 'option', title: 'Skip removing plants', buttonLabel: 'Confirm'}]};
  assert.equal(buttonTitle(prompt, {index: 0}, game), 'Remove 2 plants from Alex (you)');
  assert.equal(buttonTitle(prompt, {index: 1}, game), 'Remove 2 plants from Ben');
  assert.equal(buttonTitle(prompt, {index: 2}, game), 'Skip removal');
  assert.equal(lossPreview(attack('red'), game), 'Your plants · 4 → 2');
  assert.equal(lossPreview(attack('blue'), game), '2 plants → 0');
  assert.equal(buttonTitle({type: 'player', buttonLabel: 'Save'}, {value: 'red'}, game), 'Choose · Alex (you)');
  assert.equal(lossPreview(attack('unavailable'), game), undefined);
  assert.equal(lossPreview({...attack('blue'), loss: undefined}, game), undefined);
});

test('a pending choice stays disabled without a second instruction or an implicit discard', () => {
  const menu = {type: 'or', options: [{type: 'option'}]};
  const offer = {type: 'card', min: 0, max: 1, buttonLabel: 'Buy', cards: [{name: 'Great Aquifer'}]};
  assert.deepEqual(decide({}, menu, {}), {pending: true});
  assert.deepEqual(decide({}, offer, {}), {pending: true});
  assert.deepEqual(decide({}, {type: 'and', options: [offer]}, {}), {pending: true});
  assert.ok(decide({}, menu, {index: 9}).issue);
  assert.deepEqual(decide({}, menu, {index: 0}).response, {type: 'or', index: 0, response: {type: 'option'}});
  assert.deepEqual(decide({}, offer, {cards: []}).response, {type: 'card', cards: []});
});

test('resource amounts and two discards read correctly without changing the submitted choices', () => {
  const heading = value => ({message: 'Gain ${0} units of a standard resource', data: [{type: 1, value}]});
  assert.equal(messageText(heading(1)), 'Gain 1 standard resource');
  assert.equal(messageText(heading('1')), 'Gain 1 standard resource');
  assert.equal(messageText(heading(2)), 'Gain 2 units of a standard resource');
  const resource = {type: 'resource', title: 'Select resource to discard', include: ['steel']};
  const card = {type: 'card', title: 'Select card to discard', cards: [{name: 'Lava Flows'}]};
  const prompt = {type: 'and', options: [resource, card]};
  const draft = {children: {0: {value: 'steel'}, 1: {cards: ['Lava Flows']}}};
  assert.equal(buttonTitle(prompt, draft, {}), 'Discard 1 steel and Lava Flows');
  assert.deepEqual(decide({}, prompt, draft).response, {type: 'and', responses: [
    {type: 'resource', resource: 'steel'}, {type: 'card', cards: ['Lava Flows']},
  ]});
  const gain = {...resource, title: 'Select resource to gain'};
  assert.equal(buttonTitle({...prompt, options: [gain, card]}, draft, {}), 'Gain 1 steel · Discard Lava Flows');
});

test('the mobile catalog and expected outcomes cover the enabled engine decks exactly', () => {
  assert.deepEqual(Object.keys(data).sort(), names(all).sort());
  const decks = {
    projects, corporations, preludes, standards,
    actions: all.filter(isIActionCard),
    initialActions: corporations.filter(hasFirstAction),
  };
  for (const [key, cards] of Object.entries(decks)) {
    assert.deepEqual(Object.keys(expected[key]).sort(), names(cards).sort(), key);
  }
  const [game] = fixture('Mine');
  assert.deepEqual([...names(game.standardProjects), 'Sell Patents'].sort(), names(standards).sort());
  assert.deepEqual(standardProjects, [
    ...game.standardProjects.map(({name, cost}) => ({name, calculatedCost: cost})), {name: 'Sell Patents'},
  ]);
  for (const card of all) {
    assert.equal(data[card.name].type, card.type, card.name);
    assert.deepEqual(data[card.name].tags, card.tags, card.name);
  }
  const byModule = {};
  for (const m of ALL_MODULE_MANIFESTS) {
    const counts = [
      projects.filter(c => m.projectCards[c.name]).length,
      corporations.filter(c => m.corporationCards[c.name]).length,
      preludes.filter(c => m.preludeCards[c.name]).length,
    ];
    if (counts.some(Boolean)) byModule[m.module] = counts;
  }
  assert.deepEqual(byModule, {
    base: [137, 10, 0], corpera: [71, 2, 0], prelude: [7, 5, 35], prelude2: [0, 5, 15],
  });
  console.log('Enabled projects, corporations and Preludes by module', byModule);
});

// Compare the actual models delivered to mobile. Include both seats to catch
// applying attacks or transfers to the wrong player.
const fields = [
  'megacredits', 'steel', 'titanium', 'plants', 'energy', 'heat', 'megacreditProduction', 'steelProduction',
  'titaniumProduction', 'plantProduction', 'energyProduction', 'heatProduction', 'titaniumValue', 'steelValue',
];
function measure(p) {
  const {game, thisPlayer, players, cardsInHand} = view(p);
  const result = {
    oxygen: game.oxygenLevel,
    temperature: game.temperature,
    oceans: game.oceans,
    tiles: game.spaces.filter(s => s.tileType !== undefined).length,
    hand: cardsInHand.length,
    vp: thisPlayer.victoryPointsBreakdown.victoryPoints,
  };
  const rival = players.find(s => s.color !== thisPlayer.color);
  for (const seat of [thisPlayer, rival]) {
    for (const field of fields) {
      const key = seat === rival ? 'rival' + field[0].toUpperCase() + field.slice(1) : field;
      result[key] = seat[field];
    }
    result[seat === rival ? 'rivalTr' : 'tr'] = seat.terraformRating;
    for (const c of seat.tableau) {
      if (c.resources) result[(seat === rival ? 'rival ' : '') + c.name] = c.resources;
    }
  }
  for (const [key, value] of Object.entries(result)) assert.ok(Number.isFinite(value), key);
  return result;
}

function changes(before, after, adjustment = {}) {
  const result = {};
  for (const key of new Set([...Object.keys(before), ...Object.keys(after)])) {
    const value = (after[key] ?? 0) - (before[key] ?? 0) + (adjustment[key] ?? 0);
    if (value) result[key] = value;
  }
  return result;
}

function finishOpening(p, q) {
  for (const seat of [p, q]) {
    for (const n of names(seat.preludeCardsInHand)) playPrelude(seat, n);
  }
}

function checkAction(p, name) {
  const before = measure(p);
  const drawPile = view(p).game.deckSize;
  const hand = names(p.cardsInHand);
  activate(p, name);
  assert.deepEqual(changes(before, measure(p)), expected.actions[name], name + ' action');
  if (name === 'Board of Directors') assert.ok(p.tableau.has('Nobel Prize'));
  if (name === 'Search For Life' || name === 'Focused Organization') {
    assert.equal(view(p).game.deckSize, drawPile - 1);
  }
  if (name === 'Focused Organization') assert.notDeepEqual(names(p.cardsInHand), hand);
  checked.actions++;
}

for (const card of projects) {
  const {name} = card;
  test('project / ' + name, () => {
    const [, p] = fixture(name);
    p.takeAction();
    const before = measure(p);
    const command = project(p, name);
    assert.equal(command.payment.megacredits, card.cost);
    assert.equal(data[name].cost, card.cost);
    const delta = changes(before, measure(p), {megacredits: command.payment.megacredits, hand: 1});
    assert.deepEqual(delta, expected.projects[name]);
    if (name === 'Protected Habitats') assert.ok(p.plantsAreProtected());
    if (name === 'Research Coordination') assert.equal(p.tags.count('wild'), 1);
    if (name === 'Mars University') assert.ok(!names(p.cardsInHand).includes('Moss'));
    if (name === 'Land Claim') assert.ok(view(p).game.spaces.some(s => s.color === p.color && s.tileType === undefined));
    if (isIActionCard(card)) checkAction(p, name);
    checked.projects++;
  });
}

for (const card of corporations) {
  const {name} = card;
  test('corporation / ' + name, () => {
    const [game, p, q] = setup(name, name === 'United Nations Mars Initiative' ? 'UNMI Contractor' : 'Power Generation');
    const actual = Object.fromEntries(Object.entries(measure(p)).filter(([k, v]) => !k.startsWith('rival') && v));
    assert.equal(card.startingMegaCredits, data[name].startingMegaCredits);
    const {megacredits = 0, ...extras} = expected.corporations[name];
    assert.deepEqual(actual, {
      temperature: -30, tr: 20, hand: 3, megacredits: card.startingMegaCredits - 9 + megacredits,
      steelValue: 2, titaniumValue: 3, ...extras,
    });
    if (name === 'Ecoline') assert.equal(p.plantsNeededForGreenery, 7);
    if (name === 'Helion') assert.ok(p.canUseHeatAsMegaCredits);
    if (name === 'Nirgal Enterprises') {
      assert.equal(p.milestoneCost(), 0);
      assert.equal(p.awardFundingCost(), 0);
    }
    finishOpening(p, q);
    if (hasFirstAction(card)) {
      const before = measure(p);
      const deck = view(p).game.deckSize;
      turn(p, branch(0, {}));
      assert.deepEqual(changes(before, measure(p)), expected.initialActions[name]);
      if (name === 'Vitor') assert.equal(game.fundedAwards.length, 1);
      if (name === 'Valley Trust') assert.ok(p.tableau.has('Nobel Prize'));
      if (name === 'Spire') assert.equal(view(p).game.deckSize, deck - 4);
      checked.initialActions++;
    }
    if (isIActionCard(card)) checkAction(p, name);
    checked.corporations++;
  });
}

for (const card of preludes) {
  const {name} = card;
  test('Prelude / ' + name, () => {
    const [, p, q] = setup('CrediCor', name);
    const before = measure(p);
    playPrelude(p, name);
    assert.deepEqual(changes(before, measure(p)), expected.preludes[name]);
    if (name === 'Ecology Experts' || name === 'Eccentric Sponsor') assert.ok(p.tableau.has('Mineral Deposit'));
    if (isIActionCard(card)) {
      finishOpening(p, q);
      checkAction(p, name);
    }
    checked.preludes++;
  });
}

for (const card of standards) {
  const {name} = card;
  test('standard project / ' + name, () => {
    const [, p] = fixture('Mine');
    p.takeAction();
    const before = measure(p);
    if (name === 'Sell Patents') {
      const index = prompt(p).options.findIndex(o => o.title === 'Sell patents');
      turn(p, branch(index, {cards: ['Moss']}));
      assert.ok(!names(p.cardsInHand).includes('Moss'));
    } else {
      const command = menu(p, 'projectCard', name);
      assert.equal(command.payment.megacredits, card.cost);
      assert.ok(p.standardProjectsThisGeneration.has(name));
    }
    assert.deepEqual(changes(before, measure(p)), expected.standards[name]);
    checked.standards++;
  });
}

test('all enabled cards, card actions and standard projects completed', () => {
  assert.deepEqual(checked, {projects: 215, corporations: 22, preludes: 50, actions: 45, initialActions: 5, standards: 6});
});

for (const [name, discount] of Object.entries({
  'Research Outpost': 1, 'Earth Catapult': 2, 'Anti-Gravity Technology': 2, 'Space Station': 2,
  Shuttles: 2, 'Mass Converter': 2, 'Quantum Extractor': 2, 'Indentured Workers': 8, 'Earth Office': 3,
})) {
  test('discount / ' + name, () => {
    const [, p] = fixture(name);
    p.takeAction();
    project(p, name);
    const next = name === 'Earth Office' ? 'Sponsors' : 'Vesta Shipyard';
    const companyBalance = p.megaCredits;
    const command = project(p, next);
    assert.equal(command.payment.megacredits, data[next].cost - discount);
    assert.equal(companyBalance - p.megaCredits, data[next].cost - discount);
  });
}

for (const name of ['Special Design', 'Adaptation Technology']) {
  test('global requirements / ' + name + ' allows Farming at 0°C', () => {
    const [game, p] = fixture(name, ['Farming']);
    setTemperature(game, 0);
    p.takeAction();
    const v = view(p);
    const option = v.waitingFor.options.find(o => o.type === 'projectCard' && o.cards.some(c => c.name === name));
    assert.ok(decide(v, option, {cards: ['Farming']}).issue);
    project(p, name);
    project(p, 'Farming');
    assert.equal(view(p).game.temperature, 0);
  });
}

for (const name of ['Media Group', 'Optimal Aerobraking']) {
  test('rebate / ' + name + ' on a space event', () => {
    const [, p] = fixture(name);
    p.takeAction();
    project(p, name);
    const before = measure(p);
    const {payment} = project(p, 'Ice Asteroid');
    assert.deepEqual(changes(before, measure(p), {megacredits: payment.megacredits, hand: 1}), {
      ...expected.projects['Ice Asteroid'], megacredits: 7, ...(name === 'Optimal Aerobraking' ? {heat: 3} : {}),
    });
  });
}

for (const [name, standard, deltas] of [
  ['Standard Technology', 'Power Plant:SP', {megacredits: -8}],
  ['Herbivores', 'Greenery', {Herbivores: 1, vp: 1}],
  ['Pets', 'City', {Pets: 1, vp: 1}],
  ['Rover Construction', 'City', {megacredits: -17}],
]) {
  test('standard project trigger / ' + name, () => {
    const [, p] = fixture(name);
    p.takeAction();
    project(p, name);
    const before = measure(p);
    menu(p, 'projectCard', standard);
    assert.deepEqual(changes(before, measure(p)), {...expected.standards[standard], ...deltas});
  });
}

function firstTurn(corp, prelude, projectName) {
  const [, p, q] = setup(corp, prelude, [projectName, 'Fish', 'Lichen']);
  finishOpening(p, q);
  if (expected.initialActions[corp]) turn(p, branch(0, {}));
  return p;
}

for (const [corp, prelude, name, discount, rebate] of [
  ['Teractor', 'Power Generation', 'Sponsors', 3, 0],
  ['Cheung Shing MARS', 'Power Generation', 'Mine', 2, 0],
  ['ThorGate', 'Power Generation', 'Solar Power', 3, 0],
  ['Interplanetary Cinematics', 'Power Generation', 'Mineral Deposit', 0, 2],
  ['CrediCor', 'Power Generation', 'Space Elevator', 0, 4],
  ['Vitor', 'Power Generation', 'Solar Power', 0, 3],
  ['Sagitta Frontier Services', 'Power Generation', 'Mine', 0, 1],
  ['CrediCor', 'Space Lanes', 'Vesta Shipyard', 2, 0],
  ['CrediCor', 'Suitable Infrastructure', 'Industrial Microbes', 0, 2],
]) {
  test('opening trigger / ' + corp + ' / ' + prelude + ' / ' + name, () => {
    const p = firstTurn(corp, prelude, name);
    const before = p.megaCredits;
    const {payment} = project(p, name);
    assert.equal(payment.megacredits, data[name].cost - discount);
    assert.equal(before - p.megaCredits, data[name].cost - discount - rebate);
  });
}

for (const [prelude, tr, megacredits] of [
  ['Preservation Program', 0, -14],
  ['Terraforming Deal', 1, -12],
]) {
  test('first TR gain / ' + prelude, () => {
    const p = firstTurn('CrediCor', prelude, 'Mine');
    const before = measure(p);
    menu(p, 'projectCard', 'Asteroid:SP');
    assert.deepEqual(changes(before, measure(p)), {temperature: 2, megacredits, ...(tr ? {tr} : {})});
    const again = measure(p);
    menu(p, 'projectCard', 'Asteroid:SP');
    assert.deepEqual(changes(again, measure(p)), {temperature: 2, megacredits, tr: 1});
  });
}

test('Board of Directors / declining the drawn Prelude keeps all four directors and all M€', () => {
  const name = 'Board of Directors';
  const p = firstTurn('CrediCor', name, 'Mine');
  const before = measure(p);
  const index = prompt(p).options.findIndex(o => o.selectBlueCardAction);
  submit(p, branch(index, {cards: [name]}));
  const option = prompt(p);
  const drawn = option.cards[0].name;
  assert.equal(buttonTitle(option, {cards: []}), 'Discard Prelude');
  assert.equal(buttonTitle(option, {cards: [drawn]}), 'Play for 12 M€ + 1 Director');
  submit(p, {cards: []});
  assert.ok(p.actionsThisGeneration.has(name));
  assert.ok(!p.tableau.has(drawn));
  assert.ok(names(p.game.preludeDeck.discardPile).includes(drawn));
  assert.deepEqual(measure(p), before);
});

test('mixed payment / steel and titanium for Space Elevator', () => {
  const [, p] = fixture('Space Elevator');
  p.takeAction();
  const before = measure(p);
  const {payment} = project(p, 'Space Elevator', {steel: 3, titanium: 2});
  assert.equal(payment.megacredits, 15);
  assert.deepEqual(changes(before, measure(p)), {
    hand: -1, steel: -3, titanium: -2, megacredits: -15, titaniumProduction: 1, vp: 2,
  });
});

test('mixed payment / Psychrophiles microbes for Lichen', () => {
  const [, p] = fixture('Lichen');
  p.takeAction();
  const before = measure(p);
  const {payment} = project(p, 'Lichen', {microbes: 3});
  assert.equal(payment.megacredits, 1);
  assert.deepEqual(changes(before, measure(p)), {hand: -1, Psychrophiles: -3, megacredits: -1, plantProduction: 1});
});

test('mixed payment / Helion heat for a project', () => {
  const p = firstTurn('Helion', 'Mohole', 'Mine');
  const before = measure(p);
  project(p, 'Mine', {heat: 3});
  assert.deepEqual(changes(before, measure(p)), {hand: -1, heat: -3, megacredits: -1, steelProduction: 1});
});

test('mixed payment / Spire science for a standard project', () => {
  const p = firstTurn('Spire', 'Power Generation', 'Mine');
  const before = measure(p);
  menu(p, 'projectCard', 'Power Plant:SP', {spireScience: 1});
  assert.deepEqual(changes(before, measure(p)), {Spire: -1, megacredits: -9, energyProduction: 1});
});

for (const [name, metal] of [['Aquifer Pumping', 'steel'], ['Water Import From Europa', 'titanium']]) {
  test(name + ' proposes metal before cash for the ocean action', () => {
    const [, p] = fixture(name);
    p.takeAction();
    project(p, name);
    const action = prompt(p).options.findIndex(o => o.type === 'card' && o.selectBlueCardAction && o.cards.some(c => c.name === name));
    submit(p, branch(action, {cards: [name]}));
    const v = view(p);
    const {response} = decide(v, v.waitingFor, {});
    assert.equal(response.payment[metal], 4);
    assert.equal(response.payment.megacredits, 0);
  });
}

test('Mine starts with steel when it covers the price', () => {
  const [, p] = fixture('Mine');
  p.takeAction();
  const v = view(p);
  const i = v.waitingFor.options.findIndex(o => o.type === 'projectCard' && o.cards.some(c => c.name === 'Mine'));
  const {response} = decide(v, v.waitingFor, branch(i, {cards: ['Mine']}));
  assert.equal(response.response.payment.steel, 2);
  assert.equal(response.response.payment.megacredits, 0);
});

test('underpayment is rejected without consuming the request and a correct retry works', () => {
  const [, p] = fixture('Mine');
  p.takeAction();
  const v = view(p);
  const before = measure(p);
  const request = p.requestId;
  assert.ok(request);
  const i = v.waitingFor.options.findIndex(o => o.type === 'projectCard' && o.cards.some(c => c.name === 'Mine'));
  const {response} = decide(v, v.waitingFor, branch(i, {cards: ['Mine'], counts: {}}));
  assert.ok(response);
  assert.equal(response.response.payment.megacredits, 4);
  response.response.payment.megacredits--;
  assert.throws(() => p.process(response), /Did not spend enough to pay for card/);
  assert.equal(p.requestId, request);
  assert.deepEqual(measure(p), before);
  project(p, 'Mine');
  assert.deepEqual(changes(before, measure(p)), {megacredits: -4, steelProduction: 1, hand: -1});
});

after(() => {
  console.log('Completed card paths and submitted responses (including nested responses)', {...checked, ...report()});
});

test('private play checks match actual project choices and explain a zero-play hand', async () => {
  const {explainHand} = await import('../cloudflare/explain-hand.mjs');
  const {newCard} = require('./qa-cards-engine.cjs');
  const {projectCheck, playLabels} = require('../src/cardGuide.ts');
  for (const adjusted of [false, true]) {
    const [game, p, q] = fixture('Lichen');
    setTemperature(game, -28);
    p.cardsInHand = [newCard('Lichen')];
    p.tableau.get('Psychrophiles').resourceCount = 1;
    p.megaCredits = adjusted ? 5 : 4;
    if (adjusted) p.playedCards.push(newCard('Adaptation Technology'));
    p.takeAction();
    const original = view(p);
    const result = view(p);
    explainHand(p, result);
    assert.deepEqual(view(p), original);
    assert.deepEqual(result.waitingFor, original.waitingFor);
    assert.deepEqual(result.players, original.players);
    const spectatorSeat = view(q);
    explainHand(q, spectatorSeat);
    assert.deepEqual(spectatorSeat, view(q));
    const check = projectCheck(result, 'Lichen');
    assert.equal(check.playable, adjusted);
    assert.deepEqual(check.requirements, [{
      kind: 'temperature', target: adjusted ? -28 : -24, current: -28, max: false, satisfied: adjusted,
    }]);
    assert.equal(check.shortfall, adjusted ? undefined : 1);
    assert.equal(playLabels(check).label, adjusted ? 'Playable' : 'Needs -24°C · 1 M€ short');
    assert.equal(result.waitingFor.options.some(o => o.title === 'Play project card'), adjusted);
  }
});

test('every project has the offered state from the engine without changing its input', async () => {
  const {explainHand} = await import('../cloudflare/explain-hand.mjs');
  const {newCard} = require('./qa-cards-engine.cjs');
  const {projectCheck} = require('../src/cardGuide.ts');
  const [, p] = fixture('Lichen');
  const {PlayedCards} = require('../../src/server/cards/PlayedCards.ts');
  p.playedCards = new PlayedCards();
  assert.equal(p.tags.count('science'), 0);
  p.cardsInHand = projects.map(card => newCard(card.name));
  p.takeAction();
  const model = view(p);
  const before = JSON.stringify(model.waitingFor);
  explainHand(p, model);
  const picker = model.waitingFor.options.find(o => o.title === 'Play project card');
  for (const card of projects) {
    const check = projectCheck(model, card.name);
    const offered = picker.cards.find(c => c.name === card.name);
    assert.equal(check.playable, !offered.isDisabled, card.name);
    assert.equal(check.requirements.length, card.requirements.length, card.name);
  }
  assert.equal(JSON.stringify(model.waitingFor), before);
  assert.equal(projectCheck(model, 'AI Central').requirements[0].satisfied, false);
});

test('the real Director prompt previews a spend before the player chooses an outcome', () => {
  const {storedChange, actionStatus} = require('../src/cardGuide.ts');
  const name = 'Board of Directors';
  const p = firstTurn('CrediCor', name, 'Mine');
  const index = prompt(p).options.findIndex(o => o.selectBlueCardAction);
  assert.equal(actionStatus(view(p), name), 'Action ready');
  submit(p, branch(index, {cards: [name]}));
  assert.equal(storedChange(prompt(p), view(p)), 'Directors · 4 → 3');
  submit(p, {cards: []});
  assert.equal(actionStatus(view(p), name), 'Used this generation');
});

test('engine research limits of zero, one and four allow inspection and an explicit empty purchase', () => {
  const {ChooseCards} = require('../../src/server/deferredActions/ChooseCards.ts');
  const {SelectCard} = require('../../src/server/inputs/SelectCard.ts');
  const {nextCards} = require('../src/cardGuide.ts');
  const [, p] = fixture('Lichen');
  const offered = p.cardsInHand.slice(0, 4);
  for (const max of [0, 1, 4]) {
    p.megaCredits = max * p.cardCost;
    const option = new ChooseCards(p, offered, {paying: true}).execute().toModel(p);
    assert.equal(option.max, max);
    assert.equal(option.cards.length, 4);
    assert.deepEqual(decide(view(p), option, {}).response, {type: 'card', cards: []});
    const cards = option.cards.reduce((selected, c) => nextCards(selected, c, max), []);
    assert.equal(cards.length, max);
    assert.deepEqual(decide(view(p), option, {cards}).response, {type: 'card', cards});
    if (max > 0) {
      const required = new SelectCard('Choose cards', 'Select', offered, {min: max, max}).toModel(p);
      assert.ok(!decide(view(p), required, {}).response);
      assert.deepEqual(decide(view(p), required, {cards}).response, {type: 'card', cards});
    }
  }
});

test('active card spend previews use exact actions and current stored quantities', () => {
  const {storedChange} = require('../src/cardGuide.ts');
  const {newCard} = require('./qa-cards-engine.cjs');
  for (const [name, previews] of [
    ['Regolith Eaters', ['Microbes · 3 → 1', undefined]],
    ['GHG Producing Bacteria', ['Microbes · 3 → 1', undefined]],
    ['Nitrite Reducing Bacteria', ['Microbes · 3 → 0', undefined]],
    ['Applied Science', ['Science · 3 → 2', 'Science · 3 → 2']],
  ]) {
    const [, p] = fixture('Lichen');
    const card = newCard(name);
    card.resourceCount = 3;
    p.playedCards.push(card);
    p.takeAction();
    const index = prompt(p).options.findIndex(o => o.selectBlueCardAction);
    submit(p, branch(index, {cards: [name]}));
    const model = view(p);
    assert.deepEqual(model.waitingFor.options.map(o => storedChange(o, model)), previews, name);
    assert.equal(card.resourceCount, 3);
  }
});

require('./qa-card-values.cjs');
