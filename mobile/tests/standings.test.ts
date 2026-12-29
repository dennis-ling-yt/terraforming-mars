import {strict as assert} from 'node:assert';
import {test} from 'node:test';
import {MAX_AWARDS, MAX_MILESTONES} from '../../src/common/constants.ts';
import {registerHooks} from 'node:module';
import type {PlayerView, Prompt, PublicPlayer} from '../src/game.ts';
import {awardStanding, goalChoice, goalDescription, isProjected, milestoneTarget, remaining, slots} from '../src/goalRules.ts';
import {finalRanking, playerState, sources, tiebreaks, visiblePoints, waitingTitle} from '../src/standings.ts';

// Metro imports JSON directly. Give Node the type it needs for the same file.
const hooks = registerHooks({
  resolve(specifier, context, next) {
    const result = next(specifier, context);
    if (specifier === './card-data.json') return {...result, importAttributes: {type: 'json'}};
    return result;
  },
});
const {decide} = await import('../src/decisions.ts');
const {buttonTitle} = await import('../src/buttonTitle.ts');
hooks.deregister();

function player(name: string, color: string, total: number, megacredits: number) {
  return {name, color, megacredits, victoryPointsBreakdown: {total}} as PublicPlayer;
}
function fixture() {
  const players = [player('Alex', 'red', 30, 47), player('Ben', 'green', 38, 30),
    player('Cora', 'black', 29, 42), player('Dee', 'blue', 30, 45), player('Eli', 'yellow', 31, 43)];
  return {
    players, thisPlayer: players[0], color: 'red', requestId: 'current',
    game: {
      phase: 'action', gameOptions: {showVP: 'yours', expansions: {turmoil: false}}, passedPlayers: [],
      milestones: [{name: 'Gardener', scores: [{color: 'red', score: 3, claimable: true}]}],
      awards: [{name: 'Banker', scores: players.map((p, i) => ({color: p.color, score: i % 4 === 0 ? 1 : -1}))}],
    },
  } as unknown as PlayerView;
}

function option(title: string, goal?: Prompt['goal']): Prompt {
  return {title, type: 'option', buttonLabel: '', goal};
}

test('matching goal shortcuts preserve server indexes and live prices and require a current menu', () => {
  const view = fixture();
  const goal = view.game.milestones[0];
  const claim = {action: 'Claim', cost: 8, description: 'Own 3 greenery tiles'} as const;
  const fund = {action: 'Fund', cost: 20, description: 'Highest M€ production'} as const;
  view.waitingFor = {
    title: 'Take your next action', type: 'or', buttonLabel: '', options: [
      option('Pass for this generation'),
      {type: 'or', title: 'Fund an award', buttonLabel: '', options: [option('Banker', fund)]},
      {type: 'or', title: 'Claim a milestone', buttonLabel: '', options: [option('Mayor', claim), option('Gardener', claim)]},
    ],
  };
  const choice = goalChoice(view, 'Claim', goal);
  assert.ok(choice);
  assert.equal(choice.cost, 8);
  assert.equal(buttonTitle(view.waitingFor, choice.draft, view), 'Claim Gardener · 8 M€');
  assert.deepEqual(decide(view, view.waitingFor, choice.draft).response,
    {type: 'or', index: 2, response: {type: 'or', index: 1, response: {type: 'option'}}});
  const award = view.game.awards[0];
  assert.equal(goalChoice(view, 'Fund', award)?.cost, 20);
  assert.equal(goalChoice(view, 'Fund', {...award, playerName: 'Dee'}), undefined);
  assert.equal(goalChoice(view, 'Claim', award), undefined);
  assert.equal(goalChoice({...view, requestId: undefined}, 'Claim', goal), undefined);
  view.waitingFor.title = 'Choose a reward';
  assert.equal(goalChoice(view, 'Claim', goal), undefined);
  view.waitingFor.title = 'Take your first action';
  view.waitingFor.options!.pop();
  // Qualification alone does not imply that a player can pay.
  assert.equal(goalChoice(view, 'Claim', goal), undefined);
  view.game.awards.push(...['Landlord', 'Scientist', 'Miner'].map(name => ({name, playerName: 'Alex', scores: []})));
  assert.equal(remaining(view.game, 'Fund'), 0);
  assert.equal(goalChoice(view, 'Fund', award), undefined);
});

