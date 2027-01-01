import assert from 'node:assert/strict';
import {test} from 'node:test';
import React, {act, createElement as h} from 'react';
import {draw, native, screen} from './draw.ts';
import {c} from '../src/design.ts';
import type {Card, PlayerView, Prompt, PublicPlayer} from '../src/game.ts';

const {default: PlaySession} = await import('../src/PlaySession.tsx');
const {RankPack} = await import('../src/RankPack.tsx');

const toll: Card = {name: 'Toll Station', facts: {result: {
  when: 'play', unit: 'megacredits', amount: 6, production: true, basis: 'rival space tags', count: 6,
}}};

function game() {
  const players: PublicPlayer[] = ['blue', 'red', 'yellow', 'green', 'black'].map((color, i) => ({
    color, name: ['Sol', 'lunar_cartographer', 'lunar_cartography', 'Iris', 'Nova'][i],
    megacredits: 25 + i, steel: 2, titanium: 3, plants: 1, energy: 4, heat: 0,
    steelValue: 2 + i, titaniumValue: 3 + i, megacreditProduction: -2 + i, steelProduction: 0,
    titaniumProduction: 1, plantProduction: 0, energyProduction: 11, heatProduction: 1,
    terraformRating: 20 + i, cardsInHandNbr: 1 + i, cardCost: 3, isActive: i === 1, actionsTakenThisRound: 0,
    tags: {science: 1}, tableau: [{name: ['Mine', 'Fish', 'Birds', 'Research', 'Sponsors'][i]}],
    victoryPointsBreakdown: {total: 32 + i, terraformRating: 20 + i, milestones: 0, awards: 0, greenery: 0,
      city: 0, victoryPoints: 12, detailsCards: [{cardName: 'source ' + color, victoryPoint: 12}]},
  }));
  return {color: 'blue', thisPlayer: players[0], players, cardsInHand: [{name: 'AI Central'}],
    preludeCardsInHand: [], draftedCards: [], dealtProjectCards: [],
    game: {phase: 'action', generation: 3, gameOptions: {showVP: 'yours', boardName: 'Tharsis'},
      temperature: 6, oxygenLevel: 13, oceans: 8, spaces: [], awards: [], milestones: [], passedPlayers: []},
  } as unknown as PlayerView;
}

function play(view: PlayerView, props: Partial<React.ComponentProps<typeof PlaySession>> = {}) {
  return h(PlaySession, {view, service: 'local', account: 'sol', table: 'one', title: 'Test game',
    busy: false, covered: false, save() {}, onActivity() {}, onBack() {}, onRematch() {}, clearPlacement() {},
    async onRefresh() {}, onPreviewFailure: () => assert.fail(), onPreview: () => assert.fail(),
    onSubmit: () => assert.fail('Browsing submitted a move'), ...props});
}

test('live ranking moves whole cards, keeps details independent, and submits the locked order exactly once', async t => {
  const view = game();
  view.game.phase='drafting';
  view.requestId='first';
  const cards=['Mine','AI Central','Giant Ice Asteroid','Media Archives'];
  view.waitingFor={type:'rankPack',title:'Rank your top pick first',buttonLabel:'Lock pack',index:0,total:3,
    generation:3,cards:cards.map(name=>({name}))};
  const submissions: unknown[]=[];
  const options={onSubmit:(action:unknown)=>submissions.push(action)};
  const {id,tap,text,render,get}=await draw(t,play(view,options));
  const order=()=>Array.from(id('ranking.grid').querySelectorAll('[data-id^="rank."]'), el=>el.getAttribute('data-id')!.slice(5));
  const rank=(i:number)=>tap('rank.'+cards[i]);
  await rank(3);
  await rank(1);
  assert.deepEqual(order(),[cards[3],cards[1],cards[0],cards[2]]);
  await tap('ranking.lock');
  assert.equal(submissions.length,0);
  await tap('tab.1');
  await tap('tab.0');
  assert.match(text(),/2 of 4 ranked/);
  await rank(0);
  await rank(2);
  await rank(3);
  await tap('details.AI Central');
  assert.ok(get('aside'));
  await tap(get('[aria-label="Close details"]'));
  assert.match(text(),/Swap Media Archives/);
  await rank(2);
  assert.deepEqual(order(),[cards[2],cards[1],cards[0],cards[3]]);
  await tap('ranking.undo');
  const expected=[cards[3],cards[1],cards[0],cards[2]];
  assert.deepEqual(order(),expected);
  const submit=native(id('ranking.lock')) as unknown as {onPress:(e:{nativeEvent:{timestamp:number}})=>void};
  const start = Date.now() + 1000;
  await act(()=>{for(const timestamp of [start,start+10]) submit.onPress({nativeEvent:{timestamp}})});
  assert.deepEqual(submissions,[{type:'rankPack',generation:3,index:0,cards:expected}]);
  await render(play({...view,requestId:'second',waitingFor:{...view.waitingFor,index:1}},options));
  assert.match(text(),/Pack 2 of 3.*0 of 4 ranked/);
});

