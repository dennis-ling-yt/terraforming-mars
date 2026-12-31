import assert from 'node:assert/strict';
import {test} from 'node:test';
import {act, cloneElement, createElement as h} from 'react';
import {draw, measure, native, screen} from './draw.ts';
import {bundledArt} from './bundledArt.ts';
import type {PlayerView, Prompt} from '../src/game.ts';
import {attemptedMove, moveUpdate} from '../src/lobby.ts';
import {decisionKey} from '../src/turnDraft.ts';

const {decide} = await import('../src/decisions.ts');
const {styles} = await import('../src/UI.tsx');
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
  assert.equal(moveUpdate(attempt, nextRequest), 'We couldn’t confirm your draft pick.');
  assert.equal(moveUpdate(attempt, {...nextRequest, waitingFor: undefined}), 'We couldn’t confirm your draft pick.');
  assert.equal(moveUpdate(attempt, {...nextRequest, color: 'green'}), '');
});

test('a move outside the draft keeps its own wording when a draft follows, whatever its title', () => {
  const attempt = attemptedMove({...view, game: {...view.game, phase: 'action'}}, 'Draft');
  assert.equal(moveUpdate(attempt, view, 'History'), '“Draft” · The decision changed. Check History.');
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
  test('the roster follows every rotation of ' + count + ' players in either pass direction', async t => {
    await bundledArt(t);
    const {id, render, text, main} = await draw(t, play(view));
    const seats = view.players.slice(0, count);
    for (const [generation, recipient] of [[2, seats[1]], [3, seats[count - 1]], [2, seats[count - 1]]] as const) {
      const pass = {type: 2, value: recipient.color};
      for (let index = 0; index < count; index++) {
        const players = [...seats.slice(count - index), ...seats.slice(0, count - index)];
        await render(play({...offer({title: {...title, data: [pass]}}), players, game: {...view.game, generation}}));
        const scroll = id('turn.scroll');
        const heading = scroll.querySelector<HTMLElement>('[data-role="header"]')!;
        assert.equal(text(heading), 'Keep 1 card');
        assert.equal(heading.getAttribute('aria-label'), 'Keep 1 card. Pass to ' + recipient.name);
        assert.ok(text(scroll).includes('Pass to ' + recipient.name));
        const roster = id('cards.seats');
        assert.equal(main.querySelectorAll('[data-id="cards.seats"]').length, 1);
        assert.ok(scroll.contains(roster));
        assert.ok(heading.compareDocumentPosition(roster) & window.Node.DOCUMENT_POSITION_FOLLOWING);
        assert.ok(roster.compareDocumentPosition(id('select.Birds')) & window.Node.DOCUMENT_POSITION_FOLLOWING);
        assert.doesNotMatch(text(scroll), /Play after Research| starts|You’re/);
        assert.deepEqual(Array.from(roster.children, node => node.getAttribute('data-id')), players.map(p => 'seat.' + p.color));
        for (const [i, player] of players.entries()) {
          const seat = id('seat.' + player.color);
          const name = i === index ? player.name + ' (you)' : player.name;
          const shown = text(seat).slice(1, -4);
          assert.ok(text(seat).startsWith(String(i + 1)) && text(seat).endsWith('? TR'));
          if (i === index) assert.equal(shown, 'You');
          else assert.ok(shown.startsWith('Pl') && shown.endsWith(player.name.slice(-1)));
          assert.equal(seat.getAttribute('aria-label'),
            name + ', Position ' + (i + 1) + ' of ' + count + (i === 0 ? ', starts' : '') + ', Drafting, TR unavailable');
        }
        const target = players.indexOf(recipient);
        const direction = count === 2 ? target - index : recipient === seats[1] ? 1 : -1;
        const arrows = roster.querySelectorAll('[data-id^="draft.arrow."]');
        assert.equal(arrows.length, count - 1);
        arrows.forEach((arrow, i) => {
          const outgoing = Math.abs(target - index) === 1 && i === Math.min(index, target);
          assert.deepEqual(native(arrow).style.transform, [{scaleX: direction}]);
          assert.equal(native(arrow).style.backgroundColor, outgoing ? '#69d6ff' : '#a4b3c4');
        });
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
  const {id, text, render} = await draw(t, play({...destination, players,
    waitingFor: {...destination.waitingFor, cards: cards.slice(0, 2)}}));
  const scroll = id('turn.scroll');
  await new Promise<void>(resolve => setImmediate(resolve));
  assert.equal(focus.mock.calls.at(-1)?.arguments[0], scroll.querySelector('[data-role="header"]'));
  assert.match(text(scroll), /^Keep 1 cardPass to alexandramontgomery/);
  assert.match(id('seat.black').getAttribute('aria-label')!, /^christopheralexander, Position 1 of 5, starts/);
  assert.match(id('seat.red').getAttribute('aria-label')!, /\(you\), Position 2 of 5/);
  assert.ok(!id('draft.arrow.0'), 'a nonadjacent recipient gives no direction');
  assert.equal(scroll.querySelectorAll('[data-id^="select."]').length, 2);
  const first = focus.mock.calls.at(-1)?.arguments[0];
  await render(play({...destination, players}));
  await new Promise<void>(resolve => setImmediate(resolve));
  assert.notEqual(focus.mock.calls.at(-1)?.arguments[0], first);
  assert.equal(focus.mock.calls.at(-1)?.arguments[0], scroll.querySelector('[data-role="header"]'));
});

test('an opponent named you is distinct from the viewer in both draft cues', async t => {
  await bundledArt(t);
  const opponent = {...view.players[1], name: 'you'};
  const {id, text} = await draw(t, play({...view, players: [opponent, view.thisPlayer]}));
  const scroll = id('turn.scroll');
  assert.ok(text(scroll).includes('Pass to Player “you”'));
  assert.equal(text(id('seat.blue')), '1Player “you”? TR');
  assert.equal(scroll.querySelector('[data-role="header"]')?.getAttribute('aria-label'), 'Keep 1 card. Pass to Player “you”');
  assert.match(id('seat.blue').getAttribute('aria-label')!, /^Player “you”, Position 1 of 2, starts/);
  assert.match(id('seat.red').getAttribute('aria-label')!, /\(you\), Position 2 of 2/);
});

test('the draft tells the next player from another one shown with the same name', async t => {
  await bundledArt(t);
  const [self, blue, green] = view.players;
  const {id, text} = await draw(t, play({...view, players: [self, {...blue, name: 'Atlas · Easy CPU'}, {...green, name: 'Atlas'}]}));
  const scroll = id('turn.scroll');
  assert.ok(text(scroll).includes('Pass to Atlas (blue)'));
  assert.equal(scroll.querySelector('[data-role="header"]')?.getAttribute('aria-label'), 'Keep 1 card. Pass to Atlas (blue)');
});

test('a missing draft title keeps the usual heading fallback', async t => {
  await bundledArt(t);
  const {id, text} = await draw(t, play(offer({title: undefined})));
  assert.match(text(id('turn.scroll')), /^Your turn/);
  assert.ok(id('select.Birds'));
});

const changePick = 'You can change your selection until all players have selected a card.';
const picked = 'Change your pick until everyone has picked.';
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
    assert.equal(native(id('draft.arrow.0')).style.backgroundColor, '#69d6ff');
    assert.ok(text(scroll).startsWith(quantity + 'Pass to Player 2' + picked));
    assert.equal(scroll.querySelector('[data-role="header"]')?.getAttribute('aria-label'),
      quantity + '. Pass to Player 2. ' + picked);
  }
});

test('a missing recipient array keeps the draft count and verified order', async t => {
  await bundledArt(t);
  const missing = {...title};
  Reflect.deleteProperty(missing, 'data');
  const {id, get} = await draw(t, play(offer({title: missing})));
  assert.ok(get('[aria-label="Keep 1 card"]'));
  assert.ok(id('draft.ring.blue') && !id('draft.arrow.0'));
  assert.ok(id('select.Windmills'));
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
    assert.ok(!id('draft.ring.blue') && !id('draft.arrow.0'));
    assert.ok(!id('cards.seats').querySelector('[aria-label*="Position "]'));
    assert.match(turn(), /Pass to Player 2/);
  }
  for (const data of [[], [...title.data, ...title.data], [{type: 2, value: 'red'}], [{type: 2, value: 'orange'}], [{type: 0, value: 'blue'}]]) {
    await render(play(offer({title: {...title, data}})));
    assert.match(turn(), /^Keep 1 card/);
    assert.doesNotMatch(turn(), /Pass to|\$\{0\}/);
    assert.ok(id('draft.ring.blue') && !id('draft.arrow.0'));
  }
  await render(play({...view, thisPlayer: blue}));
  assert.doesNotMatch(turn(), /Pass to/);
  assert.ok(!id('draft.ring.red') && !id('draft.arrow.0'));
  for (const players of [
    [self], [self, blue, blue], [self, blue, {...green, color: blue.color}],
    [self, {...blue, name: ''}], [self, blue, {...green, name: blue.name.toUpperCase()}],
  ]) {
    await render(play({...view, players}));
    assert.doesNotMatch(turn(), /Pass to/);
    assert.ok(!id('draft.ring.red') && !id('draft.arrow.0'));
  }
});