test('a missing goal option does not hide later offers or change their confirmation', () => {
  const view = fixture();
  for (const [action, goal, cost] of [['Claim', view.game.milestones[0], 8], ['Fund', view.game.awards[0], 20]] as const) {
    const offer = {action, cost, description: 'Goal'};
    view.waitingFor = {
      type: 'or', title: 'Take your next action', buttonLabel: '', options: [
        option('Pass for this generation'),
        {type: 'or', title: action, buttonLabel: '', options: [option('Other', offer), null!, option(goal.name, offer)]},
      ],
    };
    assert.equal(goalChoice(view, action, {...goal, name: 'Missing'}), undefined);
    const choice = goalChoice(view, action, goal);
    assert.ok(choice);
    assert.equal(choice.cost, cost);
    assert.equal(buttonTitle(view.waitingFor, choice.draft, view), `${action} ${goal.name} · ${cost} M€`);
    assert.deepEqual(decide(view, view.waitingFor, choice.draft).response,
      {type: 'or', index: 1, response: {type: 'or', index: 2, response: {type: 'option'}}});
  }
});

test('milestone targets and rules match this game', () => {
  const view = fixture();
  assert.deepEqual(slots, {Claim: MAX_MILESTONES, Fund: MAX_AWARDS});
  const terraform = option('Terraformer', {action: 'Claim', cost: 8, description: '35 or 26 with Turmoil'});
  assert.equal(goalDescription(terraform, view), 'Reach 35 TR.');
  view.game.gameOptions.expansions.turmoil = true;
  assert.equal(goalDescription(terraform, view), 'Reach 26 TR.');
  assert.equal(milestoneTarget(view.game, 'Gardener'), '3 greeneries');
  assert.equal(goalDescription(option('Pass'), view), undefined);
});

test('award copy uses local rules while preserving server metadata and unknown descriptions', () => {
  const view = fixture();
  const fund = {action: 'Fund', cost: 14, description: 'Own the most tiles'} as const;
  assert.equal(goalDescription(option('Landlord', fund), view), 'Most tiles owned, excluding oceans.');
  assert.equal(goalDescription(option('Miner', fund), view), 'Most steel and titanium combined.');
  assert.equal(goalDescription(option('Unknown', fund), view), 'Own the most tiles');
  assert.equal(fund.description, 'Own the most tiles');
});

test('award rows show true leaders, ties and projections without filling missing scores', () => {
  const view = fixture();
  const goal = view.game.awards[0];
  goal.playerName = 'Ben';
  assert.equal(awardStanding(view, goal), '1  /  2 tied · 1');
  goal.scores.forEach(entry => {entry.score = 0;});
  assert.equal(awardStanding(view, goal), '0  /  5 tied · 0');
  goal.scores[3].score = 4;
  assert.equal(awardStanding(view, goal), '0  /  Dee · 4');
  assert.equal(awardStanding(view, {...goal, scores: []}), undefined);
  assert.equal(isProjected(view.game, 'Miner'), true);
  assert.equal(isProjected(view.game, 'Thermalist'), true);
  assert.equal(isProjected(view.game, 'Scientist'), false);
  Object.assign(view.game, {temperature: 8, oxygenLevel: 14, oceans: 9, phase: 'production'});
  assert.equal(isProjected(view.game, 'Miner'), false);
  view.game.phase = 'end';
  assert.equal(isProjected(view.game, 'Thermalist'), false);
});

