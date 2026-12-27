import assert from 'node:assert/strict';
import {mkdtemp, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {after, before, test} from 'node:test';
import {pathToFileURL} from 'node:url';
import {beginRanking, nextPack, rankPack, resolveRanking} from '../stack-ranking.mjs';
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
  assert.deepEqual(['easy','normal','hard'].map(engine.newStrategyVersion), [1,1,3]);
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

const nextHard = v => engine.choices(v, 'hard', 3)[0];
test('a city reply makes grouped greenery less attractive while a rival can build', () => {
  const v = position({type:'space', title:'Select space for greenery tile', spaces:['E4','A1']});
  v.game.spaces = [space('E4'), space('E5'), space('E6',0,'red'), space('D5',0,'red'), space('A1')];
  v.game.spaces[0].bonus = [0];
  assert.equal(pick(v).spaceId, 'E4');
  assert.equal(nextHard(v).spaceId, 'A1');
  v.game.passedPlayers = ['blue'];
  assert.equal(nextHard(v).spaceId, 'E4');
  v.game.passedPlayers = [];
  v.game.spaces[1].spaceType = 'ocean';
  assert.equal(nextHard(v).spaceId, 'E4');
  v.game.spaces[1].spaceType = 'land';
  v.game.spaces.push(space('F5',2,'red'));
  assert.equal(nextHard(v).spaceId,'E4');
});

test('science tags unlock AI Central and passing Research to an active science engine matters', () => {
  const v = position({type:'card',title:{message:'Select a card to keep and pass the rest to ${0}',data:[{type:2,value:'blue'}]},
    cards:[card('Research',11),card('Acquired Company',10)], min:1,max:1});
  Object.assign(v.game,{generation:2,phase:'drafting',temperature:-26,oxygenLevel:2,oceans:1});
  v.thisPlayer.tags.science = 1;
  v.cardsInHand = [card('AI Central',21)];
  assert.equal(nextHard(v).cards[0],'Research');
  v.cardsInHand=[];
  v.players[1].tags.science = 3;
  v.players[1].tableau = [card('Mars University',8),card('Olympus Conference',10)];
  assert.equal(nextHard(v).cards[0],'Research');
});

test('new Hard reserves cash for a project instead of buying three more cards into a full hand', () => {
  const v=position({type:'card',title:'Buy cards',cards:[card('Mine',4),card('Acquired Company',10),card('Sponsors',6)],
    min:0,max:3,purchaseCost:3});
  Object.assign(v.game,{generation:3,phase:'research',temperature:-24,oxygenLevel:2,oceans:1});
  v.cardsInHand=['Earth Catapult','Research','AI Central','Trees'].map(name=>({name}));
  assert.equal(pick(v).cards.length,3);
  assert.equal(nextHard(v).cards.length,1);
});

for (const count of [2,3,4,5]) {
  test('ranked packs give exactly the engine research offers at ' + count + ' seats', () => {
    const state = engine.create(['A','B','C','D','E'].slice(0,count),true);
    let game = engine.Game.deserialize(structuredClone(state.saved));
    for (let i = 0; i < 500 && game.phase !== 'drafting'; i++) {
      const p = game.players.find(p => p.getWaitingFor() && !p.getWaitingFor().optional);
      const [choice] = engine.choices(engine.Server.getPlayerModel(p),'hard',3);
      p.process(choice);
    }
    for (const generation of [2,3]) {
      assert.equal(game.phase,'drafting');
      assert.equal(game.generation,generation);
      const names = p => engine.Server.getPlayerModel(p).waitingFor.cards.map(c => c.name);
      let draft = beginRanking(generation, game.players.map(names));
      for (let seat=count-1;seat>=0;seat--) {
        let pack;
        while ((pack=nextPack(draft,seat))) {
          const cards = seat%2 ? pack.cards.slice().reverse() : pack.cards;
          draft = structuredClone(rankPack(draft,seat,{...pack,cards}));
        }
      }
      const picks = resolveRanking(draft);
      for (const row of picks.slice(0,-1)) {
        for (const [i, player] of game.players.entries()) {
          assert.ok(names(player).includes(row[i]));
          player.process({type:'card',cards:[row[i]]});
        }
      }
      assert.equal(game.phase,'research');
      for (const [i,p] of game.players.entries()) {
        assert.deepEqual(names(p).sort(),picks.map(row=>row[i]).sort());
      }
      if (generation===2) for(let i=0;i<500 && game.phase!=='drafting';i++){
        const p=game.players.find(p=>p.getWaitingFor()&&!p.getWaitingFor().optional);
        p.process(engine.choices(engine.Server.getPlayerModel(p),'normal')[0]);
      }
    }
  });
}

test('same draft favors an income engine in a duel, immediate points at five, and points in a fast duel', () => {
  const v = position({type:'card',title:'Select a card',cards:[card('Acquired Company',10),card('Colonizer Training Camp',8)],min:1,max:1});
  Object.assign(v.game,{generation:2,phase:'drafting',temperature:-22,oxygenLevel:2,oceans:2});
  assert.equal(nextHard(v).cards[0],'Acquired Company');
  const duel = v.players.slice();
  for (const color of ['yellow','green','black']) v.players.push({...v.players[1],color});
  assert.equal(nextHard(v).cards[0],'Colonizer Training Camp');
  v.players = duel;
  // Colonizer Training Camp needs oxygen at or below 5%, even near the end.
  Object.assign(v.game,{temperature:8,oxygenLevel:5,oceans:9});
  assert.equal(nextHard(v).cards[0],'Colonizer Training Camp');
});

test('Hard secures a contested city with two forests before converting, without boosting other projects', () => {
  const convert = {type:'space', title:{message:'Convert ${0} plants into greenery', data:[{type:1,value:'8'}]},
    spaces:['E5','A1']};
  const v = position(move(convert, standard(card('Greenery',23),card('City',25))));
  v.thisPlayer.plants = 8;
  v.game.spaces = [space('E5'),space('E4',0,'blue'),space('E6',0,'blue'),space('A1')];
  v.game.oxygenLevel = 12;
  assert.equal(nextHard(v).response.card,'City');
  assert.equal(pick(v).index,0);
  v.game.passedPlayers = ['blue'];
  assert.equal(nextHard(v).index,0);
  v.game.passedPlayers = [];
  v.game.spaces[0].color = 'red';
  assert.equal(nextHard(v).index,0);
  v.game.spaces[0].color = undefined;
  v.game.oxygenLevel = 7;
  assert.equal(nextHard(v).index,0);
  v.game.oxygenLevel = 12;
  v.waitingFor.title = 'Take your next action';
  v.thisPlayer.actionsTakenThisRound = 1;
  assert.equal(nextHard(v).index,0);
  v.waitingFor.title = 'Take your first action';
  v.thisPlayer.actionsTakenThisRound = 0;
  convert.spaces = ['E5'];
  v.game.spaces.pop();
  assert.equal(nextHard(v).index,0);
});

test('Hard prioritizes an open two-point city over equally scoring reserved land only with a funded rival', () => {
  const v = position({type:'space',title:'Select space for city tile',spaces:['A2','E5']});
  v.game.spaces = [space('A2',undefined,'red'),space('A1',0,'red'),space('A3',0,'red'),
    space('E5'),space('E4',0,'blue'),space('E6',0,'blue')];
  assert.equal(nextHard(v).spaceId,'E5');
  v.players[1].megacredits = 24;
  assert.equal(nextHard(v).spaceId,'A2');
  assert.equal(pick(v).spaceId,'A2');
});

test('Hard can draft to block a Jovian payoff without paying for it, including Stack Ranking', () => {
  const cards = [card('Mine',4),card('Ganymede Colony',20)];
  const title = {message:'Select a card to keep and pass the rest to ${0}',data:[{type:2,value:'blue'}]};
  const v = position({type:'card',title,cards,min:1,max:1});
  Object.assign(v.game,{generation:5,phase:'drafting',temperature:2,oxygenLevel:6,oceans:5});
  v.players.push({...v.players[1],color:'green',tags:{}});
  assert.deepEqual(nextHard(v).cards,['Mine']);
  v.players[1].tags.jovian = 3;
  assert.deepEqual(nextHard(v).cards,['Ganymede Colony']);
  v.waitingFor = {type:'rankPack',title,cards,generation:5,index:0,total:1};
  assert.deepEqual(nextHard(v).cards,['Ganymede Colony','Mine']);
  v.waitingFor = {type:'card',title:'Buy cards',cards,min:0,max:2,purchaseCost:3};
  v.game.phase = 'research';
  assert.ok(!nextHard(v).cards.includes('Ganymede Colony'));
  v.thisPlayer.tags.jovian = 3;
  assert.ok(nextHard(v).cards.includes('Ganymede Colony'));
});

test('Hard plays the Jovian tag before counting it if both projects fit in cash', () => {
  const cards = [card('Terraforming Ganymede',33),card('Vesta Shipyard',15)];
  const v = position(move(projects(...cards)));
  v.cardsInHand = cards;
  v.thisPlayer.megacredits = 65;
  v.thisPlayer.tags.jovian = 3;
  v.players.push({...v.players[1],color:'green',tags:{}});
  Object.assign(v.game,{generation:5,temperature:2,oxygenLevel:6,oceans:5});
  assert.equal(nextHard(v).response.card,'Vesta Shipyard');
  v.thisPlayer.megacredits = 33;
  assert.equal(nextHard(v).response.card,'Terraforming Ganymede');
  v.thisPlayer.megacredits = 65;
  cards[1].isDisabled = true;
  assert.equal(nextHard(v).response.card,'Terraforming Ganymede');
});

test('Hard prefers the 1 VP animal destination, with both single and multiple target prompts', () => {
  const v = position({type:'or',title:'Choose',options:[
    {type:'option',title:'Gain 5 plants'},
    {type:'card',title:'Select card to add 4 animals',cards:[card('Ecological Zone',12),card('Fish',9)],min:1,max:1},
  ]});
  v.thisPlayer.tableau = v.waitingFor.options[1].cards;
  assert.deepEqual(nextHard(v).response.cards,['Fish']);
  v.waitingFor.options[1] = {type:'option',title:{message:'Add ${0} animals to ${1}',data:[{value:4},{value:'Fish'}]}};
  assert.equal(nextHard(v).index,1);
  v.waitingFor.options[0].title = 'Gain 3 plants';
  v.waitingFor.options[1].title.data[0].value = 2;
  v.thisPlayer.plants = 5;
  v.game.oxygenLevel = 7;
  assert.equal(nextHard(v).index,0);
});
