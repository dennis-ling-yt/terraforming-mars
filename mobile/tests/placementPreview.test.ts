import assert from 'node:assert/strict';
import {test} from 'node:test';
import './draw.ts';
import type {PlacementOffer, PlayerView, Prompt, Space} from '../src/game.ts';
import {previousStep, projectedView, queueStep, type Plan} from '../src/moveFlow.ts';
import {decisionKey, SessionDrafts} from '../src/turnDraft.ts';
import {turnKey} from '../src/turnKey.ts';

const {decide} = await import('../src/decisions.ts');
const {placementSelection} = await import('../src/placementPreview.ts');

function table() {
  const me = {color: 'red', name: 'Sol', isActive: true, victoryPointsBreakdown: {}};
  const rival = {color: 'green', name: 'Luna', isActive: false, victoryPointsBreakdown: {}};
  const spaces: Space[] = [
    {id: '26', a9: 'D6', spaceType: 'land', bonus: [2]},
    {id: '25', a9: 'D5', spaceType: 'land', bonus: [2, 2]},
    {id: '18', a9: 'C5', spaceType: 'land', bonus: [], tileType: 2, color: 'red'},
    {id: '34', a9: 'E6', spaceType: 'ocean', bonus: [2, 2], tileType: 1},
    {id: '35', a9: 'E7', spaceType: 'land', bonus: [], tileType: 2, color: 'green'},
  ];
  const prompt: Prompt = {type: 'space', title: 'Choose', buttonLabel: 'Place', spaces: ['26', '25']};
  const offer: PlacementOffer = {
    path: [], spaces: ['26', '25'], color: 'red', tileType: 0, bonuses: true, rate: 2,
    targets: {
      '26': {bonus: [2], oceans: ['34'], own: {greenery: ['26'], city: ['18']}, affected: ['35']},
      '25': {bonus: [2, 2], oceans: ['34'], own: {greenery: ['25'], city: ['18']}},
    },
  };
  const view = {
    requestId: 'one', color: 'red', thisPlayer: me, players: [me, rival], waitingFor: prompt, placements: [offer],
    game: {phase: 'action', spaces, gameOptions: {boardName: 'Tharsis', showVP: 'yours'}},
  } as unknown as PlayerView;
  return {view, prompt, offer, spaces, target: offer.targets['26']};
}

const draft = {value: '26'};
const response = {type: 'space', spaceId: '26'};

test('placement facts never change decision identity, saved picks or the action', () => {
  const {view, prompt, offer} = table();
  const legacy = {...view, placements: undefined};
  const store = new SessionDrafts();
  const turn = {step: 0, draft};
  store.save('mars', legacy, turn);
  for (const placements of [[offer], [{...offer, rate: 3}], undefined, [null] as unknown as PlacementOffer[]]) {
    const next = {...view, placements};
    assert.equal(turnKey(next), turnKey(legacy));
    assert.equal(decisionKey(next), decisionKey(legacy));
    assert.equal(store.restore('mars', next), turn);
    assert.deepEqual(decide(next, prompt, draft), {response});
    store.save('mars', next, turn);
  }
  for (const spaces of [['25', '26'], ['25']]) {
    const next = {...view, waitingFor: {...prompt, spaces}};
    store.save('mars', view, turn);
    assert.notEqual(turnKey(next), turnKey(view));
    assert.notEqual(decisionKey(next), decisionKey(view));
    assert.equal(store.restore('mars', next), undefined);
    assert.equal(!!decide(next, next.waitingFor, draft).response, spaces.includes('26'));
  }
});

test('each staged step replaces the base facts, including absence, boundaries and Back', () => {
  const {view, prompt, offer, spaces} = table();
  const placements = [{...offer, rate: 3}];
  const first: Plan = {name: 'Tile', actions: [{type: 'card', cards: ['Tile']}], steps: [{draft, prompt, placements}]};
  const next = queueStep(first, response);
  assert.equal(projectedView(view, next).placements, undefined);
  next.steps.push({draft: {}, prompt, spaces: spaces.slice(1)});
  const current = projectedView(view, next);
  assert.equal(current.placements, undefined);
  assert.equal(current.game.spaces, next.steps[1].spaces);
  assert.deepEqual(next.actions, [first.actions[0], response]);
  const back = projectedView(view, previousStep(next)!);
  assert.equal(back.placements, placements);
  assert.equal(back.waitingFor, prompt);
  assert.equal(back.game.spaces, spaces);
  assert.equal(view.placements?.[0], offer);
  for (const boundary of ['draw', 'handoff', undefined] as const) {
    next.steps[1] = {draft: {}, boundary, placements};
    assert.equal(projectedView(view, next).placements, undefined);
  }
});

