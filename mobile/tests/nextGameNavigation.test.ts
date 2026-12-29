import assert from 'node:assert/strict';
import {test, type TestContext} from 'node:test';
import {native} from './draw.ts';
import {SessionDrafts} from '../src/turnDraft.ts';
import {app, before, destination, here, home, next, waiting} from './nextGameApp.ts';

const {listeners, alerts} = globalThis as typeof globalThis & {
  listeners: Set<(state: string) => void>;
  alerts: {open: (table: string) => void};
};
const third = {...next, id: 'three', title: 'Third'};
const several = {...home, games: [here, next, third]};
const stages = [
  {name: 'lobby', path: '/home', body: {}, data: home},
  {name: 'destination', path: '/view', body: {id: next.id, supportsStackRanking: true}, data: destination},
  {name: 'source', path: '/view', body: {id: here.id, supportsStackRanking: true}, data: waiting},
];

async function confirmed(t: TestContext, view: object = waiting) {
  const ui = await app(t);
  await ui.open();
  const move = await ui.submit();
  await ui.run(() => move.reply(view));
  function watch(marker = waiting.marker) {
    const check = ui.take('/changes');
    assert.deepEqual(check.body, {id: here.id, marker});
    assert.ok(!check.signal.aborted);
    return check;
  }
  function usable() {
    assert.equal(ui.calls.length, 0);
    assert.ok(!Reflect.get(native(ui.id('tab.3')), 'disabled'));
    assert.doesNotMatch(ui.main.innerHTML, /terra|Second|Gain plants|Take plants|Checking games|Welcome back/);
    assert.ok(!ui.get('[data-role="alert"]'));
  }
  return {...ui, watch, usable, initial: watch()};
}

function capturePress(button: HTMLElement) {
  const press = Reflect.get(native(button), 'onPress');
  return () => press({nativeEvent: {timestamp: Date.now() + 100000}});
}

async function checking(t: TestContext, index: number, view?: object, lobby = home) {
  const ui = await confirmed(t, view);
  await ui.reply('/home', lobby);
  const go = ui.button('Next game');
  const repeat = capturePress(go);
  await ui.press(go);
  assert.ok(ui.initial.signal.aborted);
  const reads = stages.map(stage => {
    const read = ui.take(stage.path);
    assert.deepEqual(read.body, stage.body);
    return read;
  });
  for (const [i, {data}] of stages.slice(0, index).entries()) await ui.run(() => reads[i].reply(data === home ? lobby : data));
  const pending = reads[index];
  assert.equal(ui.calls.length, 0);
  assert.ok(Reflect.get(native(ui.id('tab.3')), 'disabled'));
  assert.doesNotMatch(ui.main.innerHTML, /terra|Second|Gain plants|Take plants/);
  return {...ui, repeat, pending, reads};
}

for (const [index, stage] of stages.entries()) {
  for (const tab of ['Mars', 'Cards']) {
    test(tab + ' and return revoke the ' + stage.name + ' even if abort is ignored', async t => {
      const {press, button, id, run, reply, pending, watch, usable, repeat} = await checking(t, index);
      await press(tab === 'Mars' ? button(tab) : id('tab.2'));
      assert.ok(pending.signal.aborted);
      assert.ok(!id('next.row'));
      const resumed = watch();
      usable();
      await press(id('tab.0'));
      assert.ok(!button('Next game'));
      await reply('/home', several);
      await run(() => pending.reply(stage.data, tab === 'Mars' ? 200 : 401));
      await run(repeat);
      assert.ok(!resumed.signal.aborted);
      assert.ok(button('Your move in 2 games'));
      usable();
    });
  }

  test(stage.name + ' failure keeps Retry local and never opens a game', async t => {
    const {press, button, run, pending, take, reply, watch, usable, text} = await checking(t, index);
    await run(() => pending.reply({message: 'Second unavailable'}, 503));
    const source = stage.data === waiting;
    assert.equal(!!button('Updates delayed. Retry'), source);
    const recovery = source ? take('/view') : watch();
    usable();
    await press(button('Retry'));
    if (source) {
      assert.deepEqual(recovery.body, {id: here.id, supportsStackRanking: true});
      assert.ok(recovery.signal.aborted);
      await reply('/view', waiting);
      watch();
    } else {
      assert.ok(!recovery.signal.aborted);
    }
    await reply('/home', home);
    assert.ok(button('Next game'));
    assert.match(text(), /luna’s turn/);
    usable();
  });

  test('current 401 at ' + stage.name + ' expires the session', async t => {
    const {pending, run, text, calls} = await checking(t, index);
    await run(() => pending.reply({message: 'Expired'}, 401));
    assert.match(text(), /Welcome back/);
    assert.equal(calls.length, 0);
  });
}

