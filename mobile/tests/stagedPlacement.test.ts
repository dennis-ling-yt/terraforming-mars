import assert from 'node:assert/strict';
import {test, type TestContext} from 'node:test';
import {act, createElement as h, type ComponentProps} from 'react';
import {draw, measure, native, screen} from './draw.ts';
import type {Action, PlacementOffer, PlayerView, Prompt, Space} from '../src/game.ts';
import type {Preview} from '../src/moveFlow.ts';
import type {TurnDraft} from '../src/turnDraft.ts';

const {AccessibilityInfo} = await import('react-native');
const {default: PlaySession} = await import('../src/PlaySession.tsx');
const {SessionDrafts} = await import('../src/turnDraft.ts');
const state = (node: Element) => Reflect.get(native(node), 'accessibilityState');
const card = {type: 'card', cards: ['Great Aquifer']};
const space = (spaceId: string) => ({type: 'space', spaceId});
const reserves: Space[] = ['33', '34'].map((id, i) => ({id, a9: 'E' + (5 + i), spaceType: 'ocean', bonus: [2, 2]}));
let time = Date.now();

function ocean(first?: string): Preview {
  const spaces = reserves.filter(s => s.id !== first).map(s => s.id);
  return {
    prompt: {type: 'space', title: 'Place an ocean', buttonLabel: 'Place ocean', spaces},
    spaces: first ? reserves.map(s => s.id === first ? {...s, tileType: 1} : s) : undefined,
    placements: [{path: [], spaces, tileType: 1, color: 'red', bonuses: true, rate: 2,
      targets: Object.fromEntries(spaces.map(id => [id, {bonus: [2, 2], oceans: first ? [first] : []}]))}],
  };
}

async function game(t: TestContext, replies: Array<Preview | Promise<Preview>>, changes: Partial<PlayerView> = {}) {
  const player = {name: 'Sol', color: 'red', isActive: true, megacredits: 30, plants: 0, tags: {}, tableau: [{name: 'Fish'}],
    victoryPointsBreakdown: {total: 20, terraformRating: 20}};
  const view = {
    thisPlayer: player, color: 'red', players: [player], requestId: 'one',
    cardsInHand: [], draftedCards: [], preludeCardsInHand: [], dealtProjectCards: [],
    waitingFor: {type: 'card', title: 'Play a Prelude', buttonLabel: 'Play', min: 1, max: 1, cards: [{name: 'Great Aquifer', stage: true}]},
    game: {generation: 1, phase: 'preludes', gameOptions: {boardName: 'Tharsis', showVP: 'yours'},
      passedPlayers: [], temperature: -30, oxygenLevel: 0, oceans: 0, spaces: reserves, milestones: [], awards: []},
    ...changes,
  } as unknown as PlayerView;
  const drafts = new SessionDrafts();
  const save = t.mock.fn((turn: TurnDraft) => drafts.save('one', view, turn));
  const read = t.mock.fn(async (_actions: Action[]) => replies.shift() ?? assert.fail('Unexpected preview'));
  const submit = t.mock.fn();
  const back = t.mock.fn();
  const speak = t.mock.fn((label: string) => label);
  Object.assign(AccessibilityInfo, {announceForAccessibility: speak, isScreenReaderEnabled: async () => false,
    addEventListener: () => ({remove() {}})});
  t.after(() => {Reflect.deleteProperty(AccessibilityInfo, 'announceForAccessibility');});
  const page = (props: Partial<ComponentProps<typeof PlaySession>> = {}) => h(PlaySession, {
    service: 'local', table: 'one', account: 'sol', title: 'Game', view, busy: false, save,
    onPreview: read, onSubmit: submit, onPreviewFailure: () => assert.fail('Preview failed'),
    onBack: back, onRematch() {}, onRefresh: () => assert.fail('Unexpected refresh'), ...props,
  });
  const ui = await draw(t, page());
  const press = (id: string, delay = 500) => act(async () => {
    time = Math.max(time, Date.now()) + delay;
    Reflect.get(native(ui.id(id)), 'onPress')({nativeEvent: {timestamp: time}});
  });
  async function start(name = 'Great Aquifer') {
    await ui.tap('select.' + name);
    await press('turn.submit');
  }
  const layout = () => act(() => measure(ui.id('map.board'), screen.width - 32, 400));
  const result = () => ui.id('placement.result');
  const label = () => result()?.getAttribute('aria-label') ?? '';
  return {...ui, page, press, start, layout, label, result, read, submit, save, back, drafts, view, speak};
}

for (const staged of [false, true]) {
  test((staged ? 'staged' : 'direct') + ' placement rejects a saved activation while hidden and after return', async t => {
    const {prompt, placements} = ocean();
    const {start, layout, tap, press, label, read, submit, id} = await game(t,
      staged ? [ocean(), {}] : [], staged ? {} : {waitingFor: prompt, placements});
    if (staged) await start();
    await layout();
    await tap('map.33');
    assert.match(label(), /E5.*plants/);
    const button = staged ? 'stage.next' : 'turn.submit';
    const saved = Reflect.get(native(id(button)), 'onPress');
    async function rejectSavedActivation() {
      time += 600;
      await act(async () => {
        saved({nativeEvent: {timestamp: time, accessibilityActionName: 'activate'}});
      });
      assert.equal(read.mock.callCount(), Number(staged));
      assert.equal(submit.mock.callCount(), 0);
    }

    await tap('tab.1');
    assert.ok(state(id('tab.1')).selected);
    await rejectSavedActivation();
    await tap('tab.0');
    assert.ok(state(id('tab.0')).selected);
    assert.match(label(), /E5.*plants/);
    await rejectSavedActivation();

    await press(button);
    if (staged) {
      assert.equal(read.mock.callCount(), 2);
      assert.deepEqual(read.mock.calls[1].arguments[0], [card, space('33')]);
      assert.equal(submit.mock.callCount(), 0);
      await press('stage.confirm');
    }
    assert.equal(read.mock.callCount(), staged ? 2 : 0);
    assert.equal(submit.mock.callCount(), 1);
    assert.deepEqual(submit.mock.calls[0].arguments[0], staged ? {type: 'staged', actions: [card, space('33')]} : space('33'));
  });
}

