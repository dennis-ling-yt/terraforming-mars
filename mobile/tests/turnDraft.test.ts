import {strict as assert} from 'node:assert';
import {test} from 'node:test';
import {messageText, type PlayerView} from '../src/game.ts';
import {PressGuard, pressTime, SessionDrafts} from '../src/turnDraft.ts';

const player = {name: 'Alex', color: 'red', cardCost: 3};
const view = {
  color: 'red', thisPlayer: player, players: [player], requestId: 'turn-1',
  waitingFor: {type: 'initialCards', options: [{type: 'card', cards: [{name: 'Loan'}]}]},
} as unknown as PlayerView;
const value = {step: 1, draft: {children: {0: {cards: ['Loan']}}}};

test('restore only the same account, seat, table and opening terms', () => {
  const store = new SessionDrafts();
  store.save('mars', view, value);
  assert.equal(store.restore('venus', view), undefined);
  assert.deepEqual(store.restore('mars', structuredClone(view)), value);
  for (const next of [
    {...view, color: 'yellow'},
    {...view, thisPlayer: {...view.thisPlayer, name: 'Ben'}},
    {...view, thisPlayer: {...view.thisPlayer, cardCost: 2}},
    {...view, waitingFor: {...view.waitingFor!, options: []}},
    {...view, waitingFor: undefined},
    {...view, requestId: undefined},
  ]) {
    store.save('mars', view, value);
    assert.equal(store.restore('mars', next), undefined);
    assert.equal(store.restore('mars', view), undefined);
  }
});

test('opening picks survive a new request for the same cards, and other picks do not', () => {
  const store = new SessionDrafts();
  store.save('mars', view, value);
  assert.deepEqual(store.restore('mars', {...view, requestId: 'turn-2'}), value);
  const paying = {...view, waitingFor: {...view.waitingFor!, type: 'projectCard'}};
  store.save('mars', paying, value);
  assert.equal(store.restore('mars', {...paying, requestId: 'turn-2'}), undefined);
});

test('a pending payment survives lobby navigation and is cleared on sign-out', () => {
  const store = new SessionDrafts();
  const paying = {...view, waitingFor: {...view.waitingFor!, type: 'projectCard'}};
  const payment = {step: 0, draft: {cards: ['Comet'], counts: {titanium: 3}}};
  store.save('mars', paying, payment);
  assert.deepEqual(store.restore('mars', paying), payment);
  store.clear();
  assert.equal(store.restore('mars', paying), undefined);
});

test('a changed placement clears the shared map and list draft even within one request', () => {
  const store = new SessionDrafts();
  const placement = (spaces: string[]) => ({
    ...view, waitingFor: {...view.waitingFor!, type: 'or', options: [{type: 'space', spaces, title: '', buttonLabel: 'Place'}]},
  });
  const selected = {step: 0, draft: {index: 0, children: {0: {value: '04'}}}};
  store.save('mars', placement(['04', '06']), selected);
  assert.deepEqual(store.restore('mars', placement(['04', '06'])), selected);
  assert.equal(store.restore('mars', placement(['06'])), undefined);
  assert.equal(store.restore('mars', placement(['04', '06'])), undefined);
});

test('only player placeholders turn seat colors into names', () => {
  const roster = {color: 'red', players: [player, {name: 'Ben', color: 'blue'}]};
  assert.equal(messageText({
    message: 'Remove ${0} plants from ${1} or ${2} · ${3} · ${4}',
    data: [
      {type: 1, value: 5}, {type: 2, value: 'blue'}, {type: 2, value: 'red'},
      {type: 0, value: 'red'}, {type: 2, value: 'neutral'},
    ],
  }, roster), 'Remove 5 plants from Ben or Alex (you) · red · neutral');
});

test('press guard goes by touch time, not by when the app handles the press', context => {
  let handled = 5000;
  context.mock.method(performance, 'now', () => handled);
  const guard = new PressGuard();
  assert.equal(guard.accept(1000), true);
  handled += 400;
  assert.equal(guard.accept(1220), false, 'a double tap handled late');
  handled += 1;
  assert.equal(guard.accept(1490), true, 'a deliberate tap handled early');
  handled = 1700;
  assert.equal(guard.accept(), false, 'no touch time');
  handled = 1900;
  assert.equal(guard.accept(), true);
});

test('a second tap is caught after two quick closes', () => {
  const guard = new PressGuard();
  guard.record(0);
  guard.record(315);
  assert.equal(guard.accept(465), false);
  assert.equal(guard.accept(735), true);
});

test('a press gives its own time on a phone and in a browser', () => {
  assert.equal(pressTime({nativeEvent: {timestamp: 5}}), 5);
  assert.equal(pressTime({nativeEvent: {timeStamp: 6}}), 6);
});
