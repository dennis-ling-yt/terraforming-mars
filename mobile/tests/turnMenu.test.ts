import assert from 'node:assert/strict';
import {test} from 'node:test';
import {act, createElement as h, type ComponentProps} from 'react';
import {draw, native, screen} from './draw.ts';
import {c, layout} from '../src/design.ts';
import type {Action, PlayerView, Prompt} from '../src/game.ts';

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
  assert.match(text(id('option.1')), /Ends this turn only/);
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
  assert.equal(ready().textContent, '');
  assert.ok(!id('select.Asteroid'));
  await tap(ready());
  assert.ok(id('select.Asteroid'));
  await render(page(root));
  await tap('select.Titanium Mine');
  for (let i = 0; i < 3; i++) await tap(get('[aria-label^="Increase Steel"]'));
  await render(inactive);
  assert.ok(checked(id('select.Titanium Mine')));
  await render(page(root));
  assert.ok(checked(id('select.Titanium Mine')));
  assert.ok(get('[aria-label="From your balance · 1 of 2 M€"]'));
  assert.equal(Reflect.get(native(id('turn.submit')), 'disabled'), false);
});

test('zero is browsable, an incomplete quote or claim group has no total', async t => {
  const zero = {...standard, cards: [{name: 'Greenery', isDisabled: true}]};
  const {id, render, tap, text} = await draw(t, page(menu([zero])));
  assert.equal(value(id('option.0')), '0 available');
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
  assert.equal(text(id('option.0')), 'Convert 7 plants into greenery');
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
  assert.equal(text(id('option.0')), action.title);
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

test('optional, ambiguous, absent, spent, nested and restored actions keep the ordinary choice', async t => {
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
  assert.equal(value(id('option.0')), '0 actions');
  await tap('option.0');
  assert.equal(id('select.Birds').dataset.role, 'button');
  await render(page(menu([menu([action]), {...option('Spend steel'), loss: {target: 'blue', resource: 'steel', amount: 1}}])));
  assert.match(text(id('option.1')), /Your steel/);
  await tap('option.0');
  assert.equal(text(id('option.0')), action.title);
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
    assert.equal(text(id('card.start')), label);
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

test('an unpaired End Turn has an equal flex column beside it', async t => {
  const {id} = await draw(t, page(menu([standard, projects, option('End Turn'), pass])));
  const end = id('option.2');
  const spare = end.nextElementSibling;
  assert.ok(spare);
  for (const key of ['flex', 'minWidth', 'paddingHorizontal']) {
    assert.equal(native(spare).style[key], native(end).style[key], key);
  }
});

test('only incomplete choice labels use the disabled color', async t => {
  const {id} = await draw(t, page(menu([
    {...action, cards: [...action.cards!, null!]}, {...projects, cards: [null!, ...projects.cards!]},
    {...claim, options: [null!]}, {...standard, cards: [{name: 'Greenery', isDisabled: true}]}, pass,
  ])));
  for (const i of [0, 1, 2, 3, 4]) {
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

test('an incomplete card action keeps its muted bolt at full opacity', async t => {
  const {id} = await draw(t, page(menu([{...action, cards: [null!]}, pass])));
  const bolt = id('option.0').querySelector('[data-icon="flash"]');
  assert.ok(bolt);
  assert.equal(bolt.getAttribute('data-color'), c.muted);
  assert.equal(native(bolt.parentElement!).style.opacity, undefined);
});