for (const staged of [false, true]) {
  test((staged ? 'Back from confirmation' : 'changing the space') + ' retires a saved placement submission', async t => {
    const {prompt, placements} = ocean();
    const {start, layout, tap, press, label, read, submit, id} = await game(t,
      staged ? [ocean(), {}, {}] : [], staged ? {} : {waitingFor: prompt, placements});
    if (staged) await start();
    await layout();
    await tap('map.33');
    if (staged) await press('stage.next');
    const button = staged ? 'stage.confirm' : 'turn.submit';
    const saved = Reflect.get(native(id(button)), 'onPress');
    if (staged) {
      await tap('stage.back');
      await layout();
    }
    await tap('map.34');
    assert.match(label(), /E6.*plants/);
    time += 600;
    await act(async () => {
      saved({nativeEvent: {timestamp: time, accessibilityActionName: 'activate'}});
    });
    assert.equal(submit.mock.callCount(), 0);
    assert.equal(read.mock.callCount(), staged ? 2 : 0);
    if (staged) await press('stage.next');
    await press(button);
    assert.equal(submit.mock.callCount(), 1);
    assert.deepEqual(submit.mock.calls[0].arguments[0], staged ? {type: 'staged', actions: [card, space('34')]} : space('34'));
  });
}

test('an unrelated render keeps a valid press but opening the reader retires it', async t => {
  const {tap, get, id, submit, page, render} = await game(t, [], {
    waitingFor: {type: 'card', title: 'Choose a card', buttonLabel: 'Choose', min: 1, max: 1, cards: [{name: 'Fish'}]},
  });
  await tap('select.Fish');
  const current = () => Reflect.get(native(id('turn.submit')), 'onPress');
  const saved = current();
  await tap('details.Fish');
  await tap(get('[aria-label="Close details"]'));
  time += 600;
  await act(async () => {saved({nativeEvent: {timestamp: time, accessibilityActionName: 'activate'}});});
  assert.equal(submit.mock.callCount(), 0);
  const valid = current();
  await render(page({title: 'Renamed'}));
  time += 600;
  await act(async () => {valid({nativeEvent: {timestamp: time, accessibilityActionName: 'activate'}});});
  assert.equal(submit.mock.callCount(), 1);
  assert.deepEqual(submit.mock.calls[0].arguments[0], {type: 'card', cards: ['Fish']});
});

test('a cancelled touch before leaving Turn does not consume the next assistive activation', async t => {
  const {prompt, placements} = ocean();
  const {layout, tap, id, submit} = await game(t, [], {waitingFor: prompt, placements});
  await layout();
  await tap('map.33');
  const button = native(id('turn.submit'));
  Reflect.get(button, 'onPressIn')({nativeEvent: {timestamp: time, pageX: 85, pageY: 520}});
  await tap('tab.1');
  await tap('tab.0');
  time += 600;
  await act(async () => {
    Reflect.get(native(id('turn.submit')), 'onPress')({nativeEvent: {timestamp: time, accessibilityActionName: 'activate'}});
  });
  assert.equal(submit.mock.callCount(), 1);
  assert.deepEqual(submit.mock.calls[0].arguments[0], space('33'));
});

test('a held touch without coordinates cannot confirm a replacement space', async t => {
  const {prompt, placements} = ocean();
  const {layout, tap, id, press, submit} = await game(t, [], {waitingFor: prompt, placements});
  await layout();
  await tap('map.33');
  const current = () => native(id('turn.submit'));
  time += 600;
  const startTimeStamp = time;
  Reflect.get(current(), 'onPressIn')({nativeEvent: {timestamp: time, identifier: 0}});
  await tap('map.34');
  time += 600;
  await act(async () => {
    Reflect.get(current(), 'onPress')({nativeEvent: {timestamp: time, identifier: 0}, touchHistory: {touchBank: [{startTimeStamp}]}});
  });
  assert.equal(submit.mock.callCount(), 0);
  await press('turn.submit');
  assert.equal(submit.mock.callCount(), 1);
  assert.deepEqual(submit.mock.calls[0].arguments[0], space('34'));
});

test('a canceled Space press leaves the next assistive click available after returning', async t => {
  const {prompt, placements} = ocean();
  const {layout, tap, id, submit} = await game(t, [], {waitingFor: prompt, placements});
  await layout();
  await tap('map.33');
  const button = native(id('turn.submit'));
  Reflect.get(button, 'onPressIn')({nativeEvent: {timeStamp: time, key: ' '}});
  await tap('tab.1');
  Reflect.get(button, 'onPressOut')({nativeEvent: {timeStamp: time, key: ' '}});
  await new Promise(resolve => setTimeout(resolve, 0));
  await tap('tab.0');
  time += 600;
  await act(async () => {
    Reflect.get(native(id('turn.submit')), 'onPress')({nativeEvent: {timeStamp: time, detail: 0}});
  });
  assert.equal(submit.mock.callCount(), 1);
  assert.deepEqual(submit.mock.calls[0].arguments[0], space('33'));
});

test('releasing Space on the page background leaves the next assistive press available', async t => {
  const {prompt, placements} = ocean();
  const {layout, tap, id, submit} = await game(t, [], {waitingFor: prompt, placements});
  await layout();
  await tap('map.33');
  const button = native(id('turn.submit'));
  Reflect.get(button, 'onPressIn')({nativeEvent: {timeStamp: time, key: ' '}});
  document.body.dispatchEvent(new window.KeyboardEvent('keyup', {key: ' ', bubbles: true}));
  await new Promise(resolve => setTimeout(resolve, 0));
  await tap('tab.1');
  await tap('tab.0');
  time += 600;
  await act(async () => {
    Reflect.get(native(id('turn.submit')), 'onPress')({nativeEvent: {timeStamp: time, detail: 0}});
  });
  assert.equal(submit.mock.callCount(), 1);
  assert.deepEqual(submit.mock.calls[0].arguments[0], space('33'));
});

