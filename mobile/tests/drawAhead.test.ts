import assert from 'node:assert/strict';
import {test, type TestContext} from 'node:test';
import {native} from './draw.ts';
import {app, before, home} from './nextGameApp.ts';

const {afterScreen} = await import('../src/afterScreen.ts');

// Holds the work the app puts off until the screen is up, so a test can look at the time before it.
function hold(t: TestContext) {
  const ahead = new Set<() => void>();
  Object.assign(globalThis, {ahead});
  t.after(() => Object.assign(globalThis, {ahead: undefined}));
  return ahead;
}
const later = (work: Set<() => void>) => () => {
  const due = [...work];
  work.clear();
  due.forEach(job => job());
};

test('work put off on a phone runs once after its wait, unless it is cancelled', t => {
  t.mock.timers.enable({apis: ['setTimeout']});
  let runs = 0;
  afterScreen(() => runs++);
  afterScreen(() => runs += 10)?.();
  t.mock.timers.tick(149);
  assert.equal(runs, 0);
  t.mock.timers.tick(1000);
  assert.equal(runs, 1);
});

test('Home shows the list first and takes the game apart after it', async t => {
  const ui = await app(t);
  await ui.open();
  ui.take('/changes');
  const work = hold(t);
  await ui.press(ui.button('Back to games'));
  const game = ui.id('game.header');
  const stage = game.closest<HTMLElement>('[aria-hidden="true"]');
  assert.ok(stage?.hidden && ui.id('lobby.header') && !stage.contains(ui.id('lobby.header')));
  await ui.run(later(work));
  assert.ok(!game.isConnected && !ui.id('game.header'));
  await ui.reply('/home', home);
});

test('a game opened while the last one is still being taken apart starts anew', async t => {
  const ui = await app(t);
  await ui.open();
  ui.take('/changes');
  const work = hold(t);
  await ui.press(ui.button('Back to games'));
  const left = ui.id('game.header');
  await ui.reply('/home', home);
  await ui.open();
  assert.ok(!left.isConnected);
  assert.equal(ui.main.querySelectorAll('[data-id="game.header"]').length, 1);
  assert.equal(ui.id('game.header').closest('[aria-hidden="true"]'), null);
  await ui.run(later(work));
  assert.ok(ui.id('game.header'));
});

test('an opened game shows Turn first and has the hidden tabs ready after it', async t => {
  const ui = await app(t);
  const work = hold(t);
  await ui.open({...before, cardsInHand: [{name: 'Birds', calculatedCost: 10}],
    game: {...before.game, spaces: [{id: '03', x: 4, y: 0, bonus: [], spaceType: 'land'}]}});
  const hidden = ['cards.scroll', 'mars.scroll', 'stock.closed'];
  assert.ok(ui.id('turn.submit'));
  assert.deepEqual(hidden.filter(ui.id), []);
  await ui.run(later(work));
  assert.deepEqual(hidden.filter(ui.id), hidden);
  for (const name of hidden) assert.ok(ui.id(name).closest('[aria-hidden="true"]'));
});

test('Players keeps its rows between visits and builds them again only to undo a sort', async t => {
  const ui = await app(t);
  await ui.open();
  await ui.press(ui.id('tab.4'));
  const page = ui.id('comparison');
  await ui.press(ui.id('tab.0'));
  await ui.press(ui.id('tab.4'));
  assert.ok(ui.id('comparison') === page);
  await ui.press(ui.id('comparison.sort.tr'));
  assert.ok(Reflect.get(native(ui.id('comparison.sort.tr')), 'accessibilityState').selected);
  await ui.press(ui.id('tab.0'));
  await ui.press(ui.id('tab.4'));
  assert.ok(ui.id('comparison') !== page);
  assert.ok(!Reflect.get(native(ui.id('comparison.sort.tr')), 'accessibilityState').selected);
});