test('source Retry stays available after repeated failures and disabled while rechecking', async t => {
  const {pending, run, reply, press, button, announcements, watch} = await checking(t, 2);
  await run(() => pending.reply({}, 503));
  await reply('/view', {}, 503);
  assert.ok(button('Retry'));
  assert.deepEqual(announcements, ['Couldn’t check this game.']);
  await press(button('Retry'));
  assert.ok(button('Checking games…'));
  assert.ok(Reflect.get(native(button('Next game')), 'disabled'));
  await reply('/view', {}, 503);
  assert.ok(button('Retry'));
  await press(button('Retry'));
  await reply('/view', waiting);
  watch();
  await reply('/home', home);
  assert.ok(button('Next game'));
});

test('a source Retry from an earlier Turn cannot interrupt recovery after returning', async t => {
  const {press, button, id, pending, run, take, watch, reply, usable} = await checking(t, 2);
  await run(() => pending.reply({}, 503));
  const recovery = take('/view');
  const retry = button('Retry');
  await press(button('Cards'));
  await press(id('tab.0'));
  await press(retry);
  assert.ok(!recovery.signal.aborted);
  await run(() => recovery.reply(waiting));
  watch();
  await reply('/home', home);
  assert.ok(button('Next game'));
  usable();
});

test('an obsolete last reply and a repeated tap cannot disturb a newer check', async t => {
  const {press, id, button, pending, run, reply, watch, take, calls, usable} = await checking(t, 2);
  await press(id('tab.1'));
  const resumed = watch();
  await press(id('tab.0'));
  await reply('/home', home);
  const go = button('Next game');
  const repeat = capturePress(go);
  await press(go);
  const latest = take('/home');
  assert.ok(resumed.signal.aborted);
  await run(repeat);
  await run(() => pending.reply(waiting));
  assert.ok(!latest.signal.aborted);
  assert.ok(button('Checking games…'));
  assert.deepEqual(calls.map(call => call.path), ['/view', '/view']);
  await run(() => latest.reply({...home, games: [here]}));
  watch();
  assert.ok(!id('next.row'));
  usable();
});

test('a Recap card sheet cancels the last read until the sheet closes', async t => {
  const recap = {entries: [{text: 'Mine', parts: [{text: 'Mine', card: 'Mine'}]}]};
  const {press, button, id, pending, run, watch, reply, usable} = await checking(t, 2, {...waiting, recap});
  await press(button('Mine'));
  assert.ok(pending.signal.aborted);
  assert.ok(!id('next.row'));
  const resumed = watch();
  await run(() => pending.reply(waiting));
  await press(button('Close details'));
  await reply('/home', home);
  assert.ok(button('Next game'));
  assert.ok(!resumed.signal.aborted);
  usable();
});

test('Back during the last read and reopening the same table revoke the previous visit', async t => {
  const {press, button, pending, run, reply, open, submit, watch, usable, repeat} = await checking(t, 2);
  await press(button('Back to games'));
  assert.ok(pending.signal.aborted);
  await reply('/home', home);
  await open();
  const move = await submit();
  await run(() => move.reply(waiting));
  watch();
  await reply('/home', home);
  await run(repeat);
  await run(() => pending.reply(waiting));
  assert.ok(button('Next game'));
  usable();
});

