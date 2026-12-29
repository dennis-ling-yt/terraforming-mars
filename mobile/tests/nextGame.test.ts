import assert from 'node:assert/strict';
import {test} from 'node:test';
import {needsAction} from '../server/turns.mjs';
import type {Home, Table} from '../src/client.ts';
import type {PlayerView, Prompt, PublicPlayer} from '../src/game.ts';
import {lobbySections} from '../src/lobby.ts';
import {confirmedWait, nextGames, readyDestination, sourceUpdate, stillWaiting} from '../src/nextGame.ts';

const account = 'sol';
const action = {type: 'option', title: 'Pass', buttonLabel: 'Confirm'};
const research = {type: 'card', title: 'Buy cards', buttonLabel: 'Buy', min: 0, max: 1, cards: [{name: 'Mine'}]};
const sol = {name: account, color: 'red', isActive: true, tableau: []};
const luna = {name: 'luna', color: 'green', isActive: false, tableau: []};
const cpu = {name: 'Atlas · Easy CPU', color: 'red', isActive: true, tableau: [], computer: 'easy' as const};
const visitor = {...sol, color: 'green', isActive: false, needsToResearch: true};

type Player = Pick<PublicPlayer, 'name' | 'color' | 'isActive' | 'needsToResearch' | 'needsToDraft'>;
function view(players: Player[], phase: string, waitingFor?: Prompt): PlayerView {
  const self = players.find(p => p.name === account)!;
  return {
    color: self.color, players, thisPlayer: {...self}, game: {phase, generation: 2, spaces: [], passedPlayers: [], gameOptions: {}},
    cardsInHand: [], preludeCardsInHand: [], dealtProjectCards: [], dealtCorporationCards: [], dealtPreludeCards: [],
    draftedCards: [], pickedCorporationCard: [], waitingFor, requestId: waitingFor && phase + '-choice',
  } as unknown as PlayerView;
}

const before = view([sol, luna], 'action', action);
const waiting = view([{...luna, isActive: true}, {...sol, isActive: false}], 'action');
const other = view([cpu, visitor], 'research', research);
const current: Table = {
  id: 'here', title: 'First', host: account, names: [{name: account, joined: 1}, {name: luna.name, joined: 1}],
  joined: true, muted: false, phase: 'action', generation: 2, turn: needsAction(waiting),
};
const solo: Table = {
  ...current, id: 'solo', title: 'Second', muted: true, solo: true, phase: 'research', turn: needsAction(other),
  names: [{name: account, joined: 1}, {name: cpu.name, joined: 1, computer: cpu.computer}],
};

function home(...games: Table[]): Home {
  return {name: account, games, beta: false, enabled: false, pushAvailable: false, reminder: 0, sleep: false,
    pending: [{id: 'pending', createdAt: 1, host: true, frozen: false, open: 1, count: 2}]};
}

function queue(data: Home) {
  return nextGames(data, account, current.id, waiting);
}

test('only an owed choice followed by a wait on the same seat qualifies', () => {
  assert.ok(confirmedWait(before, waiting, account, before.requestId));
  assert.ok(stillWaiting(waiting, {...waiting, players: waiting.players.toReversed()}, account));
  assert.equal(confirmedWait(waiting, waiting, account, undefined), false);
  assert.equal(confirmedWait(before, waiting, account, 'old'), false);
  assert.equal(confirmedWait(before, waiting, 'luna', before.requestId), false);
  assert.equal(confirmedWait(before, waiting, '', before.requestId), false);
  assert.equal(confirmedWait(before, other, account, before.requestId), false);
});

test('the active player can finish simultaneous research while others choose', () => {
  const choosing = {...sol, needsToResearch: true};
  const start = view([choosing, luna], 'research', research);
  const ready = view([{...choosing, needsToResearch: false}, luna], 'research');
  assert.ok(confirmedWait(start, ready, account, start.requestId));
  assert.equal(confirmedWait(start, view([choosing, luna], 'research'), account, start.requestId), false);
  for (const phase of ['action', 'preludes']) {
    assert.equal(confirmedWait(before, view([sol, luna], phase), account, before.requestId), false);
    assert.ok(confirmedWait(before, {...waiting, game: {...waiting.game, phase}}, account, before.requestId));
  }
});