test('a repeated viewer color cannot label another player as You or copy the viewer score', async t => {
  await bundledArt(t);
  const [self, blue, green] = view.players;
  const other = {...green, color: self.color, victoryPointsBreakdown: {...green.victoryPointsBreakdown, total: 31}};
  const {id, text} = await draw(t, play({...view, players: [self, blue, other],
    thisPlayer: {...self, victoryPointsBreakdown: {...self.victoryPointsBreakdown, total: 26}},
    game: {...view.game, gameOptions: {...view.game.gameOptions, showVP: 'all'}}}));
  const rival = id('cards.seats').lastElementChild!;
  assert.match(id('cards.seats').firstElementChild!.getAttribute('aria-label')!, /Player 1 \(you\).*26 victory points/);
  assert.match(rival.getAttribute('aria-label')!, /^Player 3, Drafting, TR unavailable, 31 victory points$/);
  assert.match(rival.textContent!, /Player 3/);
  assert.ok(!id('draft.ring.red') && !id('draft.arrow.0'));
  assert.match(text(id('turn.scroll')), /Pass to Player 2/);
});

test('identical viewer entries leave ownership ambiguous while the pass remains known', async t => {
  await bundledArt(t);
  const [self, blue] = view.players;
  const {id, text} = await draw(t, play({...view, players: [self, blue, {...self}]}));
  assert.ok(!id('cards.seats').querySelector('[aria-label*="(you)"]'));
  assert.ok(!id('game.underline') && !id('draft.arrow.0'));
  assert.match(text(id('turn.scroll')), /^Keep 1 cardPass to Player 2/);
});

