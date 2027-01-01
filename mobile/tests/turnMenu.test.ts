import assert from 'node:assert/strict';
import {test} from 'node:test';
import {act, createElement as h, type ComponentProps} from 'react';
import {draw, measure, native, recapLayout, screen} from './draw.ts';
import {c, layout, phoneScale, size} from '../src/design.ts';
import {emptyPayment, type Action, type PlayerView, type Prompt} from '../src/game.ts';

const {default: PlaySession} = await import('../src/PlaySession.tsx');
const option = (title: string): Prompt => ({title, type: 'option', buttonLabel: 'Choose'});
const pass = option('Pass for this generation');
const heat = option('Convert 8 heat into temperature');
const plants = (value: string): Prompt => ({type: 'space', spaces: ['04'], buttonLabel: 'Place',
  title: {message: 'Convert ${0} plants into greenery', data: [{type: 1, value}]}});
const action: Prompt = {type: 'card', title: 'Perform an action from a played card', buttonLabel: 'Take action',
  selectBlueCardAction: true, min: 1, max: 1, cards: [{name: 'Space Elevator'}]};
const projects: Prompt = {type: 'projectCard', title: 'Play project card', buttonLabel: 'Play',
  cards: [{name: 'Titanium Mine', calculatedCost: 7, warnings: ['deckTooSmall']},
    {name: 'Asteroid', calculatedCost: 1, isDisabled: true}]};
const standard: Prompt = {...projects, title: 'Standard projects', cards: [
  {name: 'Power Plant:SP', calculatedCost: 0}, {name: 'City', calculatedCost: 25}, {name: 'Greenery', isDisabled: true},
]};
const mayor: Prompt = {...option('Mayor'), goal: {action: 'Claim', cost: 8, description: 'Cities'}};
const claim: Prompt = {type: 'or', title: 'Claim a milestone', buttonLabel: 'Claim', options: [mayor]};
const fund: Prompt = {...claim, title: 'Fund an award (8 M€)', options: [
  {...option('Landlord'), goal: {action: 'Fund', cost: 8, description: 'Tiles'}},
]};
const player = {color: 'blue', name: 'Sol', isActive: true, tags: {}, megacredits: 2, steel: 3, steelValue: 2,
  heat: 9, plants: 11, tableau: [{name: 'Space Elevator'}, {name: 'Predators'}], actionsThisGeneration: ['Birds']};
const view = {
  thisPlayer: player, players: [player], color: player.color, requestId: 'one',
  game: {generation: 2, phase: 'action', temperature: -14, oxygenLevel: 4, oceans: 6, passedPlayers: [], spaces: [], gameOptions: {}},
  cardsInHand: [{name: 'Titanium Mine', playCheck: {playable: false, requirements: []}}, {name: 'Asteroid'}],
  preludeCardsInHand: [], draftedCards: [], dealtProjectCards: [],
} as unknown as PlayerView;
const menu = (options: Prompt[], title = 'Take your first action'): Prompt => ({type: 'or', title, buttonLabel: 'Take action', options});
function page(waitingFor: Prompt, state = view, props: Partial<ComponentProps<typeof PlaySession>> = {}) {
  return h(PlaySession, {
    service: 'local', table: 'one', account: 'sol', title: 'Test', view: {...state, waitingFor}, busy: false,
    save() {}, onBack() {}, onRematch() {}, async onRefresh() {}, onPreview: () => assert.fail(),
    onPreviewFailure: () => assert.fail(), onSubmit: () => assert.fail(), ...props,
  });
}
const value = (node: HTMLElement) => Reflect.get(native(node), 'accessibilityValue')?.text;
const checked = (node: HTMLElement) => Reflect.get(native(node), 'accessibilityState').checked;

test('first action pairs the ordered offers, keeps Pass separate and counts the same projects as Playable', async t => {
  const sell = {type: 'card', title: 'Sell patents', buttonLabel: 'Sell', cards: view.cardsInHand};
  const root = menu([pass, standard, fund, sell, projects, action, heat, plants('8'), claim]);
  const {id, tap, text, main} = await draw(t, page(root, view, {notice: 'Reconnected'}));
  const buttons = Array.from(main.querySelectorAll<HTMLElement>('[data-id^="option."]'));
  assert.deepEqual(buttons.map(b => [b.dataset.id, b.getAttribute('aria-label'), value(b)]), [
    ['option.8', 'Claim milestone', '1 available'], ['option.7', 'Place greenery', 'Use 8 of 11 plants'],
    ['option.6', 'Raise temperature', 'Use 8 of 9 heat'], ['option.5', 'Use Space Elevator', '1 action'],
    ['option.4', 'Play project', '1 playable'], ['option.2', 'Fund an award', '8 M€'],
    ['option.1', 'Standard projects', '2 available'], ['option.3', 'Sell patents', '1 M€ each'],
    ['option.0', 'Pass for this generation', undefined],
  ]);
  for (let i = 0; i < 8; i += 2) {
    assert.equal(buttons[i].parentElement, buttons[i + 1].parentElement);
    assert.equal(native(buttons[i].parentElement!).style.flexDirection, 'row');
    assert.equal(text(buttons[i]), value(buttons[i]) + buttons[i].getAttribute('aria-label'));
  }
  assert.notEqual(id('option.0').parentElement, id('option.3').parentElement);
  assert.ok(!id('turn.submit') && native(id('turn.actions')).style.marginBottom > 0);
  assert.equal(text(id('turn.actions')), 'Reconnected');
  await tap('option.4');
  assert.match(id('filters.ready').getAttribute('aria-label')!, /Playable 1/);
  await tap('filters.ready');
  assert.ok(id('select.Titanium Mine') && !id('select.Asteroid'));
});

test('long card actions stack at accessibility sizes and stay paired at the largest regular size', async t => {
  const card = {name: 'Power Infrastructure'};
  const root = menu([heat, {...action, cards: [card]}, pass]);
  const state = {...view, thisPlayer: {...view.thisPlayer, tableau: [card]}};
  const {id, render, text} = await draw(t, page(root, state));
  for (const width of [375, 390, 440]) {
    for (const fontScale of [1.353, 1.786, 3.571]) {
      Object.assign(screen, {width, fontScale});
      await render(page(root, state));
      assert.ok(text(id('option.1')).includes(card.name));
      assert.equal(id('option.1').parentElement!.childElementCount, fontScale === 1.353 ? 2 : 1);
      if (fontScale === 3.571) {
        const {paddingHorizontal, borderWidth} = native(id('option.1')).style;

        // Infrastructure in Prototype at the largest iOS size measures 319.9 pt.
        assert.ok(width - 2 * (layout.gutter + paddingHorizontal + borderWidth) >= 320);
      }
    }
  }
});

