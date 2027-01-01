import assert from 'node:assert/strict';
import {test, type TestContext} from 'node:test';
import {act, createElement as h, type ComponentProps} from 'react';
import {draw, native, screen} from './draw.ts';
import {bundledArt} from './bundledArt.ts';
import type {PlayerView, Prompt} from '../src/game.ts';
import type {Preview} from '../src/moveFlow.ts';
import type {TurnDraft} from '../src/turnDraft.ts';

const {default: PlaySession} = await import('../src/PlaySession.tsx');
const {SessionDrafts} = await import('../src/turnDraft.ts');
const player = {name: 'Sol', color: 'blue', megacredits: 34, cardCost: 3, steel: 2, steelValue: 2,
  tableau: [{name: 'Fish'}], tags: {}, isActive: true};
const mine = {name: 'Mine', calculatedCost: 4, stage: true};
const view = {
  thisPlayer: player, color: player.color, players: [player], requestId: 'first',
  cardsInHand: [mine], draftedCards: [], preludeCardsInHand: [], dealtProjectCards: [],
  game: {phase: 'action', generation: 2, gameOptions: {boardName: 'Tharsis'}, passedPlayers: [],
    temperature: -30, oxygenLevel: 0, oceans: 0, spaces: [], milestones: [], awards: []},
} as unknown as PlayerView;
const pick: Prompt = {type: 'card', title: 'Choose a card', buttonLabel: 'Select', min: 1, max: 1};
const project: Prompt = {type: 'projectCard', title: 'Play project card', buttonLabel: 'Play', cards: [mine, {name: 'Asteroid'}]};
const option: Prompt = {type: 'option', title: 'Pass for this generation', buttonLabel: 'Pass'};
const menu = (...options: Prompt[]): Prompt => ({type: 'or', title: 'Take your first action', buttonLabel: 'Choose', options});
const actions = menu(project, {...pick, title: 'Use action', selectBlueCardAction: true, cards: [{name: 'Fish'}]},
  {...project, title: 'Standard projects', cards: [{name: 'City', calculatedCost: 25}]}, option);
const label = (node: Element) => node.getAttribute('aria-label');
const selected = (node: Element) => Reflect.get(native(node), 'accessibilityState').selected;
const event = (timestamp: number, pageX?: number) => ({nativeEvent: {timestamp, ...(pageX === undefined ? {} : {pageX, pageY: 45})}});
let time = Date.now();

async function game(t: TestContext, waitingFor: Prompt, extra: Partial<ComponentProps<typeof PlaySession>> = {}) {
  const drafts = new SessionDrafts();
  const state = {...view, waitingFor};
  let saved: TurnDraft | undefined;
  let exits = 0;
  const page = (props: Partial<ComponentProps<typeof PlaySession>> = {}) => h(PlaySession, {
    service: 'local', account: 'sol', table: 'one', view: state, title: 'Test', busy: false,
    onSubmit: () => assert.fail('Unexpected move'), onBack: () => exits++, onRematch() {}, async onRefresh() {},
    save: turn => {saved = turn; drafts.save('one', state, turn);},
    onPreview: () => assert.fail('Unexpected preview'), onPreviewFailure: () => 'retry' as const,
    history: ({visible}) => visible && 'Past turns', ...extra, ...props,
  });
  const ui = await draw(t, page());
  const arrow = (expected: string) => {
    const button = ui.id('game.stats').parentElement!.previousElementSibling as HTMLElement;
    assert.equal(label(button), expected);
    assert.equal(native(button).style.width, 44);
    return button;
  };
  const press = (target: HTMLElement | string, delay = 500, x?: number) => act(async () => {
    time = Math.max(time, Date.now()) + delay;
    Reflect.get(native(typeof target === 'string' ? ui.id(target) : target), 'onPress')(event(time, x));
  });
  const back = (expected: string, inline?: string) => {
    if (inline) assert.equal(label(ui.id(inline)), expected);
    return press(arrow(expected));
  };
  return {...ui, arrow, press, back, page, state, saved: () => saved, exits: () => exits, restore: () => drafts.restore('one', state)};
}