test('focus loss cancels a tap and resume catches up without requalifying', async t => {
  const {pending, run, reply, watch, usable, id, calls} = await checking(t, 1);
  await run(() => listeners.forEach(fn => fn('inactive')));
  assert.ok(pending.signal.aborted);
  assert.equal(calls.length, 0);
  await run(() => listeners.forEach(fn => fn('active')));
  await reply('/view', waiting);
  watch();
  await run(() => pending.reply({}, 401));
  assert.ok(!id('next.row'));
  usable();
});

test('an alert queued during a move cancels the normal post-move watch without counting games', async t => {
  const {open, submit, run, calls, take, reply, id} = await app(t);
  await open();
  const move = await submit();
  await run(() => alerts.open(here.id));
  assert.equal(calls.length, 0);
  await run(() => move.reply(waiting));
  const watch = take('/changes');
  assert.deepEqual(watch.body, {id: here.id, marker: waiting.marker});
  assert.ok(watch.signal.aborted);
  await reply('/home', home);
  await reply('/view', waiting);
  assert.ok(!take('/changes').signal.aborted);
  assert.ok(!id('next.row'));
  assert.equal(calls.length, 0);
});

test('a failed alert arriving during a submission cannot revive the accepted wait', async t => {
  const {open, submit, run, calls, take, reply, id, text} = await app(t);
  await open();
  const move = await submit();
  await run(() => alerts.open(next.id));
  await run(() => move.reply(waiting));
  assert.ok(take('/changes').signal.aborted);
  await reply('/home', {}, 503);
  take('/view');
  assert.ok(!take('/changes').signal.aborted);
  assert.match(text(), /luna’s turn/);
  assert.ok(!id('next.row'));
  assert.equal(calls.length, 0);
});

test('a delayed Retry from the previous visit cannot run after repeated read failures', async t => {
  const {open, press, button, run, calls, reply, take} = await app(t);
  await open(waiting);
  await reply('/changes', {}, 503);
  const retained = capturePress(button('Updates delayed. Retry'));
  await press(button('Back to games'));
  await reply('/home', home);
  await open(destination, next.title);
  await reply('/changes', {}, 503);
  await run(() => t.mock.timers.tick(1000));
  await reply('/view', {}, 503);
  await run(retained);
  assert.equal(calls.length, 0);
  await press(button('Updates delayed. Retry'));
  assert.deepEqual(take('/view').body, {id: next.id, supportsStackRanking: true});
});

test('overlapping alerts supersede a tap and open only the latest requested table', async t => {
  const {pending, run, take, watch, usable, id} = await checking(t, 2);
  await run(() => {
    alerts.open(next.id);
    alerts.open(here.id);
  });
  assert.ok(pending.signal.aborted);
  await run(() => take('/home').reply(home));
  const view = take('/view');
  assert.deepEqual(view.body, {id: here.id, supportsStackRanking: true});
  await run(() => view.reply(waiting));
  watch();
  await run(() => pending.reply(waiting));
  assert.ok(!id('next.row'));
  usable();
});

test('signing out ignores an obsolete count even on a 401', async t => {
  const {press, button, take, reply, run, calls, text} = await confirmed(t);
  const count = take('/home');
  await press(button('Back to games'));
  assert.ok(count.signal.aborted);
  await reply('/home', home);
  const lobby = take('/changes');
  await press(button('Settings'));
  assert.ok(lobby.signal.aborted);
  await press(button('Sign out'));
  await reply('/logout', {});
  await run(() => count.reply({message: 'Expired'}, 401));
  assert.match(text(), /Welcome back/);
  assert.doesNotMatch(text(), /Expired/);
  assert.equal(calls.length, 0);
});