test('an opening pick is recorded before the other corporations are played', () => {
  const opening = {type: 'initialCards', title: ' ', buttonLabel: 'Start', options: [research]};
  const start = view([{...sol, needsToResearch: true}, luna], 'research', opening);
  start.game.generation = 1;
  const done = {...start, waitingFor: undefined, requestId: undefined, pickedCorporationCard: [{name: 'Ecoline'}]};
  const row = {...current, turn: needsAction(start), generation: 1, phase: 'research'};
  assert.ok(readyDestination(row, start, account));
  assert.ok(confirmedWait(start, done, account, start.requestId));
  assert.equal(confirmedWait(start, {...done, pickedCorporationCard: []}, account, start.requestId), false);
});

test('a follow-up, repick, fresh pack or unresolved request always keeps the current game first', () => {
  for (const prompt of [
    action, {...action, type: 'payment', amount: 8}, {...action, type: 'space', spaces: ['01']},
    {...research, optional: true}, research,
  ]) {
    const phase = prompt.type === 'card' ? 'drafting' : 'action';
    const next = view(waiting.players, phase, prompt);
    assert.equal(confirmedWait(before, next, account, before.requestId), false);
    assert.equal(stillWaiting(waiting, next, account), false);
  }
  for (const patch of [{requestId: 'leftover'}, {waitingFor: action}, {waitingFor: null}, {requestId: null}]) {
    assert.equal(confirmedWait(before, {...waiting, ...patch} as PlayerView, account, before.requestId), false);
  }
});

test('a required human choice remains playable alongside computers only at the destination', () => {
  assert.ok(readyDestination(solo, other, account));
  for (const computerStatus of ['playing', 'paused'] as const) {
    const next = {...other, computerStatus};
    assert.ok(readyDestination(solo, next, account));
    const done = view([cpu, {...visitor, needsToResearch: false}], 'research');
    assert.equal(confirmedWait(other, {...done, computerStatus}, account, other.requestId), false);
    assert.equal(confirmedWait(next, done, account, next.requestId), false);
  }
});

test('malformed, optional and terminal decisions cannot establish or receive a shortcut', () => {
  for (const patch of [
    {requestId: undefined}, {requestId: ' '}, {requestId: 1}, {waitingFor: undefined}, {waitingFor: null},
    {waitingFor: {}}, {waitingFor: {...research, type: 'unknown'}}, {waitingFor: {...research, optional: true}},
    {waitingFor: {...research, optional: 0}}, {waitingFor: {...research, cards: undefined}},
    {waitingFor: {...action, type: 'or', options: []}}, {computerStatus: 'unknown'},
    {waitingFor: {...action, type: 'payment'}}, {waitingFor: {...action, type: 'space', spaces: [null, '01']}},
    {waitingFor: {...action, type: 'or', options: [null]}}, {cardsInHand: null}, {dealtProjectCards: null},
  ]) {
    const invalid = {...before, ...patch} as PlayerView;
    assert.equal(confirmedWait(invalid, waiting, account, invalid.requestId), false);
    assert.equal(readyDestination(solo, {...other, ...patch} as PlayerView, account), false);
  }
  for (const phase of ['end', '', 'unknown']) {
    assert.equal(readyDestination({...solo, phase}, {...other, game: {...other.game, phase}}, account), false);
    assert.equal(confirmedWait(before, {...waiting, game: {...waiting.game, phase}}, account, before.requestId), false);
    assert.equal(confirmedWait({...before, game: {...before.game, phase}}, waiting, account, before.requestId), false);
  }
});

test('a mandatory choice must have enough legal cards or a valid amount range', () => {
  assert.ok(readyDestination(solo, {...other, waitingFor: {...research, cards: []}}, account));
  for (const waitingFor of [
    {...research, cards: [], min: 1}, {...research, min: 1, cards: [{name: 'Mine', isDisabled: true}]},
    {...research, min: -1}, {...research, min: 1, max: 0}, {...research, type: 'amount', min: 5, max: 2},
  ]) assert.equal(readyDestination(solo, {...other, waitingFor}, account), false);
});