test('next action uses current stock even at the caps and distinguishes End Turn from Pass', async t => {
  Object.assign(screen, {fontScale: 2.2});
  const state = {...view, game: {...view.game, temperature: 8, oxygenLevel: 14}};
  const {id, tap, text} = await draw(t, page(menu([pass, option('End Turn'), {...heat, warnings: ['maxtemp']},
    plants('7')], 'Take your next action'), state));
  assert.equal(text(id('option.3')), 'Use 7 of 11 plantsPlace greenery');
  assert.equal(text(id('option.2')), 'Use 8 of 9 heatConvert heat');
  assert.equal(text(id('option.1')), 'Act again laterEnd Turn');
  assert.equal(native(id('option.1')).style.backgroundColor, c.panel);
  assert.equal(value(id('option.1')), 'Ends this turn only.');
  for (const i of [1, 2, 3]) assert.equal(id('option.' + i).parentElement!.childElementCount, 1);
  assert.equal(text(id('option.0')), 'Pass for this generation');
  assert.ok(!id('turn.submit'));
  await tap('option.2');
  assert.match(text(), /temperature is already at its maximum/);
  assert.equal(text(id('turn.submit')), heat.title);
});

test('same-request changes, missing evidence and recovery never leave a stale total or shortcut', async t => {
  const root = menu([projects, action, standard, claim, heat]);
  const {id, render, text, tap} = await draw(t, page(root));
  assert.equal(value(id('option.0')), '1 playable');
  await render(page(menu([{...projects, cards: view.cardsInHand}])));
  assert.equal(value(id('option.0')), '2 playable');
  await render(page(root, {...view, cardsInHand: view.cardsInHand.slice(1)}));
  assert.equal(value(id('option.0')), undefined);
  for (const next of [page(root, view, {delayed: true}), page(root, view, {confirmMove() {}}),
    page(root, {...view, requestId: undefined}), page(root, {...view, game: {...view.game, phase: 'research'}}),
    page(root, {...view, thisPlayer: {...view.thisPlayer, isActive: false}})]) {
    await render(next);
    for (let i = 0; i < 5; i++) assert.equal(value(id('option.' + i)), undefined);
    assert.doesNotMatch(text(id('option.1')), /Space Elevator/);
    assert.ok(!id('turn.submit'));
  }
  await tap('option.1');
  assert.equal(checked(id('select.Space Elevator')), false);
});

test('a retained project picker hides unverified Playable totals without clearing filters or a payment', async t => {
  const root = menu([projects]);
  const {get, id, tap, render} = await draw(t, page(root));
  const ready = () => get('[data-id="cards.picker"] [data-id="filters.ready"]');
  await tap('option.0');
  for (const state of [{...view, thisPlayer: {...view.thisPlayer, isActive: false}},
    {...view, game: {...view.game, phase: 'research'}}, {...view, requestId: undefined}]) {
    await render(page(root, state));
    if (id('option.0')) await tap('option.0');
    assert.ok(id('cards.picker') && !ready());
    await render(page(root));
    if (id('option.0')) await tap('option.0');
    assert.equal(ready().getAttribute('aria-label'), 'Playable 1');
  }
  const inactive = page(root, {...view, thisPlayer: {...view.thisPlayer, isActive: false}});
  await tap(ready());
  await render(inactive);
  assert.equal(ready().getAttribute('aria-label'), 'Playable');
  assert.equal(ready().textContent, 'Playable');
  assert.ok(!id('select.Asteroid'));
  await tap(ready());
  assert.ok(id('select.Asteroid'));
  await render(page(root));
  await tap('select.Titanium Mine');
  for (let i = 0; i < 3; i++) await tap(get('[aria-label^="Decrease Steel"]'));
  for (let i = 0; i < 3; i++) await tap(get('[aria-label^="Increase Steel"]'));
  await render(inactive);
  assert.ok(checked(id('select.Titanium Mine')));
  await render(page(root));
  assert.ok(checked(id('select.Titanium Mine')));
  assert.ok(get('[aria-label="From your balance · 1 of 2 M€"]'));
  assert.equal(Reflect.get(native(id('turn.submit')), 'disabled'), false);
});

test('zero is hidden, an incomplete quote or claim group has no total', async t => {
  const zero = {...standard, cards: [{name: 'Greenery', isDisabled: true}]};
  const {id, render, tap, text} = await draw(t, page(menu([zero])));
  assert.ok(!id('option.0') && !id('turn.submit'));
  await render(page(menu([standard])));
  assert.equal(native(id('option.0')).style.paddingHorizontal, native(id('option.0').nextElementSibling!).style.paddingHorizontal);
  await tap('option.0');
  assert.equal(id('select.Greenery').dataset.role, 'button');
  for (const calculatedCost of [undefined, -1, 1.5, Infinity]) {
    await render(page(menu([{...standard, cards: [...standard.cards!, {name: 'Aquifer', calculatedCost}]}])));
    assert.equal(text(id('option.0')), 'Standard projects');
  }
  await render(page(menu([{...claim, options: [mayor, {...mayor, title: 'Planner'}]}])));
  assert.equal(value(id('option.0')), '2 available');
  await tap('option.0');
  assert.match(text(id('option.1')), /Planner · 8 M€.*Have 16 cards in your hand/);
  for (const bad of [option('Builder'), {...mayor, title: ' '}, {...mayor, type: 'payment'},
    {...mayor, goal: {...mayor.goal!, cost: -1}}, fund.options![0]]) {
    await render(page(menu([{...claim, options: [mayor, bad]}])));
    assert.equal(value(id('option.0')), undefined);
  }
  await render(page(menu([plants('?'), {...projects, title: 'Another project'}, {...standard, cards: undefined}])));
  assert.equal(text(id('option.0')), 'Convert ? plants into greenery');
  assert.equal(text(id('option.1')), 'Another project');
  assert.equal(value(id('option.2')), undefined);
});

test('incomplete conversion targets and malformed claim groups fall back without a count', async t => {
  const broken = {...claim, options: [mayor, null!]};
  const {id, text, tap} = await draw(t, page(menu([
    {...plants('7'), spaces: []}, {...plants('8'), spaces: undefined}, broken, pass, {...claim, options: [null!]},
  ])));
  for (const i of [0, 1, 2]) assert.equal(value(id('option.' + i)), undefined);
  assert.equal(text(id('option.0')), 'Place greenery for 7 plants');
  assert.equal(text(id('option.2')), 'Claim a milestone');
  assert.equal(Reflect.get(native(id('option.4')), 'disabled'), true);
  assert.ok(id('option.3'));
  await tap('option.2');
  assert.match(text(id('option.0')), /Mayor · 8 M€/);
  assert.ok(!id('option.1'));
});

test('duplicate goal names leave their original choices available without a count or shared quote', async t => {
  const duplicates = (group: Prompt) => ({...group, options: [group.options![0], group.options![0]]});
  const {id, tap, text} = await draw(t, page(menu([duplicates(claim), duplicates(fund), pass])));
  assert.equal(value(id('option.0')), undefined);
  assert.equal(value(id('option.1')), undefined);
  await tap('option.0');
  for (const i of [0, 1]) assert.match(text(id('option.' + i)), /Mayor · 8 M€/);
});

