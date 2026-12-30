import assert from 'node:assert/strict';
import {test, type TestContext} from 'node:test';
import {act, createElement as h} from 'react';
import {draw, measure, native, screen} from './draw.ts';
import {bundledArt} from './bundledArt.ts';
import {emptyPayment, type Action, type PlayerView, type Prompt} from '../src/game.ts';
import {c, layout} from '../src/design.ts';
import {SessionDrafts} from '../src/turnDraft.ts';

const {decide} = await import('../src/decisions.ts');
const {Keyboard} = await import('react-native');
const {default: PlaySession} = await import('../src/PlaySession.tsx');
const cards = [{name: 'Mine'}, {name: 'Fish'}, {name: 'Birds'}];
const pick: Prompt = {type: 'card', title: 'Keep a card', buttonLabel: 'Select', cards, min: 1, max: 1};
const player = {name: 'Sol', color: 'blue', tableau: [], tags: {}, cardCost: 3, megacredits: 20, steel: 1, steelValue: 2};
const view = {
  thisPlayer: player, players: [player], color: player.color, requestId: 'first',
  game: {generation: 2, phase: 'action', passedPlayers: [], spaces: [], gameOptions: {}, temperature: -14, oxygenLevel: 4, oceans: 6},
  cardsInHand: [], preludeCardsInHand: [], draftedCards: [], dealtProjectCards: [],
} as unknown as PlayerView;
let time = Date.now();

function keyboard(t: TestContext) {
  const keys = new Map<string, () => void>();
  const prior = Keyboard.addListener;
  t.after(() => {Keyboard.addListener = prior;});
  Object.assign(Keyboard, {addListener(event: string, fn: () => void) {
    keys.set(event, fn);
    return {remove: () => keys.delete(event)};
  }});
  return (event: string) => act(() => keys.get(event)?.());
}

async function turn(t: TestContext, prompt: Prompt, state = view, preview?: Prompt) {
  if (state.game.phase === 'drafting') await bundledArt(t);
  const moves: Array<{action: Action; label: string}> = [];
  const previews: Action[][] = [];
  const page = (waitingFor: Prompt, busy = false) => h(PlaySession, {
    view: {...state, waitingFor}, service: 'local', table: 'one', account: 'sol', title: 'Test', busy,
    save() {}, onBack() {}, onRematch() {}, async onRefresh() {}, onPreviewFailure: () => assert.fail(),
    onPreview: async actions => {
      previews.push(actions);
      return actions.length === 1 ? {prompt: preview} : {};
    },
    onSubmit: (action, label) => moves.push({action, label}),
  });
  const ui = await draw(t, page(prompt));
  const {id, text, render} = ui;
  function action(label: string, disabled = false, name = 'turn.submit') {
    const button = id(name);
    assert.ok(button && !button.closest('[hidden]'), name);
    assert.equal(button.dataset.role, 'button');
    assert.equal(text(button), label);
    assert.equal(button.getAttribute('aria-label'), label);
    assert.equal(Reflect.get(native(button), 'disabled'), disabled);
    assert.equal(Reflect.get(native(button), 'accessibilityState').disabled, disabled);
    if (label === 'Choose card') {
      assert.equal(text().split(label).length, 2);
      assert.doesNotMatch(text(), /Choose \d.*cards?\.|Choose a project\./);
      assert.equal(native(button).style.backgroundColor, c.raised);
    }
  }
  const press = (target: string | HTMLElement = 'turn.submit', delay = 500) => act(async () => {
    time += delay;
    Reflect.get(native(typeof target === 'string' ? id(target) : target), 'onPress')({nativeEvent: {timestamp: time}});
  });
  return {...ui, moves, previews, action, press, refresh: (next = prompt, busy = false) => render(page(next, busy))};
}

function reachable(button: HTMLElement) {
  assert.ok(!button.closest('[hidden], [aria-hidden="true"]'), button.dataset.id);
  for (let node: HTMLElement | null = button; node && node.tagName !== 'MAIN'; node = node.parentElement) {
    assert.notEqual(Reflect.get(native(node), 'pointerEvents'), 'none', button.dataset.id);
  }
  return button;
}

