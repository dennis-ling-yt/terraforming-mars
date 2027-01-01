import assert from 'node:assert/strict';
import {test, type TestContext} from 'node:test';
import {measure, native, renders} from './draw.ts';
import {KeptGames, pressGuard} from '../src/turnDraft.ts';
import type {PlayerView} from '../src/game.ts';
import {app, before, destination, here, home, next, waiting} from './nextGameApp.ts';

const {listeners, alerts} = globalThis as typeof globalThis & {
  listeners: Set<(state: string) => void>;
  alerts: {open: (table: string) => void};
};
const owed = {...here, turn: true};
const lobby = {...home, games: [owed, next]};

// Opens Second, leaves it and stops at an up-to-date list of games.
async function left(t: TestContext, list = lobby) {
  const ui = await app(t, lobby);
  await ui.open(destination, 'Second');
  ui.take('/changes');
  await ui.press(ui.button('Back to games'));
  await ui.reply('/home', list);
  ui.take('/changes');
  const row = (title: string) => ui.get('[aria-label^="Open ' + title + ',"]');
  return {...ui, row, reopen: () => ui.press(row('Second'))};
}

type Screen = Awaited<ReturnType<typeof left>>;
const off = ({id}: Pick<Screen, 'id'>) => Reflect.get(native(id('turn.submit')), 'disabled');

// Everything a player can see or hear, without the generated element names.
const picture = ({main}: Pick<Screen, 'main'>) => main.innerHTML.replace(/(_r_|«r)\w+[_»]/g, '');

test('a reopened game is on screen at once and can be played only after its check', async t => {
  const ui = await left(t);
  const {reopen, id, text, button, run, take, calls, press} = ui;
  await reopen();
  assert.match(text(), /terra/);
  assert.ok(off(ui));
  const submit = Reflect.get(native(id('turn.submit')), 'onPress');
  await run(() => submit({nativeEvent: {timestamp: Date.now() + 100000}}));
  const check = take('/view');
  assert.deepEqual(check.body, {id: next.id, supportsStackRanking: true});
  assert.equal(calls.length, 0);
  await run(() => submit({nativeEvent: {timestamp: Date.now() + 200000}}));
  renders.length = 0;
  await run(() => check.reply(structuredClone(destination)));
  assert.ok(!renders.some(({name}) => ['CardRow', 'MapCell', 'StockRows'].includes(name)));
  assert.ok(!button('Updating game') && !off(ui));
  assert.deepEqual(take('/changes').body, {id: next.id, marker: destination.marker});
  assert.equal(calls.length, 0);
  await press(id('turn.submit'));
  assert.equal(Reflect.get(take('/move').body, 'requestId'), destination.requestId);
});

test('a check shows only after 400 ms or at the first touch of a control it has turned off', async t => {
  const ui = await left(t);
  const {reopen, id, button, run, reply, take, press} = ui;
  const ring = () => !!button('Updating game');
  const look = () => ['turn.submit', 'tab.3'].map(name => {
    const {opacity, backgroundColor} = native(id(name)).style;
    return {opacity, backgroundColor};
  });
  await reopen();
  await reply('/view', structuredClone(destination));
  take('/changes');
  const ready = look();
  await press(button('Back to games'));
  await reply('/home', lobby);
  take('/changes');
  await reopen();
  assert.ok(off(ui) && !ring());
  assert.deepEqual(look(), ready);
  await run(() => t.mock.timers.tick(399));
  assert.ok(!ring());
  await run(() => t.mock.timers.tick(1));
  assert.ok(off(ui) && ring());
  assert.notDeepEqual(look(), ready);
  await reply('/view', structuredClone(destination));
  take('/changes');
  assert.ok(!off(ui) && !ring());
  assert.deepEqual(look(), ready);

  await press(button('Back to games'));
  await reply('/home', lobby);
  take('/changes');
  await reopen();
  await run(() => Reflect.get(native(id('turn.submit')), 'onTouchStart')());
  assert.ok(off(ui) && ring());
  assert.notDeepEqual(look(), ready);
});

// Looks at another app and comes back.
const back = ({run}: Pick<Screen, 'run'>) => run(() => {
  for (const state of ['inactive', 'active']) listeners.forEach(change => change(state));
});
const city = {...destination, waitingFor: {type: 'or', title: 'Take your first action', buttonLabel: 'Choose',
  options: [{type: 'projectCard', title: 'Standard projects', buttonLabel: 'Build',
    cards: [{name: 'City', calculatedCost: 25, standardProjectCanPayWith: {}, stage: true}]}]}};