for (const group of [claim, fund]) {
  test('a chosen ' + group.title + ' leaves the visible price on the button', async t => {
    const {id, tap, text, get} = await draw(t, page(menu([group, pass])));
    await tap('option.0');
    await tap('option.0');
    const name = group.options![0].title;
    assert.ok(get('[aria-label^="' + name + ' · 8 M€,"]'));
    assert.match(text(id('turn.submit')), / · 8 M€$/);
    assert.equal(text().split('8 M€').length, 2);
  });
}

test('a conflicting award price stays out of Turn and the selected action bar', async t => {
  const title = {message: 'Fund an award (${0} M€)', data: [{type: 1, value: '8'}]};
  const landlord = fund.options![0];
  const banker = {...landlord, title: 'Banker', goal: {...landlord.goal!, cost: 14}};
  const {id, tap, text, render} = await draw(t, page(menu([{...fund, title, options: [null!, landlord]}])));
  assert.equal(text(id('option.0')), 'Fund an award (8 M€)');
  for (const options of [[null!, landlord, banker], [landlord, banker]]) {
    await render(page(menu([{...fund, title, options}])));
    assert.equal(id('option.0').getAttribute('aria-label'), 'Fund an award');
    assert.equal(text(id('option.0')), 'Fund an award');
    await tap('option.0');
    assert.doesNotMatch(id('choice.change').getAttribute('aria-label')!, /8 M€/);
    await tap('option.' + (options.length - 1));
    assert.equal(text(id('turn.submit')), 'Fund Banker · 14 M€');
  }
});

for (const [group, name] of [[claim, 'Gardener'], [fund, 'Banker']] as const) {
  test('canceling a ' + name + ' shortcut skips missing choices and retains server indexes', async t => {
    const first = group.options![0];
    const root = menu([pass, {...group, options: [first, null!, {...first, title: name}]}]);
    const draft = {index: 1, children: {1: {index: 2}}};
    const {id, get, tap, text} = await draw(t, page(root, view, {initial: {step: 0, draft}}));
    const confirm = text(id('turn.submit'));
    assert.ok(confirm.includes(name));
    await tap(get('[data-id="choice.change"][aria-label^="' + name + '"]'));
    assert.ok(id('option.0') && !id('option.1') && id('option.2'));
    await tap('option.2');
    assert.equal(text(id('turn.submit')), confirm);
  });
}

test('a missing action or standard card leaves Pass available without advertising a partial total', async t => {
  const {id, text, tap} = await draw(t, page(menu([
    {...action, cards: [...action.cards!, null!]}, {...standard, cards: [null!, ...standard.cards!]}, pass,
  ])));
  for (const i of [0, 1]) {
    assert.equal(Reflect.get(native(id('option.' + i)), 'disabled'), true);
    assert.equal(value(id('option.' + i)), undefined);
  }
  assert.equal(text(id('option.0')), 'Use card action');
  await tap('option.2');
  assert.ok(id('turn.submit'));
});

test('only a deliberate tap prepares the sole available action, with inspection, undo and one guarded confirmation', async t => {
  const moves: Action[] = [];
  const cards = [{name: 'Birds'}, {name: 'Predators', isDisabled: true}, {name: 'Space Elevator'}];
  const {id, get, text, tap} = await draw(t, page(menu([pass, {...action, cards}]), view,
    {onSubmit: move => moves.push(move)}));
  let time = Date.now();
  const press = (name: string, delay = 500) => act(async () => {
    time += delay;
    Reflect.get(native(id(name)), 'onPress')({nativeEvent: {timestamp: time}});
  });
  assert.equal(text(id('option.1')), '1 actionUse Space Elevator');
  assert.ok(!id('select.Space Elevator') && !id('turn.submit'));
  await press('option.1');
  assert.equal(checked(id('select.Space Elevator')), true);
  assert.equal(text(id('turn.submit')), 'Use Space Elevator');
  await press('turn.submit', 20);
  await tap('details.Space Elevator');
  await tap(get('aside [aria-label="Undo selection"]'));
  assert.equal(checked(id('select.Space Elevator')), false);
  assert.equal(text(id('turn.submit')), 'Choose card');
  await press('select.Space Elevator');
  await press('turn.submit', 20);
  assert.deepEqual(moves, []);
  await press('turn.submit');
  await press('turn.submit', 20);
  assert.deepEqual(moves, [{type: 'or', index: 1, response: {type: 'card', cards: ['Space Elevator']}}]);
});

test('spent actions stay inspectable in a mixed picker and uncertain actions keep the ordinary choice', async t => {
  const {id, render, tap, text} = await draw(t, page(menu([action])));
  await render(page(menu([{...action, cards: [...action.cards!, {name: 'Space Elevator', isDisabled: true}]}])));
  assert.doesNotMatch(text(id('option.0')), /Space Elevator/);
  await render(page(menu([{...action, cards: player.tableau}])));
  assert.equal(value(id('option.0')), '2 actions');
  for (const next of [
    page(menu([{...action, min: 0}])), page(menu([{...action, optional: true}])),
    page({...menu([action]), optional: true}), page(menu([{...action, cards: player.tableau}])),
    page(menu([action]), {...view, thisPlayer: {...view.thisPlayer, tableau: []}}),
    page(menu([action]), {...view, requestId: 'restored'}, {initial: {step: 0, draft: {children: {0: {cards: []}}}}}),
  ]) {
    await render(next);
    assert.doesNotMatch(text(id('option.0')), /Space Elevator/);
    await tap('option.0');
    assert.equal(checked(id('select.Space Elevator')), false);
  }
  await render(page(menu([{...action, cards: [{name: 'Birds'}]}])));
  assert.ok(!id('option.0'));
  await render(page(menu([{...action, cards: [{name: 'Birds'}, {name: 'Space Elevator'}]}])));
  await tap('option.0');
  assert.equal(id('select.Birds').dataset.role, 'button');
  await render(page(menu([menu([action]), {...option('Spend steel'), loss: {target: 'blue', resource: 'steel', amount: 1}}])));
  assert.match(text(id('option.1')), /Your steel/);
  await tap('option.0');
  assert.equal(text(id('option.0')), 'Use card action');
  assert.ok(id('turn.submit'));
  await tap('option.0');
  assert.equal(checked(id('select.Space Elevator')), false);
});

