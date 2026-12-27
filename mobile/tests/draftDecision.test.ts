import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createElement as h} from 'react';
import {draw, native, screen} from './draw.ts';
import {bundledArt} from './bundledArt.ts';
import type {PlayerView, Prompt} from '../src/game.ts';
import {attemptedMove, moveUpdate} from '../src/lobby.ts';
import {decisionKey} from '../src/turnDraft.ts';

const {default: PlaySession} = await import('../src/PlaySession.tsx');
const players = ['red', 'blue', 'green', 'yellow', 'black'].map((color, i) => ({
  name: 'Player ' + (i + 1), color, tags: {}, tableau: [], needsToDraft: true, cardCost: 3,
}));
const cards = [
  {name: 'Birds', calculatedCost: 10}, {name: 'Mine', calculatedCost: 4},
  {name: 'Windmills', calculatedCost: 6}, {name: 'Designed Microorganisms', calculatedCost: 16},
];
const title = {message: 'Select a card to keep and pass the rest to ${0}', data: [{type: 2, value: 'blue'}]};
const prompt = {type: 'card', title, buttonLabel: 'Select', cards, min: 1, max: 1, optional: false};
const view = {
  players, color: 'red', thisPlayer: players[0], requestId: 'first', waitingFor: prompt,
  cardsInHand: [], preludeCardsInHand: [], draftedCards: [], dealtProjectCards: [],
  game: {generation: 2, phase: 'drafting', step: 5, gameOptions: {boardName: 'Tharsis'},
    temperature: -14, oxygenLevel: 0, oceans: 9, spaces: [], passedPlayers: []},
} as unknown as PlayerView;

function offer(changes: Partial<Prompt>) {
  return {...view, waitingFor: {...prompt, ...changes}};
}

const reordered = offer({
  title: {data: [{value: 'blue', type: 2}], message: title.message},
  cards: cards.map(({name, calculatedCost}) => ({calculatedCost, name})),
});
const refreshed = offer({cards: [
  {...cards[0], facts: {owner: 'red'}, increases: [{track: 'oxygen', requested: 1, guaranteed: 0}]},
  ...cards.slice(1),
]});

test('only a drafting card prompt ignores field order and refreshed offer evidence', () => {
  const {type, ...terms} = prompt;
  assert.equal(decisionKey(view), decisionKey({...view, waitingFor: {...terms, type}}));
  assert.equal(decisionKey(view), decisionKey(reordered));
  assert.equal(decisionKey(view), decisionKey(refreshed));
  assert.equal(decisionKey(view), decisionKey({...view, marker: 'later', game: {...view.game, step: 6}}));
  for (const phase of ['research', 'action', undefined]) {
    const game = phase ? {...view.game, phase} : undefined;
    const key = (v: PlayerView) => decisionKey({...v, game} as PlayerView);
    assert.notEqual(key(view), key(reordered));
    assert.notEqual(key(view), key(refreshed));
  }
  assert.notEqual(decisionKey(offer({type: 'projectCard'})),
    decisionKey(offer({type: 'projectCard', cards: refreshed.waitingFor.cards})));
});

test('opening choices still compare every option and price across renewed requests', () => {
  const opening = {...view, waitingFor: {type: 'initialCards', title: 'Opening', buttonLabel: 'Save', options: [prompt]}};
  assert.equal(decisionKey(opening), decisionKey({...opening, requestId: 'renewed'}));
  assert.notEqual(decisionKey(opening), decisionKey({...opening, thisPlayer: {...view.thisPlayer, cardCost: 2}}));
  assert.notEqual(decisionKey(opening), decisionKey({...opening,
    waitingFor: {...opening.waitingFor, options: [reordered.waitingFor]}}));
});

test('draft rounds distinguish committed picks by name and order alone', () => {
  const picks = [{name: 'Fish'}, {name: 'Comet'}];
  const key = decisionKey({...view, draftedCards: picks});
  assert.equal(key, decisionKey({...view, draftedCards: picks.map(card => ({...card, calculatedCost: 8}))}));
  assert.notEqual(key, decisionKey({...view, draftedCards: picks.toReversed()}));
  assert.notEqual(key, decisionKey({...view, draftedCards: [picks[0], {name: 'Research'}]}));
  assert.notEqual(key, decisionKey(view));
});

const nextRequest = {...view, requestId: 'next'};
const nextGeneration = {...view, game: {...view.game, generation: 3}};
const destination = offer({title: {...title, data: [{type: 2, value: 'green'}]}});
const repack = offer({cards: cards.toReversed()});

test('the same request cannot carry a draft across seats, phases, packs or legal terms', () => {
  for (const next of [
    nextRequest, nextGeneration, destination, repack, {...view, color: 'green'},
    {...view, thisPlayer: {...view.thisPlayer, name: 'Another'}}, {...view, game: {...view.game, phase: 'research'}},
    offer({optional: true}), offer({min: 0}), offer({max: 2}), offer({purchaseCost: 3}),
    offer({cards: cards.slice(1)}), offer({cards: [{...cards[0], isDisabled: true}, ...cards.slice(1)]}),
    offer({cards: [{...cards[0], calculatedCost: 9}, ...cards.slice(1)]}),
  ]) assert.notEqual(decisionKey(view), decisionKey(next));
});