for (const [name, view, choices] of [['a move', destination, []], ['a payment', city, ['option.0', 'select.City']]] as const) {
  test(name + ' does not wait for the read after the app comes back', async t => {
    const ui = await app(t, lobby);
    await ui.open(view, 'Second');
    for (const choice of choices) await ui.press(ui.id(choice));
    ui.take('/changes');
    await back(ui);
    renders.length = 0;
    await ui.reply('/view', structuredClone(view));
    assert.ok(!renders.some(({name}) => ['Turn', 'PlayForm', 'CardRow', 'MapCell', 'StockRows'].includes(name)));
    ui.take('/changes');
    await back(ui);
    assert.ok(!off(ui));
    await ui.press(ui.id('turn.submit'));
    assert.equal(ui.calls.at(-1)?.path, view === city ? '/preview' : '/move');
  });
}

test('coming back without a connection reports it and allows moves after the next answer', async t => {
  const ui = await app(t, lobby);
  await ui.open(destination, 'Second');
  ui.take('/changes');
  await back(ui);
  await ui.reply('/view', {}, 503);
  assert.ok(off(ui) && !ui.button('Updating game'));
  await ui.run(() => t.mock.timers.tick(60000));
  await ui.reply('/view', destination);
  assert.ok(!off(ui));
});

test('a game opened from the list is not held by an older return to the app', async t => {
  const ui = await left(t);
  await back(ui);
  ui.calls.length = 0;
  await ui.reopen();
  await ui.reply('/view', destination);
  assert.ok(!off(ui));
});

const spaces = [
  {id: '25', a9: 'D5', spaceType: 'land', bonus: [2, 2]},
  {id: '26', a9: 'D6', spaceType: 'land', bonus: [2]},
];
const pick = {type: 'space', title: 'Choose a space', buttonLabel: 'Place greenery', spaces: ['25', '26']};
const chosen = ({id}: Pick<Screen, 'id'>, space: string) =>
  !!Reflect.get(native(id('map.' + space)), 'accessibilityState').selected;

test('a chosen space keeps its result while a kept game is checked', async t => {
  const ui = await app(t, lobby);
  const view = {...destination, game: {...destination.game, spaces}, waitingFor: pick};
  const board = () => ui.run(() => measure(ui.id('map.board'), 343, 400));
  await ui.open(view, 'Second');
  await board();
  await ui.press(ui.id('map.26'));
  const result = ui.id('placement.result').textContent;
  ui.calls.length = 0;
  await ui.press(ui.button('Back to games'));
  await ui.reply('/home', lobby);
  ui.calls.length = 0;
  await ui.press(ui.get('[aria-label^="Open Second,"]'));
  await board();
  assert.equal(ui.id('placement.result')?.textContent, result);
  assert.ok(off(ui));
});

test('a space can be chosen for a later step while a kept game is checked', async t => {
  const ui = await app(t, lobby);
  const view = {...city, game: {...city.game, spaces}};
  await ui.open(view, 'Second');
  for (const name of ['option.0', 'select.City', 'turn.submit']) await ui.press(ui.id(name));
  await ui.run(() => ui.calls.find(call => call.path === '/preview')?.reply({prompt: pick}));
  ui.calls.length = 0;
  await ui.press(ui.button('Back to games'));
  await ui.reply('/home', lobby);
  ui.calls.length = 0;
  await ui.press(ui.get('[aria-label^="Open Second,"]'));
  await ui.run(() => measure(ui.id('map.board'), 343, 400));
  await ui.press(ui.id('map.26'));
  assert.ok(chosen(ui, '26'));
  assert.ok(Reflect.get(native(ui.id('stage.next')), 'disabled'));
  await ui.reply('/view', structuredClone(view));
  assert.ok(chosen(ui, '26'));
  assert.ok(!Reflect.get(native(ui.id('stage.next')), 'disabled'));
});

test('a link to History that cannot open during a check shows the check', async t => {
  const recap = {sinceMove: true, entries: [{text: 'terra played City', history: {actor: 'blue', action: 'x'}, marker: '1'}]};
  const ui = await app(t, lobby);
  await ui.open({...destination, recap}, 'Second');
  ui.calls.length = 0;
  await ui.press(ui.button('Back to games'));
  await ui.reply('/home', lobby);
  ui.calls.length = 0;
  await ui.press(ui.get('[aria-label^="Open Second,"]'));
  if (!ui.id('recap.all')) await ui.press(ui.id('recap.toggle'));
  assert.ok(!ui.button('Updating game'));
  await ui.press(ui.id('recap.all'));
  assert.ok(ui.button('Updating game'));
});