for (const [offer, section, name, other] of [
  [action, 'played', 'Space Elevator', 'Predators'],
  [projects, 'hand', 'Titanium Mine', 'Asteroid'],
] as const) {
  test(section + ' rejects partial card offers in either order and preserves inspection', async t => {
    const {actionStatus, cardShortcut, projectCheck} = await import('../src/cardGuide.ts');
    const {render, id, tap, get, text} = await draw(t, page(menu([offer, pass])));
    const cards = offer.cards!;
    for (const partial of [[...cards, null!], [null!, ...cards]]) {
      const waitingFor = menu([{...offer, cards: partial}, pass]);
      const state = {...view, waitingFor};
      await render(page(waitingFor));
      assert.equal(Reflect.get(native(id('option.0')), 'disabled'), true);
      assert.ok(id('option.1'));
      await tap('tab.2');
      if (section === 'played') await tap('cards.side.board');
      const ready = id('cards.' + section).querySelector('[data-id="filters.ready"]');
      assert.doesNotMatch(ready?.getAttribute('aria-label') ?? '', /\d/);
      assert.equal(ready?.textContent ?? '', '');
      for (const title of [name, other]) {
        if (section === 'played') assert.equal(actionStatus(state, title), undefined);
        else assert.equal(projectCheck(state, title), undefined);
        assert.equal(cardShortcut(state, section, title, {}), undefined);
        await tap('details.' + title);
        assert.ok(get('aside') && !id('card.start'));
        await tap(get('[aria-label="Close details"]'));
      }
      await tap('tab.0');
    }
    const waitingFor = menu([null!, offer, null!, pass]);
    await render(page(waitingFor));
    await tap('tab.2');
    if (section === 'played') await tap('cards.side.board');
    await tap('details.' + name);
    const label = section === 'played' ? 'Use action' : 'Play card';
    assert.equal(text(id('card.start')), section === 'played' ? 'Review action' : 'Review payment');
    const route = cardShortcut({...view, waitingFor}, section, name, {});
    assert.equal(route?.label, label);
    assert.equal(route?.draft.index, 1);
  });
}

test('advice changes in a partial project offer do not drop a different action', async t => {
  const root = menu([action, {...projects, cards: [null!, {name: 'Titanium Mine'}]}]);
  const {id, tap, render} = await draw(t, page(root));
  await tap('option.0');
  assert.ok(checked(id('select.Space Elevator')));
  const refreshed = structuredClone(root);
  refreshed.options![1].cards![1].facts = {};
  await render(page(refreshed));
  assert.ok(id('select.Space Elevator') && checked(id('select.Space Elevator')));
});

test('Turn and Replace omit an ambiguous funding quote, including the accessible name', async t => {
  const {cardRoute} = await import('../src/moveFlow.ts');
  const landlord = fund.options![0];
  const banker = {...landlord, title: 'Banker', goal: {...landlord.goal!, cost: 14}};
  const fractional = {...landlord, goal: {...landlord.goal!, cost: 1.5}};
  const {id, text, render} = await draw(t, page(menu([pass])));
  for (const options of [[landlord, landlord, banker], [fractional, banker], [fractional], [null!, banker]]) {
    const price = options.length === 1 ? 1.5 : 14;
    const waitingFor = menu([{...fund, title: 'Fund an award (' + price + ' M€)', options}, projects]);
    await render(page(waitingFor));
    const title = options[0] ? 'Fund an award' : 'Fund an award (14 M€)';
    assert.equal(text(id('option.0')), title);
    assert.equal(id('option.0').getAttribute('aria-label'), title);
    assert.equal(cardRoute({...view, waitingFor}, 'hand', 'Titanium Mine', {index: 0})?.route.conflict, title);
  }
});

test('the 375 pt conversion row has room for the full stock at default size', async t => {
  Object.assign(screen, {width: 375, fontScale: 1});
  const {id, text} = await draw(t, page(menu([claim, plants('8'), pass])));
  const tile = id('option.1');
  assert.equal(text(tile), 'Use 8 of 11 plantsPlace greenery');
  assert.equal(value(tile), 'Use 8 of 11 plants');
  const {borderWidth, paddingHorizontal} = native(tile).style;
  const row = native(tile.parentElement!).style;
  const column = (screen.width - 2 * layout.gutter - row.gap) / 2;
  const top = native(tile.firstElementChild!).style;
  const icon = native(tile.querySelector('[data-art]')!).style;

  // The 13 pt semibold stock with tabular digits measures 115.2 pt in Core Text.
  assert.ok(column - 2 * (borderWidth + paddingHorizontal) - icon.width - top.gap >= 116);
});

for (const [height, close] of [[667, true], [956, false]] as const) {
  test((close ? 'a folded Recap leaves room for seven actions and Pass' : 'the menu keeps its spacing') + ' on a screen ' + height + ' points tall', async t => {
    const sell = {type: 'card', title: 'Sell patents', buttonLabel: 'Sell', cards: view.cardsInHand};
    const state = {...view, players: [{...view.thisPlayer, tableau: [{name: 'Mine'}]}, {...player, color: 'red', name: 'Luna', tableau: [{name: 'Mine'}]}],
      turnWindow: {scope: 'boundary', boundary: 'b', incomplete: false, entries: [
        {actor: 'red', kind: 'card', generation: 1, ordinal: 1, text: 'Luna played Mine', timestamp: 1, private: false},
      ]}} as unknown as PlayerView;
    const root = menu([pass, sell, standard, fund, projects, action, heat, claim]);
    Object.assign(screen, {width: close ? 375 : 440, height, fontScale: 1});
    recapLayout.room = 0;
    const {id, tap} = await draw(t, page(root, state));
    const gap = () => native(id('option.7').closest('[data-id="turn.scroll"]')!.firstElementChild!).style.gap;
    const scale = phoneScale(screen.width);
    assert.equal(gap(), (close ? 4 : 14) * scale);
    await tap('recap.toggle');
    assert.equal(gap(), (close ? 4 : 14) * scale);
    const {minHeight, paddingVertical} = native(id('option.7')).style;
    assert.deepEqual([minHeight, paddingVertical], close ? [60, 8] : [70, 10]);
  });
}

for (const [width, height] of [[375, 667], [440, 956]]) {
  test('End Turn keeps its place and tile width before the full Pass row at ' + width, async t => {
    const end = option('End Turn');
    const root = (paired: boolean) => menu([pass, end, standard, ...(paired ? [] : [projects])], 'Take your next action');
    const {id, render, text} = await draw(t, page(root(false)));
    for (const fontScale of [1, 1.353, 1.786, 3.571]) {
      Object.assign(screen, {width, height, fontScale});
      for (const paired of [false, true]) {
        await render(page(root(paired)));
        const tile = id('option.1');
        const row = tile.parentElement!;
        const other = id('option.2').parentElement!;
        assert.equal(tile.getAttribute('aria-label'), 'End Turn');
        assert.equal(text(tile), 'Act again laterEnd Turn');
        assert.equal(value(tile), 'Ends this turn only.');
        assert.equal(row.nextElementSibling, id('option.0'));
        assert.equal(text(id('option.0')), pass.title);
        assert.equal(native(id('option.0')).style.width, undefined);
        assert.equal(native(tile).style.flex, native(id('option.2')).style.flex);
        if (fontScale > 1.5) {
          assert.equal(row.childElementCount, 1);
          assert.equal(native(row).style.width, undefined);
        } else if (paired) {
          assert.equal(row, other);
          assert.equal(tile.previousElementSibling, id('option.2'));
        } else {
          assert.equal(other.nextElementSibling, row);
          assert.equal(row.childElementCount, 1);
          const style = native(row).style;
          assert.equal(style.alignSelf, 'center');
          assert.equal(style.width, '50%');
          const room = width - 2 * layout.gutter;
          assert.equal(room / 2 - 2 * style.paddingHorizontal, (room - native(other).style.gap) / 2);
        }
      }
    }
  });
}