test('lobby recovery recognizes an equivalent refresh but distinguishes a new draft request', () => {
  const attempt = attemptedMove(view, 'Draft Birds');
  assert.match(moveUpdate(attempt, reordered), /still pending/);
  assert.match(moveUpdate(attempt, nextRequest), /decision changed/);
});

function play(next: PlayerView) {
  return h(PlaySession, {view: next, service: 'local', account: 'one', table: 'mars', title: 'Test', busy: false,
    save() {}, onBack() {}, onRematch() {}, async onRefresh() {}, onPreview: () => assert.fail(),
    onPreviewFailure: () => assert.fail(), onSubmit: () => assert.fail('A refresh submitted a move')});
}

for (const [width, height, fontScale, changed] of [
  [375, 667, 1, nextRequest], [440, 956, 1, nextGeneration],
  [375, 667, 1.6, destination], [440, 956, 1.6, repack],
] as const) {
  test('a mounted draft survives equivalent refreshes at ' + width + ' pt, scale ' + fontScale, async t => {
    await bundledArt(t);
    Object.assign(screen, {width, height, fontScale});
    const {id, tap, render} = await draw(t, play(view));
    const selected = (checked: boolean) => {
      assert.equal(Reflect.get(native(id('select.Birds')), 'accessibilityState').checked, checked);
      assert.equal(Reflect.get(native(id('turn.submit')), 'disabled'), !checked);
    };
    const scroll = id('turn.scroll');
    await tap('select.Birds');
    selected(true);
    for (const next of [reordered, refreshed]) {
      await render(play(next));
      selected(true);
      assert.ok(id('turn.scroll') === scroll);
    }
    await render(play(changed));
    selected(false);
  });
}

for (const count of [2, 3, 4, 5]) {
  test('play after Research follows every rotation of ' + count + ' players in either pass direction', async t => {
    await bundledArt(t);
    const {id, render, text} = await draw(t, play(view));
    const seats = view.players.slice(0, count);
    for (const generation of [2, 3]) {
      const recipient = generation === 2 ? seats[1] : seats[count - 1];
      const pass = {type: 2, value: recipient.color};
      for (let index = 0; index < count; index++) {
        const players = [...seats.slice(count - index), ...seats.slice(0, count - index)];
        await render(play({...offer({title: {...title, data: [pass]}}), players, game: {...view.game, generation}}));
        const scroll = id('turn.scroll');
        const heading = scroll.querySelector<HTMLElement>('[data-role="header"]')!;
        assert.equal(text(heading), 'Keep 1 card');
        assert.equal(heading.getAttribute('aria-label'), 'Keep 1 card. Pass to ' + recipient.name);
        assert.ok(text(scroll).includes('Pass to ' + recipient.name));
        const starter = index === 0 ? 'You start' : players[0].name + ' starts';
        const place = 'You’re ' + ['1st', '2nd', '3rd', '4th', '5th'][index] + ' of ' + count;
        const order = scroll.querySelector<HTMLElement>('[aria-label^="Play after Research"]')!;
        assert.equal(text(order), 'Play after Research' + starter + place);
        assert.equal(order.getAttribute('aria-label'), 'Play after Research. ' + starter + '. ' + place);
        assert.ok(heading.compareDocumentPosition(id('select.Birds')) & window.Node.DOCUMENT_POSITION_FOLLOWING);
        assert.ok(id('select.Designed Microorganisms').compareDocumentPosition(order) & window.Node.DOCUMENT_POSITION_FOLLOWING);
      }
    }
  });
}

test('a short pack keeps long names and uses the referenced player independently of order', async t => {
  await bundledArt(t);
  const {AccessibilityInfo} = await import('react-native');
  const focus = t.mock.method(AccessibilityInfo, 'sendAccessibilityEvent');
  Object.assign(screen, {width: 375, height: 667, fontScale: 1.6});
  const [self, blue, green, yellow, black] = view.players;
  const players = [{...black, name: 'christopheralexander'}, self, blue, {...green, name: 'alexandramontgomery'}, yellow];
  const {id, text} = await draw(t, play({...destination, players,
    waitingFor: {...destination.waitingFor, cards: cards.slice(0, 2)}}));
  const scroll = id('turn.scroll');
  await new Promise<void>(resolve => setImmediate(resolve));
  assert.equal(focus.mock.calls.at(-1)?.arguments[0], scroll.querySelector('[data-role="header"]'));
  assert.match(text(scroll), /^Keep 1 cardPass to alexandramontgomery/);
  assert.match(text(scroll), /christopheralexander startsYou’re 2nd of 5/);
  assert.equal(scroll.querySelectorAll('[data-id^="select."]').length, 2);
});