test('a replaced account keeps its own watch when a previous switch returns 401', async t => {
  const {run, pending, reply, take, calls, id} = await checking(t, 2);
  await run(() => alerts.open(here.id));
  assert.ok(pending.signal.aborted);
  const player = {...waiting.thisPlayer, name: 'nova'};
  await reply('/home', {...home, name: player.name, games: [{...here, host: player.name,
    names: [{name: player.name, joined: 1}, here.names[1]]}]});
  take('/view');
  await reply('/view', {...waiting, thisPlayer: player, players: [waiting.players[0], player]});
  const check = take('/changes');
  await run(() => pending.reply({}, 401));
  assert.ok(!check.signal.aborted);
  assert.match(id('seat.red').getAttribute('aria-label') ?? '', /^nova \(you\)/);
  assert.ok(!id('next.row'));
  assert.equal(calls.length, 0);
});

test('idle counts refresh after zero or failure and expire while checking, with only one watch', async t => {
  const {initial, run, reply, take, calls, button, usable, id} = await confirmed(t);
  let check = initial;
  const idle = async () => {
    for (let i = 0; i < 9; i++) {
      await run(() => t.mock.timers.tick(10000));
      if (i === 8) break;
      assert.equal(calls.length, 0);
      assert.ok(!check.signal.aborted);
      await run(() => check.reply({changed: false}));
      check = take('/changes');
    }
    assert.ok(!check.signal.aborted);
    assert.deepEqual(check.body, {id: here.id, marker: waiting.marker});
    assert.deepEqual(calls.map(c => c.path), ['/home']);
    assert.ok(!id('next.row'));
  };
  await reply('/home', {...home, games: [here]});
  assert.ok(!id('next.row'));
  await idle();
  await reply('/home', home);
  assert.ok(button('Your move in 1 game'));
  await idle();
  await reply('/home', {message: 'Second'}, 503);
  assert.ok(!id('next.row') && !button('Updates delayed. Retry'));
  usable();
  await idle();
  await reply('/home', several);
  assert.ok(button('Your move in 2 games'));
  usable();
});

test('only the latest source update can count, even when an earlier count returns 401', async t => {
  const {initial, watch, run, take, reply, button, usable, id, press} = await confirmed(t);
  const old = take('/home');
  await run(() => initial.reply({changed: true}));
  assert.ok(old.signal.aborted);
  const updated = {...waiting, marker: '8:2:v2'};
  await reply('/view', updated);
  const check = watch(updated.marker);
  await reply('/home', several);
  await run(() => old.reply({}, 401));
  assert.ok(button('Your move in 2 games'));
  const stale = button('Next game');
  await run(() => check.reply({changed: true}));
  assert.ok(!id('next.row'));
  await reply('/view', before);
  watch(before.marker);
  await press(stale);
  assert.ok(id('turn.submit') && !id('next.row'));
  usable();
});

test('pull to refresh replaces an unfinished count and ignores a late success', async t => {
  const {initial, watch, run, take, reply, button, usable} = await confirmed(t);
  const old = take('/home');
  const scroll = button('Recent activity').parentElement!.parentElement!;
  await run(() => Reflect.get(native(scroll), 'refreshControl').props.onRefresh());
  assert.ok(initial.signal.aborted && old.signal.aborted);
  await reply('/view', waiting);
  watch();
  await reply('/home', home);
  await run(() => old.reply(several));
  assert.ok(button('Your move in 1 game'));
  usable();
});