test('nested End Turn keeps the spoken consequence and the shorter visible explanation', async t => {
  const nested = menu([pass, option('End Turn')], 'Take your next action');
  const {id, text, tap} = await draw(t, page(menu([nested])));
  await tap('option.0');
  assert.equal(text(id('option.1')), 'End TurnAct again later');
  assert.equal(id('option.1').getAttribute('aria-label'), 'End Turn. Ends this turn only.');
  assert.equal(text(id('option.0')), pass.title);
});

for (const [width, height, fontScale] of [[375, 667, 3.571], [375, 667, 1.786], [440, 956, 3.571], [440, 956, 1.786]]) {
  test(`Turn reveals an action before scrolling and fits the last label at ${width}, scale ${fontScale}`, async t => {
    Object.assign(screen, {width, height, fontScale});
    const card = {name: 'Power Infrastructure'};
    const players = ['blue', 'green', 'red', 'yellow', 'black'].map((color, i) => ({
      ...view.thisPlayer, color, name: i ? color : player.name, terraformRating: 35, tableau: [card],
      victoryPointsBreakdown: {...view.thisPlayer.victoryPointsBreakdown, total: 22},
    }));
    const state = {...view, players, thisPlayer: players[0],
      recap: {sinceMove: true, entries: [{text: 'green played Mine', timestamp: 1, private: false}]},
      game: {...view.game, gameOptions: {...view.game.gameOptions, showVP: 'yours'}}};
    const root = menu([pass, standard, {...action, cards: [card]}, heat, plants('8'), claim]);
    const {id, text, get, render} = await draw(t, page(root, state));
    const list = id('turn.scroll');
    const first = id('option.5');
    const last = id('option.0');
    const heading = get('[data-id="turn.scroll"] [data-role="header"]');
    assert.equal(text(heading), fontScale > 2.5 ? 'First action' : 'Take your first action');
    assert.equal(native(heading).style.fontSize, (fontScale > 2.5 ? size.caption : size.heading) * phoneScale(width));
    assert.equal(heading.getAttribute('aria-label'), root.title);
    const recap = id('recap.toggle');
    assert.ok(recap.compareDocumentPosition(first) & 4);
    assert.equal(Reflect.get(native(recap), 'accessibilityState').expanded, false);
    assert.deepEqual(Array.from(list.querySelectorAll('[data-id^="option."]'), b => b.getAttribute('aria-label')),
      ['Claim milestone', 'Place greenery', 'Raise temperature', 'Use Power Infrastructure', 'Standard projects', pass.title]);
    assert.equal(value(id('option.4')), 'Use 8 of 11 plants');
    assert.equal(value(id('option.3')), 'Use 8 of 9 heat');
    assert.equal(native(first).style.flexDirection, 'column-reverse');
    const line = (node: Element) => Math.ceil(native(node).style.lineHeight * fontScale);
    const padding = Object.assign({}, ...Reflect.get(native(list), 'contentContainerStyle'));

    // At maximum text the 375 pt capture measured 55 pt per score line and 115.5 pt for seats, including 2 pt of bottom padding.
    assert.equal(text(id('game.ownScore')), '22 VP');
    const toolbar = native(id('game.stats').parentElement!.parentElement!).style;
    const seat = native(id('seat.' + state.color)).style;
    const seatsHeight = 116 - 2 + seat.paddingBottom;
    const stock = native(id('game.stockLines')).style;
    const metal = get('[aria-label^="Steel, stock"]');
    const icon = metal.firstElementChild!;
    const stockHeight = native(icon.firstElementChild!).style.height + native(icon.lastElementChild!).style.marginTop + line(icon.lastElementChild!) +
      2 * stock.paddingVertical + stock.marginTop + stock.marginBottom + stock.borderTopWidth + stock.borderBottomWidth;
    await act(() => measure(id('game.tabs'), width, native(id('tab.0')).style.minHeight));
    const viewport = height - 20 - toolbar.paddingTop - toolbar.paddingBottom - 55 - seatsHeight -
      stockHeight - native(id('turn.actions')).style.marginBottom;
    await act(() => measure(list, width, viewport));
    const summary = Math.max(layout.tap, line(recap.querySelector('span')!));
    const row = heading.parentElement!;
    const inline = Object.is(native(row).style.flexDirection, 'row') && row.contains(recap);
    const gap = native(inline ? row.parentElement! : row).style.gap;
    const start = padding.padding + (inline ? Math.max(line(heading), summary) : line(heading) + gap + summary) +
      gap + native(first).style.paddingVertical;
    assert.ok(viewport >= start + 2 * line(first.lastElementChild!), 'first action visible');
    for (const button of list.querySelectorAll('[data-id^="option."]')) {
      assert.ok(native(button).style.minHeight >= layout.tap);
      const name = Array.from(button.querySelectorAll('span')).find(n => n.textContent === button.getAttribute('aria-label'))!;
      assert.equal(Reflect.get(native(name), 'numberOfLines'), undefined);
      assert.equal(Reflect.get(native(name), 'maxFontSizeMultiplier'), undefined);
      assert.notEqual(Reflect.get(native(name), 'allowFontScaling'), false);
      assert.ok(2 * line(name) + 2 * native(button).style.paddingVertical <= viewport);
    }
    assert.equal(last.childElementCount, 1);

    // Prototype's "Pass for this" is 299.5 pt at maximum text. "generation" fits the second line.
    assert.ok(width - 2 * (layout.gutter + native(last).style.paddingHorizontal) >= 300);
    assert.ok(2 * line(last.firstElementChild!) + 2 * native(last).style.paddingVertical + padding.paddingBottom <= viewport);
    await render(page({...root, title: 'Take your next action'}, {...state, recap: undefined}));
    assert.equal(text(get('[data-id="turn.scroll"] [data-role="header"]')), fontScale > 2.5 ? 'Next action' : 'Take your next action');
    assert.ok(!id('recap.toggle'));
    assert.match(id('seat.' + state.color).getAttribute('aria-label')!, /you/i);
    assert.equal(id('game.ownScore').getAttribute('aria-label'), 'Your score, 22 victory points');
    await render(page(root, view));
    assert.ok(!id('game.ownScore'));
    assert.equal(native(id('game.stats').parentElement!.parentElement!).style.paddingLeft, 4);
  });
}