test('only a current legal selection resolves, and a private rival stays a bare ID', () => {
  const {view, prompt, spaces, offer, target} = table();
  const select = () => placementSelection(view, prompt, draft);
  const original = structuredClone(view);
  assert.equal(placementSelection(view, prompt, {}), undefined);
  assert.equal(placementSelection(view, prompt, {value: '18'}), undefined);
  assert.deepEqual(select(), {space: spaces[0], preview: {
    tileType: 0,
    income: {color: 'red', printed: [{unit: 'plants', amount: 1}], megacredits: 2, oceans: ['34']},
    scores: [{color: 'red', category: 'greenery', sources: ['26']}, {color: 'red', category: 'city', sources: ['18']}],
    affected: ['35'], contributors: ['34', '18', '35'],
  }, unpaid: false});
  assert.deepEqual(view, original);
  target.rivals = {green: {city: ['35']}};
  assert.doesNotMatch(JSON.stringify(select()), /green"/);
  view.game.gameOptions.showVP = 'all';
  assert.deepEqual(select()?.preview?.scores.at(-1), {color: 'green', category: 'city', sources: ['35']});
  assert.deepEqual(select()?.preview?.affected, []);
  view.game.gameOptions.showVP = 'yours';
  offer.rate = 3;
  const changed = placementSelection(view, prompt, {value: '25'})?.preview;
  assert.deepEqual(changed?.income, {color: 'red', printed: [{unit: 'plants', amount: 2}], megacredits: 3, oceans: ['34']});
  assert.deepEqual(changed?.affected, []);
  view.placements = undefined;
  assert.equal(select()?.space, spaces[0]);
  assert.equal(select()?.preview, undefined);
  spaces.shift();
  assert.equal(select(), undefined);
});

test('paired symbols are counted once, including draws, while an empty orbit has no contributors', () => {
  const {view, prompt, offer, spaces} = table();
  offer.tileType = 2;
  const result = () => placementSelection(view, prompt, draft)?.preview;
  for (const [index, unit] of ['titanium', 'steel', 'plants', 'cards'].entries()) {
    spaces[0].bonus = [index, index];
    offer.targets['26'] = {bonus: [index, index], oceans: []};
    assert.deepEqual(result()?.income?.printed, [{unit, amount: 2}]);
  }
  prompt.spaces = offer.spaces = ['c01'];
  spaces[0] = {id: 'c01', bonus: [], spaceType: 'colony'};
  offer.targets = {c01: {bonus: [], oceans: []}};
  const orbit = () => placementSelection(view, prompt, {value: 'c01'})?.preview;
  assert.equal(orbit()?.income?.megacredits, 0);
  assert.deepEqual(orbit()?.contributors, []);
  offer.targets.c01.oceans = ['34'];
  assert.equal(orbit(), undefined);
});

test('identical nested choices match only by exact object, option path and ordered legal IDs', () => {
  const {view, prompt, offer} = table();
  const other = structuredClone(prompt);
  view.waitingFor = {...prompt, type: 'or', options: [other, {...prompt, type: 'and', options: [prompt]}]};
  offer.path = [1, 0];
  view.placements = [{...offer, path: [0], rate: 0}, offer];
  const income = (p: Prompt) => placementSelection(view, p, draft)?.preview?.income;
  assert.equal(income(other)?.megacredits, 0);
  assert.equal(income(prompt)?.megacredits, 2);
  assert.equal(income(structuredClone(prompt)), undefined);
  view.placements.push({...offer});
  assert.equal(income(prompt), undefined);
  view.placements.pop();
  prompt.spaces?.reverse();
  assert.equal(income(prompt), undefined);
  assert.equal(income(other)?.megacredits, 0);
  offer.spaces.reverse();
  assert.equal(income(prompt)?.megacredits, 2);
  view.waitingFor.type = 'option';
  assert.equal(income(prompt), undefined);
});

test('staged oceans read the projected board, then Back restores the earlier draft and facts', () => {
  const {view, prompt, offer, spaces} = table();
  const first = {...offer, tileType: 1, targets: {'26': {bonus: [2], oceans: ['34']}}};
  const plan: Plan = {name: 'Aquifer', actions: [{type: 'card'}], steps: [{draft, prompt, placements: [first]}]};
  const second = queueStep(plan, response);
  const next = {...prompt, spaces: ['25']};
  const placement = {...first, spaces: ['25'], targets: {'25': {bonus: [2, 2], oceans: ['26', '34']}}};
  second.steps.push({prompt: next, draft: {value: '25'}, placements: [placement],
    spaces: [{...spaces[0], tileType: 1}, ...spaces.slice(1)]});
  function amount(plan: Plan) {
    const v = projectedView(view, plan);
    return placementSelection(v, v.waitingFor!, plan.steps.at(-1)!.draft)?.preview?.income?.megacredits;
  }
  assert.equal(amount(second), 4);
  assert.equal(amount(previousStep(second)!), 2);
  second.steps[1].spaces = undefined;
  assert.equal(amount(second), undefined);
  assert.deepEqual(second.actions, [{type: 'card'}, response]);
});

test('solar and credited oceans separate income from the Capital owner', () => {
  const {view, prompt, offer, target, spaces} = table();
  offer.tileType = 1;
  offer.color = 'green';
  spaces[2].tileType = 3;
  target.own = {Capital: ['18']};
  const result = () => placementSelection(view, prompt, draft)?.preview;
  assert.equal(result()?.income?.color, 'green');
  assert.deepEqual(result()?.scores, [{color: 'red', category: 'Capital', sources: ['18']}]);
  offer.bonuses = false;
  delete offer.rate;
  delete target.bonus;
  delete target.oceans;
  assert.equal(result()?.income, undefined);
  assert.deepEqual(result()?.contributors, ['18']);
  spaces[2].color = 'green';
  target.affected = ['18'];
  assert.deepEqual(result()?.scores, []);
  assert.deepEqual(result()?.affected, ['18']);
});

test('a scoring source may belong to another seat and an ocean may also pay income', () => {
  const {view, prompt, offer, target, spaces} = table();
  offer.tileType = 3;
  spaces[2].tileType = 4;
  spaces[4].tileType = 0;
  target.own = {Capital: ['34'], city: ['35'], 'Commercial District': ['18']};
  const result = () => placementSelection(view, prompt, draft)?.preview;
  assert.deepEqual(result()?.scores, [
    {color: 'red', category: 'city', sources: ['35']},
    {color: 'red', category: 'Capital', sources: ['34']},
    {color: 'red', category: 'Commercial District', sources: ['18']},
  ]);
  assert.deepEqual(result()?.contributors, ['34', '35', '18']);
  offer.tileType = 4;
  spaces[4].tileType = 3;
  target.own = {'Commercial District': ['35']};
  assert.deepEqual(result()?.scores, [{color: 'red', category: 'Commercial District', sources: ['35']}]);
  assert.deepEqual(result()?.affected, []);
});

test('unknown, duplicated, stale or contradictory facts never invent a gain or change legality', () => {
  for (const corrupt of [
    ({view}) => {view.placements = {} as PlacementOffer[];},
    ({view}) => {view.placements = [null] as unknown as PlacementOffer[];},
    ({view}) => {view.requestId = undefined;},
    ({view}) => {view.thisPlayer.isActive = false;},
    ({view}) => {view.players[0] = {...view.thisPlayer, isActive: false};},
    ({view}) => {view.players[1].isActive = true;},
    ({view}) => {view.color = 'green';},
    ({view}) => {view.players.push(view.thisPlayer);},
    ({view}) => {view.game.gameOptions.boardName = 'Unknown';},
    ({view}) => {view.game.phase = 'solar';},
    ({offer}) => {offer.path = [-1];},
    ({offer}) => {offer.color = 'green';},
    ({offer}) => {offer.tileType = 999;},
    ({offer}) => {offer.bonuses = false;},
    ({offer}) => {offer.targets = {};},
    ({offer, target}) => {Object.assign(offer, {targets: Object.assign([], {26: target})});},
    ({offer}) => {offer.rate = -1;},
    ({offer}) => {offer.rate = 1.5;},
    ({offer}) => {delete offer.rate;},
    ({prompt, offer}) => {prompt.spaces = offer.spaces = ['26', '26'];},
    ({target}) => {target.bonus = [2, 2];},
    ({target, spaces}) => {target.bonus = spaces[0].bonus = [4];},
    ({target}) => {target.oceans = ['34', '34'];},
    ({target}) => {target.oceans = ['18'];},
    ({target}) => {target.oceans = ['absent'];},
    ({spaces}) => {spaces[0].tileType = 0;},
    ({spaces}) => {spaces[0].color = 'green';},
    ({spaces}) => {spaces[3].color = 'red';},
    ({spaces}) => {Object.assign(spaces[3], {coOwner: 'green'});},
    ({spaces}) => {delete spaces[3].tileType;},
    ({spaces}) => {spaces.push(spaces[3]);},
  ] satisfies ((fixture: ReturnType<typeof table>) => void)[]) {
    const fixture = table();
    corrupt(fixture);
    const {view, prompt} = fixture;
    assert.equal(placementSelection(view, prompt, draft)?.preview, undefined, String(corrupt));
    assert.deepEqual(decide(view, prompt, draft), {response});
  }
});

test('only independently proven scores survive wrong roles, duplicate IDs or a visibility change', () => {
  const {view, prompt, target, spaces} = table();
  spaces[0].color = 'red';
  target.own = {greenery: ['25'], city: ['18', '18'], Capital: ['34']};
  target.affected = ['18', '34'];
  target.rivals = {green: {city: ['18']}, red: {city: ['18']}, unknown: {city: ['35']}};
  Object.assign(target.own, {unknown: ['35']});
  const result = () => placementSelection(view, prompt, draft)?.preview;
  assert.deepEqual(result()?.scores, []);
  assert.deepEqual(result()?.affected, []);
  assert.deepEqual(result()?.contributors, ['34']);
  view.game.gameOptions.showVP = 'all';
  assert.deepEqual(result()?.scores, []);
  target.rivals.green.city = ['35'];
  assert.deepEqual(result()?.scores, [{color: 'green', category: 'city', sources: ['35']}]);
  view.game.gameOptions.showVP = 'unknown';
  assert.deepEqual(result()?.scores, []);
  assert.deepEqual(result()?.affected, []);
});

test('a reserved cube cannot contribute as a city or ocean, even with a matching tile ID', () => {
  const {view, prompt, spaces} = table();
  const selected = () => placementSelection(view, prompt, draft);
  const cube = {cube: 'martian-nature-wonders'};
  Object.assign(spaces[4], cube);
  assert.deepEqual(selected()?.preview?.contributors, ['34', '18']);
  Object.assign(spaces[3], cube);
  assert.deepEqual(selected(), {space: spaces[0], preview: undefined, unpaid: false});
  assert.deepEqual(decide(view, prompt, draft), {response});
});

test('a staged board cannot restore a missing live seat or target', () => {
  const {view, prompt, spaces, offer} = table();
  const plan: Plan = {name: 'Tile', actions: [response], steps: [{draft, prompt, placements: [offer], spaces: [...spaces]}]};
  const project = () => projectedView(view, plan);
  const select = () => placementSelection(project(), prompt, draft);
  assert.ok(select()?.preview);
  const original = view.players[0];
  view.players[0] = {...original, name: 'Other', isActive: false};
  assert.equal(select()?.preview, undefined);
  view.players[0] = original;
  view.game = {...view.game, spaces: spaces.slice(1)};
  assert.equal(select(), undefined);
  assert.equal(decide(project(), prompt, draft).response, undefined);
});

test('a projected target absent from the current board stays unavailable without placement facts', () => {
  const {view, prompt, spaces} = table();
  const plan: Plan = {name: 'Tile', actions: [response], steps: [{draft, prompt, spaces: [...spaces]}]};
  view.game = {...view.game, spaces: spaces.slice(1)};
  assert.equal(decide(projectedView(view, plan), prompt, draft).response, undefined);
});

test('a contributor cannot be several rows or columns away on the printed map', () => {
  const {view, prompt, spaces, target} = table();
  const select = () => placementSelection(view, prompt, draft)?.preview;
  spaces.push({id: '04', a9: 'A2', spaceType: 'ocean', bonus: [], tileType: 1});
  target.oceans = ['04'];
  assert.equal(select(), undefined);
  spaces[5].a9 = 'D1';
  assert.equal(select(), undefined);
  spaces[0].a9 = 'H6';
  spaces[5].a9 = 'J5';
  assert.deepEqual(select()?.contributors, ['04']);
});