for (const [change, answer] of Object.entries({
  'another decision': {...destination, marker: '16:2:v2', requestId: 'later',
    waitingFor: {type: 'option', title: 'Gain steel', buttonLabel: 'Take steel'}},
  'a new generation': {...destination, marker: '16:2:v2', requestId: 'later', game: {...destination.game, generation: 5}},
  'a turn that passed on': {...destination, marker: '16:2:v2', requestId: undefined, waitingFor: undefined},
  'a lost seat': {...destination, marker: '16:2:v2', requestId: undefined, waitingFor: undefined, cardsInHand: [],
    players: destination.players.filter(player => player.color !== destination.color)},
})) {
  test(change + ' replaces the kept game with what a fresh opening shows', async t => {
    const ui = await left(t);
    await ui.reopen();
    await ui.reply('/view', structuredClone(answer));
    const reopened = picture(ui);
    ui.take('/changes');
    t.mock.method(KeptGames.prototype, 'read', () => undefined);
    await ui.press(ui.button('Back to games'));
    await ui.reopen();
    assert.ok(!ui.id('game.header'));
    await ui.reply('/view', structuredClone(answer));
    assert.equal(reopened, picture(ui));
  });
}

for (const [reason, row] of Object.entries({
  turn: {...next, turn: false}, generation: {...next, generation: 5}, status: {...next, phase: 'research'},
})) {
  test('a newer ' + reason + ' in the list loads the game as usual', async t => {
    const ui = await left(t, {...lobby, games: [owed, row]});
    await ui.reopen();
    assert.ok(!ui.id('game.header'));
    await ui.reply('/view', destination);
    assert.ok(ui.id('game.header') && !off(ui));
  });
}

test('a notification loads the game as usual', async t => {
  const ui = await left(t);
  await ui.run(() => alerts.open(next.id));
  await ui.reply('/home', lobby);
  assert.ok(!ui.id('game.header'));
  await ui.reply('/view', destination);
  assert.ok(ui.id('game.header'));
});

test('a game with a move of unknown outcome loads as usual', async t => {
  const ui = await app(t, lobby);
  await ui.open(destination, 'Second');
  const move = await ui.submit();
  await ui.run(() => move.reply({}, 503));
  ui.take('/view');
  await ui.run(() => listeners.forEach(fn => fn('inactive')));
  await ui.run(() => listeners.forEach(fn => fn('active')));
  await ui.reply('/view', {}, 503);
  await ui.press(ui.button('Back to games'));
  await ui.reply('/home', lobby);
  ui.take('/changes');
  await ui.press(ui.get('[aria-label^="Open Second,"]'));
  assert.ok(!ui.id('game.header'));
});

for (const status of [403, 404]) {
  test('a removed player returns to the list on ' + status, async t => {
    const ui = await left(t);
    await ui.reopen();
    await ui.reply('/view', {message: 'Table unavailable.'}, status);
    assert.ok(!ui.id('game.header'));
    assert.match(ui.text(), /Table unavailable/);
    await ui.reply('/home', lobby);
    ui.take('/changes');
    await ui.reopen();
    assert.ok(!ui.id('game.header'));
  });

  test('a player removed while a kept game waits for a connection leaves it on ' + status, async t => {
    const ui = await left(t);
    await ui.reopen();
    await ui.reply('/view', {}, 503);
    assert.ok(ui.id('game.header') && off(ui));
    await ui.reply('/view', {message: 'Table unavailable.'}, status);
    assert.ok(!ui.id('game.header'));
    assert.match(ui.text(), /Table unavailable/);
    await ui.reply('/home', {...lobby, games: [owed]});
    assert.ok(!ui.row('Second'));
    assert.match(ui.text(), /Table unavailable/);
  });
}

for (const place of ['the open game', 'the list']) {
  test('a notification refused from ' + place + ' forgets the game', async t => {
    const ui = await app(t, lobby);
    await ui.open(destination, 'Second');
    ui.take('/changes');
    if (place === 'the list') {
      await ui.press(ui.button('Back to games'));
      await ui.reply('/home', lobby);
      ui.take('/changes');
    }
    await ui.run(() => alerts.open(next.id));
    await ui.reply('/home', lobby);
    await ui.reply('/view', {message: 'Table unavailable.'}, 403);
    assert.ok(!ui.id('game.header'));
    assert.match(ui.text(), /Table unavailable/);
    if (place === 'the open game') {
      await ui.reply('/home', lobby);
      assert.match(ui.text(), /Table unavailable/);
    }
    await ui.press(ui.get('[aria-label^="Open Second,"]'));
    assert.ok(!ui.id('game.header'));
  });
}

test('a game refused on the way to the next one is left and forgotten', async t => {
  const ui = await app(t);
  await ui.open();
  const move = await ui.submit();
  await ui.run(() => move.reply(waiting));
  ui.take('/changes');
  await ui.reply('/home', home);
  await ui.press(ui.button('Next game'));
  await ui.reply('/home', home);
  await ui.reply('/view', destination);
  assert.equal(Reflect.get(ui.calls[0].body, 'id'), here.id);
  await ui.reply('/view', {message: 'Table unavailable.'}, 403);
  assert.ok(!ui.id('game.header'));
  assert.match(ui.text(), /Table unavailable/);
});