for (const [width, height, fontScale] of [[375, 667, 1], [440, 956, 1], [375, 667, 2], [440, 956, 2]]) {
  for (const target of ['heat option', 'card face', 'card strip']) {
    test(`a second tap on the ${target} cannot confirm a move at ${width} pt, scale ${fontScale}`, async t => {
      Object.assign(screen, {width, height, fontScale});
      const card = {name: 'Advanced Alloys', calculatedCost: 9};
      const heat = 'Convert 8 heat into temperature';
      const player = {...view.thisPlayer, heat: 8};
      const {main, id, tap, action, press, moves} = await turn(t, {
        type: 'or', title: 'Take your first action', buttonLabel: 'Take action', options: [
          {type: 'option', title: heat, buttonLabel: 'Convert heat'},
          {type: 'projectCard', title: 'Play project card', buttonLabel: 'Play', cards: [card]},
        ],
      }, {...view, thisPlayer: player, players: [player], cardsInHand: [card]});
      const convert = target === 'heat option';
      assert.ok(!id('turn.submit'));
      if (!convert) {
        await tap('option.1');
        action('Choose card', true);
      }
      const choice = reachable(id(convert ? 'option.0' : 'select.' + card.name));
      const button = target === 'card strip' ? choice.nextElementSibling! : choice;
      const touch = () => ({nativeEvent: {timestamp: time, pageX: width / 2, pageY: height - 175}});
      time += 500;
      await act(() => Reflect.get(native(button), 'onPress')(touch()));
      const label = convert ? heat : 'Play Advanced Alloys';
      action(label);
      time += 45;
      await act(() => Reflect.get(native(id('turn.submit')), 'onPress')(touch()));
      assert.deepEqual(moves, []);
      assert.equal(Reflect.get(native(main.firstElementChild!), 'onStartShouldSetResponderCapture')(touch()), true);
      await press();
      const expected = convert ? {type: 'or', index: 0, response: {type: 'option'}}
        : {type: 'or', index: 1, response: {type: 'projectCard', card: card.name, payment: {...emptyPayment(), megacredits: 9}}};
      assert.deepEqual(moves, [{action: expected, label}]);
    });
  }

  for (const choice of ['resume', 'replace']) {
    test(`a double tap on ${choice} cannot submit a move at ${width} pt, scale ${fontScale}`, async t => {
      Object.assign(screen, {width, height, fontScale});
      const card = {name: 'Advanced Alloys', calculatedCost: 9};
      const pass = 'Pass for this generation';
      const {main, id, tap, action, press, moves} = await turn(t, {
        type: 'or', title: 'Take your next action', buttonLabel: 'Choose', options: [
          {type: 'option', title: pass, buttonLabel: 'Pass'},
          {type: 'projectCard', title: 'Play project card', buttonLabel: 'Play', cards: [card]},
        ],
      }, {...view, cardsInHand: [card]});
      await tap('option.0');
      await tap('tab.2');
      await tap('details.' + card.name);
      await press('card.start');
      const button = reachable(id('draft.' + choice));
      const touch = () => ({nativeEvent: {timestamp: time, pageX: width / 2, pageY: height - 120}});
      time += 500;
      await act(() => Reflect.get(native(button), 'onPress')(touch()));
      const label = choice === 'resume' ? pass : 'Play Advanced Alloys';
      action(label);
      await press('turn.submit', 45);
      assert.deepEqual(moves, []);
      assert.equal(Reflect.get(native(main.firstElementChild!), 'onStartShouldSetResponderCapture')(touch()), true);
      await press();
      const expected = choice === 'resume' ? {type: 'or', index: 0, response: {type: 'option'}}
        : {type: 'or', index: 1, response: {type: 'projectCard', card: card.name, payment: {...emptyPayment(), megacredits: 9}}};
      assert.deepEqual(moves, [{action: expected, label}]);
    });
  }

  for (const [kind, name, title] of [['Claim', 'Mayor', 'Claim a milestone'], ['Fund', 'Banker', 'Fund an award']] as const) {
    test(`a double tap on Mars cannot confirm ${kind} ${name} at ${width} pt, scale ${fontScale}`, async t => {
      Object.assign(screen, {width, height, fontScale});
      const game = {...view.game, milestones: [{name: 'Mayor', scores: [{color: 'blue', score: 3, claimable: true}]}],
        awards: [{name: 'Banker', scores: []}]};
      const goal = {action: kind, cost: 8, description: name};
      const {main, id, tap, action, press, moves} = await turn(t, {
        type: 'or', title: 'Take your first action', buttonLabel: '', options: [
          {type: 'or', title, buttonLabel: '', options: [{type: 'option', title: name, buttonLabel: kind, goal}]},
        ],
      }, {...view, game});
      await tap('tab.1');
      await tap('goal.' + name);
      const review = reachable(id('goal.review.' + name));
      const touch = () => ({nativeEvent: {timestamp: time, pageX: width / 2, pageY: height - 120}});
      time += 500;
      await act(() => Reflect.get(native(review), 'onPress')(touch()));
      const label = kind + ' ' + name + ' · 8 M€';
      action(label);
      await press('turn.submit', 45);
      assert.deepEqual(moves, []);
      const capture = Reflect.get(native(main.firstElementChild!), 'onStartShouldSetResponderCapture');
      assert.equal(capture(touch()), true);
      await press();
      assert.deepEqual(moves, [{action: {type: 'or', index: 0, response: {type: 'or', index: 0, response: {type: 'option'}}}, label}]);
    });
  }

  test('Draft accepts a quick distinct tap but rejects a repeat at ' + width + ' pt, scale ' + fontScale, async t => {
    Object.assign(screen, {width, height, fontScale});
    const state = {...view, game: {...view.game, phase: 'drafting'}};
    const {main, id, action, moves} = await turn(t, pick, state);
    const face = {pageX: 85, pageY: 270};
    const dock = {pageX: width / 2, pageY: height - 120};
    const capture = Reflect.get(native(main.firstElementChild!), 'onStartShouldSetResponderCapture');
    time += 500;
    await act(() => Reflect.get(native(id('select.Birds')), 'onPress')({nativeEvent: {...face, timestamp: time}}));
    action('Draft');
    time += 180;
    assert.ok(capture({nativeEvent: {...face, timestamp: time}}));
    const event = {nativeEvent: {...dock, timestamp: time}};
    assert.ok(!capture(event));
    const send = Reflect.get(native(id('turn.submit')), 'onPress');
    await act(() => send(event));
    assert.deepEqual(moves, [{action: {type: 'card', cards: ['Birds']}, label: 'Draft'}]);
    time += 120;
    await act(() => send({nativeEvent: {...dock, timestamp: time}}));
    assert.equal(moves.length, 1);
  });

  test('a shrinking viewport ignores pull overscroll when revealing a pick at ' + width + ' scale ' + fontScale, async t => {
    Object.assign(screen, {width, height, fontScale});
    const {id, tap} = await turn(t, pick, {...view, game: {...view.game, phase: 'drafting'}});
    await tap('select.Birds');
    const list = id('turn.scroll');
    const marker = id('select.Birds').parentElement!.previousElementSibling!;
    const offsets: number[] = [];
    Object.assign(list, {getInnerViewRef: () => list, scrollTo: ({y}: {y: number}) => offsets.push(y)});
    Object.assign(marker, {measureLayout: (_: Element, done: (x: number, y: number, w: number, h: number) => void) =>
      done(0, 85, 160, 213)});
    await act(() => measure(list, width, 405));
    Reflect.get(native(list), 'onScroll')({nativeEvent: {contentOffset: {y: -56}}});
    await act(() => measure(list, width, 335));
    assert.deepEqual(offsets, []);
    Reflect.get(native(list), 'onScroll')({nativeEvent: {contentOffset: {y: 0}}});
    await act(() => measure(list, width, 250));
    assert.deepEqual(offsets, [298 + layout.gap - 250]);
  });

  test('visible draft lenses stay separate from submit at ' + width + ' pt, scale ' + fontScale, async t => {
    Object.assign(screen, {width, height, fontScale});
    const pack = ['Birds', 'Mine', 'Designed Microorganisms', 'Windmills'].map(name => ({name}));
    const draft = {...pick, cards: pack};
    const state = {...view, game: {...view.game, phase: 'drafting'}};
    const {id, get, tap, action, press, moves, refresh} = await turn(t, draft, state);
    for (const optional of [false, true]) {
      if (optional) await refresh({...draft, optional, cards: [{...pack[0], isDisabled: true}, ...pack.slice(1)]});
      const name = optional ? 'Mine' : 'Birds';
      const list = id('turn.scroll');
      const lenses = pack.map(card => id('details.' + card.name));
      const cells = lenses.map(lens => lens.parentElement!.parentElement!.parentElement!);
      const grid = cells[0].parentElement!;
      const viewport = Math.floor(height / 2);
      const face = Math.ceil(viewport * 0.62);
      await act(() => {
        measure(list, width, viewport);
        cells.forEach(cell => measure(cell, native(cell).style.width, face));
        grid.querySelectorAll('[data-art]').forEach(image => Reflect.get(native(image), 'onLoadEnd')?.());
      });
      await tap(reachable(id('select.' + name)));
      action('Draft');
      const dock = id('turn.actions');
      const body = dock.previousElementSibling!;
      assert.ok(body.contains(list) && list.contains(id('details.Designed Microorganisms')));
      assert.equal(native(body).style.flex, 1);
      assert.notEqual(native(dock).style.position, 'absolute', 'a translucent Draft over a lens takes the tap');
      assert.ok(native(dock).style.marginBottom >= native(id('game.tabs')).style.bottom + 62);
      const end = native(grid).style.height - viewport;
      assert.ok(end > 0);
      const reveal = native(cells[2]).style.top + face - viewport;
      for (const offset of new Set([0, end / 2, reveal, end])) {
        Reflect.get(native(list), 'onScroll')({nativeEvent: {contentOffset: {y: offset}}});
        const lens = lenses.find((node, i) => {
          const bottom = native(cells[i]).style.top + face - offset;
          return (offset !== reveal || i === 2) && bottom <= viewport && bottom >= native(node).style.height;
        });
        assert.ok(lens);
        await tap(reachable(lens));
        assert.ok(get('aside [data-id="reader.face"]'));
        if (offset === reveal) assert.ok(get('aside [aria-label="Select card"]'));
        await press(get('[aria-label="Close details"]'));
        await press('turn.submit', 15);
        assert.ok(Reflect.get(native(id('select.' + name)), 'accessibilityState').checked);
        assert.ok(Reflect.get(native(id('tab.0')), 'accessibilityState').selected);
        assert.deepEqual(moves, []);
      }
    }
    await press();
    await press('turn.submit', 15);
    assert.deepEqual(moves, [{action: {type: 'card', cards: ['Mine']}, label: 'Draft'}]);
  });

  test('draft and repick at ' + width + ' pt, scale ' + fontScale, async t => {
    Object.assign(screen, {width, height, fontScale});
    const state = {...view, game: {...view.game, phase: 'drafting'}, draftedCards: cards.slice(0, 2)};
    const {action, tap, id, press, refresh, moves} = await turn(t, pick, state);
    action('Choose card', true);
    await tap('select.Fish');
    action('Draft');
    await tap('select.Fish');
    action('Choose card', true);
    await refresh({...pick, optional: true, cards: [{...cards[0], isDisabled: true}, ...cards.slice(1)]});
    assert.equal(id('select.Mine').dataset.role, 'button');
    assert.equal(id('card.picker').textContent, 'Locked');
    const edges = () => cards.map(({name}) =>
      native(id('details.' + name).parentElement!.parentElement!).style.borderColor);
    assert.deepEqual(edges(), [c.lockedCard, c.metal, c.metal]);
    action('Choose card', true);
    await tap('select.Birds');
    action('Draft');
    assert.deepEqual(edges(), [c.lockedCard, c.metal, c.selectedCard]);
    const pair = {...pick, optional: true, min: 2, max: 2};
    await refresh(pair);
    assert.doesNotMatch(id('cards.picker').textContent!, /Locked/);
    assert.deepEqual(edges(), [c.metal, c.metal, c.metal]);
    for (const {name} of cards) {
      assert.equal(id('select.' + name).dataset.role, 'checkbox');
      assert.equal(Reflect.get(native(id('select.' + name)), 'accessibilityState').checked, false);
    }
    action('Choose card', true);
    await tap('select.Mine');
    action('Choose card', true);
    await press();
    await tap('select.Birds');
    action('Draft');
    await refresh(pair, true);
    assert.equal(Reflect.get(native(id('turn.submit')), 'accessibilityState').busy, true);
    await press();
    assert.equal(moves.length, 0);
    await refresh(pair);
    await press();
    await press('turn.submit', 20);
    assert.deepEqual(moves, [{action: {type: 'card', cards: ['Mine', 'Birds']}, label: 'Draft'}]);
  });

  test('the last lens clears the measured action and visible tabs at ' + width + ' pt, scale ' + fontScale, async t => {
    Object.assign(screen, {width, height, fontScale});
    const notify = keyboard(t);
    const {id, moves} = await turn(t, {...pick, type: 'projectCard', title: 'Play project card'});
    const dock = id('turn.actions');
    const list = id('turn.scroll');
    const bar = id('game.tabs');
    const check = (bottom: number) => {
      const padding = Object.assign({}, ...[Reflect.get(native(list), 'contentContainerStyle')].flat()).paddingBottom;
      assert.notEqual(native(dock).style.position, 'absolute');
      assert.equal(native(dock).style.marginBottom, bottom);
      assert.equal(padding, layout.gutter);
      assert.equal(native(dock).style.backgroundColor ?? 'transparent', 'transparent');
      assert.equal(native(dock).style.borderTopWidth ?? 0, 0);
      assert.ok(list.contains(id('details.Birds')));
      assert.equal(native(id('details.Birds')).style.width, layout.tap);
    };
    await act(() => {
      measure(list, width, 410);
      measure(bar, width - 32, 86);
      measure(dock, width, 68);
    });
    check(20 + 86 + 12);
    await notify('keyboardWillShow');
    await act(() => {
      measure(list, width, 176);
      measure(dock, width, 95);
    });
    assert.equal(Reflect.get(native(bar), 'pointerEvents'), 'none');
    check(layout.gap);
    await notify('keyboardWillHide');
    check(20 + 86 + 12);
    assert.equal(moves.length, 0);
  });
}