test('a second Space after an off-button release still belongs to its original choice', async t => {
  const {prompt, placements} = ocean();
  const {layout, tap, id, press, submit} = await game(t, [], {waitingFor: prompt, placements});
  await layout();
  await tap('map.33');
  const current = () => native(id('turn.submit'));
  Reflect.get(current(), 'onPressIn')({nativeEvent: {timeStamp: time, key: ' '}});
  document.body.dispatchEvent(new window.KeyboardEvent('keyup', {key: ' ', bubbles: true}));
  await new Promise(resolve => setTimeout(resolve, 0));

  // React Native Web can omit press-in on this second keydown.
  time += 600;
  Reflect.get(current(), 'onKeyDown')({timeStamp: time, nativeEvent: {key: ' ', repeat: false}});
  await tap('map.34');
  time += 600;
  await act(async () => {
    Reflect.get(current(), 'onPressOut')();
    Reflect.get(current(), 'onPress')({nativeEvent: {timeStamp: time, detail: 0}});
  });
  assert.equal(submit.mock.callCount(), 0);
  await press('turn.submit');
  assert.equal(submit.mock.callCount(), 1);
  assert.deepEqual(submit.mock.calls[0].arguments[0], space('34'));
});

test('losing the window before Enter keyup leaves fresh assistive activation available', async t => {
  const {prompt, placements} = ocean();
  const {layout, tap, id, submit} = await game(t, [], {waitingFor: prompt, placements});
  await layout();
  await tap('map.33');
  Reflect.get(native(id('turn.submit')), 'onPressIn')({nativeEvent: {timeStamp: time, key: 'Enter'}});
  await act(() => {window.dispatchEvent(new window.Event('blur'));});
  await tap('tab.1');
  await tap('tab.0');
  time += 600;
  await act(async () => {
    Reflect.get(native(id('turn.submit')), 'onPress')({nativeEvent: {timeStamp: time, detail: 0}});
  });
  assert.equal(submit.mock.callCount(), 1);
  assert.deepEqual(submit.mock.calls[0].arguments[0], space('33'));
});

test('a missing Space release on refocus leaves the next assistive click available', async t => {
  const {prompt, placements} = ocean();
  const {layout, tap, id, submit} = await game(t, [], {waitingFor: prompt, placements});
  await layout();
  await tap('map.33');
  const current = () => native(id('turn.submit'));
  Reflect.get(current(), 'onPressIn')({nativeEvent: {timeStamp: time, key: ' '}});
  await act(() => {window.dispatchEvent(new window.Event('blur'));});
  await tap('map.34');
  time += 600;
  const preventDefault = t.mock.fn();
  const repeat = {timeStamp: time, nativeEvent: {key: 'Enter', repeat: true}, preventDefault};
  Reflect.get(current(), 'onPressIn')(repeat);
  Reflect.get(current(), 'onKeyDown')(repeat);
  assert.equal(preventDefault.mock.callCount(), 1);
  assert.equal(submit.mock.callCount(), 0);
  await act(async () => {
    Reflect.get(current(), 'onPress')({nativeEvent: {timeStamp: time, detail: 0}});
  });
  assert.equal(submit.mock.callCount(), 1);
  assert.deepEqual(submit.mock.calls[0].arguments[0], space('34'));
});

test('a late Space release on refocus cannot confirm the replacement space', async t => {
  const {prompt, placements} = ocean();
  const {layout, tap, id, submit} = await game(t, [], {waitingFor: prompt, placements});
  await layout();
  await tap('map.33');
  const current = () => native(id('turn.submit'));
  const key = {key: ' ', repeat: false};
  Reflect.get(current(), 'onKeyDown')({timeStamp: time, nativeEvent: key});
  await act(() => {window.dispatchEvent(new window.Event('blur'));});
  await tap('map.34');
  time += 600;
  const preventDefault = t.mock.fn();
  Reflect.get(current(), 'onKeyUp')({nativeEvent: key, preventDefault});
  assert.equal(preventDefault.mock.callCount(), 1);
  assert.equal(submit.mock.callCount(), 0);
  time += 600;
  await act(() => {Reflect.get(current(), 'onKeyDown')({timeStamp: time, nativeEvent: key});});
  Reflect.get(current(), 'onKeyUp')({nativeEvent: key, preventDefault});
  assert.equal(preventDefault.mock.callCount(), 1);
  await act(async () => {
    Reflect.get(current(), 'onPress')({nativeEvent: {timeStamp: time, detail: 0}});
  });
  assert.equal(submit.mock.callCount(), 1);
  assert.deepEqual(submit.mock.calls[0].arguments[0], space('34'));
});