for (const interruption of ['Cards refresh', 'watch failure', 'count failure']) {
  test('the waiting list keeps its range without a stale action during ' + interruption, async t => {
    const {initial, watch, run, reply, button, press, id, usable} = await confirmed(t);
    await reply('/home', home);
    const stale = button('Next game');
    const margin = () => native(button('Recent activity').parentElement!.parentElement!).style.marginBottom;
    const reserved = margin();
    assert.ok(reserved > 0);
    if (interruption === 'Cards refresh') {
      await press(id('tab.2'));
      await run(() => Reflect.get(native(id('cards.scroll')), 'refreshControl').props.onRefresh());
      assert.ok(initial.signal.aborted);
    } else if (interruption === 'watch failure') {
      await run(() => initial.reply({}, 503));
      assert.ok(button('Updates delayed. Retry'));
      await run(() => t.mock.timers.tick(1000));
    } else {
      await press(id('tab.2'));
      await press(id('tab.0'));
      await reply('/home', {}, 503);
    }
    await press(stale);
    assert.ok(!id('next.row'));
    assert.equal(margin(), reserved);
    if (interruption === 'count failure') {
      await press(id('tab.2'));
    } else {
      await reply('/view', waiting);
      watch();
    }
    if (interruption !== 'watch failure') await press(id('tab.0'));
    assert.equal(margin(), reserved);
    await reply('/home', home);
    assert.ok(button('Next game'));
    assert.equal(margin(), reserved);
    usable();
  });
}

test('expiration during the current count stops the game watch', async t => {
  const {initial, reply, text, calls} = await confirmed(t);
  await reply('/home', {message: 'Session expired'}, 401);
  assert.ok(initial.signal.aborted);
  assert.match(text(), /Welcome back/);
  assert.equal(calls.length, 0);
});

for (const index of [0]) {
  test(stages[index].name + ' removes the row when the queue empties', async t => {
    const {pending, run, watch, id, usable} = await checking(t, index);
    await run(() => pending.reply({...home, games: [here]}));
    watch();
    assert.ok(!id('next.row'));
    usable();
  });
}

test('Next game stays anchored above the tabs while checking and after the order changes', async t => {
  const {reply, button, press, id, get, watch, usable} = await confirmed(t);
  await reply('/home', home);
  const bottom = native(id('next.row')).style.bottom;
  assert.ok(bottom > 0);
  const anchor = () => {
    const row = native(id('next.row')).style;
    const action = native(button('Next game')).style;
    assert.equal(row.bottom, bottom);
    return action.alignSelf ?? row.alignItems;
  };
  const ready = anchor();
  await press(button('Next game'));
  const checking = anchor();
  await reply('/home', {...home, games: [here, third]});
  watch();
  assert.ok(get('[aria-label^="Order changed"]'));
  assert.deepEqual([ready, checking, anchor()], ['flex-end', 'flex-end', 'flex-end']);
  usable();
});

for (const [index, lobby, games, count] of [
  [0, home, [here, third], '1 game'],
  [0, several, [here, third, next], '2 games'],
  [0, home, [here, third, next], '2 games'],
] as const) {
  test(stages[index].name + ' replacement from ' + (lobby.games.length - 1) + ' to ' + count + ' requires another tap', async t => {
    const {pending, watch, run, press, button, reply, take, usable, calls, get, text, announcements} =
      await checking(t, index, waiting, lobby);
    const replacement = {...home, games};
    await run(() => pending.reply(replacement));
    const resumed = watch();
    const label = 'Order changed. Tap again.\nYour move in ' + count;
    const message = get('[aria-label^="Order changed"]');
    assert.equal(text(message), label);
    assert.equal(message.getAttribute('aria-label'), label);
    assert.deepEqual(announcements, [label]);
    usable();
    await press(button('Next game'));
    assert.ok(resumed.signal.aborted);
    await reply('/home', replacement);
    const view = take('/view');
    assert.deepEqual(view.body, {id: third.id, supportsStackRanking: true});
    await run(() => view.reply(destination));
    await reply('/view', waiting);
    assert.deepEqual(take('/changes').body, {id: third.id, marker: destination.marker});
    assert.equal(calls.length, 0);
  });
}

test('an immediate source refresh preserves the reorder instruction until a new tap', async t => {
  const {pending, run, watch, reply, button, press, take, get, announcements} = await checking(t, 0);
  const replacement = {...home, games: [here, third]};
  await run(() => pending.reply(replacement));
  await run(() => watch().reply({changed: true}));
  await reply('/view', {...waiting, marker: '8:2:v2'});
  watch('8:2:v2');
  await reply('/home', replacement);
  const label = 'Order changed. Tap again.\nYour move in 1 game';
  assert.equal(get('[aria-label^="Order changed"]').getAttribute('aria-label'), label);
  assert.deepEqual(announcements, [label]);
  await press(button('Next game'));
  await reply('/home', replacement);
  assert.deepEqual(take('/view').body, {id: third.id, supportsStackRanking: true});
});