test('a missing viewer and incomplete seat keep the offer without a fabricated seat number or name', async t => {
  await bundledArt(t);
  const [, blue, green] = view.players;
  const missing = {...green};
  Reflect.deleteProperty(missing, 'color');
  Reflect.deleteProperty(missing, 'name');
  const {id, text} = await draw(t, play({...view, players: [blue, missing]}));
  const seat = id('cards.seats').lastElementChild!;
  assert.doesNotMatch(seat.getAttribute('aria-label')!, /undefined|Seat 0|Position|\(you\)/);
  assert.doesNotMatch(seat.textContent!, /undefined/);
  assert.match(text(id('turn.scroll')), /^Keep 1 cardPass to Player 2/);
  assert.ok(id('select.Windmills') && !id('draft.arrow.0'));
});

test('unknown messages keep the server’s full text and only standard card drafts add play order', async t => {
  await bundledArt(t);
  const {render, id, text} = await draw(t, play(offer({title: {...title, message: 'Send a project to ${0}'}})));
  assert.match(text(id('turn.scroll')), /^Send a project to Player 2/);
  assert.ok(id('draft.ring.red') && !id('draft.arrow.0'));
  for (const next of [offer({min: 0}), offer({max: 2}), offer({optional: true})]) {
    await render(play(next));
    assert.match(text(id('turn.scroll')), /^Keep 1 card and pass the rest to Player 2/);
    assert.ok(!id('draft.arrow.0'));
  }
  for (const next of [
    {...view, game: {...view.game, phase: 'initial_drafting'}},
    {...view, game: {...view.game, phase: 'research'}},
    offer({type: 'option'}),
  ]) {
    await render(play(next));
    const turn = text(id('turn.scroll'));
    assert.match(turn, /^Keep 1 card and pass the rest to Player 2/);
    assert.ok(!id('turn.scroll').contains(id('cards.seats')) && !id('draft.ring.red'));
  }
});