test('a next game that refuses the player is forgotten', async t => {
  const ui = await app(t);
  await ui.open(destination, 'Second');
  ui.take('/changes');
  await ui.press(ui.button('Back to games'));
  await ui.reply('/home', home);
  await ui.open();
  const move = await ui.submit();
  await ui.run(() => move.reply(waiting));
  ui.take('/changes');
  await ui.reply('/home', home);
  await ui.press(ui.button('Next game'));
  await ui.reply('/home', home);
  await ui.reply('/view', {message: 'Table unavailable.'}, 403);
  assert.ok(ui.id('game.header'));
  ui.calls.length = 0;
  await ui.press(ui.button('Back to games'));
  await ui.reply('/home', home);
  ui.calls.length = 0;
  await ui.press(ui.get('[aria-label^="Open Second,"]'));
  assert.ok(!ui.id('game.header'));
});

test('a notification for the open game closes it when the list no longer has it', async t => {
  const ui = await app(t, lobby);
  await ui.open(destination, 'Second');
  ui.take('/changes');
  await ui.run(() => alerts.open(next.id));
  await ui.reply('/home', {...lobby, games: [owed]});
  assert.ok(!ui.id('game.header'));
  assert.match(ui.text(), /no longer available/);
});

test('a preview can be tried again while updates are delayed', async t => {
  const ui = await app(t, lobby);
  await ui.open(city, 'Second');
  for (const name of ['option.0', 'select.City', 'turn.submit']) await ui.press(ui.id(name));
  const answer = (path: string) => {
    const call = ui.calls.splice(ui.calls.findIndex(call => call.path === path), 1)[0];
    return ui.run(() => call.reply({}, 503));
  };
  await answer('/changes');
  await answer('/preview');
  await ui.press(ui.id('stage.retry'));
  assert.ok(ui.calls.some(call => call.path === '/preview'));
  assert.doesNotMatch(ui.text(), /The turn changed/);
});

test('a notification that arrives with another account reads the game again for that account', async t => {
  const ui = await app(t, lobby);
  ui.take('/changes');
  await ui.run(() => alerts.open(next.id));
  const [, early] = ui.calls;
  assert.equal(early.path, '/view');
  await ui.reply('/home', {...lobby, name: 'terra', games: [next]});
  const later = ui.calls.filter(call => call.path === '/view');
  assert.equal(later.length, 2);
  await ui.run(() => early.reply({...destination, cardsInHand: [{name: 'Birds'}]}));
  assert.ok(!ui.id('game.header'));
  await ui.run(() => later[1].reply(destination));
  assert.ok(ui.id('game.header'));
  assert.ok(!ui.id('details.Birds'));
});

test('a kept game cannot ask a paused computer to go on until its check succeeds', async t => {
  const ui = await app(t, lobby);
  const paused = {...destination, computerStatus: 'paused'};
  await ui.open(paused, 'Second');
  ui.take('/changes');
  await ui.press(ui.button('Back to games'));
  await ui.reply('/home', lobby);
  ui.take('/changes');
  const retry = () => Reflect.get(native(ui.button('Retry computer turn')), 'disabled');
  const color = () => native(ui.button('Retry computer turn')).style.backgroundColor;
  await ui.press(ui.get('[aria-label^="Open Second,"]'));
  assert.ok(retry());
  const ready = color();
  await ui.run(() => t.mock.timers.tick(400));
  assert.notEqual(color(), ready);
  await ui.reply('/view', {}, 503);
  assert.ok(retry());
  await ui.reply('/view', paused);
  assert.ok(!retry());
});

test('a computer that already went on shows the current turn instead of an instruction to refresh', async t => {
  const ui = await app(t, lobby);
  await ui.open({...destination, computerStatus: 'paused'}, 'Second');
  ui.take('/changes');
  await ui.press(ui.button('Retry computer turn'));
  await ui.reply('/retry-computer', {error: 'This turn has changed. Refresh to continue.'}, 409);
  await ui.reply('/view', destination);
  assert.ok(!ui.button('Retry computer turn'));
  assert.doesNotMatch(ui.text(), /Refresh to continue/);
});

test('an outdated computer turn sends the player Home when the service then refuses the game', async t => {
  const ui = await app(t, lobby);
  await ui.open({...destination, computerStatus: 'paused'}, 'Second');
  ui.take('/changes');
  await ui.press(ui.button('Retry computer turn'));
  await ui.reply('/retry-computer', {}, 409);
  await ui.reply('/view', {}, 403);
  assert.ok(!ui.button('Retry computer turn'));
  assert.ok(ui.get('[aria-label^="Open First,"]'));
});