for (const [index, label] of [[0, pass.title], [1, 'End this turn'], [3, heat.title]] as const) {
  test('scrolling across actions cannot select or confirm ' + label, async t => {
    Object.assign(screen, {width: 375, height: 667, fontScale: 3.571});
    const moves: Action[] = [];
    const save = t.mock.fn();
    const root = menu([pass, option('End Turn'), standard, heat], 'Take your next action');
    const {main, id, text} = await draw(t, page(root, view, {save, onSubmit: move => moves.push(move)}));
    const gesture = native(main.firstElementChild!);
    const touch = (timestamp: number, pageY: number, up = false) => {
      const point = {identifier: 1, pageX: 140, pageY, timestamp};
      return {nativeEvent: {...point, touches: up ? [] : [point]}};
    };
    const list = native(id('turn.scroll'));
    const name = 'option.' + index;
    await act(() => {
      Reflect.get(gesture, 'onTouchStartCapture')(touch(1000, 500));
      Reflect.get(list, 'onScrollBeginDrag')();
      Reflect.get(gesture, 'onTouchMoveCapture')(touch(1050, 370));
      const scroll = {nativeEvent: {contentOffset: {y: 130}}};
      Reflect.get(list, 'onScroll')(scroll);
      Reflect.get(list, 'onScrollEndDrag')(scroll);
      const up = touch(1100, 370, true);
      Reflect.get(gesture, 'onTouchEndCapture')(up);
      Reflect.get(native(id(name)), 'onPress')(up);
    });
    assert.equal(save.mock.callCount(), 0);
    assert.ok(!id('turn.submit'));
    const press = (target: string, timestamp: number) => act(() =>
      Reflect.get(native(id(target)), 'onPress')({nativeEvent: {timestamp}}));
    await press(name, 1600);
    assert.equal(text(id('turn.submit')), label);
    assert.equal(id('turn.submit').getAttribute('aria-label'), label);
    await press('turn.submit', 1620);
    assert.deepEqual(moves, []);
    await press('turn.submit', 2100);
    assert.deepEqual(moves, [{type: 'or', index, response: {type: 'option'}}]);
  });
}

test('only incomplete choice labels use the disabled color', async t => {
  const {id} = await draw(t, page(menu([
    {...action, cards: [...action.cards!, null!]}, {...projects, cards: [null!, ...projects.cards!]},
    {...claim, options: [null!]}, {...standard, cards: [{name: 'Greenery', isDisabled: true}]}, pass,
  ])));
  assert.ok(!id('option.3'));
  for (const i of [0, 1, 2, 4]) {
    const button = id('option.' + i);
    const label = Array.from(button.querySelectorAll('span')).find(node => node.textContent === button.getAttribute('aria-label'));
    assert.ok(label);
    assert.equal(Reflect.get(native(button), 'disabled'), i < 3);
    const color = native(label).style.color;
    if (i < 3) assert.equal(color, c.muted);
    else assert.notEqual(color, c.muted);
  }
});

test('the unavailable project artwork dims with its label', async t => {
  const {id, render} = await draw(t, page(menu([{...projects, cards: [null!]}, pass])));
  const art = () => native(id('option.0').querySelector('[data-art]')!.parentElement!).style;
  assert.equal(art().opacity, 0.68);
  await render(page(menu([projects, pass])));
  assert.equal(art().opacity, undefined);
});

test('only an incomplete Sell patents offer dims the coin', async t => {
  const sell = {type: 'card', title: 'Sell patents', buttonLabel: 'Sell', cards: view.cardsInHand} as const;
  const {id, render} = await draw(t, page(menu([sell, pass])));
  const coin = () => native(id('option.0').querySelector('[data-art]')!.parentElement!).style;
  assert.equal(coin().opacity, undefined);
  await render(page(menu([{...sell, cards: [null!]}, pass])));
  assert.equal(coin().opacity, 0.68);
});

test('only an empty Turn menu drops the top inset while keeping tab clearance', async t => {
  const root = menu([projects, pass]);
  const {render, id, tap, text} = await draw(t, page(root));
  const dock = () => native(id('turn.actions'));
  const padding = () => Reflect.get(dock(), 'contentContainerStyle').paddingTop;
  const clearance = dock().style.marginBottom;
  assert.ok(clearance > 0);
  assert.equal(padding(), 0);
  await render(page(root, view, {notice: 'Reconnected'}));
  assert.equal(text(id('turn.actions')), 'Reconnected');
  assert.equal(padding(), 4);
  assert.equal(dock().style.marginBottom, clearance);
  await render(page(root));
  await tap('option.0');
  assert.ok(id('turn.submit'));
  assert.equal(padding(), 4);
  assert.equal(dock().style.marginBottom, clearance);
  const {MoveActions} = await import('../src/PlayForm.tsx');
  await render(h(MoveActions, {staged: true, busy: true, clearance, onPress: assert.fail}));
  assert.equal(Reflect.get(native(id('stage.actions')), 'contentContainerStyle').paddingTop, 4);
});

test('disabled Turn tiles preserve the icon and label contrast', async t => {
  const {id} = await draw(t, page(menu([{...action, cards: [null!]}, {...projects, cards: [null!]}])));
  for (const index of [0, 1]) {
    const tile = id('option.' + index);
    assert.ok(Reflect.get(native(tile), 'disabled'));
    assert.equal(native(tile).style.opacity ?? 1, 1);
    assert.equal(native(tile.lastElementChild!).style.color, c.muted);
    assert.equal(native(tile.firstElementChild!).style.opacity ?? 1, index === 0 ? 1 : 0.68);
  }
});

test('an incomplete card action keeps its muted bolt at full opacity', async t => {
  const {id} = await draw(t, page(menu([{...action, cards: [null!]}, pass])));
  const bolt = id('option.0').querySelector('[data-icon="flash"]');
  assert.ok(bolt);
  assert.equal(bolt.getAttribute('data-color'), c.muted);
  assert.equal(native(bolt.parentElement!).style.opacity, undefined);
});

