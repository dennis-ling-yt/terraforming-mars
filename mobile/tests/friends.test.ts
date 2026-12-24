import {test} from 'node:test';
import assert from 'node:assert/strict';
import type {Table} from '../src/client.ts';
import {savedFriends, frequentFriends, gameLabel, rematch, readLink, canRetryCreation} from '../src/friends.ts';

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