for (const [width, height] of [[375, 667], [440, 956]]) {
  test('the iOS Back target cannot also scroll the project chooser to the top at ' + width, async t => {
    Object.assign(screen, {width, height});
    const {id, tap, back} = await game(t, actions);
    const scrollsToTop = (name: string) => Reflect.get(native(id(name)), 'scrollsToTop');
    assert.equal(scrollsToTop('turn.scroll'), true);
    await tap('option.2');
    await tap('select.City');
    assert.equal(scrollsToTop('payment.scroll'), false);
    await back('Back to standard projects');
    assert.equal(scrollsToTop('turn.scroll'), false);
    await back('Back to actions');
    assert.equal(scrollsToTop('turn.scroll'), true);
  });

  test('payment survives browsing, a sheet and deliberate exit, then returns to its list at ' + width, async t => {
    Object.assign(screen, {width, height});
    const {id, get, tap, arrow, back, saved, exits, page, restore, render, text} = await game(t, actions);
    await tap('option.0');
    const list = id('turn.scroll');
    const row = id('select.Mine');
    const scroll = t.mock.fn();
    Object.assign(list, {scrollTo: scroll});
    Reflect.get(native(list), 'onScroll')({nativeEvent: {contentOffset: {y: 240}}});
    await tap(row);
    await tap('payment.split.1');
    await tap('payment.custom');
    await tap(get('[aria-label^="Increase Steel"]'));
    const payment = saved();
    await tap('payment.details');
    await tap(arrow('Back to projects'));
    assert.ok(get('aside'));
    assert.equal(saved(), payment);
    await tap(get('[aria-label="Close details"]'));
    for (const tab of [2, 3, 2, 0]) {
      await tap('tab.' + tab);
      arrow(tab ? 'Back to games' : 'Back to projects');
      assert.equal(saved(), payment);
    }
    await back('Back to projects', 'payment.change');
    assert.ok(list === id('turn.scroll') && row === id('select.Mine'));
    assert.equal(scroll.mock.callCount(), 0);
    await tap(row);
    await tap('payment.split.1');
    await tap('payment.custom');
    await tap(get('[aria-label^="Increase Steel"]'));
    const exit = get('[aria-label="Back to games"]');
    assert.equal(native(exit).style.minWidth, 58);
    assert.equal(native(exit).style.height, 44);
    assert.equal(exits(), 0);
    await tap(exit);
    assert.equal(exits(), 1);
    await render(null);
    await render(page({initial: restore()}));
    assert.match(text(), /Pay 2 M€/);
    await tap('payment.change');
    await back('Back to actions');
    await tap('option.2');
    await tap('select.City');
    await back('Back to standard projects', 'payment.change');
    assert.ok(id('select.City'));
    await tap('choice.change');
    arrow('Back to games');
    assert.equal(exits(), 1);
  });

  test('pending and failed previews can be withdrawn without a late reply restoring them at ' + width, async t => {
    Object.assign(screen, {width, height});
    const read = Promise.withResolvers<Preview>();
    let calls = 0;
    const {id, get, tap, press, back, saved, exits, text, arrow} = await game(t, actions, {
      onPreview: () => ++calls === 1 ? read.promise : Promise.reject(new Error('offline')),
    });
    await tap('option.0');
    await tap('select.Mine');
    await tap('payment.split.1');
    await tap('payment.custom');
    await tap(get('[aria-label^="Increase Steel"]'));
    const payment = saved()?.draft;
    await press('turn.submit');
    assert.ok(get('[aria-label="Checking choices"]'));
    await back('Back to payment', 'stage.back');
    await act(async () => read.resolve({prompt: menu(option)}));
    assert.equal(saved()?.draft, payment);
    assert.ok(!id('stage.screen'));
    await press('turn.submit');
    assert.ok(id('stage.retry'));
    await back('Back to payment', 'stage.back');
    assert.equal(saved()?.draft, payment);
    assert.match(text(), /Pay 2 M€/);
    arrow('Back to projects');
    assert.equal(exits(), 0);
  });

  test('staged changes precede previous steps and preserve the filtered project chooser at ' + width, async t => {
    Object.assign(screen, {width, height});
    const {id, tap, press, back, saved, exits, arrow} = await game(t, actions, {
      onPreview: async actions => ({prompt: actions.length === 1 ? menu(option) : project}),
    });
    await tap('option.0');
    await tap('select.Mine');
    await press('turn.submit');
    await tap('option.0');
    assert.match(label(id('choice.change'))!, /Change choice/);
    await back('Change choice');
    assert.equal(saved()?.plan?.steps[0].draft.index, undefined);
    await tap('option.0');
    await press('stage.next');
    const list = id('stage.scroll');
    const offsets: number[] = [];
    Object.assign(list, {scrollTo: ({y}: {y: number}) => offsets.push(y)});
    const space = () => list.querySelector<HTMLElement>('[data-id="filters.tag.space"]')!;
    await tap(space());
    Reflect.get(native(list), 'onScroll')({nativeEvent: {contentOffset: {y: 315}}});
    await tap(list.querySelector<HTMLElement>('[data-id="select.Asteroid"]')!);
    await back('Back to projects', 'stage.back');
    assert.deepEqual(offsets.slice(-2), [0, 315]);
    assert.ok(selected(space()) && list === id('stage.scroll'));
    await back('Back to options', 'stage.back');
    assert.equal(saved()?.plan?.steps[0].draft.index, 0);
    await tap('choice.change');
    await back('Back to payment', 'stage.back');
    arrow('Back to projects');
    assert.equal(exits(), 0);
  });

  test('opening review preserves every pick at ' + width, async t => {
    Object.assign(screen, {width, height});
    const opening: Prompt = {type: 'initialCards', title: 'Opening', buttonLabel: 'Start', options: [
      {...pick, cards: [{name: 'ThorGate'}]}, {...pick, cards: [mine], min: 0},
    ]};
    const {tap, id, press, back, exits, saved} = await game(t, opening);
    await tap('select.ThorGate');
    await tap('select.Mine');
    const picks = saved()?.draft;
    await press('turn.submit');
    await back('Edit opening', 'opening.back');
    assert.equal(saved()?.draft, picks);
    assert.ok(!id('opening.review'));
    for (const name of ['ThorGate', 'Mine']) assert.equal(Reflect.get(native(id('select.' + name)), 'accessibilityState').checked, true);
    assert.equal(exits(), 0);
  });

  test('compound choices unwind the deepest last branch without changing siblings at ' + width, async t => {
    Object.assign(screen, {width, height});
    const compound: Prompt = {type: 'and', title: 'Both', buttonLabel: 'Choose', options: [menu(project), menu(menu(option))]};
    const first = {index: 0, children: {0: {cards: ['Mine'], counts: {steel: 1}}}};
    const {back, saved, exits, arrow} = await game(t, menu(compound), {initial: {step: 0, draft: {
      index: 0, children: {0: {children: {0: first, 1: {index: 0, children: {0: {index: 0}}}}}},
    }}});
    const parts = () => saved()?.draft.children?.[0].children;
    await back('Back to actions');
    assert.deepEqual(parts()?.[1], {index: 0, children: {0: {}}});
    assert.equal(parts()?.[0], first);
    await back('Back to actions');
    assert.deepEqual(parts()?.[1], {});
    assert.equal(parts()?.[0], first);
    await back('Back to projects', 'payment.change');
    assert.equal(parts()?.[0].index, 0);
    assert.ok(!parts()?.[0].children?.[0].cards?.length);
    await back('Back to actions');
    assert.equal(saved()?.draft.index, 0);
    await back('Back to actions');
    arrow('Back to games');
    assert.equal(exits(), 0);
  });

  test('Cards shortcuts return to their starting side and replacement keeps both drafts intact at ' + width, async t => {
    Object.assign(screen, {width, height});
    const {id, get, tap, back, exits, saved, arrow} = await game(t, actions);
    await tap('tab.2');
    await tap('details.Mine');
    await tap('card.start');
    await back('Back to hand', 'payment.change');
    assert.ok(selected(id('cards.side.hand')));
    await tap('cards.side.board');
    const fish = get('[data-id="board.blue"] [data-id="details.Fish"]');
    await tap(fish);
    await tap('card.start');
    await back('Back to my board');
    assert.ok(selected(id('cards.side.board')) && fish === get('[data-id="board.blue"] [data-id="details.Fish"]'));
    await tap('tab.0');
    await tap('option.3');
    const original = saved();
    await tap('tab.2');
    await tap(fish);
    await tap('card.start');
    assert.ok(id('draft.replace'));
    await back('Keep browsing');
    assert.equal(saved(), original);
    assert.ok(!id('draft.replace') && selected(id('cards.side.board')));
    arrow('Back to games');
    assert.equal(exits(), 0);
  });
}