test('an opponent named you is distinct from the viewer in both draft cues', async t => {
  await bundledArt(t);
  const opponent = {...view.players[1], name: 'you'};
  const {id, text} = await draw(t, play({...view, players: [opponent, view.thisPlayer]}));
  const scroll = id('turn.scroll');
  assert.ok(text(scroll).includes('Pass to Player “you”'));
  assert.ok(text(scroll).includes('Player “you” starts'));
  assert.equal(scroll.querySelector('[data-role="header"]')?.getAttribute('aria-label'), 'Keep 1 card. Pass to Player “you”');
  assert.ok(scroll.querySelector('[aria-label="Play after Research. Player “you” starts. You’re 2nd of 2"]'));
});

test('a missing draft title keeps the usual heading fallback', async t => {
  await bundledArt(t);
  const {id, text} = await draw(t, play(offer({title: undefined})));
  assert.match(text(id('turn.scroll')), /^Your turn/);
  assert.ok(id('select.Birds'));
});

const changePick = 'You can change your selection until all players have selected a card.';
test('a five-card offer and optional replacements keep the actual quantity and deadline', async t => {
  await bundledArt(t);
  const pack = [...cards, {name: 'Fish'}];
  const pair = offer({min: 2, max: 2, cards: pack, title: {...title, message: 'Select two cards to keep and pass the rest to ${0}'}});
  const {id, render, text, tap} = await draw(t, play(pair));
  assert.match(text(id('turn.scroll')), /^Keep 2 cardsPass to Player 2/);
  await tap('select.Birds');
  assert.equal(Reflect.get(native(id('turn.submit')), 'disabled'), true);
  await tap('select.Fish');
  assert.equal(Reflect.get(native(id('turn.submit')), 'disabled'), false);
  for (const count of [1, 2]) {
    const previous = pack.slice(0, count);
    const repick = offer({min: count, max: count, optional: true,
      cards: [...pack.slice(count), ...previous.map(card => ({...card, isDisabled: count === 1}))],
      title: {...title, message: changePick + ' Passing to ${0}'}});
    await render(play({...repick, draftedCards: previous}));
    const scroll = id('turn.scroll');
    const quantity = count === 1 ? 'Change pick · 1 card' : 'Change pick · 2 cards';
    assert.ok(text(scroll).startsWith(quantity + 'Pass to Player 2' + changePick));
    assert.equal(scroll.querySelector('[data-role="header"]')?.getAttribute('aria-label'),
      quantity + '. Pass to Player 2. ' + changePick);
  }
});

test('missing or ambiguous evidence suppresses only the affected draft cue', async t => {
  await bundledArt(t);
  const {render, text, id} = await draw(t, play(view));
  const turn = () => text(id('turn.scroll'));
  const [self, blue, green] = view.players;
  for (const changes of [
    {game: {...view.game, generation: 1}}, {game: {...view.game, generation: NaN}},
    {thisPlayer: {...self, name: 'Other'}}, {thisPlayer: {...self, color: 'green'}},
    {players: [green, blue]}, {players: [self, blue, {...green, color: self.color}]},
    {players: [{...green, name: ' '}, self, blue]}, {players: [self, blue, {...green, name: self.name}]},
    {players: [...view.players, {...green, color: 'orange', name: 'Six'}]},
  ]) {
    await render(play({...view, ...changes}));
    assert.doesNotMatch(turn(), /Play after Research/);
    assert.match(turn(), /Pass to Player 2/);
  }
  for (const data of [[], [{type: 2, value: 'red'}], [{type: 2, value: 'orange'}], [{type: 0, value: 'blue'}]]) {
    await render(play(offer({title: {...title, data}})));
    assert.match(turn(), /^Keep 1 card/);
    assert.doesNotMatch(turn(), /Pass to|\$\{0\}/);
    assert.match(turn(), /Play after Research/);
  }
  await render(play({...view, thisPlayer: blue}));
  assert.doesNotMatch(turn(), /Pass to|Play after Research/);
  for (const players of [
    [self], [self, blue, blue], [self, blue, {...green, color: blue.color}],
    [self, {...blue, name: ''}], [self, blue, {...green, name: blue.name.toUpperCase()}],
  ]) {
    await render(play({...view, players}));
    assert.doesNotMatch(turn(), /Pass to|Play after Research/);
  }
});

test('unknown messages keep server wording and only standard card drafts add play order', async t => {
  await bundledArt(t);
  const {render, id, text} = await draw(t, play(offer({title: {...title, message: 'Send a project to ${0}'}})));
  assert.match(text(id('turn.scroll')), /^Send a project to Player 2/);
  assert.match(text(id('turn.scroll')), /Play after Research/);
  for (const next of [offer({min: 0}), offer({max: 2}), offer({optional: true})]) {
    await render(play(next));
    assert.match(text(id('turn.scroll')), /^Select a card to keep and pass the rest to Player 2/);
  }
  for (const next of [
    {...view, game: {...view.game, phase: 'initial_drafting'}},
    {...view, game: {...view.game, phase: 'research'}},
    offer({type: 'option'}),
  ]) {
    await render(play(next));
    const turn = text(id('turn.scroll'));
    assert.match(turn, /^Select a card to keep and pass the rest to Player 2/);
    assert.doesNotMatch(turn, /Play after Research/);
  }
});