test('a goal launched on Mars returns there after restoring the same turn', async t => {
  const memory = new SessionDrafts();
  const goal = {action: 'Claim', cost: 8, description: 'Mayor'};
  const state = {...view, game: {...view.game,
    milestones: [{name: 'Mayor', scores: [{color: 'blue', score: 3, claimable: true}]}], awards: []},
    waitingFor: {type: 'or', title: 'Take your first action', buttonLabel: '', options: [
      {type: 'or', title: 'Claim a milestone', buttonLabel: '', options: [
        {type: 'option', title: 'Mayor', buttonLabel: 'Claim', goal},
      ]},
    ]},
  } as PlayerView;
  const page = (key: number) => h(PlaySession, {
    key, view: state, service: 'local', table: 'one', account: 'sol', title: 'Test', busy: false,
    initial: memory.restore('one', state), save: value => memory.save('one', state, value),
    onBack() {}, onRematch() {}, async onRefresh() {}, onPreviewFailure: () => assert.fail(),
    onPreview: async () => assert.fail(), onSubmit: () => assert.fail(),
  });
  const {main, id, tap, text, render} = await draw(t, page(1));
  await tap('tab.1');
  await tap('goal.Mayor');
  await tap('goal.review.Mayor');
  assert.equal(text(id('turn.submit')), 'Claim Mayor · 8 M€');
  await tap('tab.2');
  await render(page(2));
  assert.equal(text(id('turn.submit')), 'Claim Mayor · 8 M€');
  const [cancel, back] = main.querySelectorAll<HTMLElement>('[data-id="choice.change"]');
  assert.equal(back.getAttribute('aria-label'), 'Mayor · 8 M€, Back to milestones');
  assert.equal(cancel.getAttribute('aria-label'), 'Take your first action. Claim a milestone, Back to Mars');
  await tap(back);
  assert.ok(id('option.0') && Reflect.get(native(id('tab.0')), 'accessibilityState').selected);
  await tap('option.0');
  await tap(main.querySelector<HTMLElement>('[data-id="choice.change"]')!);
  assert.equal(Reflect.get(native(id('tab.1')), 'accessibilityState').selected, true);
  assert.deepEqual(memory.restore('one', state), {step: 0, draft: {}});
});