for (const width of [375, 440]) {
  test('same-request refresh keeps server indexes across the 10 and 11 M€ boundary at ' + width, async t => {
    Object.assign(screen, {width});
    const moves: Action[] = [];
    const cards = [{name: 'Asteroid', calculatedCost: 12}, {name: 'Hired Raiders', calculatedCost: 0},
      {name: 'Titanium Mine', calculatedCost: 5}, {name: 'Lichen', calculatedCost: 5, isDisabled: true}];
    function mixed(cash: number) {
      const owner = {...view.thisPlayer, megacredits: cash, titanium: 1, titaniumValue: 3,
        tableau: [{name: 'Earth Catapult'}, {name: 'Predators'}]};
      const hand = cards.map(({name, calculatedCost}) => ({name, calculatedCost}));
      const options = [claim, plants('8'), heat, {...action, cards: [owner.tableau[1]]}, {...projects, cards}, fund,
        {...standard, cards: [{name: 'Power Plant:SP', calculatedCost: 11, isDisabled: cash === 10},
          {name: 'Asteroid:SP', calculatedCost: 14, isDisabled: true}, {name: 'Aquifer', calculatedCost: 18, isDisabled: true},
          {name: 'Greenery', calculatedCost: 23, isDisabled: true}, {name: 'City', calculatedCost: 25, isDisabled: true}]}, pass,
        {type: 'card', title: 'Sell patents', buttonLabel: 'Sell', min: 1, max: 4, cards: hand}];
      return page(menu(options, 'Take your next action'), {...view, thisPlayer: owner, players: [owner], cardsInHand: hand},
        {onSubmit: move => moves.push(move)});
    }
    const {id, tap, render, text, get} = await draw(t, mixed(10));
    for (const cash of [10, 11, 10, 11]) {
      await render(mixed(cash));
      assert.equal(!!id('option.6'), cash === 11);
      assert.equal(value(id('option.4')), '3 playable');
      assert.equal(value(id('option.8')), '1 M€ each');
      assert.equal(text(id('option.7')), pass.title);
      assert.equal(id('option.8').parentElement!.nextElementSibling, id('option.7'));
      assert.ok(!id('turn.submit'));
      assert.doesNotMatch(text(), /1 more city/);
    }
    await render(mixed(10));
    await tap('option.4');
    assert.equal(id('select.Lichen').dataset.role, 'button');
    assert.match(id('select.Hired Raiders').getAttribute('aria-label')!, /Play price 0 megacredits/);
    await tap('select.Asteroid');
    assert.equal(Reflect.get(native(id('turn.submit')), 'disabled'), false);
    await tap(get('[aria-label^="Decrease Titanium"]'));
    assert.equal(Reflect.get(native(id('turn.submit')), 'disabled'), true);
    await tap(get('[aria-label^="Increase Titanium"]'));
    assert.equal(Reflect.get(native(id('turn.submit')), 'disabled'), false);
    await render(mixed(11));
    let time = Date.now();
    const confirm = () => act(() => {
      time = Math.max(time, Date.now()) + 500;
      Reflect.get(native(id('turn.submit')), 'onPress')({nativeEvent: {timestamp: time}});
    });
    await tap('option.6');
    await tap('select.Asteroid:SP');
    assert.equal(id('select.Asteroid:SP').dataset.role, 'button');
    await tap(get('[aria-label="Done"]'));
    await tap('select.Power Plant:SP');
    assert.deepEqual(moves, []);
    await confirm();
    await render(mixed(10));
    await tap('option.8');
    await tap('select.Lichen');
    await confirm();
    await render(mixed(11));
    await tap('option.7');
    await confirm();
    assert.deepEqual(moves, [
      {type: 'or', index: 6, response: {type: 'projectCard', card: 'Power Plant:SP', payment: {...emptyPayment(), megacredits: 11}}},
      {type: 'or', index: 8, response: {type: 'card', cards: ['Lichen']}},
      {type: 'or', index: 7, response: {type: 'option'}},
    ]);
  });
}

test('only complete unambiguous card groups disappear from a current action menu', async t => {
  const {id, render, tap} = await draw(t, page(menu([pass])));
  for (const [group, name] of [[action, 'Predators'], [projects, 'Asteroid'], [standard, 'City']] as const) {
    const blocked = {name, isDisabled: true};
    const enabled = {name, calculatedCost: 0};
    const zero = {...group, cards: [blocked]};
    const root = menu([zero, option('End Turn'), pass], 'Take your next action');
    await render(page(root));
    assert.ok(!id('option.0'));
    assert.equal(native(id('option.1').parentElement!).style.alignSelf, 'center');
    assert.equal(id('option.1').parentElement!.nextElementSibling, id('option.2'));
    for (const cards of [undefined, [], [{name: ' ', isDisabled: true}], [blocked, blocked], [blocked, enabled],
      [enabled, blocked], [enabled, enabled], [null!, blocked], [blocked, null!], [{name, isDisabled: 'false' as unknown as boolean}]]) {
      await render(page(menu([{...group, cards}, pass])));
      assert.ok(id('option.0'));
      assert.equal(value(id('option.0')), undefined);
    }
    for (const next of [page(menu([{...zero, optional: true}])), page(menu([{...zero, min: 0}])),
      page({...root, optional: true}), page(root, view, {delayed: true}), page(root, {...view, requestId: undefined}),
      page(menu([zero], 'Choose a reward')), page(menu([{...zero, type: 'unsupported'}]))]) {
      await render(next);
      assert.ok(id('option.0'));
    }
    await render(page(menu([zero, zero, pass])));
    assert.ok(id('option.0') && id('option.1'));
    await render(page(menu([root])));
    await tap('option.0');
    assert.equal(id('option.0').getAttribute('aria-label'), group === action ? 'Use card action' : group.title);
    assert.equal(id('option.2').getAttribute('aria-label'), pass.title);
  }
  const blocked = {...projects, cards: [{name: 'Lichen', isDisabled: true}]};
  await render(page(menu([blocked, pass])));
  assert.ok(id('option.0'));
  await render(page(menu([{...blocked, title: 'Other project'}]), {...view, cardsInHand: [{name: 'Lichen'}]}));
  assert.ok(id('option.0'));
});

for (const group of [standard, projects, action]) {
  test('unusable cards leave Pass and the disabled group on Turn for ' + group.title, async t => {
    const state = {...view, game: {...view.game, milestones: [], awards: []}};
    const {id, render, tap, get} = await draw(t, page(menu([pass]), state));
    for (const cards of [{}, 'City', [{}], [{name: 42}]]) {
      await render(page(menu([{...group, cards: cards as Prompt['cards']}, pass]), state));
      assert.equal(Reflect.get(native(id('option.0')), 'disabled'), true);
      assert.equal(Reflect.get(native(id('option.1')), 'disabled'), false);
      await tap('tab.1');
      await tap('mars.projects');
      assert.match(id('details.Power Plant:SP').getAttribute('aria-label')!, /Printed price 11/);
      await tap('filters.close');
      await tap('tab.0');
      assert.ok(!get('aside'));
    }
  });
}

test('malformed action history cannot hide an enabled action or select it automatically', async t => {
  const offer = {...action, cards: [{name: 'Birds'}]};
  const {id, render, tap} = await draw(t, page(menu([pass])));
  for (const history of ['Birds of Mars', {}, [42]]) {
    const owner = {...view.thisPlayer, tableau: offer.cards, actionsThisGeneration: history as string[]};
    await render(page(menu([offer, pass]), {...view, thisPlayer: owner, players: [owner]}));
    assert.ok(id('option.0'));
    assert.equal(value(id('option.0')), undefined);
    await tap('option.0');
    assert.equal(checked(id('select.Birds')), false);
    await tap('choice.change');
  }
});