for (const [width, height, fontScale] of [[375, 667, 1.8], [440, 956, 1.35]]) {
  test('Great Aquifer revises both oceans and submits only the final sequence at ' + width, async t => {
    Object.assign(screen, {width, height});
    const pending = Promise.withResolvers<Preview>();
    const {start, id, tap, press, layout, label, result, read, submit, text, speak} = await game(t,
      [ocean(), pending.promise, ocean('34'), {player: {plants: 4, megacredits: 32}}]);
    await start();
    assert.ok(state(id('stage.next')).disabled);
    assert.ok(!result());
    await layout();
    await tap('map.33');
    assert.match(label(), /E5 · Ocean reserve.*Now.*2 plants$/);
    assert.equal(result().nextElementSibling, id('stage.next'));
    assert.equal(speak.mock.calls[0].arguments[0], label());
    assert.doesNotMatch(text(id('stage.scroll')), /E5/);
    assert.ok(state(id('map.33')).selected && !id('map.list'));
    assert.equal(speak.mock.callCount(), 1);
    assert.equal(read.mock.callCount(), 1);
    const old = ['stage.back', 'stage.cancel'].map(key => Reflect.get(native(id(key)), 'onPress'));
    await press('stage.next');
    assert.ok(!result() && !id('stage.next') && !id('stage.confirm'));
    await act(async () => pending.resolve(ocean('33')));
    await layout();
    assert.ok(!result());
    await tap('map.34');
    for (const pressOld of old) {
      await act(() => pressOld({nativeEvent: {timestamp: Date.now() + 1000}}));
      assert.match(label(), /E6.*2 plants.*2 M€ from ocean E5/);
    }
    assert.match(id('map.33').getAttribute('aria-label')!, /Contributes/);
    assert.ok(state(id('map.33')).disabled);
    await tap('stage.back');
    assert.match(label(), /E5.*2 plants$/);
    await layout();
    await tap('map.34');
    assert.match(label(), /E6.*2 plants$/);
    assert.equal(read.mock.callCount(), 2);
    await press('stage.next');
    await layout();
    await tap('map.33');
    assert.match(label(), /E5.*2 M€ from ocean E6/);
    await press('stage.next');
    const actions = [card, space('34'), space('33')];
    assert.deepEqual(read.mock.calls.map(call => call.arguments[0]), [[card], [card, space('33')], actions.slice(0, 2), actions]);
    assert.ok(!result());
    assert.equal(text().match(/Your changes/g)?.length, 1);
    assert.match(text(), /30 → 32.*0 → 4/);
    assert.doesNotMatch(text(), /Now|At scoring|from E6/);
    assert.equal(submit.mock.callCount(), 0);
    await press('stage.confirm');
    await press('stage.confirm', 50);
    assert.equal(submit.mock.callCount(), 1);
    assert.deepEqual(submit.mock.calls[0].arguments, [{type: 'staged', actions}, 'Place 2 oceans']);
  });

  test('orbital selections, map drags and tab swipes preserve only the live choice at ' + width, async t => {
    Object.assign(screen, {width, height, fontScale});
    const board: Space[] = Array.from({length: 61}, (_, i) => ({id: String(i + 3), spaceType: 'land', bonus: [2]}));
    board.push({id: 'c01', spaceType: 'colony', bonus: []}, {id: 'c02', spaceType: 'colony', bonus: []});
    const spaces = board.slice(14).map(s => s.id);
    const {start, id, tap, get, main, layout, label, result, render, page, read, save, submit, view} = await game(t, [{
      spaces: board, prompt: {type: 'space', title: 'Place a tile', buttonLabel: 'Place', spaces},
      placements: [{path: [], tileType: 2, color: 'red', bonuses: true, rate: 2, spaces,
        targets: {'17': {bonus: [2], oceans: []}, c02: {bonus: [], oceans: []}}}],
    }]);
    view.game.spaces = board;
    await start();
    await layout();
    const drag = (target: HTMLElement, dx: number, dy = 0) => act(async () => {
      const root = main.firstElementChild!;
      const fire = (name: string, event: object) => Reflect.get(native(root), name)(event);
      function event(x: number, y: number, end = false) {
        const point = {pageX: 180 + x, pageY: 220 + y, identifier: 1, timestamp: ++time};
        return {nativeEvent: {...point, touches: end ? [] : [point]}};
      }
      const down = event(0, 0), move = event(dx, dy), up = event(dx, dy, true);
      fire('onTouchStartCapture', down);
      for (let node: Element | null = target; node && node !== root; node = node.parentElement) {
        Reflect.get(native(node), 'onTouchStart')?.(down);
      }
      fire('onTouchStart', down);
      if (fire('onMoveShouldSetResponderCapture', move)) fire('onResponderGrant', move);
      fire('onTouchMoveCapture', move);
      fire('onResponderRelease', up);
      fire('onTouchEndCapture', up);
      Reflect.get(native(target), 'onPress')?.(up);
    });
    await tap('map.17');
    const first = label();
    const saved = save.mock.callCount();
    assert.match(first, /17 · Land.*1 plant/);
    assert.equal(native(id('map.17')).style.width, Math.floor((width - 32) / 9));
    await tap(get('[aria-label="Zoom"]'));
    assert.equal(native(id('map.17')).style.width, 56);
    await drag(id('map.18'), -110);
    await tap(get('[aria-label="Fit"]'));
    assert.equal(native(id('map.17')).style.width, Math.floor((width - 32) / 9));
    assert.ok(state(id('map.17')).selected);
    const cells = Array.from(id('map.board').querySelectorAll('button[data-id^="map."]'));
    assert.deepEqual(cells.filter(cell => !state(cell).disabled).map(cell => cell.getAttribute('data-id')), spaces.map(key => 'map.' + key));
    await drag(id('map.18'), 0, -120);
    await drag(result(), -110);
    assert.ok(state(id('tab.0')).selected);
    assert.equal(label(), first);
    assert.equal(save.mock.callCount(), saved);
    await act(() => {
      measure(id('stage.scroll'), width, 240);
      Reflect.get(native(id('stage.scroll')), 'onScroll')({nativeEvent: {contentOffset: {y: 180}}});
    });
    const last = id('map.c02');
    assert.equal(native(last).style.width, Math.floor((width - 32) / 9));
    assert.equal(last.getAttribute('aria-label'), 'Phobos · Off Mars');
    await tap(last);
    assert.equal(label(), 'Phobos · Off Mars');
    assert.equal(native(id('stage.actions')).style.maxHeight, '50%');
    assert.ok(native(id('stage.actions')).style.marginBottom > 0);
    assert.equal(id('stage.scroll').nextElementSibling, id('stage.actions'));
    Object.assign(screen, {width: height, height: width});
    await render(page());
    await layout();
    assert.ok(state(id('map.c02')).selected && !state(id('map.17')).selected);
    await drag(id('map.c01'), 110);
    assert.ok(state(id('map.c02')).selected);
    await drag(id('stage.scroll'), -110);
    assert.ok(state(id('tab.1')).selected && !result());
    await tap('tab.0');
    assert.equal(label(), 'Phobos · Off Mars');
    assert.equal(read.mock.callCount(), 1);
    assert.equal(submit.mock.callCount(), 0);
  });
}

for (const mode of ['with', 'without']) {
  test('direct confirmation sends the last pick once ' + mode + ' preview facts', async t => {
    const {prompt, placements} = ocean();
    const {tap, press, layout, id, label, read, submit, render, page, view} = await game(t, [], {waitingFor: prompt, placements});
    await layout();
    await tap('map.33');
    await tap('map.34');
    assert.match(label(), /E6.*2 plants/);
    if (mode === 'without') {
      await render(page({view: {...view, placements: undefined}}));
      assert.equal(label(), 'E6 · Ocean reserve. 2 plants');
      assert.ok(state(id('map.34')).selected);
    }
    assert.equal(submit.mock.callCount(), 0);
    await press('turn.submit');
    await press('turn.submit', 50);
    assert.equal(submit.mock.callCount(), 1);
    assert.deepEqual(submit.mock.calls[0].arguments[0], space('34'));
    assert.equal(read.mock.callCount(), 0);
  });
}