test('ordinary actions keep their meaning, selection limits and Cancel', async t => {
  const menu = (buttonLabel: string) => ({type: 'or', title: 'Take your first action', buttonLabel: 'Choose',
    options: [{...pick, buttonLabel, min: 2, max: 2}]});
  const {id, tap, action, refresh, moves} = await turn(t, menu('Save'));
  for (const label of ['Save', 'Choose', 'Choose card', 'Confirm', 'select', 'Copy', 'Discard']) {
    await refresh(menu(label));
    await tap('option.0');
    action('Choose card', true);
    await tap('select.Mine');
    action('Choose card', true);
    await tap('select.Fish');
    action(['Copy', 'Discard'].includes(label) ? label : 'Select');
    assert.equal(id('select.Birds').dataset.role, 'button');
    assert.match(id('choice.change').textContent!, /Cancel/);
    assert.equal(id('choice.change').getAttribute('aria-label'), 'Take your first action. Keep a card, Cancel');
    await tap('choice.change');
    assert.ok(id('option.0'));
  }
  assert.equal(moves.length, 0);
});

test('a compound choice keeps its minimum, ordered answers and a single loss preview', async t => {
  const menu: Prompt = {type: 'or', title: 'Choose an effect', buttonLabel: 'Save', options: [
    {type: 'option', title: 'Spend steel', buttonLabel: 'Spend', loss: {target: 'blue', resource: 'steel', amount: 1}},
  ]};
  const {action, tap, press, refresh, moves, text} = await turn(t, menu);
  await tap('option.0');
  assert.equal(text().split('Your steel · 1 → 0').length, 2);
  await refresh({type: 'and', title: 'Choose both', buttonLabel: 'Save', options: [
    {type: 'amount', title: 'Amount', min: 1, max: 1, buttonLabel: 'Spend'},
    {...pick, min: 2, max: 3, title: 'Select card to discard', buttonLabel: 'Discard'},
  ]});
  await tap('select.Mine');
  action('Choose card', true);
  assert.match(text(), /1 of 3 selected · Minimum 2/);
  await tap('select.Birds');
  action('Spend · Discard Mine, Birds');
  await press();
  assert.deepEqual(moves.map(move => move.action), [{type: 'and', responses: [
    {type: 'amount', amount: 1}, {type: 'card', cards: ['Mine', 'Birds']},
  ]}]);
});

