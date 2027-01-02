import assert from 'node:assert/strict';
import {test} from 'node:test';
import type {Home, Table} from '../src/client.ts';
import type {PlayerView} from '../src/game.ts';
import {
  attemptedMove, canCloseGame, canOfferAlerts, friendFields, gameResult, gameStatus, hasPendingInvitation, invitation, lobbySections,
  moveUpdate, pendingPlayers, usernameState,
} from '../src/lobby.ts';
import {decisionKey, SessionDrafts} from '../src/turnDraft.ts';

const game: Table = {
  id: 'g', title: 'First landing', host: 'sol', joined: true, muted: false,
  names: [{name: 'sol', joined: 1}, {name: 'luna', joined: 0}],
  generation: 1, phase: 'research', turn: true,
};

test('group once by next action, separating offline and finished games', () => {
  const sections = lobbySections([
    {...game, phase: 'end'}, {...game, joined: false}, {...game, turn: false}, game,
    {...game, id: 'h'}, {...game, phase: 'end', offline: true},
  ]);
  assert.deepEqual(sections.map(({label, rows}) => [label, rows.length]), [
    ['Your move', 2], ['Invitations', 1], ['Waiting for players', 1], ['Unavailable', 1], ['Finished', 1],
  ]);
  assert.deepEqual(sections[0].rows.map(g => g.id), ['g', 'h']);
  assert.deepEqual(lobbySections([]), []);
});

test('closed games move to Finished, only host can close active games, and alerts/invites stop', () => {
  const closed = {...game, closed: true};
  const sections = lobbySections([closed, {...closed, id: 'inv', joined: false}, game]);
  assert.deepEqual(sections.map(({label, rows}) => [label, rows.map(g => g.id)]), [
    ['Your move', ['g']],
    ['Finished', ['g', 'inv']],
  ]);
  assert.equal(canCloseGame(game, 'sol'), true);
  assert.equal(canCloseGame(game, 'luna'), false);
  assert.equal(canCloseGame(closed, 'sol'), false);
  assert.equal(canCloseGame({...game, phase: 'end'}, 'sol'), false);
  assert.equal(canCloseGame({...game, offline: true}, 'sol'), false);
  assert.equal(hasPendingInvitation(closed), false);
  assert.deepEqual(pendingPlayers(closed, 'sol'), []);
  const home: Home = {
    name: 'sol', games: [closed], beta: true, pushAvailable: true, enabled: false,
    reminder: 12, sleep: true,
  };
  assert.equal(canOfferAlerts(home), false);
});

test('friend names accept one optional @, preserve the full input and flag both duplicate seats', () => {
  const long = 'a'.repeat(20);
  const parse = (...names: string[]) => friendFields(names, 'sol');
  assert.deepEqual(parse('  @LuNa  ', '@' + long), [{name:'luna', issue:''}, {name:long, issue:''}]);
  for (const value of ['@SoL', 'sol', 'l', long + 'e', '@@luna', '@ luna', '@', 'Kate', 'Éva', '']) {
    assert.ok(parse(value)[0].issue);
  }
  assert.ok(parse('@LuNa', 'LUNA').every(item => !!item.issue));
  assert.equal(parse('@cher', '@luna')[1].issue, '');
});

test('only host sees handoff until acceptance and copy contains game title and refresh instruction', () => {
  assert.deepEqual(pendingPlayers(game, 'sol'), ['@luna']);
  assert.deepEqual(pendingPlayers(game, 'luna'), []);
  assert.deepEqual(pendingPlayers({...game, offline: true}, 'sol'), []);
  assert.deepEqual(pendingPlayers({...game, names: game.names.map(n => ({...n, joined: 1}))}, 'sol'), []);
  assert.equal(invitation(game.title),
    'In Terraformars, open My games and accept “First landing”. Refresh if you don’t see it.');
});

test('signup keeps short legal input neutral until blur and rejects invalid characters immediately', () => {
  assert.deepEqual(usernameState('lu', false), {valid: false, error: false});
  assert.deepEqual(usernameState('lu', true), {valid: false, error: true});
  for (const invalid of ['lu*', 'lu *na', 'a'.repeat(21), '@luna', 'Kate']) {
    assert.deepEqual(usernameState(invalid, false), {valid: false, error: true});
  }
  assert.deepEqual(usernameState(' Lu_Na9 ', true), {valid: true, error: false});
});