test('large text leaves room between rings and arrows and Cards restores fixed seats', async t => {
  await bundledArt(t);
  Object.assign(screen, {width: 375, height: 667, fontScale: 1.6});
  const [red, blue, green, yellow, black] = view.players;
  const players = [{...blue, name: 'alexander'}, {...green, name: 'alexandramontgomery'}, yellow, black, red];
  const {main, id, tap, text, render} = await draw(t, play({...view, players}));
  const turn = id('turn.scroll');
  const roster = id('cards.seats');
  const slot = roster.parentElement!.parentElement!;
  const arrow = native(id('draft.arrow.0')).style;
  const ring = native(id('draft.ring.blue')).style;
  const stride = Reflect.get(native(roster), 'snapToInterval');
  assert.ok(stride >= ring.width + arrow.width + 12);
  const gap = stride - native(id('seat.blue')).style.width;
  assert.ok(-arrow.right > arrow.width && -arrow.right < gap, 'no half arrows at a scroll stop');
  assert.ok(ring.width > 27 && arrow.width > 30);
  assert.ok(id('cards.overflow'));
  assert.match(text(id('seat.blue')), /^1a.*…er\? TR$/);
  assert.match(text(id('seat.green')), /^2a.*…ry\? TR$/);
  assert.match(id('seat.blue').getAttribute('aria-label')!, /^alexander, Position 1 of 5/);
  assert.match(id('seat.green').getAttribute('aria-label')!, /^alexandramontgomery, Position 2 of 5/);
  const moves: number[] = [];
  Object.assign(turn, {scrollTo: ({y}: {y: number}) => moves.push(y)});
  await act(() => {
    measure(slot, 343, 118);
    Reflect.get(native(turn), 'onScroll')({nativeEvent: {contentOffset: {y: 100}}});
  });
  await tap('tab.2');
  assert.equal(main.querySelectorAll('[data-id="cards.seats"]').length, 1);
  assert.ok(!turn.contains(id('cards.seats')));
  assert.ok(turn.contains(slot));
  assert.equal(native(slot).style.height, 118);
  assert.match(text(id('seat.blue')), /^1a.*…er\? TR$/);
  assert.match(id('seat.green').getAttribute('aria-label')!, /^alexandramontgomery, Position 2 of 5/);
  await tap('tab.0');
  assert.equal(main.querySelectorAll('[data-id="cards.seats"]').length, 1);
  assert.ok(turn === id('turn.scroll') && turn.contains(id('cards.seats')));
  assert.deepEqual(moves, []);
  await render(play({...view, waitingFor: undefined}));
  assert.ok(!id('draft.ring.red'));
  assert.match(id('seat.red').getAttribute('aria-label')!, /Position 1 of 5/);
});

test('covered and unconfirmed drafts return to a single header roster', async t => {
  await bundledArt(t);
  const page = play(view);
  const {id, main, render} = await draw(t, page);
  for (const props of [{covered: true}, {confirmMove: () => assert.fail()}]) {
    await render(cloneElement(page, props));
    assert.equal(main.querySelectorAll('[data-id="cards.seats"]').length, 1);
    assert.ok(!id('turn.scroll').contains(id('cards.seats')));
    assert.match(id('seat.red').getAttribute('aria-label')!, /Position 1 of 5/);
    await render(page);
    assert.equal(main.querySelectorAll('[data-id="cards.seats"]').length, 1);
    assert.ok(id('turn.scroll').contains(id('cards.seats')));
    assert.equal(id('draft.ring.red').textContent, '1');
  }
});