test('nested solar choice gives Capital credit without income and clears on Back and Cancel', async t => {
  const pick: Prompt = {type: 'space', title: 'Place an ocean', spaces: ['34'], buttonLabel: 'Place ocean'};
  const offer: PlacementOffer = {path: [1], spaces: ['34'], color: 'red', tileType: 1, bonuses: false,
    targets: {'34': {own: {Capital: ['26']}}}};
  const name = 'World Government Advisor';
  const {start, tap, id, label, layout, text, read, submit, drafts, view} = await game(t, [{
    spaces: [...reserves, {id: '26', a9: 'D6', tileType: 3, spaceType: 'land', bonus: [2], color: 'red'}],
    prompt: {type: 'or', title: 'World Government', buttonLabel: 'Select',
      options: [{type: 'option', title: 'Raise temperature', buttonLabel: 'Raise'}, pick]}, placements: [offer],
  }], {waitingFor: {type: 'card', title: 'Use action', buttonLabel: 'Select', min: 1, max: 1, cards: [{name, stage: true}]}});
  view.game.spaces = [...reserves, {id: '26', a9: 'D6', tileType: 3, spaceType: 'land', bonus: [2], color: 'red'}];
  await start(name);
  await tap('option.1');
  await layout();
  await tap('map.34');
  assert.equal(label(), 'E6 · Ocean reserve. No placement income. At scoring +1 VP Capital D6');
  assert.match(id('map.26').getAttribute('aria-label')!, /Contributes/);
  assert.doesNotMatch(text(id('stage.actions')), /Now|plants|M€|TR/);
  assert.equal(id('stage.back').getAttribute('aria-label'), 'Back to options');
  await tap('stage.back');
  assert.ok(!label() && !id('stage.screen').querySelector('[data-id="map.board"]') && state(id('stage.next')).disabled);
  await tap('option.1');
  await layout();
  await tap('map.34');
  assert.match(label(), /Capital D6/);
  await tap('stage.cancel');
  assert.ok(!id('stage.screen') && !label());
  assert.deepEqual(drafts.restore('one', view), {step: 0, draft: {}});
  assert.equal(read.mock.callCount(), 1);
  assert.equal(submit.mock.callCount(), 0);
});

test('Games restores the draft only for the same signed-in table and decision', async t => {
  const {layout, start, tap, id, get, page, render, label, back, drafts, view, read, submit} = await game(t, [ocean()]);
  await start();
  await layout();
  await tap('map.33');
  const selected = label();
  assert.match(selected, /E5.*2 plants/);
  await tap(get('[aria-label="Back to games"]'));
  assert.equal(back.mock.callCount(), 1);
  await render(null);
  await render(page({table: 'two', initial: drafts.restore('two', view)}));
  assert.ok(!label() && !id('stage.screen'));
  await render(page({initial: drafts.restore('one', structuredClone(view))}));
  assert.equal(label(), selected);
  const next = {...view, requestId: 'two'};
  await render(page({view: next, initial: drafts.restore('one', next)}));
  assert.ok(!label() && !id('stage.screen'));
  assert.equal(drafts.restore('one', view), undefined);
  assert.equal(read.mock.callCount(), 1);
  assert.equal(submit.mock.callCount(), 0);
});

test('notices coexist with the result while covers, refresh and sign-out suppress it', async t => {
  const {layout, start, tap, id, page, render, label, view, drafts, speak, text, read} = await game(t, [ocean()]);
  await start();
  await layout();
  await tap('map.34');
  const selected = label();
  assert.match(selected, /E6.*2 plants/);
  await render(page({notice: 'Review your choice'}));
  t.mock.timers.enable({apis: ['setTimeout']});
  assert.match(text(id('stage.actions')), /Review your choice.*E6.*Continue/);
  for (const props of [{covered: true}, {refreshing: true}, {busy: true}, {delayed: true}]) {
    await render(page(props));
    if ('refreshing' in props) {
      assert.equal(label(), selected);
      await act(() => t.mock.timers.tick(400));
    }
    assert.equal(label(), '');
    assert.doesNotMatch(text(id('stage.actions')), /E6|Now/);
  }
  assert.equal(speak.mock.callCount(), 1);
  await render(page({view: {...view, game: {...view.game, spaces: [reserves[0]]}}}));
  assert.ok(!label() && !id('map.34') && state(id('stage.next')).disabled);
  await render(page({view: structuredClone(view)}));
  assert.equal(label(), selected);
  await render(null);
  drafts.clear();
  await render(page({initial: drafts.restore('one', view)}));
  assert.ok(!label() && !id('stage.screen'));
  assert.equal(read.mock.callCount(), 1);
});

test('card details cover a compound placement and its contributing ocean', async t => {
  const step = ocean('33');
  step.placements![0].path = [0];
  step.prompt = {type: 'and', title: 'Choose both', buttonLabel: 'Choose', options: [
    step.prompt!, {type: 'card', title: 'Choose a card', buttonLabel: 'Choose', cards: [{name: 'Fish'}]},
  ]};
  const {start, tap, get, id, layout, label, read} = await game(t, [step]);
  await start();
  await layout();
  await tap('map.34');
  const selected = label();
  assert.match(selected, /2 M€ from ocean E5/);
  await tap('details.Fish');
  assert.ok(!label());
  assert.doesNotMatch(id('map.33').getAttribute('aria-label')!, /Contributes/);
  await tap(get('[aria-label="Close details"]'));
  assert.equal(label(), selected);
  assert.match(id('map.33').getAttribute('aria-label')!, /Contributes/);
  assert.equal(read.mock.callCount(), 1);
});

test('replacing a staged project from Cards discards the selected placement', async t => {
  const mine = {name: 'Mine', calculatedCost: 4, stage: true};
  const {layout, view, start, tap, press, id, label, drafts, read, submit} = await game(t, [ocean()], {
    cardsInHand: [mine], waitingFor: {type: 'or', title: 'Take your first action', buttonLabel: 'Choose', options: [
      {type: 'projectCard', title: 'Play project card', buttonLabel: 'Play', cards: [mine]},
      {type: 'card', title: 'Use action', buttonLabel: 'Select', min: 1, max: 1, selectBlueCardAction: true, cards: [{name: 'Fish'}]},
    ]},
  });
  view.game.phase = 'action';
  await tap('option.0');
  await start('Mine');
  await layout();
  await tap('map.34');
  assert.match(label(), /E6/);
  await tap('tab.2');
  assert.ok(!label());
  await tap('cards.side.board');
  await tap('details.Fish');
  await tap('card.start');
  await press('draft.replace');
  assert.ok(!id('stage.screen') && !label());
  assert.deepEqual(drafts.restore('one', view)?.draft.children?.[1]?.cards, ['Fish']);
  assert.equal(read.mock.callCount(), 1);
  assert.equal(submit.mock.callCount(), 0);
});