for (const reason of ['empty', 'blocked']) {
  test('a new offer drops the reorder instruction after the queue becomes ' + reason, async t => {
    const {pending, run, watch, reply, button, press, id, get, announcements} = await checking(t, 0);
    const replacement = {...home, games: [here, third]};
    await run(() => pending.reply(replacement));
    const current = watch();
    assert.ok(get('[aria-label^="Order changed"]'));
    if (reason === 'blocked') t.mock.method(SessionDrafts.prototype, 'canSwitch', () => false, {times: 1});
    for (const data of [reason === 'blocked' ? replacement : {...home, games: [here]}, home]) {
      await press(id('tab.2'));
      await press(id('tab.0'));
      await reply('/home', data);
      assert.equal(!!id('next.row'), data === home);
    }
    assert.ok(button('Your move in 1 game'));
    assert.equal(announcements.length, 1);
    assert.ok(!current.signal.aborted);
  });
}

test('a paused computer at the destination needs a deliberate retry', async t => {
  let now = 20;
  t.mock.method(performance, 'now', () => now);
  const {pending, reads, run, button, press, take, advanceInput, calls} = await checking(t, 1);
  await run(() => pending.reply({...destination, computerStatus: 'paused'}));
  now += 1000;
  await run(() => reads[2].reply(waiting));
  take('/changes');
  const retry = native(button('Retry computer turn'));
  const fire = (handler: string, event: object) => run(() => Reflect.get(retry, handler)({nativeEvent: event}));
  await fire('onPress', {timestamp: advanceInput(1100), pageX: 30, pageY: 70});
  assert.equal(calls.length, 0);
  await fire('onPressIn', {timeStamp: advanceInput(100), key: ' '});
  now += 600;
  await fire('onPress', {timeStamp: advanceInput(400), detail: 0});
  assert.equal(calls.length, 0);
  await press(button('Retry computer turn'));
  assert.deepEqual(take('/retry-computer').body, {id: next.id, marker: destination.marker});
  assert.equal(calls.length, 0);
});

for (const retry of [false, true]) {
  test((retry ? 'Retry' : 'a passive count') + ' refreshes a newly owed source while the watch is pending', async t => {
    const {reply, initial, watch, take, button, press, run, id, usable} = await confirmed(t);
    let check = initial;
    if (retry) {
      await reply('/home', home);
      await press(button('Next game'));
      await reply('/home', {}, 503);
      check = watch();
      await press(button('Retry'));
    }
    await reply('/home', {...home, games: [{...here, turn: true}, next]});
    assert.ok(check.signal.aborted);
    const update = take('/view');
    assert.deepEqual(update.body, {id: here.id, supportsStackRanking: true});
    await run(() => update.reply(before));
    watch(before.marker);
    assert.ok(id('turn.submit') && !id('next.row'));
    usable();
  });
}

test('an alert can replace a pending source catch-up without rechecking the wrong seat', async t => {
  const {reply, run, take, calls, id} = await confirmed(t);
  await reply('/home', {...home, games: [{...here, turn: true}, next]});
  const read = take('/view');
  await run(() => alerts.open(next.id));
  assert.ok(read.signal.aborted);
  await reply('/home', home);
  await reply('/view', destination);
  assert.deepEqual(take('/changes').body, {id: next.id, marker: destination.marker});
  await run(() => read.reply({}, 401));
  assert.ok(id('seat.green'));
  assert.equal(calls.length, 0);
});