test('G2 puts a bare Home icon and private score beside the tracks in Draft', async t => {
  await bundledArt(t);
  Object.assign(screen, {width: 440, height: 956});
  const submit = t.mock.fn();
  const back = t.mock.fn();
  const table = structuredClone(offer({cards: cards.slice(2)}));
  table.game.gameOptions.showVP = 'yours';
  table.draftedCards = [{name: 'Mine'}, {name: 'Acquired Company'}];
  table.players[1].name = 'atlas';
  Object.assign(table.thisPlayer, {terraformRating: 26, victoryPointsBreakdown: {total: 26},
    megacredits: 38, steel: 2, titanium: 0, plants: 0, energy: 0, heat: 1, steelValue: 2, titaniumValue: 3,
    megacreditProduction: 0, steelProduction: 0, titaniumProduction: 0, plantProduction: 0, energyProduction: 0, heatProduction: 1});
  const page = cloneElement(play(table), {onSubmit: submit, onBack: back});
  const {id, get, tap, render, text} = await draw(t, page);
  const home = get('[aria-label="Back to games"]');
  assert.ok(home.querySelector('[data-icon="home-outline"]'));
  const button = native(home).style;
  assert.deepEqual([button.width, button.height, button.backgroundColor, button.borderWidth], [44, 44, undefined, undefined]);
  assert.equal(styles.page.backgroundColor, '#04060a');
  assert.equal(text(id('game.stats')), 'G226 VP-14°/8°0%/14%9/9');
  assert.equal(native(id('game.phase').firstElementChild!).style.fontSize, 16);
  assert.match(text(id('seat.red')), /You26 TR/);
  const tracks = ['phase', 'ownScore', 'temperature', 'oxygen', 'oceans'];
  assert.deepEqual(tracks.map(key => id('game.' + key).getAttribute('aria-label')), [
    'Test, Generation 2', 'Your score, 26 victory points', '-14 degrees Celsius, target 8 degrees Celsius',
    '0 percent oxygen, target 14 percent oxygen', '9 of 9 oceans, complete',
  ]);
  assert.ok(id('game.oceans').querySelector('[data-icon="checkmark-circle"]'));
  const stock = id('game.stock');
  assert.deepEqual(Array.from(stock.querySelectorAll('[aria-label*=", stock "]'), node => node.textContent),
    ['38+0', '×22+0', '×30+0', '0+0', '0+0', '1+1']);
  const heading = get('[aria-label="Keep 1 card. Pass to atlas"]');
  assert.equal(native(heading).style.fontFamily, 'Prototype');
  assert.equal(native(heading).style.fontSize, 28);
  assert.equal(native(heading.parentElement!).style.flexWrap, 'wrap');
  assert.equal(native(heading.nextElementSibling!).style.fontFamily, undefined);
  const reference = id('draft.reference');
  const gap = native(reference.parentElement!).style.gap;
  const drafted = reference.querySelector('[data-role="header"]')!;
  assert.equal(gap, 22);
  assert.equal(native(drafted).style.fontSize, 22);
  const content = Object.assign({}, ...Reflect.get(native(id('turn.scroll')), 'contentContainerStyle'));
  assert.equal(content.padding, 16);
  for (const name of ['Windmills', 'Designed Microorganisms', 'Mine', 'Acquired Company']) {
    const face = id('details.' + name).parentElement!.parentElement!;
    assert.equal(native(face).style.width, 200);
    assert.equal(native(face.parentElement!.parentElement!).style.gap, 8);
  }

  // At 3x the native text boxes add a pixel per line, including the stock rate and both roster lines.
  const line = (element: Element) => native(element).style.lineHeight + 1 / 3;
  const strip = native(id('game.stockLines')).style;
  const toolbar = native(home.parentElement!).style;
  const steel = stock.querySelector('[aria-label^="Steel,"]')!.firstElementChild!;
  const stockHeight = 2 * strip.paddingVertical + strip.borderTopWidth + strip.borderBottomWidth +
    native(steel.firstElementChild!).style.height + native(steel.lastElementChild!).style.marginTop + line(steel.lastElementChild!);
  const ring = id('draft.ring.red');
  const [, name, rating] = ring.parentElement!.querySelectorAll('span');
  const ringTop = 62 + button.height + toolbar.paddingTop + toolbar.paddingBottom + strip.marginTop + strip.marginBottom +
    stockHeight + content.padding + line(heading) + gap;
  assert.equal(Math.round(ringTop * 3), 716);
  const form = reference.previousElementSibling!;
  assert.ok(form.contains(id('cards.picker')));
  const offerTop = ringTop + native(ring).style.height + native(name).style.marginTop + line(name) + line(rating) +
    gap + (native(form).style.marginTop ?? 0);

  // The picker occupies 155 pt, including the space below the 464 pixel Windmills face.
  const draftedTop = offerTop + 155 + gap + (native(reference).style.marginTop ?? 0) + line(drafted) + native(drafted.parentElement!).style.gap;
  assert.deepEqual([Math.round(offerTop * 3), Math.round(draftedTop * 3)], [1008, 1659]);
  const action = id('turn.submit');
  const state = () => Reflect.get(native(action), 'accessibilityState');
  assert.equal(text(action), 'Choose card');
  assert.ok(state().disabled);
  const faded = native(action).style.backgroundColor;
  assert.equal(native(id('turn.actions')).style.backgroundColor, undefined);
  await tap(action);
  await tap('select.Windmills');
  assert.equal(text(action), 'Draft');
  assert.ok(!state().disabled);
  assert.notEqual(native(action).style.backgroundColor, faded);
  assert.equal(native(action).style.backgroundColor, '#69d6ff');
  assert.equal(native(action).style.minHeight, 54);
  assert.equal(id('game.tabs').querySelectorAll('[data-role="tab"]').length, 5);
  assert.ok(Reflect.get(native(id('tab.0')), 'accessibilityState').selected);
  assert.ok(id('tab.0').querySelector('[data-icon="flash"][data-color="#69d6ff"]'));
  assert.equal(native(id('tab.0').querySelector('span')!).style.fontSize, 10);
  assert.equal(native(id('game.tabs')).style.backgroundColor, '#1a2230');
  assert.equal(native(action).style.borderRadius, 8);
  await render(cloneElement(page, {busy: true}));
  assert.ok(state().busy && state().disabled && action.querySelector('b'));
  await tap(action);
  assert.equal(submit.mock.callCount(), 0);
  await render(page);
  const press = Reflect.get(native(action), 'onPress');
  const timestamp = Date.now() + 1000;
  await act(() => {
    press({nativeEvent: {timestamp}});
    press({nativeEvent: {timestamp: timestamp + 10}});
  });
  assert.equal(submit.mock.callCount(), 1);
  assert.deepEqual(submit.mock.calls[0].arguments[0], {type: 'card', cards: ['Windmills']});
  await tap(get('[aria-label="Back to games"]'));
  assert.equal(back.mock.callCount(), 1);
});

