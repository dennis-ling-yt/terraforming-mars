import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createElement as h} from 'react';
import {draw, native} from './draw.ts';
import type {PlayerView, PublicPlayer} from '../src/game.ts';

const {ResourceCell, resourceCellWidth} = await import('../src/ResourceCell.tsx');
const {fitNames, nameWidth, shortName} = await import('../src/shortName.ts');

const players = ['Sol', 'Northern1Base', 'Northern2Base', 'Northern3Base', 'you'].map((name, i) => ({
  name, color: ['red', 'green', 'blue', 'yellow', 'black'][i], steel: [1, 100, 2, 0, undefined][i],
  steelProduction: [2, -10, 0, 1, undefined][i],
})) as PublicPlayer[];
const view = {color: 'red', thisPlayer: players[0], players} as PlayerView;

test('short names keep the differing part and distinguish the viewer from a player named you', () => {
  const names = players.map(p => shortName(view, p, 6));
  assert.equal(names[0], 'You');
  assert.equal(new Set(names.map(n => n.toLowerCase())).size, 5);
  for (const [i, name] of names.slice(1, 4).entries()) {
    assert.match(name, /^Nor.*…/);
    assert.ok(name.includes(String(i + 1)) && name.length <= 6);
  }
  assert.equal(shortName(view, players[1], 16), 'Northern1Base');
  const pair = ['alexander', 'alexandramontgomery'].map((name, i) => ({...players[i + 1], name}));
  const roster = {...view, players: [players[0], ...pair]};
  assert.deepEqual(pair.map(player => shortName(roster, player, 6)), ['ale…er', 'ale…ry']);
  assert.equal(shortName(view, {...players[2], name: '😀abcde'}, 4), '😀ab…');
});

test('names with too little room keep three telling letters before they fall back to a number', () => {
  const names = ['AlexandertheBrave', 'AlexandertheFirst', 'AlexandertheFourth', 'AlexandertheFifth'];
  const roster = {...view, players: [players[0], ...names.map((name, i) => ({...players[i + 1], name}))]};
  assert.deepEqual(fitNames(roster, 2.6), ['You', 'Aav', 'Ars', 'Art', 'Aft']);
});

test('a name reduced to a number and a letter counts in turn order, which changes each generation', () => {
  const names = ['MMWWMMMM', 'MWMWMMMM', 'MWWMMMMM', 'MMMWWMMM'];
  const roster = [players[0], ...names.map((name, i) => ({...players[i + 1], name}))];
  const first = [roster[3], roster[0], roster[1], roster[4], roster[2]];
  const next = [...first.slice(1), first[0]];
  assert.deepEqual(fitNames({...view, players: first}, 2.2), ['1 M', 'You', '3 M', '4 M', '5 M']);
  assert.deepEqual(fitNames({...view, players: next}, 2.2), ['You', '2 M', '3 M', '4 M', '5 M']);
  assert.deepEqual(fitNames({...view, players: next.map((p, i) => i === 2 ? {...p, name: ''} : p)}, 2.2), ['You', '2 M', '3 U', '4 M', '5 M']);
  assert.equal(shortName({...view, players: [players[4], ...players.slice(0, 4)]}, players[4], 6), '1 you');
});

test('no two names read the same without their dots, and no rival reads as You', () => {
  const read = (names: Array<string>, room: number) => fitNames({...view, players: [players[0],
    ...names.map((name, i) => ({...players[i + 1], name}))]}, room).map(name => name.replace('…', '').toLowerCase());
  for (const names of [['mmouse', 'madam', 'mason', 'lea'], ['Youssef', 'youth', 'you', 'Al'], ['Alex…', 'Alexandra', 'al', 'Alexander'],
    ['atlas', 'martian_researcher_1', 'max', 'Atlas · Easy CPU']]) {
    for (let room = 1.8; room < 9; room += 0.1) assert.equal(new Set(read(names, room)).size, 5, names + ' ' + room);
  }
});

for (const names of [
  ['AlexandertheBrave', 'AlexandertheFirst', 'AlexandertheGreat', 'AlexandertheFourth'],
  ['martian_researcher_1', 'martian_researcher_2', 'Luna', 'Atlas'],
  ['alexa_north', 'alexa_south', 'alexi_north', 'alexi_south'],
  ['anna_smith', 'anne_smith', 'anna_jones', 'anne_jones'],
  ['player_one_1', 'player_one_2', 'player_two_1', 'player_two_2'],
  ['MMMMWWWWMMMM1', 'MMMMWWWWMMMM2', 'WMWMWMWM', 'Moonlit Expedition'],
]) {
  test('shortened names fit their room and stay different: ' + names[0], () => {
    const roster = {...view, players: [players[0], ...names.map((name, i) => ({...players[i + 1], name}))]};
    for (let room = 2.6; room < 14; room += 0.1) {
      const shown = fitNames(roster, room);
      assert.equal(new Set(shown.map(name => name.toLowerCase())).size, 5);
      for (const name of shown) assert.ok(nameWidth(name) <= room, name);
    }
    assert.deepEqual(fitNames(roster, 14), ['You', ...names]);
  });
}

test('same widths align all stocks and productions including unavailable values', async t => {
  const cell = (player: PublicPlayer) => h(ResourceCell, {players, player, resource: 'steel', testID: 'pair'});
  const {id, render, text} = await draw(t, cell(players[0]));
  const widths = () => [...id('pair').querySelectorAll('span')].map(el => native(el).style.width);
  const first = widths();
  for (const value of id('pair').querySelectorAll('span')) assert.equal(native(value).style.textAlign, 'right');
  assert.ok(first.length === 2 && first.every(w => Number(w) > 0));
  assert.equal(text(id('pair')), '1+2');
  assert.ok(resourceCellWidth(players, 'steel', 1) >= Number(first[0]) + Number(first[1]));
  await render(cell(players[1]));
  assert.deepEqual(widths(), first);
  assert.equal(text(id('pair')), '100-10');
  await render(cell(players[4]));
  assert.deepEqual(widths(), first);
  assert.equal(text(id('pair')), '??');
});

test('a shared ending cannot hide an earlier difference between three names', () => {
  const rivals = ['North_1_common_2', 'North_1_common_3', 'North_2_common_2'].map((name, i) => ({...players[i + 1], name}));
  const roster = {...view, players: [players[0], ...rivals]};
  const names = rivals.map(p => shortName(roster, p, 6));
  assert.equal(new Set(names).size, 3);
});