test('a shortcut clears extra choices before returning to the board', async t => {
  const {back, saved, exits, id} = await game(t, menu(menu(option)), {
    initial: {from: 'played', step: 0, draft: {index: 0, children: {0: {index: 0}}}},
  });
  await back('Back to actions');
  assert.deepEqual(saved()?.draft, {index: 0, children: {0: {}}});
  await back('Back to my board');
  assert.ok(selected(id('cards.side.board')));
  assert.equal(exits(), 0);
});

test('a production choice changes in place and a withdrawn plan invalidates a held press', async t => {
  const name = 'Robinson Industries';
  const {tap, press, back, arrow, saved, exits} = await game(t, {...pick, cards: [{name, stage: true}]}, {
    onPreview: async () => ({prompt: menu(option)}),
  });
  await tap('select.' + name);
  await press('turn.submit');
  await tap('option.0');
  await back('Change production');
  assert.equal(saved()?.plan?.steps.length, 1);
  const held = native(arrow('Back to cards'));
  Reflect.get(held, 'onPressIn')(event(time + 400));
  await tap('stage.cancel');
  await act(() => Reflect.get(held, 'onPress')(event(time + 500)));
  assert.deepEqual(saved()?.draft, {});
  arrow('Back to games');
  assert.equal(exits(), 0);
});