test('at 375 XXXL the Drafted heading and both cards fit together at the end of Turn after a tab return', async t => {
  await bundledArt(t);
  Object.assign(screen, {width: 375, height: 667, fontScale: 1.35});
  const table = {...offer({cards: cards.slice(2)}), draftedCards: [{name: 'Mine'}, {name: 'Acquired Company'}]};
  const {id, tap} = await draw(t, play(table));
  const list = id('turn.scroll');
  const moves: number[] = [];
  Object.assign(list, {scrollTo: ({y}: {y: number}) => moves.push(y)});
  const viewport = 409.5;
  await act(() => measure(list, 375, viewport));
  await tap('select.Windmills');
  for (const name of ['Windmills', 'Designed Microorganisms']) {
    const lens = native(id('details.' + name)).style;
    assert.deepEqual([lens.width, lens.height, native(id('select.' + name)).style.bottom], [44, 44, 44]);
  }
  const group = id('draft.reference');
  const heading = group.querySelector('[data-role="header"]')!;
  assert.equal(heading.textContent, 'Drafted · 2');
  assert.ok(list.contains(group) && !list.contains(id('turn.actions')));
  assert.equal(Reflect.get(native(list), 'scrollEnabled') ?? true, true);
  const content = Object.assign({}, ...Reflect.get(native(list), 'contentContainerStyle'));
  const gap = native(group.parentElement!).style.gap;
  const before = gap + (native(group).style.marginTop ?? 0);
  const aboveOffer = gap + (native(group.previousElementSibling!).style.marginTop ?? 0);

  // Measured from the list origin through the roster, then the picker and the tallest drafted face.
  const offerTop = 162.5 + aboveOffer;
  const draftedTop = offerTop + 186 + before;
  const height = 32.5 + native(heading.parentElement!).style.gap + 158;
  const end = draftedTop + height + content.paddingBottom - viewport;
  assert.ok(end > 0 && draftedTop > end && content.paddingBottom > 0);
  assert.ok(offerTop + 186 < viewport);
  await act(() => Reflect.get(native(list), 'onScroll')({nativeEvent: {contentOffset: {y: end}}}));
  await tap('tab.2');
  await tap('tab.0');
  assert.equal(id('turn.scroll'), list);
  assert.deepEqual(moves, []);
  assert.ok(Reflect.get(native(id('select.Windmills')), 'accessibilityState').checked);
  for (const name of ['Mine', 'Acquired Company']) {
    assert.ok(group.contains(id('details.' + name)));
    assert.equal(native(id('details.' + name).parentElement!.parentElement!).style.width, 167.5);
  }
});