test('a pair requires two different legal offers', () => {
  const pair = {...pick, min: 2, max: 2, cards: [cards[0], {...cards[1], isDisabled: true}]};
  for (const names of [['Mine', 'Mine'], ['Mine', 'Fish'], ['Mine', 'Missing']]) {
    assert.equal(decide(view, pair, {cards: names}).response, undefined);
  }
});

test('research and sales respect zero, changed limits, blocked offers and total price', async t => {
  const buy = {...pick, title: 'Select card(s) to buy', min: 0, max: 2, buttonLabel: 'Buy', purchaseCost: 3,
    cards: [...cards.slice(0, 2), {...cards[2], isDisabled: true}]};
  const {action, press, tap, id, get, refresh, moves} = await turn(t, buy, {...view, game: {...view.game, phase: 'research'}});
  action('Buy no cards');
  await tap('select.Birds');
  assert.ok(get('aside') && !get('aside [aria-label="Select card"]'));
  await tap(get('[aria-label="Done"]'));
  await tap('select.Fish');
  action('Buy 1 card for 3 M€');
  await tap('select.Mine');
  action('Buy 2 cards for 6 M€');
  assert.notEqual(native(id('turn.actions')).style.position, 'absolute');
  await tap('details.Birds');
  await tap(get('[aria-label="Done"]'));
  action('Buy 2 cards for 6 M€');
  await refresh({...buy, max: 0, title: 'You cannot afford any cards', buttonLabel: 'Ok'});
  action('Buy no cards');
  assert.equal(id('select.Mine').dataset.role, 'button');
  assert.notEqual(native(id('turn.actions')).style.position, 'absolute');
  await tap('details.Mine');
  await tap(get('[aria-label="Done"]'));
  assert.deepEqual(moves, []);
  await press();
  await refresh({...pick, title: 'Sell patents', min: 0, max: 3, buttonLabel: 'Sell'});
  action('Sell');
  await tap('select.Mine');
  await tap('select.Fish');
  action('Sell 2 patents for 2 M€');
  assert.deepEqual(moves, [{action: {type: 'card', cards: []}, label: 'Buy no cards'}]);
});