test('ranking shares the payout and inspecting it leaves the order alone', async t => {
  const prompt: Prompt = {type: 'rankPack', title: 'Rank your top pick first', buttonLabel: 'Lock pack',
    index: 0, total: 2, generation: 1, cards: [toll, {name: 'Mine'}]};
  const changes: string[][] = [];
  const {id, tap, text, get} = await draw(t, h(RankPack, {
    prompt, order: [], active: true, clearance: 0, busy: false, refresh: undefined,
    change: next => changes.push(next), submit: () => assert.fail('Unexpected submission'),
  }));
  assert.ok(id('card.result'));
  await tap('inspectStrip.Toll Station');
  await tap(get('[aria-label="Close details"]'));
  assert.deepEqual(changes, []);
  await tap('details.Toll Station');
  await tap(get('[aria-label="Close details"]'));
  assert.deepEqual(changes, []);
  await tap('rank.Toll Station');
  assert.deepEqual(changes, [['Toll Station']]);
});

for (const type of ['rankPack', 'card'] as const) {
  test('drafting shows a discounted price in green, ' + type, async t => {
    const view = game();
    view.game.phase = 'drafting';
    view.requestId = 'pack';
    const price = type === 'card' ? 'calculatedCost' : 'comparison';
    view.waitingFor = {type, title: 'Draft', buttonLabel: 'Select', index: 0, total: 3, generation: 3, min: 1, max: 1,
      cards: [{name: 'AI Central', [price]: 19, savings: [{name: 'Earth Catapult', amount: 2}]}, {name: 'Birds', [price]: 10}]};
    const {main} = await draw(t, play(view));
    const card = (name: string) => main.querySelector('button[aria-label^="' + name + ',"]')!;
    const green = (name: string) => Array.from(card(name).parentElement!.querySelectorAll('span'))
      .filter(el => (native(el).style.color as unknown) === c.discount).map(el => el.textContent);
    assert.deepEqual(green('AI Central'), ['19']);
    assert.match(card('AI Central').getAttribute('aria-label')!, /19 megacredits, Reduced from 21 megacredits/);
    assert.deepEqual(green('Birds'), []);
    assert.doesNotMatch(card('Birds').getAttribute('aria-label')!, /Reduced/);
  });
}

for (const [width, height, fontScale, across] of [[375, 667, 1, 2], [440, 956, 1, 2], [375, 667, 2.4, 1]] as const) {
  test('a pack keeps two cards a row until large text needs one, at ' + width + ' pt, scale ' + fontScale, async t => {
    Object.assign(screen, {width, height, fontScale});
    const cards = ['Mine', 'AI Central', 'Fish', 'Birds'].map(name => ({name}));
    const {id} = await draw(t, h(RankPack, {
      prompt: {type: 'rankPack', title: '', buttonLabel: '', index: 0, total: 3, generation: 2, cards},
      order: [], active: true, clearance: 0, busy: false, change() {}, submit() {},
    }));
    const tile = native(id('ranking.grid').firstElementChild!).style.width;
    assert.ok(tile * across + 8 * (across - 1) <= width - 32 + 0.01 && tile * (across + 1) > width - 32);
    assert.ok(native(id('details.Mine')).style.width >= 44 && native(id('details.Mine')).style.height >= 44);
    assert.ok(native(id('ranking.undo')).style.minHeight >= 44 && native(id('ranking.lock')).style.minHeight >= 44);
  });
}