test('a new plan depth with the same label cannot inherit a press', async t => {
  const {tap, press, arrow, saved, exits} = await game(t, actions, {onPreview: async () => ({prompt: option})});
  await tap('option.0');
  await tap('select.Mine');
  await press('turn.submit');
  await press('stage.next');
  const old = arrow('Back to options');
  const held = native(old);
  Reflect.get(held, 'onPressIn')(event(time + 400));
  await press('stage.next');
  assert.ok(old !== arrow('Back to options'));
  await act(() => Reflect.get(held, 'onPress')(event(time + 50)));
  assert.equal(saved()?.plan?.steps.length, 3);
  assert.equal(exits(), 0);
});

test('the left target guards contact start across steps, root and a renewed decision', async t => {
  const {main, arrow, id, press, render, page, state, saved, exits} = await game(t, actions);
  await press('option.0');
  await press('select.Mine');
  await press(arrow('Back to projects'), 20, 18);
  const capture = Reflect.get(native(main.firstElementChild!), 'onStartShouldSetResponderCapture');
  assert.equal(capture(event(time + 100, 18)), true);
  assert.equal(capture(event(time + 100, 53)), false);
  const held = native(arrow('Back to actions'));
  Reflect.get(held, 'onPressIn')(event(time + 100, 53));
  await act(() => Reflect.get(held, 'onPress')(event(time + 360, 53)));
  assert.equal(saved()?.draft.index, 0);
  await press(arrow('Back to actions'), 400, 18);
  assert.equal(saved()?.draft.index, undefined);
  await press(arrow('Back to games'), 100, 53);
  assert.equal(exits(), 0);
  await press('option.3');
  await press(arrow('Back to actions'), 1, 18);
  assert.ok(id('option.0') && !id('turn.submit'));
  time += 10;
  const repeat = event(time, 18);
  if (!capture(repeat)) await act(() => Reflect.get(native(id('option.0')), 'onPress')(repeat));
  assert.equal(saved()?.draft.index, undefined);
  await render(page({view: {...state, requestId: 'next'}}));
  await press(arrow('Back to games'), 100);
  assert.equal(exits(), 0);
  await press(arrow('Back to games'), 400);
  assert.equal(exits(), 1);
  assert.ok(id('option.0'));
});

test('payment returns to projects or cancels the whole move, but neither while a move is being sent', async t => {
  const {id, tap, press, render, page, saved, arrow} = await game(t, actions);
  await tap('option.0');
  await tap('select.Mine');
  const paying = saved();
  await render(page({busy: true}));
  for (const name of ['payment.change', 'payment.cancel']) {
    assert.equal(Reflect.get(native(id(name)), 'disabled'), true);
  }
  await render(page());
  await press('payment.change');
  assert.ok(id('select.Mine') && !id('payment.details'));
  await render(page({busy: true}));
  assert.equal(Reflect.get(native(id('choice.change')), 'disabled'), true);
  await render(page());
  await tap('select.Mine');
  assert.deepEqual(saved()?.draft.children?.[0].cards, paying?.draft.children?.[0].cards);
  await press('payment.cancel');
  assert.deepEqual(saved(), {step: 0, draft: {}});
  assert.ok(id('option.0'));
  arrow('Back to games');
});