test('a disabled Standard projects branch still allows Pass', () => {
  const disabled = {...research, type: 'projectCard', min: 1, cards: [{name: 'City', isDisabled: true}]};
  const waitingFor = {...action, type: 'or', options: [disabled, action]};
  const row = {...current, turn: true};
  assert.ok(confirmedWait({...before, waitingFor}, waiting, account, before.requestId));
  assert.ok(readyDestination(row, {...before, waitingFor}, account));
  assert.equal(readyDestination(row, {...before, waitingFor: {...waitingFor, options: [disabled]}}, account), false);
  assert.equal(readyDestination(row, {...before, waitingFor: {...waitingFor, type: 'and'}}, account), false);
});

test('the source lobby names the active player only after everyone has joined', () => {
  const names = [...current.names, {name: 'mars', joined: 1}];
  const source = {...waiting, players: [...waiting.players, {...waiting.players[0], isActive: false, name: 'mars', color: 'blue'}]};
  const row = {...current, names, waiting: 'luna'};
  assert.ok(nextGames(home(row, solo), account, current.id, source));
  assert.equal(nextGames(home({...row, waiting: 'mars'}, solo), account, current.id, source), undefined);
  assert.equal(nextGames(home({...row, names: [...current.names, {name: 'mars', joined: 0}]}, solo), account, current.id, source), undefined);
});

test('the seat, its public copy and the other players must agree across the move', () => {
  const [opponent, self] = waiting.players;
  for (const patch of [
    {color: 'green'}, {thisPlayer: undefined}, {thisPlayer: {...self, name: 'luna'}},
    {thisPlayer: {...self, isActive: true}}, {thisPlayer: {...self, computer: 'easy'}},
    {players: [opponent, {...self, computer: 'easy'}]}, {players: [opponent, self, {...self, color: 'blue'}]},
    {players: [opponent, self, {...self, color: 'yellow', name: 'SOL'}]},
    {players: [opponent, {...self, color: opponent.color}]}, {players: [null, self]}, {players: []},
    {players: [{...opponent, name: 'mars'}, self]}, {players: [{...opponent, color: 'blue'}, self]},
    {players: [{...opponent, isActive: false}, self]}, {players: [{...opponent, computer: 'easy'}, self]},
    {players: [{...opponent, isActive: undefined}, self]}, {game: undefined}, {game: {...waiting.game, generation: 0}},
  ]) assert.equal(confirmedWait(before, {...waiting, ...patch} as PlayerView, account, before.requestId), false);
  const swapped = view([{...sol, color: 'green', isActive: false}, {...luna, color: 'red', isActive: true}], 'action');
  assert.equal(confirmedWait(before, swapped, account, before.requestId), false);
  const invalid = view([{...sol, color: 'orange', isActive: false}, {...luna, isActive: true}], 'action', action);
  assert.equal(confirmedWait(invalid, {...invalid, requestId: undefined, waitingFor: undefined}, account, invalid.requestId), false);
});

test('count and first follow Your move in response order, including solo and muted games', () => {
  const muted = {...current, id: 'muted', muted: true, turn: needsAction(before)};
  const invited = {...current, id: 'invite', joined: false, turn: undefined, phase: undefined, generation: undefined,
    host: 'luna', names: [{name: 'luna', joined: 1}, {name: account, joined: 0}]};
  const offline = {...current, id: 'offline', offline: true, names: [], phase: undefined, turn: undefined};
  const finished = {...current, id: 'finished', phase: 'end', turn: needsAction({...before, game: {phase: 'end'}})};
  const optional = {...current, id: 'optional', phase: 'drafting', turn: needsAction({game: {phase: 'drafting'},
    waitingFor: {...research, optional: true}})};
  const opening = {...current, id: 'opening', phase: 'research', turn: true,
    names: [current.names[0], {name: 'luna', joined: 0}]};
  for (const rows of [[], [solo], [muted, solo, opening], [opening, solo], [solo, muted]]) {
    const data = home(offline, invited, ...rows, current, optional, finished);
    const expected = lobbySections(data.games).find(section => section.label === 'Your move')?.rows ?? [];
    assert.deepEqual(expected, rows);
    assert.deepEqual(queue(data), {count: expected.length, first: expected[0]?.id});
  }
});

