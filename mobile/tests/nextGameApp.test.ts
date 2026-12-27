import assert from 'node:assert/strict';
import {test} from 'node:test';
import {measure, native} from './draw.ts';
import {app, destination, here, home, next, waiting} from './nextGameApp.ts';

for (const feedback of [false, true]) {
  test('only a tap opens the verified table after confirmation, feedback ' + feedback, async t => {
    const {calls, run, take, reply, open, submit, button, press, id, main, text} = await app(t, {...home, pilot: feedback});
    await open();
    const move = await submit();
    assert.deepEqual(move.body, {id: here.id, requestId: 'gain', action: {type: 'option'}});
    assert.equal(calls.length, 0);
    await run(() => move.reply(waiting));
    const watch = take('/changes');
    assert.deepEqual(watch.body, {id: here.id, marker: waiting.marker});
    assert.equal(!!id('move.resources'), feedback);
    assert.match(text(), /luna’s turn/);
    assert.ok(!button('Next game'));
    const games = feedback ? [here, next, {...next, id: 'three'}, {...next, id: 'four'}] : home.games;
    await reply('/home', {...home, games});
    const label = feedback ? 'Your move in 3 games' : 'Your move in 1 game';
    assert.ok(text().includes(label));
    assert.ok(button(label));
    assert.ok(button('Cards') && button('Mars') && button('Recent activity'));
    assert.ok(!watch.signal.aborted);
    assert.equal(calls.length, 0);
    const go = button('Next game');
    assert.ok(go.querySelector('[data-icon="arrow-forward"]'));
    assert.ok(native(go).style.minHeight >= 44);
    const row = id('next.row');
    await run(() => measure(row, 343, 78));
    const scroll = button('Recent activity').parentElement!.parentElement!;
    const inset = Object.assign({}, ...Reflect.get(native(scroll), 'contentContainerStyle')).paddingBottom;
    const margin = native(scroll).style.marginBottom;
    assert.ok(margin >= native(row).style.bottom + 78);
    assert.ok(inset + margin >= native(row).style.bottom + 78);
    await press(go);
    assert.ok(watch.signal.aborted);
    for (const [path, body, data] of [
      ['/home', {}, home], ['/view', {id: next.id}, destination], ['/view', {id: here.id}, waiting], ['/home', {}, home],
    ] as const) {
      assert.equal(calls.length, 1);
      assert.deepEqual(calls[0].body, body);
      assert.doesNotMatch(main.innerHTML, /terra|Second|Gain plants|Take plants/);
      assert.match(text(), /Checking/);
      assert.ok(button('Next game') === go);
      assert.ok(Reflect.get(native(go), 'disabled'));
      assert.ok(Reflect.get(native(go), 'accessibilityState').disabled);
      await reply(path, data);
    }
    assert.deepEqual(take('/changes').body, {id: next.id, marker: destination.marker});
    assert.equal(calls.length, 0);
    assert.ok(id('seat.green') && id('turn.submit'));
    assert.match(text(), /terra/);
    assert.ok(!button('Next game') && !id('move.resources'));
    await press(button('Back to games'));
    await reply('/home', home);
    assert.ok(id('lobby.open'));
  });
}

test('a new Turn cannot count the previous view while its replacement is loading', async t => {
  const {calls, open, submit, run, take, reply, press, button, id} = await app(t);
  await open();
  const move = await submit();
  await run(() => move.reply(waiting));
  const watch = take('/changes');
  await reply('/home', home);
  assert.ok(button('Next game'));
  await run(() => watch.reply({changed: true}));
  assert.ok(!button('Next game'));
  await press(button('Cards'));
  await press(id('tab.0'));
  assert.deepEqual(calls.map(c => c.path), ['/view']);
  await reply('/view', {...waiting, marker: '8:2:v2'});
  assert.deepEqual(calls.map(c => c.path), ['/changes', '/home']);
});

test('the waiting row keeps a read-only retry available while this game is delayed', async t => {
  const {open, submit, run, take, reply, press, button, id, text} = await app(t);
  await open();
  const move = await submit();
  await run(() => move.reply(waiting));
  take('/changes');
  await reply('/home', home);
  await press(button('Next game'));
  await reply('/home', home);
  await reply('/view', destination);
  await reply('/view', {}, 503);
  assert.ok(button('Updates delayed. Retry'));
  assert.ok(id('next.row'));
  assert.match(text(id('next.row')), /Retry/);
  assert.ok(!button('Next game'));
});

for (const status of [0, 400]) {
  test('a refresh cannot qualify a wait after ' + (status ? 'a rejected move' : 'opening'), async t => {
    const {calls, open, submit, run, take, reply, button, text} = await app(t);
    await open();
    if (status) {
      const move = await submit();
      await run(() => move.reply({message: 'Rejected'}, status));
    }
    await run(() => take('/changes').reply({changed: true}));
    await reply('/view', waiting);
    assert.match(text(), /luna’s turn/);
    assert.ok(!button('Next game'));
    assert.deepEqual(calls.map(c => c.path), ['/changes']);
  });
}
