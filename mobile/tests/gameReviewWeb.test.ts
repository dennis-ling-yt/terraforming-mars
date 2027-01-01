import assert from 'node:assert/strict';
import {test, type TestContext} from 'node:test';
import {createElement as h} from 'react';
import {size} from '../src/design.ts';
import type {PlayerView} from '../src/game.ts';
import {draw, native, screen} from './draw.ts';

const {Platform} = await import('react-native');
const {default: ReviewSheet} = await import('../src/ReviewSheet.tsx');

function web(t: TestContext, css: object | undefined) {
  t.mock.property(Platform, 'OS', 'web');
  const prior = Object.getOwnPropertyDescriptor(globalThis, 'CSS');
  Object.defineProperty(globalThis, 'CSS', {configurable: true, value: css});
  t.after(() => {
    if (prior) Object.defineProperty(globalThis, 'CSS', prior);
    else Reflect.deleteProperty(globalThis, 'CSS');
  });
}

function game() {
  const players = ['red', 'blue', 'green', 'yellow'].map((color, i) => ({
    color, name: i === 1 ? 'Atlas · Easy CPU' : color, megacredits: 10,
    victoryPointsBreakdown: {total: 31 + i, terraformRating: 26, milestones: 0, awards: 0, greenery: 3, city: 2, victoryPoints: i},
  })) as PlayerView['players'];
  return {players, thisPlayer: players[0], color: 'red', game: {phase: 'end', generation: 2}} as PlayerView;
}

const capable = {supports: (property: string, value: string) => property === 'grid-template-rows' && value === 'subgrid'};

for (const width of [320, 375, 440]) {
  test('Web Scores shares intrinsic rows across fixed labels and scrolling players at ' + width, async t => {
    web(t, capable);
    screen.width = width;
    const view = game();
    const {players} = view;
    players[2].name = 'long_player_name';
    const {id, render} = await draw(t, null);

    for (const count of [8, 10, 8]) {
      if (count === 10) players[0].responseSummary = {elapsedMs: 1234, responses: 1};
      else delete players[0].responseSummary;
      await render(h(ReviewSheet, {view: {...view}, close() {}}));
      const labels = id('review.labels');
      const scroller = id('review.columns');
      const table = native(labels.parentElement!).style;
      const name = id('review.' + players[2].color).querySelector('span')!;
      assert.equal(name.textContent, 'long_\u200bplayer_\u200bname');
      assert.equal(native(name).style.maxWidth, '100%');
      assert.equal(Reflect.get(native(name), 'numberOfLines'), undefined);
      assert.equal(table.display, 'grid');
      assert.equal(table.gridTemplateRows, 'repeat(' + count + ', max-content) auto');
      assert.equal(scroller.parentElement, labels.parentElement);
      assert.equal(Reflect.get(native(scroller), 'scrollEnabled'), true);
      const styles = [native(labels).style, native(scroller).style, Reflect.get(native(scroller), 'contentContainerStyle')];
      assert.equal(labels.childElementCount, count);
      for (const [index, {color}] of players.entries()) {
        const column = id('review.' + color);
        styles.push(native(column).style);
        assert.equal(column.childElementCount, count);
        assert.equal(column.children[7].textContent, String(31 + index));
      }
      for (const style of styles) {
        assert.equal(style.display, 'grid');
        assert.equal(style.gridTemplateRows, 'subgrid');
        assert.equal(style.gridRow, '1 / -1');
      }
    }
  });
}

const third = (440 - 32 - 136) / 3;
for (const [name, width, fontScale, scale] of [
  ['tenletters', 440, 1, 1],
  ['long_player_name', 440, 1, 1],
  ['christina', 440, 1, 1],
  ['bernadotte', 440, 1, (third - 6) / 85.2],
  ['bartholomew', 440, 1, (third - 6) / 100.2],
  ['mammothman', 440, 1, 1],
  ['alexanderthebrave', 440, 1.6, 1],
  ['terraformars', 375, 1, 1],
] as const) {
  test('Web Scores sets ' + name + ' only as small as its column needs at ' + width + ' and text size ' + fontScale, async t => {
    web(t, capable);
    Object.assign(screen, {width, fontScale});
    const view = game();
    view.players[2].name = name;
    const {id} = await draw(t, h(ReviewSheet, {view, close() {}}));
    if (width === 440 && fontScale === 1) assert.equal(native(id('review.red')).style.width, third);
    const shown = native(id('review.green').querySelector('span')!).style.fontSize as number;
    assert.ok(Math.abs(shown - size.body * scale) < 0.001, shown + ' instead of ' + size.body * scale);
  });
}

for (const [name, shown] of [
  ['alexanderthebrave', 'alexander|thebrave'],
  ['alexander_ii', 'alexander_ii'],
  ['big_long_name_here', 'big_long_|name_|here'],
  ['bernadotte', 'bernadotte'],
  ['Atlas', 'Atlas |(green)'],
  ['bartholomew', 'bartholomew'],
] as const) {
  test('Web Scores breaks ' + name + ' only into readable parts', async t => {
    web(t, capable);
    screen.width = 440;
    const view = game();
    view.players[2].name = name;
    const {id} = await draw(t, h(ReviewSheet, {view, close() {}}));
    assert.equal(id('review.green').querySelector('span')!.textContent!.replaceAll('\u200b', '|'), shown);
  });
}

for (const [name, css, columns] of [
  ['shared rows', capable, true],
  ['unsupported subgrid', {supports: () => false}, false],
  ['no supports method', {}, false],
  ['no CSS API', undefined, false],
] as const) {
  test('Web Scores preserves totals and responses with ' + name, async t => {
    web(t, css);
    const view = game();
    const player = view.players[0];
    player.responseSummary = {elapsedMs: 2000, responses: 1};
    Object.assign(player.victoryPointsBreakdown, {total: undefined});
    const {id, get, text} = await draw(t, h(ReviewSheet, {view, close() {}}));
    assert.equal(!!id('review.columns'), columns);
    assert.equal(!!id('review.labels'), columns);
    assert.match(text(), /Ranking unavailable/);
    assert.ok(get('[aria-label="red, Total VP, Unavailable"]'));
    assert.ok(get('[aria-label="green, Total VP, 33"]'));
    assert.ok(get('[aria-label="red, Time to respond, 2 seconds"]'));
    assert.ok(get('[aria-label="red, Responses, 1 response"]'));
    if (!columns) assert.match(text(id('review.red')), /Breakdown unavailableTotal VP\?Time to respond2sResponses1/);
  });
}

test('Scores show the computer name without its saved difficulty', async t => {
  web(t, capable);
  const {review} = await import('../src/gameReview.ts');
  const view = game();
  screen.width = 440;
  const {rows} = review(view)!;
  assert.equal(rows.find(r => r.color === 'blue')?.name, 'Atlas');
  const {id} = await draw(t, h(ReviewSheet, {view, close() {}}));
  assert.equal(Reflect.get(native(id('review.columns')), 'scrollEnabled'), false);
});

test('no part of a broken name is shorter than four letters', async () => {
  const {nameParts} = await import('../src/shortName.ts');
  assert.deepEqual(['mammoth', 'goodmann', 'mammothman'].map(name => nameParts(name, 1)), [['mammoth'], ['good', 'mann'], ['mammo', 'thman']]);
});
