import assert from 'node:assert/strict';
import {test} from 'node:test';
import {mkdtemp, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {bundle} from '../cloudflare/build.mjs';
import {recapRow, turnWindow} from '../server/log.mjs';
import {presentRows, summary} from '../src/activitySummary.ts';

export function checkLog(entries, players) {
  const names = Object.fromEntries(players.map(p => [p.color, p.name]));
  const activity = entries.map(({generation, ordinal, kind, actor, change, ...entry}) => entry);
  for (const log of [entries, activity]) {
    const {rows} = presentRows(log, names, () => undefined);
    for (const row of rows) assert.ok(row.display, 'Unformatted row: ' + row.text);
  }
  for (const entry of entries) {
    const {generation, ordinal, kind, actor, change, ...history} = entry;
    for (const row of [entry, history]) {
      const result = summary(row, names);
      assert.ok(result, 'Unhandled public event: ' + entry.text);
      assert.doesNotMatch(result.title, /\(s\)|standard action|standard project|because of|\[ /);
      if (actor) assert.ok(!result.title.startsWith(names[actor] + ' '), entry.text);
    }
  }
}

test('every public event in a four-player computer game has a Recap and History summary', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'phone-log-'));
  t.after(() => rm(dir, {recursive: true, force: true}));
  await bundle(dir, 'test/computer-game.mjs');
  const engine = await import(join(dir, 'worker.mjs'));
  let state = engine.create(['Sol', 'Luna', 'Nova', 'Orion']);
  for (const kind of ['Corporation', 'Prelude', 'Project']) {
    const deck = state.saved[kind.toLowerCase() + 'Deck'].drawPile;
    const hands = state.saved.players.map(p => p['dealt' + kind + 'Cards']);
    const all = [...deck, ...hands.flat()].sort();
    for (const hand of hands) hand.splice(0, hand.length, ...all.splice(0, hand.length));
    deck.splice(0, deck.length, ...all);
  }
  for (let move = 0; move < 1000; move++) {
    const {views, log} = engine.inspect(state, true);
    if (views[0].game.phase === 'end') {
      const {players} = views[0];
      const rows = log.filter(e => !e.playerId && recapRow(e));
      checkLog(turnWindow(players, rows, 'history').entries, players);
      return;
    }
    const seat = views.findIndex(v => v.waitingFor && !v.waitingFor.optional);
    const [cmd] = engine.choices(engine.computerViews(state, [seat])[0], 'normal');
    state = engine.play(state, seat, cmd);
  }
  assert.fail('The game did not finish');
});