test('the opening requires a choice, then separate review, edit and confirmation', async t => {
  const prompt = {type: 'initialCards', title: 'Opening', buttonLabel: 'Start', options: [
    {...pick, cards: [{name: 'ThorGate'}]}, {...pick, min: 0, max: 3},
  ]};
  const {action, tap, press, id, moves} = await turn(t, prompt);
  action('Choose card', true);
  assert.equal(native(id('turn.actions')).style.backgroundColor ?? 'transparent', 'transparent');
  assert.doesNotMatch(id('turn.actions').textContent!, /Choose a corporation/);
  await tap('select.ThorGate');
  action('Review opening');
  assert.notEqual(native(id('turn.actions')).style.position, 'absolute');
  await press();
  action('Confirm opening');
  assert.notEqual(native(id('turn.actions')).style.position, 'absolute');
  await press('turn.submit', 10);
  await press('opening.back');
  await press('turn.submit', 10);
  action('Review opening');
  await tap('select.Fish');
  await press();
  assert.match(id('review.1').textContent!, /Fish/i);
  assert.equal(moves.length, 0);
  await press();
  await press('turn.submit', 10);
  assert.deepEqual(moves, [{label: 'Confirm opening', action: {type: 'initialCards',
    responses: [{type: 'card', cards: ['ThorGate']}, {type: 'card', cards: ['Fish']}]}}]);
});

