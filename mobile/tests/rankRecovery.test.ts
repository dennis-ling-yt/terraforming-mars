import assert from 'node:assert/strict';
import {test} from 'node:test';
import {act, createElement as h} from 'react';
import {draw, native} from './draw.ts';
import {attemptedMove, draftChanged, moveUpdate} from '../src/lobby.ts';
import {decisionKey, pressGuard, SessionDrafts, tableKey} from '../src/turnDraft.ts';
import type {PlayerView, Prompt} from '../src/game.ts';

const {default: PlaySession} = await import('../src/PlaySession.tsx');

const names = ['Mine', 'Fish', 'Birds', 'AI Central'];
const prompt: Prompt = {type: 'rankPack', title: 'Rank your top pick first', buttonLabel: 'Lock pack',
  generation: 3, index: 0, total: 3, cards: names.map(name => ({name}))};
const players = ['red', 'blue', 'green'].map(color => ({
  name: color, color, needsToDraft: true, tags: {}, tableau: [], terraformRating: 22,
}));
const view = {
  players, color: 'red', thisPlayer: players[0], requestId: 'one', waitingFor: prompt,
  cardsInHand: [], preludeCardsInHand: [], draftedCards: [], dealtProjectCards: [],
  game: {generation: 3, phase: 'drafting', gameOptions: {boardName: 'Tharsis'},
    temperature: -14, oxygenLevel: 0, oceans: 9, spaces: [], passedPlayers: []},
} as unknown as PlayerView;
const table = tableKey('local', 'red', 'table');
const pick = (...cards: string[]) => ({step: 0, draft: {cards}});
const partial = pick('Fish', 'Mine');
const refreshed: PlayerView = {...view, marker: 'other-player', waitingFor: {...prompt,
  cards: names.map(name => ({name, facts: {owner: 'red'}}))},
  players: view.players.map(p => p.color === 'green' ? {...p, needsToDraft: false} : p)};

test('ranked picks preserve exact order through a display refresh and reject stale or invalid ballots', () => {
  const memory = new SessionDrafts();
  memory.save(table, view, partial);
  assert.equal(decisionKey(view), decisionKey(refreshed));
  assert.deepEqual(memory.restore(table, refreshed), partial);
  assert.equal(memory.restore(tableKey('local', 'blue', 'table'), view), undefined);
  for (const next of [
    {...view, requestId: 'two'},
    {...view, waitingFor: {...prompt, index: 1}},
    {...view, waitingFor: {...prompt, cards: [...prompt.cards!].reverse()}},
    {...view, waitingFor: {...prompt, cards: [{name: 'Fish'}, {name: 'Fish'}]}},
    {...view, waitingFor: {...prompt, cards: [{name: 'Fish', isDisabled: true}, {name: 'Mine'}]}},
    {...view, game: {...view.game, generation: 4}},
    {...view, thisPlayer: {...view.thisPlayer, needsToDraft: false}},
    {...view, players: view.players.slice(1)},
    {...view, waitingFor: undefined},
  ]) {
    memory.save(table, view, partial);
    assert.equal(memory.restore(table, next), undefined);
    assert.equal(memory.restore(table, view), undefined);
  }
  for (const bad of [pick('Fish', 'Fish'), pick('Fish', 'Gone'), pick()]) {
    memory.save(table, view, bad);
    assert.equal(memory.restore(table, view), undefined);
  }
  memory.save(table, view, partial);
  memory.clear();
  assert.equal(memory.restore(table, view), undefined);
});