test('a game in progress says whose move it is or who it waits for, and nothing it was not told', () => {
  const waiting = {...game, turn: false};
  const cases: Array<[Partial<Table>, string]> = [
    [{turn: true, waits: [{name: 'nova', label: 'nova'}]}, 'Your turn'],
    [{waits: [{name: 'nova', label: 'nova'}]}, 'Waiting for nova'],
    [{waits: [{name: 'nova', label: 'nova'}, {name: 'vega', label: 'vega'}]}, 'Waiting for nova and vega'],
    [{waits: [{name: 'nova', label: 'nova'}, {name: 'vega', label: 'vega'}, {name: 'atlas', label: 'atlas'}]}, 'Waiting for nova, vega and atlas'],
    [{waits: [], computerStatus: 'playing'}, 'Computers are playing…'],
    [{waits: [], computerStatus: 'paused'}, 'Computer turn paused'],
    [{waits: [{name: 'nova', label: 'nova'}], computerStatus: 'paused'}, 'Computer turn paused'],
    [{turn: true, waits: [], computerStatus: 'paused'}, 'Your turn'],
    [{waits: [{name: 'nova', label: 'nova'}], computerStatus: 'playing'}, 'Waiting for nova'],
    [{waits: []}, ''],
    [{turn: true}, ''],
    [{waits: [{name: 'nova', label: 'nova'}], offline: true}, ''],
    [{waits: [{name: 'nova', label: 'nova'}], joined: false}, ''],
  ];
  for (const [patch, expected] of cases) assert.equal(gameStatus({...waiting, ...patch}), expected, JSON.stringify(patch));
});

test('a finished game tells the place and points of the player and the winner, with shared places', () => {
  const result = (...rows: Array<[string, number, number]>) =>
    gameResult({...game, phase: 'end', result: rows.map(([name, rank, points]) => ({name, label: name, rank, points}))}, 'sol')?.text;
  assert.equal(result(['sol', 1, 84], ['nova', 2, 71]), 'Won · 84 VP');
  assert.equal(result(['nova', 1, 84], ['sol', 2, 71]), '2nd · 71 VP, nova won with 84');
  assert.equal(result(['nova', 1, 84], ['vega', 2, 80], ['sol', 3, 71]), '3rd · 71 VP, nova won with 84');
  assert.equal(result(['nova', 1, 84], ['sol', 4, 71], ['vega', 4, 71]), 'Tied 4th · 71 VP, nova won with 84');
  assert.equal(result(['nova', 1, 84], ['sol', 1, 84], ['vega', 3, 71]), 'Tied for first with nova · 84 VP');
  assert.equal(result(['nova', 1, 84], ['vega', 1, 84], ['sol', 3, 71]), '3rd · 71 VP, nova and vega tied for first with 84');
  assert.equal(result(['nova', 1, 84]), undefined);
  assert.equal(gameResult({...game, result: [{name: 'sol', label: 'sol', rank: 1, points: 84}]}, 'sol'), undefined);
  assert.equal(gameResult({...game, phase: 'end'}, 'sol'), undefined);
});

test('offer alerts for a joined active beta game, never for an invitation, finished or offline game', () => {
  const home: Home = {
    name: 'sol', games: [game], beta: true, pushAvailable: true, enabled: false,
    reminder: 12, sleep: true,
  };
  assert.equal(canOfferAlerts(home), true);
  const solo = {...game, solo: true};
  assert.equal(canOfferAlerts({...home, games: [solo]}), false);
  assert.equal(canOfferAlerts({...home, games: [solo, game]}), true);
  for (const patch of [
    {games: []}, {games:[{...game, joined:false}]}, {games:[{...game, offline:true}]},
    {games:[{...game, phase:'end'}]}, {enabled:true}, {pushAvailable:false}, {beta:false},
  ]) assert.equal(canOfferAlerts({...home, ...patch}), false);
});

test('compare a lost payment only against the same seat and legal options, without assuming acceptance', () => {
  const view = {
    thisPlayer: {name: 'sol', color: 'red'}, players: [{name: 'sol', color: 'red'}], color: 'red', requestId: 'same',
    waitingFor: {type: 'projectCard', cards: [{name: 'Comet', calculatedCost: 20}]},
  } as unknown as PlayerView;
  const prior = attemptedMove(view, 'Play Comet');
  assert.equal(moveUpdate(prior, structuredClone(view)), '“Play Comet” is still pending. Review before retrying.');
  assert.equal(moveUpdate(prior, {...view, color:'green'}), '');
  assert.equal(moveUpdate(prior, {...view, thisPlayer:{...view.thisPlayer, name:'luna'}}), '');
  const drafts = new SessionDrafts();
  const payment = {step:0, draft:{cards:['Comet']}};
  for (const updated of [
    {...view, requestId:'changed'}, {...view, waitingFor:undefined},
    {...view, waitingFor:{...view.waitingFor!, cards:[]}},
    {...view, waitingFor:{...view.waitingFor!, cards:[{name:'Comet', calculatedCost:21}]}},
  ]) {
    drafts.save('g', view, payment);
    assert.notEqual(decisionKey(view), decisionKey(updated));
    assert.equal(moveUpdate(prior, updated), '“Play Comet” · The decision changed. Check Activity.');
    assert.equal(drafts.restore('g', updated), undefined);
  }
});