test('an outdated computer turn leaves no error behind when the read after it fails once', async t => {
  const ui = await app(t, lobby);
  await ui.open({...destination, computerStatus: 'paused'}, 'Second');
  ui.take('/changes');
  await ui.press(ui.button('Retry computer turn'));
  await ui.reply('/retry-computer', {}, 409);
  const off = () => Reflect.get(native(ui.button('Retry computer turn')), 'disabled');
  assert.ok(off());
  await ui.reply('/view', {}, 503);
  assert.ok(off());
  await ui.reply('/view', destination);
  assert.ok(!ui.button('Retry computer turn'));
  assert.doesNotMatch(ui.text(), /Request failed/);
});

test('opening a game that fails to load still checks the list that Back left', async t => {
  const ui = await app(t, lobby);
  await ui.open(destination, 'Second');
  ui.take('/changes');
  await ui.press(ui.button('Back to games'));
  ui.take('/home');
  await ui.press(ui.get('[aria-label^="Open First,"]'));
  await ui.reply('/view', {}, 503);
  ui.take('/home');
});

test('a failed check keeps the game with moves off until one succeeds', async t => {
  const ui = await left(t);
  await ui.reopen();
  await ui.reply('/view', {}, 503);
  assert.ok(ui.button('Updates delayed. Retry') && off(ui));
  assert.ok(!ui.get('[data-role="alert"]'));
  await ui.reply('/view', destination);
  assert.ok(!ui.button('Updates delayed. Retry') && !off(ui));
});

test('an expired session forgets every kept game', async t => {
  const clear = t.mock.method(KeptGames.prototype, 'clear');
  const ui = await left(t);
  await ui.reopen();
  await ui.reply('/view', {message: 'Expired'}, 401);
  assert.match(ui.text(), /Welcome back/);
  assert.doesNotMatch(ui.main.innerHTML, /terra|Gain plants/);
  assert.equal(clear.mock.callCount(), 1);
});

test('two quick reopenings show only the answer to the last one', async t => {
  const ui = await left(t);
  await ui.reopen();
  const first = ui.take('/view');
  await ui.run(() => t.mock.timers.tick(25000));
  assert.ok(ui.button('Updates delayed. Retry') && off(ui));
  await ui.reply('/view', {...destination, marker: '16:2:v2', requestId: 'later'});
  ui.take('/changes');
  await ui.press(ui.button('Back to games'));
  await ui.reply('/home', lobby);
  ui.take('/changes');
  await ui.reopen();
  await ui.run(() => first.reply({...destination, waitingFor: {...destination.waitingFor, buttonLabel: 'Old move'}}));
  assert.ok(off(ui));
  assert.doesNotMatch(ui.text(), /Old move/);
  await ui.reply('/view', {...destination, marker: '16:2:v2', requestId: 'later'});
  assert.ok(!off(ui));
  assert.equal(Reflect.get((await ui.submit()).body, 'requestId'), 'later');
});

test('switching fast between two games never mixes them', async t => {
  const ui = await left(t);
  await ui.press(ui.row('First'));
  await ui.reply('/view', before);
  for (const [title, view, other] of [['Second', destination, 'red'], ['First', before, 'green'], ['Second', destination, 'red']] as const) {
    ui.take('/changes');
    await ui.press(ui.button('Back to games'));
    await ui.press(ui.row(title));
    assert.ok(ui.id('seat.' + view.color) && !ui.id('seat.' + other));
    assert.ok(off(ui));
    await ui.reply('/view', view);
    assert.ok(ui.id('seat.' + view.color) && !ui.id('seat.' + other) && !off(ui));
  }
});

test('only a few recent games with a seat are kept', () => {
  const kept = new KeptGames();
  const view = destination as unknown as PlayerView;
  for (const table of ['a', 'b', 'c', 'd', 'e']) kept.keep(table, view);
  kept.keep('a', view);
  kept.keep('f', view);
  assert.equal(kept.read('b'), undefined);
  assert.equal(kept.read('a'), view);
  kept.keep('a', {...view, players: []});
  assert.equal(kept.read('a'), undefined);
  kept.retain(['c']);
  assert.ok(kept.read('c') && !kept.read('d'));
  kept.clear();
  assert.equal(kept.read('c'), undefined);
});

test('Home leaves a kept game at once while its check is still on the way', async t => {
  const ui = await left(t);
  await ui.reopen();
  const check = ui.take('/view');
  await ui.press(ui.button('Back to games'));
  assert.ok(check.signal.aborted);
  assert.ok(!ui.id('game.header') && ui.row('Second'));

  // A late answer cannot bring the game back, and the list is usable before its own check ends.
  await ui.run(() => check.reply(destination));
  assert.ok(!ui.id('game.header'));
  const list = ui.take('/home');
  await ui.reopen();
  assert.ok(list.signal.aborted && ui.id('game.header') && off(ui));
  await ui.reply('/view', destination);
  assert.ok(!off(ui));
});