test('a project picker cannot cancel its replacement payment', async t => {
  const {id, tap, saved} = await game(t, actions);
  await tap('option.0');
  const close = Reflect.get(native(id('choice.change')), 'onPress');
  await tap('select.Mine');
  const current = saved();
  await act(() => close(event(Date.now() + 3000)));
  assert.ok(id('payment.details'));
  assert.deepEqual(saved(), current);
});

test('a previous payment cannot cancel a reopened payment for the same decision', async t => {
  const {id, tap, press, saved} = await game(t, actions);
  await tap('option.0');
  await tap('select.Mine');
  const cancel = Reflect.get(native(id('payment.cancel')), 'onPress');
  await press('payment.change');
  await tap('select.Mine');
  const current = saved();
  await act(() => cancel(event(Date.now() + 3000)));
  assert.ok(id('payment.details'));
  assert.deepEqual(saved(), current);
});

test('a check leaves the way from a card to its payment in place', async t => {
  const {id, tap, render, page} = await game(t, actions);
  await tap('tab.2');
  await tap('details.Mine');
  const start = id('card.start');
  await render(page({busy: true, refreshing: true}));
  assert.equal(id('card.start'), start);
  await tap('card.start');
  assert.ok(id('payment.details'));
  assert.equal(Reflect.get(native(id('turn.submit')), 'disabled'), true);
});

test('a card shortcut has one way back from payment', async t => {
  const {id, tap} = await game(t, actions);
  await tap('tab.2');
  await tap('details.Mine');
  await tap('card.start');
  assert.equal(label(id('payment.change')), 'Back to hand');
  assert.ok(!id('payment.cancel'));
});

test('a stale press cannot edit a new decision or exit while unconfirmed, updating or busy', async t => {
  const {tap, arrow, render, page, state, saved, exits, get} = await game(t, actions);
  await tap('option.3');
  const original = saved();
  const button = arrow('Back to actions');
  const held = native(button);
  Reflect.get(held, 'onPressIn')(event(time));
  await render(page({busy: true}));
  assert.equal(Reflect.get(native(arrow('Back to actions')), 'disabled'), true);
  assert.ok(!Reflect.get(native(get('[aria-label="Back to games"]')), 'disabled'));
  await render(page({refreshing: true}));
  await act(() => new Promise(done => setTimeout(done, 420)));
  assert.ok(get('[aria-label="Updating game"]'));
  assert.ok(!Reflect.get(native(get('[aria-label="Back to games"]')), 'disabled'));
  await render(page({confirmMove: () => assert.fail()}));
  arrow('Back to games');
  await render(page({view: {...state, requestId: 'next'}, initial: original}));
  assert.ok(button !== arrow('Back to actions'));
  await act(() => Reflect.get(held, 'onPress')(event(time + 500)));
  assert.equal(saved(), original);
  assert.equal(exits(), 0);
});

test('draft picks and forced server prompts keep the root exit', async t => {
  await bundledArt(t);
  const waitingFor = {...pick, cards: [mine, {name: 'Fish'}]};
  const {tap, arrow, render, page, saved, exits} = await game(t, waitingFor, {
    view: {...view, waitingFor, game: {...view.game, phase: 'drafting'}},
  });
  await tap('select.Mine');
  await tap(arrow('Back to games'));
  assert.deepEqual(saved()?.draft.cards, ['Mine']);
  await render(page({view: {...view, waitingFor: {type: 'payment', amount: 4, title: 'Pay', buttonLabel: 'Pay'}}}));
  await tap(arrow('Back to games'));
  assert.equal(exits(), 2);
});

test('a held Games exit expires with its step even if the next step also has Games', async t => {
  const {tap, get, exits, arrow} = await game(t, actions);
  await tap('option.0');
  const games = get('[aria-label="Back to games"]');
  const release = Reflect.get(native(games), 'onPress');
  await tap('select.Mine');
  await act(() => release(event(time + 500)));
  assert.equal(exits(), 0);
  assert.ok(games !== get('[aria-label="Back to games"]'));
  arrow('Back to projects');
});

