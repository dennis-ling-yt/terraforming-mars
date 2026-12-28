import assert from 'node:assert/strict';
import {test} from 'node:test';
import {app, before, waiting} from './nextGameApp.ts';
import {native} from './draw.ts';

function turn(view: typeof before | typeof waiting, boundary: string) {
  const players = view.players.map(p => ({...p, tableau: [{name: p.name === 'sol' ? 'Helion' : 'CrediCor'}]}));
  return {...view, players, thisPlayer: players.find(p => p.name === 'sol'),
    turnWindow: {scope: 'turn', boundary, actions: {}, entries: [
      {text: 'luna played Mine', actor: 'blue', generation: 2, ordinal: 1, timestamp: 1, private: false},
    ]}};
}

test('backgrounding while waiting keeps Hide on the same turn', async t => {
  const {id, tap, open, reply, run, submit, calls} = await app(t);
  await open(turn(before, 'one'));
  const move = await submit();
  await run(() => move.reply(turn(waiting, 'two')));
  await tap('recap.toggle');
  const expanded = () => Reflect.get(native(id('recap.toggle')), 'accessibilityState').expanded;
  assert.equal(expanded(), false);
  const change = (value: string) => run(() => {
    for (const listener of Reflect.get(globalThis, 'listeners')) listener(value);
  });
  await change('background');
  await change('active');
  while (calls[0]?.signal.aborted) calls.shift();
  await reply('/view', turn(before, 'two'));
  assert.equal(expanded(), false);
});