test('leaving during a check reports no lost connection', async t => {
  const ui = await left(t);
  await ui.reopen();
  const check = ui.take('/view');
  await ui.press(ui.button('Back to games'));
  await ui.run(() => check.fail());
  assert.doesNotMatch(ui.text(), /Updates delayed|Could not/);
});

test('Home works while updates are delayed and while a retry is on the way', async t => {
  const ui = await left(t);
  await ui.reopen();
  await ui.reply('/view', {}, 503);
  assert.match(ui.text(), /Updates delayed/);
  ui.take('/view');
  await ui.press(ui.button('Updates delayed. Retry'));
  const retry = ui.take('/view');
  await ui.press(ui.button('Back to games'));
  assert.ok(retry.signal.aborted && !ui.id('game.header'));

  // The phone rejects a canceled request.
  await ui.run(() => retry.fail());
  assert.doesNotMatch(ui.text(), /Could not/);
  await ui.reply('/home', lobby);
  assert.doesNotMatch(ui.text(), /Updates delayed|Could not/);
});

for (const [outcome, answer] of Object.entries({
  arrives: {...destination, marker: '16:2:v2', requestId: undefined, waitingFor: undefined}, 'does not arrive': destination,
})) {
  test('a move left on its way that ' + outcome + ' is checked before another can be sent', async t => {
    const ui = await left(t);
    await ui.reopen();
    await ui.reply('/view', destination);
    const move = await ui.submit();
    await ui.press(ui.button('Back to games'));
    assert.ok(!move.signal.aborted && !ui.id('game.header'));
    await ui.reply('/home', lobby);
    ui.take('/changes');
    await ui.reopen();

    // The copy from before the move is not shown, and the game is not read while the move could still land.
    assert.ok(!ui.id('game.header'));
    assert.equal(ui.calls.length, 0);
    await ui.run(() => move.reply(outcome === 'arrives' ? answer : {}, outcome === 'arrives' ? 200 : 503));
    assert.ok(!ui.id('game.header'));
    await ui.reply('/view', answer);
    assert.ok(ui.id('game.header'));
    assert.equal(ui.calls.filter(call => call.path === '/move').length, 0);
    if (outcome === 'arrives') {
      assert.doesNotMatch(ui.text(), /still pending|decision changed/);
      return assert.ok(!ui.id('turn.submit'));
    }
    assert.match(ui.text(), /still pending/);
    assert.ok(!off(ui));
    await ui.press(ui.id('turn.submit'));
    ui.take('/changes');
    assert.equal(Reflect.get(ui.take('/move').body, 'requestId'), destination.requestId);
  });
}

test('Home leaves a game that an alert is opening over', async t => {
  const ui = await left(t);
  await ui.reopen();
  await ui.reply('/view', destination);
  ui.take('/changes');
  await ui.run(() => alerts.open(owed.id));
  const [list, view] = [ui.take('/home'), ui.take('/view')];
  await ui.press(ui.button('Back to games'));
  assert.ok(list.signal.aborted && view.signal.aborted && !ui.id('game.header'));
  await ui.run(() => list.reply(lobby));
  await ui.run(() => view.reply(before));
  assert.ok(!ui.id('game.header') && ui.row('Second'));
});

test('Home wins over an alert that was waiting for a move', async t => {
  const ui = await left(t);
  await ui.reopen();
  await ui.reply('/view', destination);
  const move = await ui.submit();
  await ui.run(() => alerts.open(next.id));
  await ui.press(ui.button('Back to games'));
  await ui.run(() => move.reply(destination));
  assert.ok(!ui.id('game.header'));
  await ui.reply('/home', lobby);
  assert.deepEqual(ui.calls.map(call => call.path), ['/changes']);
});

test('an alert opens a game only after the move that was left on its way', async t => {
  const ui = await left(t);
  await ui.reopen();
  await ui.reply('/view', destination);
  const move = await ui.submit();
  await ui.press(ui.button('Back to games'));
  await ui.reply('/home', lobby);
  ui.take('/changes');
  await ui.run(() => alerts.open(next.id));
  await ui.reply('/home', lobby);
  assert.equal(ui.calls.length, 0);
  await ui.run(() => move.reply({}, 503));
  await ui.reply('/view', destination);
  assert.ok(ui.id('game.header'));
});

test('a session that ends while a move is on its way signs out after the player left', async t => {
  const ui = await left(t);
  await ui.reopen();
  await ui.reply('/view', destination);
  const move = await ui.submit();
  await ui.press(ui.button('Back to games'));
  await ui.reply('/home', lobby);
  await ui.run(() => move.reply({}, 401));
  assert.ok(!ui.row('Second') && ui.button('Password'));
});