test('a History sheet owns dismissal above the game header', async t => {
  const {FilterSheet} = await import('../src/FilterSheet.tsx');
  const {tap, arrow, exits} = await game(t, actions, {
    history: ({visible}) => visible && h(FilterSheet, {title: 'History', onClose() {}, children: 'Entry'}),
  });
  await tap('tab.3');
  await tap(arrow('Back to games'));
  assert.equal(exits(), 0);
});

test('a same-point repeat cannot clear the parent choice', async t => {
  const {press, arrow, saved} = await game(t, menu(menu({...option, title: 'A'}, {...option, title: 'B'}), option));
  await press('option.0');
  await press('option.1');
  await press(arrow('Back to actions'), 5, 20);
  await press(arrow('Back to actions'), 100, 20);
  assert.equal(saved()?.draft.index, 0);
  await press(arrow('Back to actions'), 400, 20);
  assert.equal(saved()?.draft.index, undefined);
});

test('a shortcut payment inside an extra option returns to its picker first', async t => {
  const {back, saved, exits} = await game(t, menu(menu(project)), {
    initial: {from: 'hand', step: 0, draft: {index: 0, children: {0: {index: 0, children: {0: {cards: ['Mine']}}}}}},
  });
  await back('Back to projects', 'payment.change');
  assert.equal(saved()?.draft.children?.[0].index, 0);
  await back('Back to actions');
  await back('Back to hand');
  assert.equal(exits(), 0);
});

test('a header step guards the restored submit button even away from the arrow', async t => {
  const {tap, press, arrow, id, exits} = await game(t, actions, {onPreview: async () => ({})});
  await tap('option.0');
  await tap('select.Mine');
  await press('turn.submit');
  await press(arrow('Back to payment'), 400, 20);
  await press('turn.submit', 100, 210);
  assert.ok(!id('stage.screen') && id('payment.change'));
  assert.equal(exits(), 0);
});

for (const [width, height] of [[375, 667], [440, 956]]) {
  test('Turn keeps one project heading and restores spoken context at ' + width, async t => {
    Object.assign(screen, {width, height});
    const {AccessibilityInfo} = await import('react-native');
    const focus = t.mock.method(AccessibilityInfo, 'sendAccessibilityEvent');
    const title = width === 375 ? 'Take your first action' : 'Take your next action';
    const {id, tap, text, render, page, restore, back} = await game(t, {...actions, title});
    assert.ok(text(id('turn.scroll')).includes(title));
    await tap('option.0');
    assert.ok(!text(id('turn.scroll')).includes(title));
    assert.equal(text(id('choice.change')), 'Play project cardCancel');
    assert.equal(label(id('choice.change')), title + '. Play project card, Cancel');
    assert.equal(id('turn.scroll').contains(id('choice.change')), width === 375);
    await render(null);
    await render(page({initial: restore()}));
    await new Promise<void>(resolve => setImmediate(resolve));
    assert.equal(focus.mock.calls.at(-1)?.arguments[0], id('choice.change'));
    await back('Back to actions');
    assert.ok(text(id('turn.scroll')).includes(title));
    await tap('option.2');
    assert.ok(!text(id('turn.scroll')).includes(title));
    assert.equal(label(id('choice.change')), title + '. Standard projects, Cancel');
  });
}

test('cancel uses an X beside the single-step arrow in payment and staged choices', async t => {
  const {id, tap, press, saved} = await game(t, actions, {onPreview: async () => ({prompt: menu(option)})});
  const icon = (name: string) => id(name).querySelector('[data-icon]')?.getAttribute('data-icon');
  await tap('option.0');
  assert.equal(icon('choice.change'), 'close-outline');
  await tap('select.Mine');
  assert.equal(icon('payment.change'), 'arrow-undo-outline');
  assert.equal(icon('payment.cancel'), 'close-outline');
  await press('turn.submit');
  assert.equal(icon('stage.back'), 'arrow-undo-outline');
  assert.equal(icon('stage.cancel'), 'close-outline');
  await tap('stage.cancel');
  assert.deepEqual(saved()?.draft, {});
});
