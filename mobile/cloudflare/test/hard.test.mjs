import assert from 'node:assert/strict';
import {mkdtemp, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {after, before, test} from 'node:test';
import {pathToFileURL} from 'node:url';
import {bundle} from '../build.mjs';
import {deal} from '../../tests/native/projects.mjs';

let engine, dir;
before(async () => {
  dir = await mkdtemp(join(tmpdir(), 'terraformars-hard-'));
  await bundle(dir, 'test/computer-game.mjs');
  engine = await import(pathToFileURL(join(dir, 'worker.mjs')).href);
});
after(() => rm(dir, {recursive: true, force: true}));

const pick = v => engine.choices(v, 'hard', 2)[0];
const card = (name, calculatedCost) => ({name, calculatedCost});
const pass = {type:'option', title:'Pass for this generation'};
const move = (...options) => ({type:'or', title:'Take your first action', options:[...options, pass]});
const projects = (...cards) => ({type:'projectCard', title:'Play project card', cards});
const standard = (...cards) => ({type:'projectCard', title:'Standard projects', cards});
const scores = (a,b) => [{color:'red',score:a}, {color:'blue',score:b}];
const space = (a9,tileType,color) => ({a9,id:a9,spaceType:'land',bonus:[],tileType,color});

// Construct only a decision model, without a saved game, visible score totals or a deck.
function position(waitingFor) {
  const player = color => ({color, tags:{}, tableau:[], megacredits:34, plants:0,
    heat:0, titanium:0, steel:0, plantProduction:0, energyProduction:0, cardCost:3,
    steelValue:2, titaniumValue:3, terraformRating:30, actionsTakenThisRound:0});
  const me = player('red');
  return {color:me.color,thisPlayer:me,players:[me,player('blue')],cardsInHand:[],waitingFor,
    game:{generation:9,phase:'action',step:1,temperature:8,oxygenLevel:14,oceans:9,
      passedPlayers:[],spaces:[],milestones:[],awards:[]}};
}

test('the third city sets up Mayor when the claim is still available', () => {
  const v = position(move(projects(card('Acquired Company',10)),standard(card('City',25))));
  v.game.spaces = [space('E5')];
  v.game.milestones = [{name:'Mayor',scores:scores(2,0)}];
  assert.equal(pick(v).response.card, 'City');
  // The engine removes eligibility when all slots are taken.
  v.game.milestones[0].scores = [];
  assert.equal(pick(v).index, 2);
  // Tapping an actual four-point site is still worth it without Mayor.
  v.game.spaces.push(...['E4','E6','D4','D5'].map(id => space(id,0,'blue')));
  assert.equal(pick(v).response.card, 'City');
  v.waitingFor = {type:'space',title:'Select space for city tile',spaces:['A1','E5']};
  v.game.spaces.push(space('A1'));
  assert.equal(pick(v).spaceId,'E5');
});

test('final greenery scores the legal spot and avoids gifting the opponent two points', () => {
  const v = position({type:'or',title:'Place any final greenery from plants',options:[
    {type:'space',title:'Select space for greenery tile',spaces:['E5']},
    {type:'option',title:"Don't place a greenery"},
  ]});
  v.thisPlayer.plants = 8;
  v.game.spaces = [space('E5'),space('E4',2,'blue'),space('E6',2,'blue')];
  assert.equal(pick(v).index,1);
  v.waitingFor.options[0].spaces.push('A1');
  v.game.spaces.push(space('A1'));
  assert.equal(pick(v).response.spaceId,'A1');
  v.game.spaces[1].color = v.color;
  assert.equal(pick(v).response.spaceId,'E5');
});

test('paying with steel keeps an affordable second scoring action unless Miner would swing', () => {
  const v = position(move(projects(card('Windmills',6),card('Rover Construction',8))));
  v.thisPlayer.steel = 3;
  v.thisPlayer.megacredits = 8;
  const first = pick(v).response;
  assert.equal(first.card,'Windmills');
  assert.equal(first.payment.steel,3);
  assert.equal(first.payment.megacredits,0);
  v.game.awards.push({name:'Miner',color:'red',scores:scores(3,2)});
  assert.equal(pick(v).response.payment.steel,0);
  assert.equal(pick(v).response.payment.megacredits,6);
});

test('a tied award gives neither side a lead, and a late income card is worth a Banker swing', () => {
  const fund = {type:'or',title:'Fund an award',options:[{type:'option',title:'Banker',goal:{action:'Fund'}}]};
  const v = position(move(fund,projects(card('Acquired Company',10))));
  v.game.awards = [{name:'Banker',scores:scores(5,5)}];
  assert.equal(pick(v).index,2);
  v.game.awards[0].scores = scores(6,5);
  assert.equal(pick(v).index,0);
  v.game.awards[0] = {name:'Banker',color:'blue',scores:scores(4,5)};
  v.waitingFor = move(projects(card('Acquired Company',10)));
  assert.equal(pick(v).response.card,'Acquired Company');
});

test('pass direction matters when drafting a Jovian next to Saturn Systems', () => {
  const v = position({type:'card',title:{message:'Select a card to keep and pass the rest to ${0}',data:[{type:2,value:'blue'}]},
    cards:[card('Colonizer Training Camp',8),card('Acquired Company',10)], min:1,max:1});
  Object.assign(v.game,{generation:1,phase:'drafting',temperature:-30,oxygenLevel:0,oceans:0});
  assert.deepEqual(pick(v).cards,['Acquired Company']);
  v.players[1].tableau = [card('Saturn Systems',0)];
  v.players[1].tags.jovian = 1;
  assert.deepEqual(pick(v).cards,['Colonizer Training Camp']);
});

test('Toll Station values rival space tags and ignores the current player’s tags', () => {
  const v = position(move(projects(card('Toll Station',12),card('Acquired Company',10))));
  Object.assign(v.game,{generation:1,temperature:-30,oxygenLevel:0,oceans:0});
  v.thisPlayer.tags.space = 8;
  assert.equal(pick(v).response.card,'Acquired Company');
  v.players[1].tags.space = 6;
  assert.equal(pick(v).response.card,'Toll Station');
});

test('the chosen opening is replayable, uses both Preludes, and plays minimums before increases', () => {
  const state = engine.create(['A','B']);
  const model = engine.computerViews(state,[0])[0];
  const action = pick(model);
  assert.equal(action.responses[1].cards.length,2);
  assert.deepEqual(pick(engine.computerViews(structuredClone(state),[0])[0]), action);
  assert.equal(engine.play(state,0,action).revision,1);
  for (const names of [['Supplier','Industrial Complex'],['Industrial Complex','Supplier']]) {
    const v = position({type:'card',title:'Select prelude card to play',cards:names.map(name => card(name,0)),min:1,max:1});
    assert.deepEqual(pick(v).cards,['Industrial Complex']);
  }
});

test('new Hard plays Donation to cover Industrial Complex before raising production', () => {
  assert.deepEqual(['easy','normal','hard'].map(engine.newStrategyVersion), [1,1,2]);
  let state = engine.create(['A','B']);
  deal(state.saved, 'Corporation', [['PhoboLog','Mining Guild'], ['CrediCor']]);
  deal(state.saved, 'Prelude', [['Industrial Complex','Donation','Ecology Experts','Soil Bacteria'],
    ['Mohole','Martian Industries']]);
  deal(state.saved, 'Project', [['Research','Cartel','Space Station','Earth Catapult','Mine',
    'Asteroid','Power Plant','Sponsors','AI Central','Trees']]);
  const view = () => engine.computerViews(structuredClone(state), [0])[0];
  const choose = () => engine.choices(view(), 'hard', engine.newStrategyVersion('hard'))[0];
  const opening = choose();
  assert.deepEqual(opening.responses[1].cards, ['Donation','Industrial Complex']);
  state = engine.play(state, 0, opening);
  state = engine.play(state, 1, {type:'initialCards', responses:
    [['CrediCor'],['Mohole','Martian Industries'],[]].map(cards => ({type:'card',cards}))});
  assert.equal(view().thisPlayer.megacredits, 15);
  const complex = () => view().waitingFor.cards.find(c => c.name === 'Industrial Complex');
  assert.ok(complex().warnings.includes('preludeFizzle'));
  const first = choose();
  assert.deepEqual(first.cards, ['Donation']);
  state = engine.play(state, 0, first);
  assert.equal(view().thisPlayer.megacredits, 36);
  assert.ok(!complex().warnings?.includes('preludeFizzle'));
  state = engine.play(state, 0, choose());
  const me = view().thisPlayer;
  assert.equal(me.megacredits, 18);
  assert.ok(me.tableau.some(c => c.name === 'Industrial Complex'));
  assert.deepEqual([me.megacreditProduction, me.steelProduction, me.titaniumProduction,
    me.plantProduction, me.energyProduction, me.heatProduction], [1,1,1,1,1,1]);
});

test('a mandatory Prelude still resolves when the only choice fizzles', () => {
  const v = position({type:'card', title:'Select prelude card to play', min:1, max:1,
    cards:[{name:'Industrial Complex', warnings:['preludeFizzle']}]});
  assert.deepEqual(pick(v).cards, ['Industrial Complex']);
});

test('late heat and oxygen chain rewards compete on the current step', () => {
  const v = position(move({type:'option',title:'Convert 8 heat into temperature'},
    {type:'space',title:{message:'Convert ${0} plants into greenery',data:[{value:8}]},spaces:['E5']}));
  v.thisPlayer.heat = 8;
  v.thisPlayer.plants = 8;
  v.game.spaces = [space('E5')];
  Object.assign(v.game, {temperature:-2,oxygenLevel:7,oceans:8});
  assert.equal(pick(v).index,1);
  v.game.oxygenLevel = 8;
  assert.equal(pick(v).index,0);
});

test('only changing the recipient of the draft changes the preferred pass', () => {
  const v = position({type:'card',title:{message:'Select a card to keep and pass the rest to ${0}',data:[{type:2,value:'blue'}]},
    cards:[card('Colonizer Training Camp',8),card('Acquired Company',10)], min:1,max:1});
  Object.assign(v.game,{generation:1,phase:'drafting',temperature:-30,oxygenLevel:0,oceans:0});
  v.players.push({...structuredClone(v.players[1]),color:'green'});
  v.players[1].tableau = [card('Saturn Systems',0)];
  v.players[1].tags.jovian = 1;
  assert.deepEqual(pick(v).cards,['Colonizer Training Camp']);
  v.waitingFor.title.data[0].value = 'green';
  assert.deepEqual(pick(v).cards,['Acquired Company']);
});

test('different hidden holdings and unobservable score totals cannot change a turn', () => {
  const v = position(move(projects(card('Acquired Company',10),card('Research',11)),standard(card('Greenery',23))));
  const prior = structuredClone(v);
  const expected = engine.choices(v,'hard',2);
  assert.deepEqual(v,prior);
  v.players[1].cardsInHand = [card('Space Elevator',27)];
  v.players[1].victoryPointsBreakdown = {total:99};
  v.players[1].waitingFor = {type:'card',cards:[card('Birds',10)]};
  v.game.deck = [card('Fish',10)];
  assert.deepEqual(engine.choices(v,'hard',2),expected);
});

test('selling one patent is enough for the claim, so the higher-value card stays in hand', () => {
  const cards = [card('Acquired Company',10),card('Research',11)];
  const v = position(move({type:'card',title:'Sell patents',cards,min:1,max:2}));
  v.thisPlayer.megacredits = 7;
  v.cardsInHand = cards;
  v.game.milestones = [{name:'Mayor',scores:[{color:'red',score:3,claimable:true},{color:'blue',score:1,claimable:false}]}];
  assert.deepEqual(pick(v).response.cards,['Acquired Company']);
});