test('a session that ends for a preview signs out while the game is read again', async t => {
  const ui = await app(t, lobby);
  await ui.open(city, 'Second');
  for (const name of ['option.0', 'select.City', 'turn.submit']) await ui.press(ui.id(name));
  const take = (path: string) => ui.calls.splice(ui.calls.findIndex(call => call.path === path), 1)[0];
  await ui.run(() => take('/changes').reply({}, 503));
  const preview = take('/preview');
  await ui.press(ui.button('Updates delayed. Retry'));
  assert.ok(ui.calls.some(call => call.path === '/view'));
  await ui.run(() => preview.reply({}, 401));
  assert.ok(!ui.id('game.header') && ui.button('Password'));
});

test('a check the player left does not ask the next game to be read again', async t => {
  const ui = await app(t, lobby);
  await ui.open(destination, 'Second');
  ui.take('/changes');
  await ui.press(ui.button('Back to games'));
  const open = (title: string) => ui.press(ui.get('[aria-label^="Open ' + title + ',"]'));
  await open('Second');
  const check = ui.take('/view');
  await ui.press(ui.button('Back to games'));
  await open('First');
  await ui.run(() => check.fail());
  await ui.reply('/view', before);
  assert.deepEqual(ui.calls.map(call => call.path), ['/changes']);
});

test('the second tap of a double tap does not open Settings', async t => {
  const ui = await left(t);
  const point = {pageX: 310, pageY: 535};
  pressGuard.record(ui.advanceInput(500), point);
  const tap = (ms: number) => ui.run(() => Reflect.get(native(ui.button('Settings')), 'onPress')(
    {nativeEvent: {timestamp: ui.advanceInput(ms), ...point}}));
  await tap(200);
  assert.ok(ui.row('Second'));
  await tap(500);
  assert.ok(!ui.row('Second'));
});

test('Back leaves Settings while an alert is opening', async t => {
  const ui = await left(t);
  await ui.press(ui.button('Settings'));
  await ui.run(() => alerts.open(next.id));
  const list = ui.take('/home');
  await ui.press(ui.button('Back to games'));
  assert.ok(list.signal.aborted && ui.row('Second'));
});

test('Back tells nothing of a turn that has passed', async t => {
  const ui = await app(t, {...home, games: [{...here, turn: true, waits: []}]});
  await ui.open();
  const move = await ui.submit();
  await ui.run(() => move.reply(waiting));
  ui.take('/changes');
  await ui.press(ui.button('Back to games'));
  assert.doesNotMatch(ui.text(), /Your turn|Your move/);
  await ui.reply('/home', {...home, games: [{...here, waits: [{name: 'luna', label: 'luna'}]}]});
  assert.match(ui.text(), /Waiting for luna/);
});

test('Back tells nothing of whom the game waited for before', async t => {
  const ui = await app(t, {...home, games: [{...here, waits: [{name: 'luna', label: 'luna'}]}]});
  await ui.open(waiting);
  await ui.reply('/changes', {changed: true, marker: '8:2:v2'});
  await ui.reply('/view', {...waiting, marker: '8:2:v2'});
  ui.take('/changes');
  await ui.press(ui.button('Back to games'));
  assert.doesNotMatch(ui.text(), /Waiting for luna/);
});

test('a computer that plays on in the list does not open as a paused one', async t => {
  const names = [here.names[0], {name: 'Atlas · Easy CPU', computer: 'easy', joined: 1}];
  const row = {...here, names, waits: [], computerStatus: 'paused'};
  const paused = {...waiting, computerStatus: 'paused', players: [{...waiting.players[0], ...names[1]}, waiting.players[1]]};
  const ui = await app(t, {...home, games: [row]});
  await ui.open(paused);
  ui.take('/changes');
  await ui.press(ui.button('Back to games'));
  assert.match(ui.text(), /Computer turn paused/);
  await ui.reply('/home', {...home, games: [{...row, computerStatus: 'playing'}]});
  ui.take('/changes');
  await ui.press(ui.get('[aria-label^="Open First,"]'));
  assert.doesNotMatch(ui.text(), /Computer turn paused/);
  await ui.reply('/view', {...paused, computerStatus: 'playing'});
  assert.ok(ui.id('game.header'));
});

const nova = {name: 'nova', joined: 1};
const rival = {...waiting.players[0], name: 'nova', color: 'green', isActive: false};
const named = (...names: Array<string>) => names.map(name => ({name, label: name}));
const computer = {name: 'Atlas · Easy CPU', computer: 'easy', joined: 1};
const ended = (...rows: Array<[name: string, points: number]>) =>
  ({...here, phase: 'end', result: rows.map(([name, points], i) => ({name, label: name, points, rank: i + 1}))});