test('live scores stay private and final ranks use VP, then cash, then shared places', () => {
  const view = fixture();
  assert.deepEqual(finalRanking(view), []);
  assert.equal(visiblePoints(view, view.players[1]), undefined);
  assert.equal(visiblePoints(view, view.thisPlayer)?.total, 30);
  view.game.gameOptions.showVP = 'all';
  view.thisPlayer = {...view.thisPlayer, victoryPointsBreakdown: {...view.thisPlayer.victoryPointsBreakdown, total: 42}};
  assert.equal(visiblePoints(view, view.players[0])?.total, 42);
  assert.equal(visiblePoints(view, view.players[1])?.total, 38);
  view.game.gameOptions.showVP = 'none';
  assert.equal(visiblePoints(view, view.thisPlayer), undefined);
  view.game.phase = 'end';
  assert.equal(visiblePoints(view, view.players[1])?.total, 38);
  const ranked = finalRanking(view);
  assert.deepEqual(ranked.map(r => r.player.name), ['Ben', 'Eli', 'Alex', 'Dee', 'Cora']);
  assert.equal(tiebreaks(ranked)[0], '30 VP tie · Alex ranks ahead of Dee, 47 M€ to 45 M€.');
  assert.equal(view.players[0].name, 'Alex');
  view.players[4].victoryPointsBreakdown.total = 38;
  view.players[4].megacredits = 30;
  const shared = finalRanking(view);
  assert.deepEqual(shared.map(r => r.rank), [1, 1, 3, 4, 5]);
  assert.deepEqual(shared.map(r => r.shared), [true, true, false, false, false]);
  assert.match(tiebreaks(shared)[0], /Equal M€/);
  view.players[2].victoryPointsBreakdown.total = 38;
  const many = tiebreaks(finalRanking(view));
  assert.equal(many[0], '38 VP · Cora 42 M€, Ben 30 M€, Eli 30 M€. More M€ breaks the tie. Equal M€ shares the rank.');
  assert.equal(many[1], '30 VP tie · Alex ranks ahead of Dee, 47 M€ to 45 M€.');
});

test('score sources use recorded totals, include penalties and handle absent or partial detail', () => {
  const points = fixture().thisPlayer.victoryPointsBreakdown;
  points.victoryPoints = 2;
  assert.deepEqual(sources(points, 'victoryPoints'), []);
  points.detailsCards = [{cardName: 'Birds', victoryPoint: 3}];
  assert.deepEqual(sources(points, 'victoryPoints'), []);
  points.detailsCards.push({cardName: 'Energy Tapping', victoryPoint: -1});
  assert.deepEqual(sources(points, 'victoryPoints'), [{label: 'Birds', vp: 3}, {label: 'Energy Tapping', vp: -1}]);
  points.awards = 5;
  points.detailsAwards = [{
    message: '${0} place for ${1} award (funded by ${2})', messageArgs: ['1st', 'Banker', 'Ben'], victoryPoint: 5,
  }];
  assert.deepEqual(sources(points, 'awards'), [{label: '1st place for Banker award (funded by Ben)', vp: 5}]);
  points.milestones = 5;
  points.detailsMilestones = [{message: 'Claimed ${0} milestone', messageArgs: ['Mayor'], victoryPoint: 5}];
  assert.deepEqual(sources(points, 'milestones'), [{label: 'Claimed Mayor milestone', vp: 5}]);
});

test('waiting distinguishes invitations, simultaneous work, passed players and unnamed responses', () => {
  const view = fixture();
  const [, ben, cora] = view.players;
  view.invitedNames = ['Ben'];
  view.game.phase = 'research';
  ben.needsToResearch = true;
  cora.needsToResearch = true;
  assert.equal(playerState(view, ben), 'Invited');
  assert.equal(waitingTitle(view), 'Waiting for Ben to join');
  view.invitedNames = ['Ben', 'Cora'];
  assert.equal(waitingTitle(view), 'Waiting for Ben and Cora to join');
  view.invitedNames.push('Dee');
  assert.equal(waitingTitle(view), 'Waiting for Ben, Cora, and Dee to join');
  view.invitedNames = [];
  assert.equal(waitingTitle(view), 'Choosing cards · Ben, Cora');
  view.game.phase = 'drafting';
  ben.needsToDraft = true;
  assert.equal(waitingTitle(view), 'Drafting · Ben');
  view.game.phase = 'action';
  ben.isActive = true;
  assert.equal(waitingTitle(view), 'Ben’s turn');
  view.game.passedPlayers = [ben.color];
  assert.equal(playerState(view, ben), 'Passed');
  assert.equal(waitingTitle(view), 'Waiting for other players');
  view.thisPlayer.isActive = true;
  assert.equal(waitingTitle(view), 'Waiting for other players');
});