for (const via of ['watch', 'passive count']) {
  test('a tap aimed at Next game cannot submit a new decision from the ' + via, async t => {
    let now = 100;
    t.mock.method(performance, 'now', () => now);
    const {initial, run, take, reply, watch, id, button, calls, advanceInput} = await confirmed(t);
    if (via === 'watch') {
      await reply('/home', home);
      assert.ok(button('Next game'));
      await run(() => initial.reply({changed: true}));
    } else {
      await reply('/home', {...home, games: [{...here, turn: true}, next]});
    }
    now += 1200;
    const commit = advanceInput(1200);
    await reply('/view', before);
    const resumed = watch(before.marker);
    const submit = Reflect.get(native(id('turn.submit')), 'onPress');
    const fire = (ms: number) => run(() => submit({nativeEvent: {timestamp: commit + ms, pageX: 300, pageY: 570}}));
    await fire(349);
    assert.equal(calls.length, 0);
    assert.ok(!resumed.signal.aborted);
    await fire(350);
    assert.deepEqual(take('/move').body, {id: here.id, requestId: before.requestId, action: {type: 'option'}});
    assert.equal(calls.length, 0);
  });
}

for (const via of ['Next game', 'lobby Retry', 'source Retry']) {
  test('a slow return to the source decision renews the submit guard via ' + via, async t => {
    let now = 10;
    t.mock.method(performance, 'now', () => now);
    const {button, run, reply, watch, id, usable, press, advanceInput, take} = await confirmed(t);
    await reply('/home', home);
    await press(button('Next game'));
    if (via === 'source Retry') {
      await reply('/home', home);
      await reply('/view', destination);
      await reply('/view', {}, 503);
      const read = take('/view');
      await press(button('Retry'));
      assert.ok(read.signal.aborted);
    } else {
      if (via === 'lobby Retry') {
        await reply('/home', {}, 503);
        watch();
        await press(button('Retry'));
      }
      await reply('/home', {...home, games: [{...here, turn: true}, next]});
    }
    if (via === 'Next game') take('/view');
    now += 1500;
    await reply('/view', before);
    const resumed = watch(before.marker);
    await run(() => Reflect.get(native(id('turn.submit')), 'onPress')({
      nativeEvent: {timestamp: advanceInput(1600), pageX: 310, pageY: 535},
    }));
    assert.ok(!resumed.signal.aborted);
    usable();
  });
}

for (const index of [0, 2]) {
  test('a delayed choice here takes priority at ' + stages[index].name, async t => {
    const {pending, reads, run, id, watch, usable, main} = await checking(t, index);
    let source = pending;
    if (index !== 2) {
      await run(() => pending.reply({...home, games: [{...here, turn: true}, third]}));
      source = reads[2];
    }
    assert.deepEqual(source.body, {id: here.id, supportsStackRanking: true});
    assert.doesNotMatch(main.innerHTML, /terra|Second|Gain plants|Take plants/);
    await run(() => source.reply({...before, marker: '9:2:v2', requestId: 'renewed'}));
    watch('9:2:v2');
    assert.ok(id('turn.submit') && !id('next.row'));
    assert.ok(!Reflect.get(native(id('turn.submit')), 'disabled'));
    usable();
  });
}

for (const lost of [true, false]) {
  test((lost ? 'a lost reply' : 'a conflict') + ' cannot qualify the recovered wait', async t => {
    const {open, submit, run, take, reply, id, calls, text} = await app(t);
    await open();
    const move = await submit();
    if (lost) {
      await run(() => t.mock.timers.tick(25000));
      assert.ok(move.signal.aborted);
      assert.ok(id('turn.refresh'));
    } else {
      await run(() => move.reply({}, 409));
    }
    const recovery = take('/view');
    assert.deepEqual(recovery.body, {id: here.id, supportsStackRanking: true});
    await run(() => recovery.reply(waiting));
    if (lost) await run(() => move.reply(waiting));
    assert.match(text(), /decision changed/);
    assert.match(text(), /luna’s turn/);
    assert.ok(!id('next.row'));
    assert.deepEqual(take('/changes').body, {id: here.id, marker: waiting.marker});
    assert.equal(calls.length, 0);
  });
}