for (const boundary of ['draw', 'handoff'] as const) {
  test('unsupported effects keep the printed label, then only the ' + boundary + ' warning', async t => {
    const {layout, start, id, tap, press, text, label, submit} = await game(t,
      [{prompt: ocean().prompt}, {boundary}], {placements: ocean().placements});
    await start();
    await layout();
    await tap('map.33');
    assert.equal(label(), 'E5 · Ocean reserve. 2 plants');
    assert.equal(text(id('stage.actions')), 'E5 · Ocean reserve2 plantsContinue');
    await press('stage.next');
    assert.doesNotMatch(text(id('stage.actions')), /E5|Now|At scoring/);
    assert.match(text(id('stage.scroll')), boundary === 'draw' ? /reveals a card/ : /once play continues/);
    assert.equal(text(id('stage.confirm')), boundary === 'draw' ? 'Confirm and draw' : 'Confirm and continue');
    assert.equal(submit.mock.callCount(), 0);
  });
}

test('pulling and refreshing keep the result height, reading position and announcement stable', async t => {
  const {prompt, placements} = ocean();
  const {layout, id, page, render, label, result, speak, tap} = await game(t, [], {waitingFor: prompt, placements});
  await layout();
  await tap('map.34');
  const selected = label();
  const list = id('turn.scroll');
  const scrollTo = t.mock.fn();
  Object.assign(list, {getInnerViewRef: () => list, scrollTo});
  Object.assign(id('map.34'), {measureLayout: (_: Element, read: (...bounds: number[]) => void) => read(190, 400, 38, 33)});
  const event = (key: string, y: number) => Reflect.get(native(list), key)({nativeEvent: {contentOffset: {y}}});
  await act(() => {
    measure(list, 375, 220);
    measure(result(), 343, 80);
  });
  scrollTo.mock.resetCalls();
  await act(() => {
    event('onScrollBeginDrag', 0);
    event('onScroll', -110);
  });
  assert.equal(label(), selected);
  assert.ok(state(id('turn.submit')).disabled);
  await act(() => {
    event('onScroll', -10);
    event('onScrollEndDrag', -10);
    event('onScroll', 0);
  });
  t.mock.timers.enable({apis: ['setTimeout']});
  for (const props of [{refreshing: true}, {busy: true}, {delayed: true}, {covered: true}]) {
    await render(page(props));
    if ('refreshing' in props) {
      assert.equal(label(), selected);
      await act(() => t.mock.timers.tick(400));
    }
    assert.equal(label(), '');
    assert.equal(native(id('turn.submit').previousElementSibling!).style.height, 80);
    await render(page());
    assert.equal(label(), selected);
  }
  assert.equal(speak.mock.callCount(), 1);
  assert.equal(scrollTo.mock.callCount(), 0);
});

test('zoom leaves a fully visible pick in place after horizontal pan', async t => {
  const {prompt, placements} = ocean();
  const {id, get, layout, tap} = await game(t, [], {waitingFor: prompt, placements});
  Object.assign(screen, {width: 375, height: 667, fontScale: 1});
  await layout();
  await tap(get('[aria-label="Zoom"]'));
  const list = id('turn.scroll');
  Object.assign(list, {getInnerViewRef: () => list, scrollTo() {}});
  await act(() => measure(list, 375, 220));
  const row = id('map.34').parentElement!.parentElement!.parentElement!;
  const scrollTo = t.mock.fn();
  Object.assign(row, {getInnerViewRef: () => row, scrollTo});
  const setBounds = (key: string, x: number) =>
    Object.assign(id(key), {measureLayout: (_: Element, read: (...bounds: number[]) => void) => read(x, 50, 56, 49)});
  setBounds('map.34', 350);
  setBounds('map.33', 80);
  await act(() => Reflect.get(native(row), 'onScroll')?.({nativeEvent: {contentOffset: {x: 100}}}));
  await tap('map.34');
  assert.equal(scrollTo.mock.callCount(), 0);
  await tap('map.33');
  assert.equal(scrollTo.mock.callCount(), 1);
});

test('a failed refresh reveals a covered row only if the player was looking at it', async t => {
  const {prompt, placements} = ocean();
  const {layout, id, page, render, tap, get} = await game(t, [], {waitingFor: prompt, placements});
  await layout();
  await tap('map.34');
  const list = id('turn.scroll');
  const scrollTo = t.mock.fn();
  Object.assign(list, {getInnerViewRef: () => list, scrollTo});
  Object.assign(id('map.34'), {measureLayout: (_: Element, read: (...bounds: number[]) => void) => read(190, 400, 38, 33)});
  const scroll = (y: number) => act(() => Reflect.get(native(list), 'onScroll')({nativeEvent: {
    contentOffset: {y}, layoutMeasurement: {height: 220}, contentSize: {height: 700},
  }}));
  const fail = () => render(page({delayed: true, notice: h('span', {role: 'alert'}, 'Refresh failed')}));
  await act(() => measure(list, 375, 220));
  scrollTo.mock.resetCalls();
  await scroll(0);
  await fail();
  await act(() => measure(get('[role="alert"]').parentElement!, 375, 72));
  await scroll(-95);
  await scroll(0);
  await render(page());
  assert.equal(scrollTo.mock.callCount(), 0);
  await scroll(240);
  await fail();
  assert.equal(scrollTo.mock.callCount(), 1);
  const {y} = scrollTo.mock.calls[0].arguments[0];
  assert.ok(y <= 400 && y + 148 >= 433);
});

const b6: Space = {id: '13', a9: 'B6', spaceType: 'ocean', bonus: [3, 3]};
const advisor = 'World Government Advisor';
const solarPick: Prompt = {type: 'space', title: 'Place an ocean', buttonLabel: 'Place ocean', spaces: ['13']};
const solarOffer: PlacementOffer = {path: [], spaces: ['13'], color: 'red', tileType: 1, bonuses: false, targets: {'13': {}}};

