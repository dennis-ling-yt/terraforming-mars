// Use the real mobile encoder and HTTP routes with isolated local Worker storage.
// Only the deal and the ability to drop a committed response are test fixtures.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {group} from '../cloudflare/test/qa-group.mjs';
import {needsAction} from '../server/turns.mjs';
import {buttonTitle, decide, lossPreview} from '../src/decisions.ts';
import {selection} from './selection.mjs';

function choice(view, draft) {
  const result = decide(view, view.waitingFor, draft);
  assert.ok(result.response, result.issue);
  return result.response;
}

function playCard(view, name) {
  const index = view.waitingFor.options.findIndex(p =>
    p.type === 'projectCard' && p.cards.some(c => !c.isDisabled && c.name === name));
  assert.ok(index >= 0, name);
  return {index, children: {[index]: {cards: [name]}}};
}

function target(view, name, resource) {
  const color = view.players.find(p => p.name === name).color;
  const index = view.waitingFor.options.findIndex(p => p.loss?.target === color && p.loss.resource === resource);
  assert.ok(index >= 0, name + ' ' + resource);
  return {index};
}

for (const {size, draft} of [3, 4, 5].flatMap(size => [{size, draft: false}, {size, draft: true}])) {
  test(size + ' players through final scoring ' + (draft ? 'with' : 'without') + ' drafting', async t => {
    const names = ['sol', 'luna', 'terra', 'ares', 'atlas'].slice(0, size);
    const {api, post, users, tokens, stack} = await group(t, names);
    const {id} = await api(0, 'create', {title: 'Multiplayer', friends: names.slice(1), draft});
    const all = fn => Promise.all(names.map((_, i) => fn(i)));
    const read = () => all(i => api(i, 'view', {id}));
    const move = (v, answer) => ({id, requestId: v.requestId, action: choice(v, answer)});
    const stock = (views, resource) => views.map(v => v.thisPlayer[resource]);

    await all(async i => {
      if (i === 0) return;
      const invitation = (await api(i, 'home')).games[0];
      assert.equal(invitation.joined, false);
      await api(i, 'join', {id});
    });
    const initial = await read();
    const openings = initial.map((v, i) => {
      const answer = selection(v, v.waitingFor);
      if (i === 0) answer.children[2].cards = ['Asteroid', 'Hired Raiders'];
      return move(v, answer);
    });
    // The host loses the acknowledgement while the other players also submit.
    await all(i => api(i, 'move', openings[i], i === 0 ? 504 : 200));
    await stack.restart();
    await api(0, 'move', openings[0], 409);
    let views = await read();
    assert.ok(views.every(v => v.preludeCardsInHand.length === 2));
    assert.deepEqual(views[0].cardsInHand.map(c => c.name).sort(), ['Asteroid', 'Hired Raiders']);
    assert.ok(views.slice(1).every(v => v.cardsInHand.length === 0));
    let moves = size;
    while (views[0].game.phase === 'preludes') {
      assert.ok(moves < 4 * size + 5, 'Prelude sequence did not finish');
      const i = views.findIndex(needsAction);
      assert.ok(i >= 0);
      const v = views[i];
      await api(i, 'move', move(v, selection(v, v.waitingFor)));
      moves++;
      views = await read();
    }
    assert.equal(views[0].game.oceans, 2);
    assert.deepEqual(stock(views, 'plants').slice(1, 3), [3, 2]);

    // Resume a nested effect with multiple eligible victims after a lost reply.
    const asteroid = move(views[0], playCard(views[0], 'Asteroid'));
    await api(0, 'move', asteroid, 504);
    await stack.restart();
    await api(0, 'move', asteroid, 409);
    views = await read();
    assert.equal(views[0].waitingFor.sourceCard, 'Asteroid');
    const remove = target(views[0], 'terra', 'plants');
    assert.equal(buttonTitle(views[0].waitingFor, remove, views[0]), 'Remove 2 plants from terra');
    assert.equal(lossPreview(views[0].waitingFor.options[remove.index], views[0]), '2 plants → 0');
    const plants = stock(views, 'plants');
    plants[2] = 0;
    await api(0, 'move', move(views[0], remove));
    views = await read();
    assert.deepEqual(stock(views, 'plants'), plants);
    await api(0, 'move', move(views[0], playCard(views[0], 'Hired Raiders')));
    views = await read();
    assert.equal(views[0].waitingFor.sourceCard, 'Hired Raiders');

    // Two devices on the same account choose different targets at the same time.
    const device = tokens.length;
    tokens.push((await api(null, 'login', users[0])).token);
    const second = await api(device, 'view', {id});
    assert.equal(second.requestId, views[0].requestId);
    const steel = stock(views, 'steel');
    const attempts = [views[0], second].map((v, i) => {
      const answer = target(v, names[i + 1], 'steel');
      assert.equal(buttonTitle(v.waitingFor, answer, v), 'Steal 2 steel from ' + names[i + 1]);
      return move(v, answer);
    });
    const responses = await Promise.all([post(0, 'move', attempts[0]), post(device, 'move', attempts[1])]);
    const statuses = responses.map(r => r.status);
    await Promise.all(responses.map(r => r.json()));
    assert.deepEqual([...statuses].sort(), [200, 409]);
    steel[0] += 2;
    steel[statuses.indexOf(200) + 1] -= 2;
    await stack.restart();
    await api(device, 'move', attempts[statuses.indexOf(409)], 409);
    views = await read();
    assert.deepEqual(stock(views, 'steel'), steel);
    assert.deepEqual(views.map(needsAction), names.map((_, i) => i === 1));
    assert.deepEqual(await all(async i => (await api(i, 'home')).games[0].turn), views.map(needsAction));
    moves += 4;

    // Every simultaneous set is built from the same pre-submission snapshot.
    const phases = new Set();
    let recoveredDraft = false;
    while (views[0].game.phase !== 'end') {
      const {generation, phase} = views[0].game;
      phases.add(phase);
      const pending = views.flatMap((v, i) => needsAction(v) ? [i] : []);
      assert.ok(pending.length && moves < 500, 'Stalled in generation ' + generation + ' ' + phase);
      const batch = pending.map(i => move(views[i], selection(views[i], views[i].waitingFor)));
      if (phase === 'drafting' && !recoveredDraft) {
        assert.equal(batch.length, size);
        const last = batch.pop();
        await Promise.all(batch.map((body, j) => api(pending[j], 'move', body)));
        await stack.restart();
        const resumed = await api(size - 1, 'view', {id});
        assert.equal(resumed.requestId, last.requestId);
        assert.deepEqual(resumed.waitingFor, views[size - 1].waitingFor);
        await api(size - 1, 'move', last);
        recoveredDraft = true;
      } else {
        await Promise.all(batch.map((body, j) => api(pending[j], 'move', body)));
      }
      moves += pending.length;
      views = await read();
    }
    assert.equal(recoveredDraft, draft);
    assert.ok(phases.has('research') && phases.has('action'));
    const scores = views.map(v => v.thisPlayer.victoryPointsBreakdown.total);
    assert.ok(scores.every(score => score > 0));
    await stack.restart();
    const final = await read();
    for (const v of final) {
      assert.equal(v.game.phase, 'end');
      assert.deepEqual([v.game.oceans, v.game.temperature, v.game.oxygenLevel], [9, 8, 14]);
      assert.equal(needsAction(v), false);
      assert.deepEqual(names.map(name => v.players.find(p => p.name === name).victoryPointsBreakdown.total), scores);
    }
    assert.deepEqual(await all(async i => (await api(i, 'home')).games[0].turn), names.map(() => false));
    t.diagnostic(size + ' players, ' + final[0].game.generation + ' generations, ' + moves + ' accepted moves');
  });
}
