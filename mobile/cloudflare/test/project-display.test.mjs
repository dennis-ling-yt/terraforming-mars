import assert from 'node:assert/strict';
import {test} from 'node:test';
import {act, createElement as h} from 'react';
import {emptyPayment} from '../../src/game.ts';
import {placementTarget} from '../../src/presentation.ts';
import {draw} from '../../tests/draw.ts';
import {group} from './qa-group.mjs';

const {default: PlaySession} = await import('../../src/PlaySession.tsx');

async function openTable(t) {
  const {api} = await group(t, ['sol', 'luna'], 'test/project-effects-worker.mjs');
  const {id} = await api(0, 'create', {title: 'Archive', friends: ['luna']});
  await api(1, 'join', {id});
  const read = seat => api(seat, 'view', {id});
  const move = (seat, {requestId}, action) => api(seat, 'move', {id, requestId, action});
  const pick = (...cards) => ({type: 'card', cards});
  for (const seat of [0, 1]) {
    const view = await read(seat);
    const responses = view.waitingFor.options.map((option, i) =>
      pick(...option.cards.slice(0, [1, 2, seat ? 2 : 3][i]).map(card => card.name)));
    await move(seat, view, {type: 'initialCards', responses});
  }
  for (const seat of [0, 1]) {
    let view = await read(seat);
    for (const card of view.preludeCardsInHand) view = await move(seat, view, pick(card.name));
  }
  return {api, id, read, move};
}

test('Media Archives follows the live Worker offer through a handoff and a discounted play', async t => {
  const {id, read, move} = await openTable(t);
  const index = view => view.waitingFor.options.findIndex(option => option.title === 'Play project card');
  async function play(seat, card, megacredits) {
    const view = await read(seat);
    return move(seat, view, {type: 'or', index: index(view),
      response: {type: 'projectCard', card, payment: {...emptyPayment(), megacredits}}});
  }
  const moves = [];
  const game = (view, props) => h(PlaySession, {view, service: 'local', table: id, account: 'sol', title: 'Archive',
    busy: false, save() {}, onSubmit: action => moves.push(action), ...props});
  const {id: find, text, tap, get, render} = await draw(t, game(await read(0)));
  await tap('tab.2');
  const label = () => find('details.Media Archives').getAttribute('aria-label');
  assert.match(label(), /Playable\. Warning\. No events have been played/);
  function expectGross(n) {
    const stamp = find('details.Media Archives').parentElement.querySelector('[data-id="card.result"]');
    assert.equal(text(stamp), '+' + n);
    assert.ok(stamp.querySelector('[data-art="megacredits"]'));
  }
  expectGross(0);
  assert.ok(find('card.triangle'));
  await render(game(await play(0, 'Mineral Deposit', 5)));
  expectGross(1);
  assert.match(label(), /One event has been played\. You gain 1 megacredit\./);
  await render(game(await play(0, 'Mine', 4)));
  await tap('details.Media Archives');
  await play(1, 'Release of Inert Gases', 14);
  await render(game(await read(0)));
  assert.doesNotMatch(label() + text(get('aside')), /Playable|You gain|\d+ events? played|Gain \d+ M€ now|If played now/);
  assert.match(text(get('aside')), /Current value · 2 M€ from 2 events/);
  expectGross(2);
  await play(1, 'Import of Advanced GHG', 9);
  const active = await read(0);
  await render(game(active));
  const gain = /3 events have been played\. You gain 3 megacredits\./;
  const payout = /3 events played Gain 3 M€ now/;
  const speech = () => get('aside [data-role="header"]').getAttribute('aria-label');
  assert.match(label(), gain);
  expectGross(3);
  const playable = () => find('filters.ready').getAttribute('aria-label');
  assert.equal(playable(), 'Playable 1');
  await render(game(active, {delayed: true}));
  assert.equal(find('filters.ready').props.disabled, true);
  await render(game(active));
  await tap('filters.ready');
  await tap('details.Media Archives');
  const reader = get('aside');
  for (const stale of [{delayed: true}, {confirmMove() {}}]) {
    await render(game(active, stale));
    assert.equal(playable(), 'Playable');
    assert.ok(get('aside') === reader);
    assert.doesNotMatch(text(reader) + speech(), /You gain|3 events|Gain 3/);
    await render(game(active));
    assert.equal(playable(), 'Playable 1');
    assert.match(text(reader), payout);
    assert.match(speech(), gain);
  }
  await tap(get('[aria-label="Close details"]'));
  await tap('tab.0');
  await tap('option.' + index(active));
  assert.match(find('select.Media Archives').getAttribute('aria-label'), gain);
  await render(game(active, {delayed: true}));
  assert.ok(!find('cards.picker').querySelector('[data-id="filters.ready"]'));
  assert.doesNotMatch(find('select.Media Archives').getAttribute('aria-label'), gain);
  await render(game(active));
  await tap('select.Media Archives');
  assert.match(text(), /Pay 5 M€/);
  assert.doesNotMatch(text(), /You gain|Gain 3/);
  await tap('payment.details');
  assert.match(text(get('aside')), payout);
  assert.match(speech(), gain);
  await tap(get('[aria-label="Close details"]'));
  assert.equal(moves.length, 0);
  await act(() => find('turn.submit').props.onPress({nativeEvent: {timestamp: Date.now() + 500}}));
  assert.equal(moves.length, 1);
  const after = await move(0, active, moves[0]);
  assert.equal(after.thisPlayer.megacredits, active.thisPlayer.megacredits - 5 + 3);
});

test('a rival sees the paid City project and the exact placement without the private hand', async t => {
  const {api, id, read, move} = await openTable(t);
  const view = await read(0);
  const index = view.waitingFor.options.findIndex(option => option.title === 'Standard projects');
  const choice = await move(0, view, {type: 'or', index,
    response: {type: 'projectCard', card: 'City', payment: {...emptyPayment(), megacredits: 25}}});
  const spaceId = choice.waitingFor.spaces[0];
  await move(0, choice, {type: 'space', spaceId});
  const {game} = await read(1);
  const entries = await api(1, 'activity', {id, generation: 1});
  assert.doesNotMatch(JSON.stringify(entries), /Media Archives/);
  const placed = entries.find(entry => entry.history?.tile);
  const paid = entries.find(entry => entry.history?.cost === 25);
  assert.equal(paid.history.action, placed.history.action);
  const target = placementTarget(game.spaces, placed.history.tile);
  assert.equal(target, spaceId);
  const space = game.spaces.find(space => space.id === target);
  assert.equal(space.placement.source, 'City');
  const {default: ActivityLine} = await import('../../src/ActivityLine.tsx');
  const {get, tap, text, render} = await draw(t, h(ActivityLine, {entry: paid, visible: true}));
  await tap(get('[aria-label="City, 25 megacredits"]'));
  assert.match(text(get('aside')), /Place a city tile/);
  assert.doesNotMatch(text(get('aside')), /Play price|Select card/);
  await render(h(ActivityLine, {entry: placed, visible: true, placement: {tile: space.tileType}}));
  assert.match(text(), /^Placed a\s*city$/);
  assert.ok(get('[aria-label="Show city on Mars"] [data-art="city"]'));
});