test('staged project search reveals matches above the keyboard and returning cannot press through', async t => {
  const notify = keyboard(t);
  const first = {...pick, cards: [{name: 'Fish', stage: true}]};
  const {tap, id, press, previews, moves, action} = await turn(t, first, view,
    {...pick, type: 'projectCard', title: 'Play project card'});
  await tap('select.Fish');
  await press();
  action('Choose card', true, 'stage.next');
  const list = id('stage.scroll');
  const offsets: number[] = [];
  Object.assign(list, {getInnerViewRef: () => list, scrollTo: ({y}: {y: number}) => offsets.push(y),
    measure: (done: (...values: number[]) => void) => done(0, 0, 343, 170)});
  await act(() => measure(id('stage.actions'), 375, 84));
  await tap('filters.search');
  let focused = true;
  Object.assign(id('filters.query'), {isFocused: () => focused, blur: () => {focused = false;},
    measureLayout: (_: Element, done: (...values: number[]) => void) => done(0, 160, 240, 44)});
  await notify('keyboardWillShow');
  await notify('keyboardDidShow');
  assert.equal(offsets.at(-1), 159);
  const height = () => Object.assign({}, ...[Reflect.get(native(id('stage.scroll')), 'contentContainerStyle')].flat()).minHeight;
  assert.ok(height() > 159);
  await tap('select.Mine');
  assert.equal(height(), 0);
  assert.equal(focused, false);
  await notify('keyboardWillHide');
  await press('stage.back');
  action('Choose card', true, 'stage.next');
  await press('stage.back');
  await press('turn.submit', 20);
  assert.equal(previews.length, 1);
  action('Continue · Fish');
  await press();
  await tap('stage.cancel');
  action('Choose card', true);
  assert.equal(moves.length, 0);
});

test('a checked steel radio announces its name without a private glyph', async t => {
  const {get, press} = await turn(t, {type: 'resource', title: 'Choose a resource', buttonLabel: 'Take', include: ['steel']});
  const radio = get('[data-role="radio"]');
  await press(radio);
  assert.equal(radio.getAttribute('aria-label'), 'Steel');
  assert.equal(Reflect.get(native(radio), 'aria-checked'), true);
});