test('draft score policies and focused tracks survive a crowded header', async t => {
  await bundledArt(t);
  Object.assign(screen, {width: 375, height: 667, fontScale: 1.6});
  const game = structuredClone(view);
  for (const player of game.players) Object.assign(player, {victoryPointsBreakdown: {total: player === game.thisPlayer ? 26 : 91}});
  game.game.gameOptions.showVP = 'yours';
  const {id, render, get} = await draw(t, play(game));
  assert.ok(!get('[aria-label*="91 victory points"]'));
  const row = id('game.stats');
  const target = id('game.oceans');
  const scroll = t.mock.fn();
  Object.assign(row, {getInnerViewRef: () => row, scrollTo: scroll});
  Object.assign(target, {measureLayout: (_: Element, done: (x: number, y: number, w: number) => void) => done(380, 0, 80)});
  await act(() => {
    measure(row.parentElement!, 290, 52);
    for (const key of ['phase', 'ownScore', 'temperature', 'oxygen', 'oceans']) measure(id('game.' + key), 80, 36);
  });
  assert.ok(id('game.overflow'));
  Reflect.get(native(target), 'onFocus')();
  assert.ok(scroll.mock.calls.at(-1)?.arguments[0].x >= 460 - 268);
  for (const showVP of ['all', 'none'] as const) {
    await render(play({...game, game: {...game.game, gameOptions: {...game.game.gameOptions, showVP}}}));
    assert.ok(!id('game.ownScore'));
    assert.equal(!!get('[aria-label*="91 victory points"]'), showVP === 'all');
    assert.equal(!!get('[aria-label*="26 victory points"]'), showVP === 'all');
  }
});

test('incomplete draft prompts keep the cards without inventing a recipient', async t => {
  await bundledArt(t);
  const {id, render, text} = await draw(t, play(view));
  for (const field of ['data', 'message']) {
    const incomplete = {...title, message: 'Send a project to ${0}'};
    Reflect.deleteProperty(incomplete, field);
    await render(play(offer({title: incomplete})));
    assert.doesNotMatch(text(id('turn.scroll')), /Pass to|\$\{0\}|undefined/);
    assert.ok(id('select.Birds'));
  }
});

test('an ambiguous offer cannot validate the same card name twice', () => {
  const duplicate = offer({cards: [...cards, {...cards[0], isDisabled: true}]});
  assert.ok(!decide(duplicate, duplicate.waitingFor, {cards: ['Birds']}).response);
  assert.deepEqual(decide(duplicate, duplicate.waitingFor, {cards: ['Mine']}).response, {type: 'card', cards: ['Mine']});
});

test('a stale viewer can inspect the offer but cannot send a Draft', async t => {
  await bundledArt(t);
  const {id, tap, render, get} = await draw(t, play(view));
  const disabled = () => Reflect.get(native(id('turn.submit')), 'disabled');
  const selected = () => Reflect.get(native(id('select.Birds')), 'accessibilityState').checked;
  for (const changed of [
    {...view, players: view.players.slice(1)},
    {...view, thisPlayer: {...view.thisPlayer, color: 'green'}},
  ]) {
    await tap('select.Birds');
    assert.equal(disabled(), false);
    await render(play(changed));
    assert.equal(selected(), false);
    await tap('select.Birds');
    assert.equal(disabled(), true);
    await tap('details.Birds');
    assert.ok(get('aside [data-id="reader.face"]'));
    await tap(get('[aria-label="Close details"]'));
    await tap('turn.submit');
    await render(play(view));
    assert.equal(selected(), false);
    assert.equal(disabled(), true);
  }
});