for (const kind of ['solar', 'missing', 'draw']) {
  test('B6 keeps the ' + kind + ' description through pending and confirmation', async t => {
    const pending = Promise.withResolvers<Preview>();
    const name = kind === 'draw' ? 'Great Aquifer' : advisor;
    const offer = kind === 'draw' ? {...solarOffer, bonuses: true, rate: 2, targets: {'13': {bonus: [3, 3], oceans: []}}} : solarOffer;
    const step = {prompt: solarPick, spaces: [b6], placements: kind === 'missing' ? undefined : [offer]};
    const {layout, start, view, id, tap, press, text, submit, read} = await game(t, [step, pending.promise], {
      waitingFor: {type: 'card', title: 'Play', buttonLabel: 'Play', min: 1, max: 1, cards: [{name, stage: true}]},
    });
    view.game.spaces = [b6];
    await start(name);
    await layout();
    await tap('map.13');
    const expected = kind === 'solar' ? 'B6 · Ocean reserve · 2 cards printed' : 'B6 · Ocean reserve · Draw 2 cards';
    assert.equal(id('map.13').getAttribute('aria-label'), expected);
    await press('stage.next');
    const checking = text(id('stage.scroll'));
    assert.ok(!id('stage.confirm'));
    await act(async () => pending.resolve(kind === 'draw' ? {boundary: 'draw'} : {}));
    const confirmation = text(id('stage.scroll'));
    const chosen = kind === 'solar' ? 'B6 · Ocean reserve · No placement income' : expected;
    assert.ok(checking.includes(chosen) && confirmation.includes(chosen), checking + '\n' + confirmation);
    assert.equal(text(id('stage.confirm')), kind === 'draw' ? 'Confirm and draw' : 'Place ocean');
    assert.equal(text(id('stage.scroll')).includes('reveals a card'), kind === 'draw');
    assert.deepEqual(read.mock.calls[1].arguments[0], [{type: 'card', cards: [name]}, space('13')]);
    assert.equal(submit.mock.callCount(), 0);
    await tap('stage.back');
    await layout();
    assert.ok(state(id('map.13')).selected);
    assert.equal(id('map.13').getAttribute('aria-label'), expected);
  });
}

test('nested solar B6 stays printed through refresh and Back', async t => {
  const pending = Promise.withResolvers<Preview>();
  const {view, start, tap, id, layout, label, page, render, speak, press, text, read, submit} = await game(t, [{
    prompt: {type: 'or', title: 'World Government', buttonLabel: 'Select',
      options: [{type: 'option', title: 'Raise temperature', buttonLabel: 'Raise'}, solarPick]},
    placements: [{...solarOffer, path: [1]}],
  }, pending.promise], {waitingFor: {type: 'card', title: 'Use action', buttonLabel: 'Select', min: 1, max: 1, cards: [{name: advisor, stage: true}]}});
  view.game.spaces = [b6];
  await start(advisor);
  await tap('option.1');
  await layout();
  await tap('map.13');
  t.mock.timers.enable({apis: ['setTimeout']});
  for (const refreshing of [false, true, false]) {
    await render(page({refreshing}));
    await act(() => t.mock.timers.tick(400));
    assert.equal(id('map.13').getAttribute('aria-label'), 'B6 · Ocean reserve · 2 cards printed');
    assert.ok(state(id('map.13')).selected);
    assert.equal(label().includes('No placement income'), !refreshing);
  }
  t.mock.timers.reset();
  assert.equal(speak.mock.callCount(), 1);
  await press('stage.next');
  const checking = text(id('stage.scroll'));
  assert.ok(!id('stage.confirm'));
  await act(async () => pending.resolve({}));
  const confirmation = text(id('stage.scroll'));
  const expected = 'B6 · Ocean reserve · No placement income';
  assert.ok(checking.includes(expected) && confirmation.includes(expected), checking + '\n' + confirmation);
  assert.deepEqual(read.mock.calls[1].arguments[0], [
    {type: 'card', cards: [advisor]}, {type: 'or', index: 1, response: space('13')},
  ]);
  assert.equal(text(id('stage.confirm')), 'Place ocean');
  await tap('stage.back');
  await layout();
  assert.ok(state(id('map.13')).selected);
  assert.equal(id('map.13').getAttribute('aria-label'), 'B6 · Ocean reserve · 2 cards printed');
  assert.equal(read.mock.callCount(), 2);
  assert.equal(submit.mock.callCount(), 0);
});

for (const type of ['and', 'or'] as const) {
  test(type.toUpperCase() + ' keeps its ordinary recap without a single verified suppressed space', async t => {
    const {view, start, tap, press, id, layout, text} = await game(t, [{
      prompt: {type, title: 'Choose', buttonLabel: 'Select', options: [
        solarPick, {type: 'option', title: 'Raise temperature', buttonLabel: 'Raise'},
      ]},
      placements: type === 'and' ? [{...solarOffer, path: [0]}] : undefined,
    }, {}]);
    view.game.spaces = [b6];
    await start();
    if (type === 'or') await tap('option.0');
    await layout();
    await tap('map.13');
    await press('stage.next');
    assert.ok(id('stage.confirm'));
    assert.match(text(id('stage.scroll')), type === 'and' ? /Great AquiferPlace ocean · Raise/ : /Great AquiferPlace ocean/);
    assert.doesNotMatch(text(id('stage.scroll')), /B6/);
  });
}

const recapped = {turnWindow: {scope: 'turn', entries: [
  {kind: 'card', actor: 'blue', generation: 1, ordinal: 1, text: 'Lea played Mine', timestamp: 1000},
]}} as unknown as Partial<PlayerView>;
const spot = (title: string): Prompt => ({type: 'space', title, spaces: ['33', '34'], buttonLabel: 'Place'});
const other: Prompt = {type: 'option', title: 'Raise temperature', buttonLabel: 'Raise'};