test('a second tap on a player cannot confirm the target when the name wraps', async t => {
  Object.assign(screen, {width: 375, height: 667, fontScale: 2});
  const rival = {...view.thisPlayer, color: 'red', name: 'OlympusMonsTerraform'};
  const {get, action, press, moves} = await turn(t, {
    type: 'player', title: 'Choose a player', buttonLabel: 'Save', players: [rival.color, view.color],
  }, {...view, players: [view.thisPlayer, rival]});
  await press(get('[data-role="radio"]'));
  assert.equal(get('[data-role="radio"]').getAttribute('aria-label'), rival.name);
  const label = 'Choose · ' + rival.name;
  action(label);
  await press('turn.submit', 45);
  assert.deepEqual(moves, []);
  await press();
  assert.deepEqual(moves, [{action: {type: 'player', player: rival.color}, label}]);
});

test('a Director offer keeps an explicit outcome and never discards implicitly', async t => {
  const {tap, action, moves} = await turn(t, {...pick, min: 0, buttonLabel: 'Buy', cards: [{name: 'Great Aquifer', stage: true}]});
  action('Choose an outcome', true);
  await tap('director.discard');
  action('Discard Prelude');
  await tap('select.Great Aquifer');
  action('Continue · Great Aquifer');
  assert.equal(moves.length, 0);
});

test('payment and staged target are previews until a single guarded confirmation', async t => {
  const prompt = {...pick, type: 'projectCard', title: 'Play project card', cards: [{name: 'Mine', calculatedCost: 22, stage: true}]};
  const {action, moves, previews, press, id, get, text, tap} = await turn(t, prompt, view, {...pick, buttonLabel: 'Discard'});
  action('Choose card', true);
  await tap('select.Mine');
  action('Continue · Mine');
  await tap(get('[aria-label^="Decrease Steel"]'));
  action('Continue · Mine', true);
  assert.match(text(), /Add 2 M€ to pay/);
  await tap(get('[aria-label^="Increase Steel"]'));
  action('Continue · Mine');
  await press();
  action('Choose card', true, 'stage.next');
  assert.doesNotMatch(text(), /Choose 1 card\./);
  await tap(id('stage.screen').querySelector<HTMLElement>('[data-id="select.Fish"]')!);
  action('Continue', false, 'stage.next');
  await press('stage.next');
  action('Confirm Mine', false, 'stage.confirm');
  assert.equal(native(id('stage.actions')).style.backgroundColor ?? 'transparent', 'transparent');
  assert.equal(previews.length, 2);
  await press('stage.confirm', 15);
  assert.equal(moves.length, 0);
  await press('stage.confirm');
  await press('stage.confirm', 25);
  assert.deepEqual(moves, [{label: 'Confirm Mine', action: {type: 'staged', actions: [
    {type: 'projectCard', card: 'Mine', payment: {...emptyPayment(), megacredits: 20, steel: 1}},
    {type: 'card', cards: ['Fish']},
  ]}}]);
});

test('a second contact cannot press the next Back button or a newly exposed action', async t => {
  const first = {...pick, cards: [{name: 'Fish', stage: true}]};
  const {tap, id, main, moves, previews} = await turn(t, first, view,
    {...pick, type: 'projectCard', title: 'Play project card'});
  const contact = (pageX: number, after = 0) => ({nativeEvent: {timestamp: time + after, pageX, pageY: 200}});
  const press = (button: string) => act(async () => {
    time += 500;
    Reflect.get(native(id(button)), 'onPress')(contact(70));
  });
  const captures = (x: number, ms: number) =>
    Reflect.get(native(main.firstElementChild!), 'onStartShouldSetResponderCapture')(contact(x, ms));
  await tap('select.Fish');
  await press('turn.submit');
  assert.equal(captures(72, 80), true);
  const {pressGuard} = await import('../src/turnDraft.ts');
  assert.equal(pressGuard.accept(time + 100, contact(240).nativeEvent), false);
  await tap('select.Mine');
  assert.equal(id('stage.back').getAttribute('aria-label'), 'Back to projects');
  await press('stage.back');
  assert.equal(id('stage.back').getAttribute('aria-label'), 'Back to cards');
  assert.equal(captures(72, 100), true);
  assert.equal(captures(240, 100), false);
  assert.equal(pressGuard.accept(time + 100, contact(240).nativeEvent), false);
  assert.equal(captures(72, 400), false);
  assert.equal(previews.length, 1);
  assert.deepEqual(moves, []);
});