test('an ambiguous or empty nested offer has no goal shortcut', () => {
  const view = fixture();
  const target = view.game.milestones[0];
  const claim = option(target.name, {action: 'Claim', cost: 8, description: 'Gardener'});
  const fund = option('Banker', {action: 'Fund', cost: 14, description: 'Banker'});
  const fractional = option(target.name, {...claim.goal!, cost: 1.5});
  for (const options of [[], [null!], [null!, fractional], [null!, claim, claim], [null!, claim, fund], [option('Unrelated'), claim]]) {
    view.waitingFor = {title: 'Take your first action', type: 'or', buttonLabel: '', options: [
      {type: 'or', title: 'Goals', buttonLabel: '', options},
    ]};
    assert.equal(goalChoice(view, 'Claim', target), undefined);
    assert.equal(goalChoice(view, 'Fund', view.game.awards[0]), undefined);
  }
  view.waitingFor!.options = [[null!, claim], [claim]].map(options => ({type: 'or', title: 'Claim', buttonLabel: '', options}));
  assert.equal(goalChoice(view, 'Claim', target), undefined);
});

for (const [phase, title, fallback] of [
  ['drafting', 'Drafting · Ben', 'Draft in progress'],
  ['research', 'Choosing cards · Ben', 'Research in progress'],
  ['action', 'Ben’s turn', 'Waiting for other players'],
  ['preludes', 'Ben’s turn', 'Waiting for other players'],
] as const) {
  test('waiting identifies a unique rival even with a shared color during ' + phase, () => {
    const view = fixture();
    view.game.phase = phase;
    const [alex, ben] = view.players;
    Object.assign(ben, {needsToDraft: true, needsToResearch: true, isActive: true});
    assert.equal(waitingTitle(view), title);
    ben.color = alex.color;
    for (const players of [[ben, alex], [alex, ben]]) {
      view.players = players;
      assert.equal(waitingTitle(view), title);
      view.players = [...players, {...ben}];
      assert.equal(waitingTitle(view), fallback);
      view.players = [alex, {...ben, name: ' '}];
      assert.equal(waitingTitle(view), fallback);
      view.players = players;
      assert.equal(waitingTitle(view), title);
    }
  });
}

test('a shared pass color does not override an active rival or attribute a pass to the viewer', () => {
  const view = fixture();
  const [alex, ben] = view.players;
  ben.isActive = true;
  ben.color = alex.color;
  view.game.passedPlayers = [alex.color];
  for (const players of [[alex, ben], [ben, alex]]) {
    view.players = players;
    assert.equal(playerState(view, alex), '');
    assert.equal(playerState(view, ben), 'Active');
    assert.equal(waitingTitle(view), 'Ben’s turn');
  }
  ben.color = 'green';
  assert.equal(playerState(view, alex), 'Passed');
  assert.equal(waitingTitle(view), 'Ben’s turn');
  ben.color = alex.color;
  Reflect.deleteProperty(ben, 'name');
  assert.equal(playerState(view, ben), 'Active');
  assert.equal(waitingTitle(view), 'Waiting for other players');
});

for (const phase of ['action', 'preludes']) {
  test('only one active seat can name the turn during ' + phase, () => {
    const view = fixture();
    view.game.phase = phase;
    const [alex, ben] = view.players;
    ben.color = alex.color;
    ben.isActive = true;
    view.game.passedPlayers = [alex.color];
    for (const players of [[ben, alex], [alex, ben]]) {
      view.players = players;
      alex.isActive = true;
      assert.equal(waitingTitle(view), 'Waiting for other players');
      assert.deepEqual(players.map(player => playerState(view, player)), ['Active', 'Active']);
      alex.isActive = false;
      assert.equal(waitingTitle(view), 'Ben’s turn');
    }
  });
}

for (const name of [' ', undefined]) {
  test('a unique passed color keeps public status for a ' + (name ? 'blank' : 'missing') + ' name', () => {
    const view = fixture();
    const [alex, ben] = view.players;
    if (name) ben.name = name;
    else Reflect.deleteProperty(ben, 'name');
    ben.isActive = true;
    view.game.passedPlayers = [ben.color];
    assert.equal(playerState(view, ben), 'Passed');
    assert.equal(waitingTitle(view), 'Waiting for other players');
    const stale = {...alex, color: ben.color};
    assert.equal(playerState(view, stale), '');
    view.players.push(stale);
    assert.equal(playerState(view, ben), 'Active');
    assert.equal(playerState(view, stale), '');
    assert.equal(waitingTitle(view), 'Waiting for other players');
  });
}
