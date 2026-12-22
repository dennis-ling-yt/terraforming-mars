import assert from 'node:assert/strict';
import {test, type TestContext} from 'node:test';
import {
  GameError,
  StaleTurnError,
  createGame,
  emptyPayment,
  gameConfig,
  getPlayer,
  initialChoice,
  messageText,
  normalizeServer,
  playerUrl,
  submit,
} from '../src/game.ts';

const server = 'http://localhost:8080/';
const players = [
  {name: 'Ari', id: 'p1', color: 'red'},
  {name: 'Belle', id: 'p2', color: 'green'},
];
const created = {id: 'g1', name: 'Test game', spectatorId: 's1', players};
const opening = {
  id: 'p1',
  color: 'red',
  requestId: 'turn1',
  players: players.map(({name, color}) => ({name, color})),
  thisPlayer: {name: 'Ari', color: 'red'},
  game: {phase: 'research', generation: 1, spaces: []},
  waitingFor: {type: 'initialCards', title: ' ', buttonLabel: 'Start'},
  cardsInHand: [],
  preludeCardsInHand: [],
  dealtCorporationCards: [{name: 'Credicor'}, {name: 'Helion'}],
  dealtPreludeCards: [{name: 'Donation'}, {name: 'Loan'}, {name: 'Supplier'}, {name: 'Biolab'}],
  dealtProjectCards: [{name: 'Algae'}],
};
const waiting = {
  ...opening,
  waitingFor: undefined,
  requestId: undefined,
  cardsInHand: [{name: 'Algae'}],
  preludeCardsInHand: [{name: 'Donation'}, {name: 'Loan'}],
};

function mockServer(t: TestContext, ...replies: Response[]) {
  const calls: {url: string; method: string; body: unknown}[] = [];
  t.mock.method(globalThis, 'fetch', async (url: string, options: RequestInit) => {
    calls.push({
      url,
      method: options.method!,
      body: typeof options.body === 'string' ? JSON.parse(options.body) : undefined,
    });
    return replies.shift();
  });
  return calls;
}

test('Tharsis preset enables only Corporate Era and the two Prelude modules', () => {
  const config = gameConfig([' Ari ', 'Belle']);
  assert.deepEqual(config.boards, ['Tharsis']);
  assert.deepEqual(
    Object.keys(config.expansions)
      .filter((key) => config.expansions[key as keyof typeof config.expansions])
      .sort(),
    ['corpera', 'prelude', 'prelude2'],
  );
  assert.equal(config.players[0]?.name, 'Ari');
  assert.deepEqual(
    config.players.map((player) => player.first),
    [true, false],
  );
  assert.equal(config.draftVariant, false);
  assert.equal(config.startingCorporations, 2);
  assert.equal(config.startingPreludes, 4);
  assert.deepEqual(config.customPreludes, []);
  const draft = gameConfig(['A', 'B', 'C', 'D', 'E'], true);
  assert.equal(new Set(draft.players.map((player) => player.color)).size, 5);
  assert.equal(draft.draftVariant, true);
  assert.equal(draft.initialDraft, false);
  assert.equal(draft.preludeDraftVariant, false);
});

test('rejects invalid player counts, blanks, ambiguous names and names over 20 characters', () => {
  for (const names of [
    ['A'],
    ['A', 'B', 'C', 'D', 'E', 'F'],
    ['A', '  '],
    ['Ari', ' ari '],
    ['A', 'B'.repeat(21)],
  ]) {
    assert.throws(() => gameConfig(names), {status: 400});
  }
  assert.equal(gameConfig(['A', 'B'.repeat(20)]).players.length, 2);
});

test('create, return to the private seat, and submit one complete opening choice', async (t) => {
  const calls = mockServer(t, Response.json(created), Response.json(opening), Response.json(waiting));
  const game = await createGame(server, ['Ari', 'Belle'], true);
  const view = await getPlayer(server, game.players[0]!.id);
  assert.equal(view.thisPlayer.name, 'Ari');
  const choice = initialChoice('Helion', ['Donation', 'Loan'], ['Algae']);
  const updated = await submit(server, view, choice);
  assert.deepEqual(updated.cardsInHand, [{name: 'Algae'}]);
  assert.equal(updated.waitingFor, undefined);
  assert.deepEqual(
    calls.map(({url, method}) => [url, method]),
    [
      ['http://localhost:8080/api/creategame', 'POST'],
      ['http://localhost:8080/api/player?id=p1', 'GET'],
      ['http://localhost:8080/player/input?id=p1', 'POST'],
    ],
  );
  assert.equal((calls[0]!.body as {draftVariant: boolean}).draftVariant, true);
  assert.deepEqual(calls[2]!.body, {
    type: 'initialCards',
    requestId: 'turn1',
    responses: [
      {type: 'card', cards: ['Helion']},
      {type: 'card', cards: ['Donation', 'Loan']},
      {type: 'card', cards: ['Algae']},
    ],
  });
  assert.equal('requestId' in choice, false);
  await assert.rejects(submit(server, updated, choice), StaleTurnError);
  assert.equal(calls.length, 3);
});