test('warnings identify the group and card without restoring an empty Turn action', async t => {
  const city = {name: 'City', calculatedCost: 25, isDisabled: true};
  const offer = {...standard, cards: [city]};
  const moves: Action[] = [];
  const {render, id, tap, text, get} = await draw(t, page(menu([pass])));
  for (const warnings of [['pass'], [], {} as string[]]) {
    await render(page(menu([{...offer, warnings}, pass])));
    assert.ok(!id('option.0') && id('option.1') && !get('[data-role="alert"]'));
  }
  for (const warned of [
    {...offer, warnings: ['noEffect']},
    {...offer, cards: [{...city, warnings: ['noEffect']}]},
    {...offer, warning: 'Check the reserve'},
  ]) {
    await render(page(menu([warned, pass]), view, {onSubmit: move => moves.push(move)}));
    assert.ok(!id('option.0') && id('option.1'));
    const source = 'warnings' in warned.cards[0] ? 'City' : 'Standard projects';
    const message = source + ' · ' + (warned.warning ?? 'This action has no effect.');
    const notice = get('[data-role="alert"]');
    assert.equal(text(notice), message);
    assert.equal(notice.getAttribute('aria-label'), message);
    assert.ok(!notice.closest('button') && !id('turn.submit'));
  }
  await tap('option.1');
  assert.deepEqual(moves, []);
  await act(() => Reflect.get(native(id('turn.submit')), 'onPress')({nativeEvent: {timestamp: Date.now() + 500}}));
  assert.deepEqual(moves, [{type: 'or', index: 1, response: {type: 'option'}}]);
});

test('unavailable projects retain only the warnings that belong in the picker', async t => {
  const cards = [
    {name: 'Fish', isDisabled: true, warnings: ['decreaseOwnProduction', 'noEffect']},
    {name: 'Asteroid', isDisabled: true, warnings: ['maxtemp']},
  ];
  const state = {...view, cardsInHand: cards.map(({name}) => ({name}))};
  const {id, text, render} = await draw(t, page(menu([{...projects, cards}, pass]), state));
  assert.ok(!id('option.0') && id('option.1'));
  assert.match(text(), /Fish · This action has no effect/);
  assert.doesNotMatch(text(), /Only your production|temperature is already/);
  for (const warnings of [{}, 'noEffect']) {
    const malformed = [{...cards[0], warnings: warnings as string[]}];
    await render(page(menu([{...projects, cards: malformed}, pass]), state));
    assert.ok(!id('option.0') && id('option.1'));
    assert.doesNotMatch(text(), /Fish ·/);
  }
});

test('alternate payments and free offers remain available with no cash', async t => {
  const state = {...view, thisPlayer: {...view.thisPlayer, megacredits: 0, titanium: 2, titaniumValue: 3}};
  const {id, render, get, tap} = await draw(t, page(menu([pass]), state));
  for (const [name, method, rate] of [
    ['Titanium Mine', 'Steel', 2], ['Asteroid', 'Titanium', 3], ['Titanium Mine', 'Heat', 1],
    ['Titanium Mine', 'Plants', 3], ['Lichen', 'Microbes', 2], ['City', 'Spire science', 2],
    ['City', 'Titanium', 2], ['Hired Raiders', '', 0],
  ] as const) {
    const card = {name, calculatedCost: rate};
    const offer = name === 'City' ? {...standard, cards: [{...card, standardProjectCanPayWith: {}}]} : {...projects, cards: [card]};
    const prompt = {...offer, microbes: 1, spireScience: 1,
      paymentOptions: {heat: true, plants: true, lunaTradeFederationTitanium: name === 'City' && method === 'Titanium'}};
    await render(page(menu([prompt, pass]), {...state, cardsInHand: [card]}));
    assert.equal(value(id('option.0')), name === 'City' ? '1 available' : '1 playable');
    await tap('option.0');
    await tap('select.' + name);
    if (method) {
      assert.equal(Reflect.get(native(id('turn.submit')), 'disabled'), false);
      if (id('payment.custom')) await tap('payment.custom');
      for (const minus of Array.from(id('payment.scroll').querySelectorAll<HTMLElement>('[aria-label^="Decrease "]'))) {
        if (!Reflect.get(native(minus), 'disabled')) await tap(minus);
      }
      assert.equal(Reflect.get(native(id('turn.submit')), 'disabled'), true);
      await tap(get('[aria-label^="Increase ' + method + '"]'));
    }
    assert.equal(Reflect.get(native(id('turn.submit')), 'disabled'), false);
  }
});

const taken = (actionsTakenThisRound: number, gameOptions = {fastModeOption: true}) =>
  ({...view, thisPlayer: {...player, actionsTakenThisRound}, game: {...view.game, gameOptions}}) as PlayerView;
const second = menu([projects, pass], 'Take your next action');
for (const run of [
  {name: 'after one Fast mode action', root: second, state: taken(1), title: 'Take your second action or pass', short: 'Second action or pass'},
  {name: 'before a Fast mode action', root: menu([projects, pass]), state: taken(0),
    title: 'Take your first action', short: 'First action'},
  {name: 'after two actions of the last player', root: second, state: taken(2),
    title: 'Take your next action', short: 'Next action'},
  {name: 'without Pass', root: menu([projects, heat], 'Take your next action'), state: taken(1), title: 'Take your next action', short: 'Next action'},
  {name: 'without Fast mode', root: second, state: taken(1, {fastModeOption: false}), title: 'Take your next action', short: 'Next action'},
]) {
  test('the Turn heading ' + run.name + ' reads the same aloud at every text size', async t => {
    const {main, id, tap, render} = await draw(t, null);
    for (const [fontScale, shown] of [[1, run.title], [1.786, run.title], [3.571, run.short]] as const) {
      Object.assign(screen, {width: 375, height: 667, fontScale});
      await render(page(run.root, run.state));
      const [heading, ...others] = Array.from(main.querySelectorAll<HTMLElement>('[data-role="header"]')).filter(node => /action/i.test(node.textContent!));
      assert.equal(heading.textContent, shown);
      assert.equal(heading.getAttribute('aria-label') ?? heading.textContent, run.title);
      assert.deepEqual(others, []);
      await tap('option.0');
      assert.ok(id('choice.change').getAttribute('aria-label')!.startsWith(run.title + '. Play project card'));
      await render(null);
    }
  });
}

test('passing after one action looks and works the same with Fast mode', async t => {
  Object.assign(screen, {width: 375, height: 667, fontScale: 1});
  const looks: string[] = [];
  const {id, tap, text, render} = await draw(t, null);
  for (const state of [taken(1), taken(1, {fastModeOption: false})]) {
    const moves: Action[] = [];
    await render(page(second, state, {onSubmit: move => moves.push(move)}));
    const row = id('option.1').innerHTML;
    await tap('option.1');
    assert.equal(text(id('turn.submit')), 'Pass for this generation');
    // A confirmation right after the choice is ignored as a double tap.
    await act(() => Reflect.get(native(id('turn.submit')), 'onPress')({nativeEvent: {timestamp: Date.now() + 500}}));
    assert.deepEqual(moves, [{type: 'or', index: 1, response: {type: 'option'}}]);
    looks.push(row);
    await render(null);
  }
  assert.equal(looks[0], looks[1]);
});