test('a Cards reader keeps its place on refresh and closes when the next pack includes the same drafted card', async t => {
  await bundledArt(t);
  const table = {...offer({cards: cards.slice(2)}), draftedCards: [{name: 'Mine'}]};
  const {id, get, tap, render} = await draw(t, play(table));
  await tap('tab.2');
  const scroll = id('cards.scroll');
  await tap(scroll.querySelector<HTMLElement>('[data-id="details.Mine"]')!);
  assert.ok(get('aside'));
  await render(play(structuredClone(table)));
  assert.ok(get('aside'));
  await render(play({...table, requestId: 'new-pack', waitingFor: {...table.waitingFor, cards: [cards[0]]}}));
  assert.equal(id('cards.scroll'), scroll);
  assert.ok(!get('aside'));
});

test('Draft Recap links only current public placements and leaves the pick intact', async t => {
  await bundledArt(t);
  const tile = {id: '34', event: 'city'};
  const entry = {text: 'Player 2 placed city tile at 34', timestamp: 1, private: false, history: {actor: 'blue', tile}};
  const table = structuredClone(view);
  Object.assign(table.game, {awards: [], milestones: []});
  table.game.spaces = [{id: '34', a9: 'E8', color: 'blue', tileType: 2, spaceType: 'land', bonus: [], placement: tile}];
  table.recap = {sinceMove: true, entries: [entry, {...entry, private: true, text: 'Private note'}]};
  const {id, main, tap, render, get, text} = await draw(t, play(table));
  const city = '[aria-label="Show city on Mars"]';
  await tap('select.Birds');
  assert.ok(!get(city));
  await tap('recap.toggle');
  assert.equal(main.querySelectorAll(city).length, 1);
  assert.equal(id('recap.all').getAttribute('data-role'), 'link');
  assert.equal(native(id('recap.all').firstElementChild!).style.textDecorationLine, undefined);
  assert.match(text(id('turn.scroll')), /Player 2PlacedE8/);
  assert.doesNotMatch(text(id('turn.scroll')), /Private note/);
  await tap(get(city));
  assert.ok(get('[aria-label="Clear highlight"]'));
  await tap('tab.0');
  assert.equal(Reflect.get(native(id('select.Birds')), 'accessibilityState').checked, true);
  const stale = structuredClone(table);
  stale.game.spaces[0].placement = {event: 'old'};
  await render(play(stale));
  assert.ok(!get(city));
  assert.match(text(id('turn.scroll')), /Player 2Placed city tile at E8/);
});

test('Draft shows no Recap box when no opponent did anything', async t => {
  await bundledArt(t);
  const table = structuredClone(view);
  Object.assign(table.game, {awards: [], milestones: []});
  const entries = ['Generation 2', 'First player this generation is Player 2'].map(text => ({text, timestamp: 1, private: false}));
  table.recap = {sinceMove: true, entries};
  const {main} = await draw(t, play(table));
  assert.equal(main.querySelector('[data-id="recap.toggle"]'), null);
});

test('a Draft after the end of a generation still counts what an opponent did in it', async t => {
  await bundledArt(t);
  const table = structuredClone(view);
  Object.assign(table.game, {awards: [], milestones: []});
  const line = (text: string, ordinal: number, actor?: string) => ({text, timestamp: 1, private: false, generation: 1, ordinal, actor});
  const entries = [line('Player 2 converted plants into greenery', 1, 'blue'), line('Player 2 passed', 2, 'blue'),
    line('Generation 2', 3), line('First player this generation is Player 2', 4)];
  table.recap = {sinceMove: true, entries: entries.slice(-3)};
  table.turnWindow = {scope: 'turn', boundary: 'cut', actions: {}, entries};
  for (const player of table.players) player.tableau = [{name: 'Helion'}];
  const {id, tap, text} = await draw(t, play(table));
  assert.match(text(id('recap.toggle')), /^Recap · 1 /);
  await tap('recap.toggle');
  assert.ok(id('recap.all'));
});
