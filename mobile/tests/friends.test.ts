import {test} from 'node:test';
import assert from 'node:assert/strict';
import {localDate} from '../src/localDate.ts';
import type {Home, Table} from '../src/client.ts';
import {savedFriends, frequentFriends, gameLabel, rematch, readLink, canRetryCreation, muteRows} from '../src/friends.ts';

const game: Table = {
  id: 'one',
  title: 'Mars Test',
  host: 'lea',
  joined: true,
  muted: false,
  phase: 'end',
  names: [
    {name: 'lea', joined: 1},
    {name: 'sol', joined: 1},
    {name: 'kai', joined: 1},
    {name: 'Atlas', joined: 1, computer: 'easy'},
  ],
};

test('only joined human opponents in distinct available games affect suggestions and rematches', () => {
  const games = [
    game,
    game,
    {...game, id: 'two', names: game.names.slice(1)},
    {...game, id: 'three', offline: true},
    {...game, joined: false, id: 'four'},
  ];
  assert.deepEqual(frequentFriends(games, 'sol', ['ivy', 'lea', 'kai']), ['kai', 'lea', 'ivy']);
  assert.deepEqual(frequentFriends(games, 'sol'), ['kai', 'lea']);
  assert.deepEqual(rematch(game, 'sol'), {friends: ['lea', 'kai'], computers: ['easy']});
  assert.equal(rematch({...game, offline: true}, 'sol'), undefined);
  assert.equal(rematch({...game, phase: 'action'}, 'sol'), undefined);
  assert.deepEqual(savedFriends('["lea"]', 'sol'), ['lea']);
  for (const invalid of ['{}', '["sol"]', '["lea","lea"]', '[""]', '["Kai"]', '["123456789012345678901"]']) {
    assert.throws(() => savedFriends(invalid, 'sol'));
  }
});

test('generated names use only visible opponents and valid dates, legacy titles are never inferred', () => {
  const auto = {...game, automatic: true, createdAt: 1234567890000};
  assert.equal(gameLabel(auto, 'sol'), 'lea, kai, Atlas');
  for (const original of [game, {...auto, offline: true}, {...auto, createdAt: NaN}, {...auto, names: []}]) {
    assert.equal(gameLabel(original, 'sol'), 'Mars Test');
  }
});

test('mute rows show the time only for the same players on the same day', () => {
  const at = (day: number, hour: number) => new Date(2026, 11, day, hour, 5).getTime();
  const table = (id: string, players: string[], createdAt: number, other: Partial<Table> = {}): Table => ({
    ...game, id, title: 'Mars ' + id, automatic: true, createdAt, phase: 'action',
    names: ['sol', ...players].map(name => ({name, joined: 1})), ...other,
  });
  const rows = muteRows({name: 'sol', automaticTitles: true, games: [
    table('a', ['lea', 'kai'], at(29, 9)),
    table('b', ['kai', 'lea'], at(29, 21)),
    table('c', ['lea', 'kai'], at(28, 9)),
    table('d', ['gina'], at(29, 9)),
    table('e', ['gina'], at(29, 9), {automatic: false, title: 'Valley'}),
    table('f', ['gina'], at(29, 10), {solo: true}),
    table('g', ['gina'], at(29, 10), {joined: false}),
  ]} as unknown as Home);
  const shown = Object.fromEntries(rows.map(row => [row.game.id, [row.name, row.detail]]));
  assert.deepEqual([shown.a[1], shown.b[1]], [9, 21].map(hour => 'Started ' + localDate(at(29, hour), true)));
  assert.deepEqual([shown.c, shown.d, shown.e], 
    [['lea, kai', 'Started ' + localDate(at(28, 9))], ['gina', 'Started ' + localDate(at(29, 9))], ['Valley', 'gina']]);
  assert.equal(rows.find(row => row.game.id === 'e')?.label, 'Mute Valley with gina');
  assert.equal(rows.length, 5);
});

test('only exact links for this service can prompt and legacy creates cannot replay', () => {
  const url = 'https://example.invalid';
  const secret = 'f'.repeat(64);
  assert.equal(readLink(url + '/join#' + secret, url), secret);
  for (const wrong of ['marstable:/join#', 'https://other.invalid/join#', url + '/join?', url + '/join#x']) {
    assert.equal(readLink(wrong + secret, url), undefined);
  }
  assert.equal(canRetryCreation(undefined, true), false);
  assert.equal(canRetryCreation({requestId: 'test'}, false), false);
  assert.equal(canRetryCreation({requestId: 'test'}, true), true);
});