test('a restored ranking cannot lock while waiting for recovery, swapping, or after losing the seat', async t => {
  const submissions: unknown[] = [];
  const page = (game: PlayerView, props: Partial<React.ComponentProps<typeof PlaySession>> = {}) => h(PlaySession, {
    view: game, service: 'local', account: 'red', table: 'table', title: 'Ranking', busy: false,
    onBack() {}, save() {}, onRematch() {}, async onRefresh() {},
    onPreview: () => assert.fail(), onPreviewFailure: () => assert.fail(),
    onSubmit: (action, _label, accepted) => {submissions.push(action); accepted?.();},
    ...props,
  });
  const {tap, id, render, text, get} = await draw(t, page(view, {initial: partial}));
  const locked = () => Reflect.get(native(id('ranking.lock')), 'disabled');
  assert.match(text(id('ranking.undo')), /Unrank last/);
  await tap('ranking.undo');
  assert.match(text(id('ranking.progress')), /1 of 4 ranked/);
  await tap('rank.Mine');
  await tap('rank.Birds');
  await tap('rank.AI Central');
  assert.equal(locked(), false);
  await tap('rank.Fish');
  assert.match(text(id('ranking.undo')), /Cancel swap/);
  assert.equal(locked(), true);
  await tap('ranking.undo');
  assert.equal(locked(), false);
  for (const props of [{refreshing: true}, {busy: true}, {delayed: true}, {covered: true}]) {
    await render(page(refreshed, props));
    assert.equal(locked(), true);
    await tap('ranking.lock');
    assert.deepEqual(submissions, []);
    assert.match(text(id('ranking.progress')), /4 of 4 ranked/);
  }
  await render(page(refreshed));
  const retained = ['ranking.lock', 'ranking.undo', 'rank.Fish'].map(key => Reflect.get(native(id(key)), 'onPress'));
  await tap('details.Mine');
  const later = Date.now() + 5000;
  await act(() => retained.forEach((press, i) => press({nativeEvent: {timestamp: later + i}})));
  assert.equal(pressGuard.recent(later + 10), false);
  assert.deepEqual(submissions, []);
  assert.match(text(id('ranking.progress')), /4 of 4 ranked/);
  await tap(get('[aria-label="Close details"]')!);
  assert.equal(locked(), false);
  const send = Reflect.get(native(id('ranking.lock')), 'onPress');
  const now = Date.now() + 2000;
  await act(() => { for (const timestamp of [now, now + 10]) send({nativeEvent: {timestamp}}); });
  assert.deepEqual(submissions, [{type: 'rankPack', generation: 3, index: 0, cards: ['Fish', 'Mine', 'Birds', 'AI Central']}]);
  assert.match(text(id('ranking.progress')), /0 of 4 ranked/);
  for (const card of [null, {name: 42}, {name: '  '}]) {
    const waitingFor = {...prompt, cards: [card]} as unknown as Prompt;
    await render(page({...view, waitingFor}));
    assert.ok(id('turn.refresh') && !id('ranking.lock'));
  }
  await render(page({...view, players: view.players.slice(1)}, {initial: pick(...names)}));
  assert.ok(!id('ranking.lock') && id('turn.refresh'));
  assert.match(text(), /Turn unavailable/);
  assert.equal(submissions.length, 1);
});

test('a lost reply says whether the pack locked and never sends the player to Drafted', () => {
  const attempt = attemptedMove(view, 'Lock pack 1');
  const notice = (next: PlayerView) => {
    assert.ok(!draftChanged(attempt, next));
    return moveUpdate(attempt, next, 'History');
  };
  const second = attemptedMove({...view, waitingFor: {...prompt, index: 1}}, 'Lock pack 2');
  assert.equal(moveUpdate(second, view), 'We couldn’t confirm your ranking.');
  assert.equal(moveUpdate(second, {...view, game: {...view.game, generation: 2}}), 'We couldn’t confirm your ranking.');
  const pending = '“Lock pack 1” is still pending. Review before retrying.';
  assert.equal(notice(refreshed), pending);
  assert.equal(notice({...view, requestId: 'two'}), pending);
  assert.equal(notice({...view, requestId: 'two', waitingFor: {...prompt, index: 1}}), 'Pack 1 is locked.');
  const waiting = {...view, requestId: undefined, waitingFor: undefined};
  assert.equal(notice(waiting), 'We couldn’t confirm your ranking.');
  assert.equal(notice({...waiting, thisPlayer: {...view.thisPlayer, needsToDraft: false}}), 'Pack 1 is locked.');
  assert.equal(notice({...view, requestId: 'buy', game: {...view.game, phase: 'research'},
    waitingFor: {type: 'card', title: 'Buy', buttonLabel: 'Buy', cards: []}}), 'Pack 1 is locked.');
  assert.equal(notice({...view, game: {...view.game, generation: 4}, waitingFor: {...prompt, generation: 4}}), 'Pack 1 is locked.');
});