const points = (total: number) => ({victoryPointsBreakdown: {total, terraformRating: total, milestones: 0, awards: 0, greenery: 0, city: 0, victoryPoints: 0}});
const final = (luna: number, sol: number) => ({...waiting, game: {...waiting.game, phase: 'end'},
  players: [{...waiting.players[0], ...points(luna)}, {...waiting.players[1], ...points(sol)}]});

for (const {change, row, view, told} of [
  {change: 'a computer that plays on', told: /Computer turn paused/, row: {...here, names: [here.names[0], computer], waits: [], computerStatus: 'paused'},
    view: {...waiting, computerStatus: 'playing', players: [{...waiting.players[0], ...computer}, waiting.players[1]]}},
  {change: 'another player to wait for', told: /Waiting for luna/, row: {...here, names: [...here.names, nova], waits: named('luna')},
    view: {...waiting, players: [{...waiting.players[0], timeTaken: {total: 5}}, waiting.players[1], {...rival, timeTaken: {total: 5, since: 9}}]}},
  {change: 'another player to wait for, from an older service,', told: /Waiting for luna/, row: {...here, names: [...here.names, nova], waiting: 'luna'},
    view: {...waiting, players: [{...waiting.players[0], isActive: false}, waiting.players[1], rival]}},
  {change: 'a game that was put back', told: /won|VP/, row: ended(['luna', 20], ['sol', 18]), view: before},
  {change: 'another ending', told: /luna won/, row: ended(['luna', 20], ['sol', 18]), view: final(20, 21)},
]) {
  test('Back tells nothing that the game on screen has just shown to be over: ' + change.replace(/,$/, ''), async t => {
    const ui = await app(t, {...home, games: [row]});
    if (row.phase === 'end') await ui.press(ui.id('lobby.finished'));
    assert.match(ui.text(), told);
    await ui.open(view);
    if (view.game.phase !== 'end') ui.take('/changes');
    await ui.press(ui.button('Back to games'));
    await ui.run(() => ui.take('/home').fail());
    if (view.game.phase === 'end' && !ui.get('[aria-label^="Open First,"]')) await ui.press(ui.id('lobby.finished'));
    assert.ok(ui.get('[aria-label^="Open First,"]'));
    assert.doesNotMatch(ui.text(), told);
  });
}

test('Back tells nothing of an older wait after a kept game has been read again', async t => {
  const row = {...here, waits: named('luna')};
  const ui = await app(t, {...home, games: [row]});
  await ui.open(waiting);
  ui.take('/changes');
  await ui.press(ui.button('Back to games'));
  await ui.reply('/home', {...home, games: [row]});
  ui.take('/changes');
  await ui.press(ui.get('[aria-label^="Open First,"]'));
  await ui.reply('/view', {...waiting, marker: '8:2:v2'});
  ui.take('/changes');
  await ui.press(ui.button('Back to games'));
  assert.doesNotMatch(ui.text(), /Waiting for luna/);
});

for (const {change, row, view, later, opens} of [
  {change: 'the same wait', opens: true, row: {...here, names: [...here.names, nova], waits: named('luna')}, later: {},
    view: {...waiting, players: [{...waiting.players[0], timeTaken: {total: 5, since: 9}}, waiting.players[1], {...rival, timeTaken: {total: 5}}]}},
  {change: 'another wait', opens: false, row: {...here, names: [...here.names, nova], waits: named('luna')}, later: {waits: named('nova')},
    view: {...waiting, players: [{...waiting.players[0], timeTaken: {total: 5, since: 9}}, waiting.players[1], {...rival, timeTaken: {total: 5}}]}},
  {change: 'the same ending', opens: true, row: ended(['luna', 20], ['sol', 18]), later: {}, view: final(20, 18)},
  {change: 'other points', opens: false, row: ended(['luna', 20], ['sol', 18]), later: ended(['luna', 20], ['sol', 19]), view: final(20, 18)},
  {change: 'another winner', opens: false, row: ended(['luna', 20], ['sol', 18]), later: ended(['sol', 21], ['luna', 20]), view: final(20, 18)},
]) {
  test('a kept game ' + (opens ? 'opens at once' : 'loads as usual') + ' when the list tells of ' + change, async t => {
    const ui = await app(t, {...home, games: [row]});
    const ending = row.phase === 'end';
    if (ending) await ui.press(ui.id('lobby.finished'));
    await ui.open(view);
    if (!ending) ui.take('/changes');
    await ui.press(ui.button('Back to games'));
    await ui.reply('/home', {...home, games: [{...row, ...later}]});
    ui.take('/changes');
    if (ending) await ui.press(ui.id('lobby.finished'));
    await ui.press(ui.get('[aria-label^="Open First,"]'));
    assert.equal(!!ui.id('game.header'), opens);
  });
}
