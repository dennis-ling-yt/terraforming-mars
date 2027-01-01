import assert from 'node:assert/strict';
import {test} from 'node:test';
import {isDeepStrictEqual} from 'node:util';
import {setTimeout as delay} from 'node:timers/promises';
import {SeededRandom} from '../../../src/common/utils/Random.ts';
import {group} from './qa-group.mjs';

const names = ['west', 'east', 'south', 'north', 'middle'];

// Whole games take minutes. Run them by hand with SPEED_STEPS=100000, and other games with SPEED_SEED.
const steps = Number(process.env.SPEED_STEPS ?? 0);
const seed = Number(process.env.SPEED_SEED ?? 0.4);

// The same view always has the same version, and no other view has it.
const versions = new Map();
function checkVersion(version, name, view) {
  const text = name + '\n' + JSON.stringify(view);
  assert.equal(versions.get(text) ?? version, version);
  assert.equal(versions.get(version) ?? text, text);
  versions.set(text, version).set(version, text);
}

function same(actual, expected, title) {
  if (!isDeepStrictEqual(actual, expected)) assert.deepEqual(actual, expected, title);
}

// Read every seat's view and History through the service, and compare them with the stored game itself.
async function compare({api, fixture, id, held, keep}, title) {
  for (;;) {
    const fresh = await fixture({fresh: true});
    const answers = await Promise.all(fresh.seats.map(async ({name, reads, pages}) => reads && {
      view: await api(names.indexOf(name), 'view', {id, supportsStackRanking: true}),
      pages: await Promise.all(pages.map((_, i) => api(names.indexOf(name), 'activity', {id, generation: i + 1}))),
      update: await fixture({seat: ['/changes', name, undefined, {marker: 'any', view: true, base: held[name]?.version, supportsStackRanking: true}]}),
      again: await api(names.indexOf(name), 'view', {id, base: held[name]?.version, supportsStackRanking: true}),
    }));

    // Computers may have moved on between the two readings.
    if (!isDeepStrictEqual(await fixture({row: true}), {state: fresh.state, meta: fresh.meta})) continue;
    same(fresh.summary, fresh.expected, title);
    fresh.seats.forEach(({name, view, pages}, i) => {
      if (!answers[i]) return;
      const {version, ...rest} = answers[i].view;
      same(rest, view, title + ', ' + name);
      same(answers[i].pages, pages, title + ', History of ' + name);
      checkVersion(version, name, rest);

      // A phone that names the view it holds is told that nothing changed, or gets the new one.
      const {update, again} = answers[i];
      const known = isDeepStrictEqual(held[name]?.rest, rest);
      same(update.data, known ? {changed: false} : {changed: true, view: answers[i].view}, title);
      same(again, known ? {version} : answers[i].view, title);
      if (keep()) held[name] = {version, rest};
    });
    return fresh;
  }
}

for (const {title, people, computers = [], draft, fastMode, moves = 45} of [
  {title: 'two people', people: 2},
  {title: 'a person and two computers', people: 1, computers: ['hard', 'easy']},
  {title: 'three people and two computers in a draft', people: 3, computers: ['hard', 'normal'], draft: true},
  {title: 'two people and a computer in Stack Ranking', people: 2, computers: ['easy'], draft: 'stack'},
  {title: 'five people in Stack Ranking', people: 5, draft: 'stack', moves: 80},
  {title: 'two people and a computer in Fast mode', people: 2, computers: ['hard'], draft: 'stack', fastMode: true, moves: 80},
]) {
  for (const prepared of ['always', 'never', 'until a restart']) {
    test(title + ' always see the stored game, prepared ' + prepared, async t => {
      const {api, post} = await group(t, names.slice(0, people), 'test/speed-worker.mjs');
      const random = new SeededRandom(seed);
      const pick = list => list[Math.floor(random.next() * list.length)];
      await api(null, 'fixture', {seed, timers: prepared !== 'never'});
      const {id} = await api(0, 'create', {title, friends: names.slice(1, people), computers, draft, fastMode});
      const table = {api, id, held: {}, keep: () => random.next() < 0.6, fixture: data => api(null, 'fixture', {id, ...data})};
      await compare(table, 'created');
      for (let seat = 1; seat < people; seat++) {
        await api(seat, 'join', {id, supportsStackRanking: true});
        await compare(table, 'joined by ' + names[seat]);
      }
      let old;
      let saves = 0;
      const phases = new Set();
      for (let step = 0; step < (steps || moves);) {
        const at = 'step ' + step;
        if (prepared === 'until a restart' && random.next() < 0.3) await table.fixture({restart: true});
        if (prepared === 'always') await table.fixture({step: true});
        const {seats, expected: {phase, pending}} = await compare(table, at);
        phases.add(phase);
        assert.equal(seats[0].view.game.gameOptions.fastModeOption, !!fastMode);
        if (phase === 'end') break;
        const waiting = seats.flatMap(({reads}, i) => reads && pending[i] ? [i] : []);
        if (!waiting.length) {
          await delay(10);
          continue;
        }
        step++;
        const {name, view} = seats[pick(waiting)];
        const seat = names.indexOf(name);
        if (random.next() < 0.1) {
          await api(seat, 'mute', {id, muted: random.next() < 0.5});
          saves++;
        }
        if (old) await api(seat, 'move', {id, requestId: old, action: {type: 'option'}}, 409);
        const actions = await api(null, 'fixture', {choices: view});
        actions.unshift(...actions.splice(0, 3).sort(() => random.next() - 0.5));
        for (const action of actions) {
          const move = {id, requestId: view.requestId, action};
          if (phase === 'action' && random.next() < 0.5) {
            const preview = await post(seat, 'preview', {id, requestId: view.requestId, actions: [action]});
            if (preview.ok && !(await preview.json()).prompt) move.action = {type: 'staged', actions: [action]};
          }
          const response = await post(seat, 'move', move);
          if (response.ok) {
            const {version, ...answer} = await response.json();
            checkVersion(version, name, answer);
            old = view.requestId;
            saves++;
            break;
          }
          assert.equal(response.status, 400, at);
          await compare(table, at + ', refused');
        }
        assert.equal(old, view.requestId, at);
      }

      assert.ok(!draft || phases.has('drafting'), [...phases].join());

      // One row for each save, as before, and at most one more for its views.
      const {written, batches} = await table.fixture({count: true});
      assert.equal(written.game, 1 + people - 1 + saves + batches);
      assert.ok(written.views <= written.game);
      assert.equal(written.views > 0, prepared !== 'never');
    });
  }
}