test('opening accepts zero projects and rejects incomplete or duplicate choices', () => {
  assert.deepEqual(initialChoice('Helion', ['Loan', 'Donation'], []).responses[2], {
    type: 'card',
    cards: [],
  });
  for (const options of [['Loan'], ['Loan', 'Loan'], ['Loan', 'Donation', 'Supplier']]) {
    assert.throws(() => initialChoice('Helion', options, []), GameError);
  }
  assert.throws(() => initialChoice('', ['Loan', 'Donation'], []), GameError);
  assert.throws(() => initialChoice('Helion', ['Loan', 'Donation'], ['Algae', 'Algae']), GameError);
});

test('nested actions carry only the current top-level request ID and never retry stale turns', async (t) => {
  const calls = mockServer(
    t,
    Response.json({...opening, waitingFor: {type: 'or', title: 'Choose', buttonLabel: 'Play'}}),
    Response.json({id: '#invalid-request-id'}, {status: 400}),
  );
  const view = await getPlayer(server, 'p1');
  const action = {type: 'or', index: 1, response: {type: 'option'}};
  await assert.rejects(submit(server, view, {...action, requestId: 'other'}), {
    name: 'StaleTurnError',
    status: 409,
  });
  assert.deepEqual(
    calls.map((call) => call.method),
    ['GET', 'POST'],
  );
  assert.deepEqual(calls[1]!.body, {...action, requestId: 'turn1'});
});

test('rejects seat mixups, server errors and malformed responses without forwarding raw data', async (t) => {
  mockServer(
    t,
    Response.json({...created, players: [...players].reverse()}),
    Response.json({...opening, id: 'p2'}),
    new Response('<html>unavailable</html>'),
    new Response('private backend detail', {status: 404}),
    Response.json({message: 'private backend detail'}, {status: 400}),
  );
  await assert.rejects(createGame(server, ['Ari', 'Belle']), {status: 502});
  await assert.rejects(getPlayer(server, 'p1'), {status: 502});
  await assert.rejects(getPlayer(server, 'p1'), {status: 502});
  for (const status of [404, 400]) {
    await assert.rejects(
      getPlayer(server, 'p1'),
      (error: unknown) =>
        error instanceof GameError &&
        error.status === status &&
        !error.message.includes('private backend detail'),
    );
  }
});

test('accepts a local server prefix and rejects invalid origins and non-seat links', () => {
  assert.equal(
    playerUrl('http://localhost:8080/game/', 'p1'),
    'http://localhost:8080/game/player?id=p1',
  );
  for (const url of [
    'localhost',
    'file:///tmp/game',
    'https://example.org/?a=b',
    'http://user@example.org',
  ]) {
    assert.throws(() => normalizeServer(url), GameError);
  }
  for (const id of ['g1', 's1', 'p1&other=2', '']) assert.throws(() => playerUrl(server, id), GameError);
});

test('message placeholders and every payment key match the engine protocol', () => {
  assert.equal(
    messageText({
      message: 'Use ${0} on ${1} or keep ${0}',
      data: [
        {type: 1, value: 0},
        {type: 14, value: ['A', 'B']},
      ],
    }),
    'Use 0 on A, B or keep 0',
  );
  const payment = emptyPayment();
  assert.equal(Object.keys(payment).length, 13);
  assert.deepEqual(Object.keys(payment).sort(), [
    'auroraiData',
    'floaters',
    'graphene',
    'heat',
    'kuiperAsteroids',
    'lunaArchivesScience',
    'megacredits',
    'microbes',
    'plants',
    'seeds',
    'spireScience',
    'steel',
    'titanium',
  ]);
  assert.ok(Object.values(payment).every((value) => value === 0));
  payment.megacredits = 10;
  assert.equal(emptyPayment().megacredits, 0);
});

test('mobile seats keep their numbers as the starting player rotates, and sharing is opt-in', async () => {
  const {seatNumber} = await import('../src/game.ts');
  const names = ['A', 'B', 'C', 'D', 'E'];
  const settings = gameConfig(names);
  assert.equal(settings.showVP, 'yours');
  assert.equal(gameConfig(names, true, 'all').showVP, 'all');
  assert.deepEqual([...settings.players.slice(2), ...settings.players.slice(0, 2)].map(p => seatNumber(p.color)), [3,4,5,1,2]);
  assert.equal(seatNumber(undefined), 0);
});