test('an untrusted lobby or contradictory source hides the entire queue', () => {
  for (const data of [
    {...home(current, solo), name: 'luna'}, home(solo), home(current, solo, solo), home(current, current, solo),
    home(current, {...solo, id: ' '}), {...home(current), games: null}, home(current, solo, {...current, id: 'solo'}),
  ]) assert.equal(queue(data as Home), undefined);
  for (const patch of [
    {turn: true}, {turn: undefined}, {turn: 0}, {joined: false}, {offline: true}, {phase: 'end'},
    {generation: 3}, {phase: 'research'}, {names: [current.names[0], {name: 'mars', joined: 1}]},
    {waiting: account},
  ]) assert.equal(queue(home({...current, ...patch} as Table, solo)), undefined);
});

test('a broken first row cannot fall through to a second choice', () => {
  const [self, bot] = solo.names;
  for (const patch of [
    {names: []}, {names: [self, self]}, {names: [null, bot]}, {names: [{...self, joined: 0}, bot]},
    {names: [{...self, computer: 'easy'}, bot]}, {names: [bot]}, {names: [self, bot, {...bot, name: 'SOL'}]},
    {names: [self, {...bot, joined: 0}]}, {names: [self, {...bot, computer: undefined}]},
    {turn: 'false'}, {joined: 1}, {offline: 'false'}, {phase: undefined}, {generation: -1},
  ]) {
    const broken = {...solo, ...patch} as Table;
    assert.equal(queue(home(current, broken, {...solo, id: 'later'})), undefined);
    assert.equal(readyDestination(broken, other, account), false);
  }
});

test('the destination must match its own lobby seat and roster in any order', () => {
  assert.ok(readyDestination({...solo, names: solo.names.toReversed()}, other, account));
  assert.equal(readyDestination(solo, other, 'luna'), false);
  for (const patch of [
    {players: [visitor, {...cpu, name: 'Vega'}]}, {players: [visitor, {...cpu, computer: undefined}]},
    {players: [visitor, {...cpu, color: visitor.color}]}, {players: [visitor, visitor]},
    {thisPlayer: {...visitor, computer: 'normal'}}, {color: cpu.color}, {players: null},
    {invitedNames: [account]}, {invitedNames: ['mars']}, {invitedNames: [cpu.name]},
    {game: {...other.game, generation: 3}}, {game: {...other.game, phase: 'action'}},
  ]) assert.equal(readyDestination(solo, {...other, ...patch} as PlayerView, account), false);
  for (const patch of [{joined: false}, {offline: true}, {turn: false}, {phase: 'end'}]) {
    assert.equal(readyDestination({...solo, ...patch}, other, account), false);
  }
});

test('a ranked pack is an owed choice until every pack is locked', () => {
  const pack = {type: 'rankPack', title: 'Rank your top pick first', buttonLabel: 'Lock pack',
    index: 0, total: 1, generation: 2, cards: [{name: 'Mine'}, {name: 'Fish'}]};
  const ranking = view([cpu, {...visitor, needsToDraft: true}], 'drafting', pack);
  const locked = view([cpu, {...visitor, needsToDraft: false}], 'drafting');
  const row = {...solo, phase: 'drafting'};
  assert.ok(readyDestination(row, ranking, account));
  const mismatched = {...ranking, waitingFor: {...pack, generation: 3}};
  assert.equal(readyDestination(row, mismatched, account), false);
  assert.equal(sourceUpdate(locked, mismatched, account), false);
  assert.ok(sourceUpdate(locked, ranking, account));
  assert.ok(confirmedWait(ranking, locked, account, ranking.requestId));
  assert.equal(confirmedWait(ranking, view([cpu, {...visitor, needsToDraft: true}], 'drafting'), account, ranking.requestId), false);
  for (const patch of [
    {cards: []}, {cards: undefined}, {cards: [{name: 'Mine'}, {name: 'Mine'}]}, {index: 1}, {total: undefined}, {generation: undefined},
  ]) assert.equal(readyDestination(row, {...ranking, waitingFor: {...pack, ...patch}}, account), false);
});