for (const [name, heading, title] of [
  ['converting plants', 'Take your first action', 'Convert 8 plants into greenery'],
  ['final greenery', 'Place any final greenery from plants', 'Select space for greenery tile'],
  ['World Government', 'Select action for World Government Terraforming', 'Add an ocean'],
]) {
  for (const height of [667, 956]) test('only the placement title and Cancel sit above the map for ' + name + ' at ' + height, async t => {
    Object.assign(screen, {width: height === 667 ? 375 : 440, height});
    const focus = t.mock.method(AccessibilityInfo, 'sendAccessibilityEvent');
    const {id, tap, text, layout, render, page, drafts, view} = await game(t, [], {...recapped, waitingFor:
      {type: 'or', title: heading, buttonLabel: 'Confirm', options: [spot(title), other]}});
    const recap = () => native(id('recap.panel')).style.display;
    const above = text(id('turn.scroll'));
    const shown = above.slice(0, above.indexOf('Recap'));
    assert.equal(recap(), 'flex');
    await tap('option.0');
    await layout();
    assert.equal(recap(), 'none');
    assert.match(text(id('choice.change')), /Cancel$/);
    assert.equal(native(id('choice.change')).style.paddingHorizontal, 0);
    assert.equal(native(id('choice.change').firstElementChild!).style.fontSize, 20 * screen.width / 440);
    assert.equal(text(id('turn.actions')), 'Choose space');
    assert.ok(id('choice.change').getAttribute('aria-label')!.startsWith(shown + '. '));
    assert.ok(!text(id('turn.scroll')).includes(shown));

    // Returning from My games starts VoiceOver at the placement title.
    await render(null);
    await render(page({initial: drafts.restore('one', view)}));
    await new Promise<void>(resolve => setImmediate(resolve));
    assert.equal(focus.mock.calls.at(-1)?.arguments[0], id('choice.change'));
    await tap('choice.change');
    assert.equal(recap(), 'flex');
    assert.equal(text(id('turn.scroll')), above);
  });
}

test('a placement that is already due shows its own title above the map', async t => {
  const {id, text, layout} = await game(t, [], {...recapped, waitingFor: {...spot('Select space for city tile'), sourceCard: 'Tharsis Republic'}});
  await layout();
  assert.equal(native(id('recap.panel')).style.display, 'none');
  assert.match(text(id('turn.scroll')), /^[^·]*city/i);
  assert.doesNotMatch(text(id('turn.scroll')), /Tharsis Republic/);
});

test('a staged placement keeps its card and price for the confirmation', async t => {
  const {start, id, get, text, layout, tap, press} = await game(t, [ocean(), {}]);
  await start();
  await layout();
  assert.equal(text(get('[data-id="stage.screen"] [data-role="header"]')), 'Place an ocean');
  assert.doesNotMatch(text(id('stage.scroll')), /Great Aquifer/);
  assert.equal(text(id('stage.actions')), 'Choose space');
  assert.ok(state(id('stage.next')).disabled);
  await tap('map.33');
  await press('stage.next');
  assert.match(text(id('stage.scroll')), /Great Aquifer.*E5 · Ocean reserve · 2 plants/);
});

const standard = {type: 'projectCard', title: 'Standard projects', buttonLabel: 'Confirm', paymentOptions: {}};
const pickCard = {type: 'card', title: 'Play', buttonLabel: 'Play', min: 1, max: 1};
for (const run of [
  {name: 'City', from: standard, tile: 'city', title: 'Place city', button: 'Place city'},
  {name: 'Subterranean Reservoir', from: pickCard, tile: 'ocean', title: 'Place ocean', button: 'Place ocean'},
  {name: 'Aquifer Pumping', from: {...pickCard, selectBlueCardAction: true}, tile: 'ocean', title: 'Place ocean', button: 'Place ocean'},
  {name: 'Early Settlement', from: pickCard, tile: 'city', title: 'Early Settlement', button: 'Place city'},
  {name: 'Land Claim', from: pickCard, tile: 'claim', title: 'Land Claim', button: 'Claim a space', space: 'No placement income'},
  {name: 'Asteroid', from: standard, tile: 'ocean from temperature increase', title: 'Asteroid', button: 'Confirm Asteroid'},
  {name: 'Commercial District', from: pickCard, tile: 'Commercial District', title: 'Commercial District', button: 'Place Commercial District'},
]) {
  test('the confirmation names the placement of ' + run.name, async t => {
    const title = 'Select space for ' + run.tile + (/claim|increase/.test(run.tile) ? '' : ' tile');
    const prompt = {type: 'space', title, buttonLabel: 'Save', spaces: ['33', '34']};
    const cards = [{name: run.name, stage: true, calculatedCost: 0}];
    const {start, get, id, text, layout, tap, press, submit} = await game(t, [{prompt}, {}], {waitingFor: {...run.from, cards}});
    await start(run.name);
    await layout();
    await tap('map.33');
    await press('stage.next');
    assert.equal(text(get('[data-id="stage.screen"] [data-role="header"]')), run.title);
    assert.equal(text(id('stage.confirm')), run.button);
    assert.ok(text(id('stage.scroll')).includes('E5 · Ocean reserve · ' + (run.space ?? '2 plants')));
    await press('stage.confirm');
    assert.equal(submit.mock.calls[0].arguments[1], run.button);
  });
}

const extra = 'ocean from temperature increase';
for (const run of [
  {name: 'Greenery', from: standard, tiles: ['greenery tile', extra], title: 'Place greenery', button: 'Place greenery'},
  {name: 'Comet', from: pickCard, tiles: ['ocean tile', extra], title: 'Comet', button: 'Place 2 oceans'},
  {name: 'Project Eden', from: pickCard, tiles: ['city tile', 'ocean tile'], title: 'Project Eden', button: 'Confirm Project Eden'},
]) {
  test('the confirmation names every tile of ' + run.name, async t => {
    const steps = run.tiles.map((tile, i) => ({prompt: {type: 'space', title: 'Select space for ' + tile,
      buttonLabel: /ocean/.test(tile) ? 'Place ocean' : 'Save', spaces: [['33', '34'][i]]}}));
    const cards = [{name: run.name, stage: true, calculatedCost: 0}];
    const {start, get, id, text, layout, tap, press} = await game(t, [...steps, {}], {waitingFor: {...run.from, cards}});
    await start(run.name);
    for (const spot of ['33', '34']) {
      await layout();
      await tap('map.' + spot);
      await press('stage.next');
    }
    assert.equal(text(get('[data-id="stage.screen"] [data-role="header"]')), run.title);
    assert.equal(text(id('stage.confirm')), run.button);
  });
}