for (const [width, fontScale] of [[375, 1], [375, 1.6], [440, 1]]) {
  test('ranking instructions and progress scale with width at ' + width + ', accessibility ' + fontScale, async t => {
    Object.assign(screen, {width, height: width === 440 ? 956 : 667, fontScale});
    const prompt: Prompt = {type: 'rankPack', title: 'Rank', buttonLabel: 'Lock pack',
      index: 0, total: 3, generation: 2, cards: [{name: 'Mine'}, {name: 'Birds'}]};
    const view = game();
    view.game.phase = 'drafting';
    view.game.generation = 2;
    view.requestId = 'rank';
    view.waitingFor = prompt;
    const {id} = await draw(t, play(view));
    const heading = id('ranking.scroll').querySelector('[data-role="header"]')!;
    const progress = id('ranking.progress');
    const scale = width / 440;
    function check(text: Element, size: number, height: number) {
      const {style} = native(text);
      assert.equal(style.fontSize, size * scale);
      assert.equal(style.lineHeight, height * scale);
    }
    check(heading, 20, 26);
    check(heading.nextElementSibling!, 13, 18);
    check(progress.firstElementChild!, 15, 20);
    check(progress.lastElementChild!, 13, 18);
  });
}

test('ranking keeps the complete lock control above the tabs and Recap within the scrolling content', async t => {
  const view = game();
  view.game.phase = 'drafting';
  view.requestId = 'pack';
  view.recap = {sinceMove: true, entries: [{text: 'Played Mine', timestamp: 1, private: false}]};
  view.waitingFor = {type: 'rankPack', title: 'Rank', buttonLabel: 'Lock pack', index: 0, total: 3,
    generation: 3, cards: ['Mine', 'Fish', 'Birds', 'AI Central'].map(name => ({name}))};
  const {id, tap} = await draw(t, play(view));
  assert.ok(id('ranking.scroll').contains(id('recap.toggle')));
  assert.ok(!id('recap.all'));
  await tap('recap.toggle');
  assert.ok(id('recap.all'));
  assert.equal(native(id('ranking.scroll')).style.flex, 1);
  const controls = id('ranking.undo').closest('[data-id="ranking.controls"]')!;
  assert.ok(!controls.contains(id('ranking.lock')));
  assert.equal(controls.nextElementSibling, id('ranking.lock').parentElement);
  assert.equal(native(controls).style.flexShrink, 0);
  assert.equal(native(controls).style.maxHeight, '50%');
});

test('a pack answers a touch during a check, and a delayed one stays grey while it is read again', async t => {
  const view = game();
  view.game.phase = 'drafting';
  view.requestId = 'first';
  const cards = ['Mine', 'AI Central', 'Giant Ice Asteroid', 'Media Archives'].map(name => ({name}));
  view.waitingFor = {type: 'rankPack', title: 'Rank your top pick first', buttonLabel: 'Lock pack', index: 0, total: 3, generation: 3, cards};
  const {id, get, render, tap} = await draw(t, play(view));
  for (const {name} of cards) await tap('rank.' + name);
  const color = () => native(id('ranking.lock')).style.backgroundColor;
  const ready = color();
  await render(play(view, {busy: true, refreshing: true}));
  assert.equal(color(), ready);
  assert.ok(!get('[aria-label="Updating game"]'));
  await act(() => Reflect.get(native(id('rank.Mine')), 'onTouchStart')());
  assert.ok(get('[aria-label="Updating game"]'));
  assert.notEqual(color(), ready);
  await render(play(view, {delayed: true}));
  assert.notEqual(color(), ready);
  await render(play(view, {delayed: true, busy: true, refreshing: true}));
  assert.notEqual(color(), ready);
});
