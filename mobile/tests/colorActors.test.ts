import assert from 'node:assert/strict';
import {test} from 'node:test';
import {act, createElement as h} from 'react';
import {draw, native, screen} from './draw.ts';
import {app, before, home} from './nextGameApp.ts';
import type {PlayerView, Prompt} from '../src/game.ts';
import type {Plan} from '../src/moveFlow.ts';

const {default: PlaySession} = await import('../src/PlaySession.tsx');
const {default: TurnRecap} = await import('../src/TurnRecap.tsx');
const {StagedMove} = await import('../src/StagedMove.tsx');
const {default: PlayForm} = await import('../src/PlayForm.tsx');
const {decide, lossPreview} = await import('../src/decisions.ts');
const {buttonTitle} = await import('../src/buttonTitle.ts');

for (const width of [375, 440]) {
  for (const repeated of [true, false]) {
    const description = (repeated ? 'shared' : 'unique') + ' color at ' + width;
    function game() {
      screen.width = width;
      const view = structuredClone(before) as unknown as PlayerView;
      if (repeated) view.players.push({...view.thisPlayer, name: 'terra', heat: 17});
      return view;
    }
    test('Recap names only verified actors with a ' + description, async t => {
      const view = game();
      view.game.spaces = [{id: 'one', color: 'red', spaceType: 'land', bonus: [], tileType: 1}];
      view.turnWindow = {scope: 'turn', actions: {red: 1, blue: 1},
        entries: Array.from({length: 5}, (_, ordinal) => ({
          ordinal, generation: 2, timestamp: 1, private: false, actor: 'blue', kind: 'change',
          text: 'luna took 1 plant from sol', change: {from: 'red', unit: 'plants', amount: 1},
        }))};
      const recap = (current = view) => h(TurnRecap, {
        view: current, reset: 0, full: true, empty: false, toggle() {}, locate() {},
      });
      const {text, id, render} = await draw(t, recap());
      assert.doesNotMatch(text(), /1 tile/);
      assert.match(text(), repeated ? /from sol/ : /from you/);
      if (repeated) assert.doesNotMatch(text(), /\byou\b/i);
      else {
        const shared = {...view, players: [...view.players, {...view.thisPlayer, name: 'terra'}],
          turnWindow: {...view.turnWindow, entries: [{...view.turnWindow.entries[0], text: 'Later event'}]}};
        await render(recap(shared));
        assert.doesNotMatch(text(), /1 tile/);
        assert.doesNotMatch(id('recap.toggle').getAttribute('aria-label')!, /You/);
        assert.match(text(), /from sol/);
        assert.doesNotMatch(text(), /from you|Later event/);
        await render(recap());
        assert.match(text(), /from you/);
      }
    });

    test('Loss balances and hints with a ' + description, async t => {
      const {id, render, tap, text} = await draw(t, null);
      for (const reverse of [false, true]) {
        const view = game();
        if (reverse) view.players.reverse();
        view.waitingFor = {type: 'or', title: 'Choose an effect', buttonLabel: 'Save', options: [
          {type: 'option', title: 'Spend heat', buttonLabel: 'Spend', loss: {target: 'red', resource: 'heat', amount: 1}},
        ]};
        await render(h(PlaySession, {view, service: 'local', account: 'sol', table: 'one', title: 'First', busy: false,
          onSubmit: () => assert.fail(), onPreview: () => assert.fail(), onPreviewFailure: () => assert.fail(),
          onRematch() {}, onBack() {}, save() {}, async onRefresh() {}}));
        const hint = Reflect.get(native(id('option.0')), 'accessibilityHint');
        assert.equal(hint, repeated ? undefined : 'Your heat · 3 → 2');
        if (repeated) assert.doesNotMatch(text(), /Your resources|Your heat|17 → 16/);
        await tap('option.0');
        assert.equal(text().includes('Your heat · 3 → 2'), !repeated);
        assert.doesNotMatch(text(), /17 → 16/);
        await render(null);
      }
    });

    test('Staged loss follows the current roster with a ' + description, async t => {
      const view = game();
      const prompt: Prompt = {type: 'player', title: 'Decrease heat', buttonLabel: 'Choose', players: ['red'],
        productionLoss: {resource: 'heat', amount: 1}};
      const plan: Plan = {name: 'Cloud Seeding', actions: [{type: 'card', cards: ['Cloud Seeding']}, {type: 'player', player: 'red'}],
        steps: [{prompt, draft: {value: 'red'}, summary: 'You · −1 heat prod.'}]};
      const page = (plan: Plan) => h(StagedMove, {plan, view, draft: {}, clearance: 0, paused: false, busy: false,
        recover: () => assert.fail(), refresh: async () => {}, preview: () => new Promise<never>(() => {}),
        update: () => assert.fail(), cancel: () => assert.fail(), submit: () => assert.fail()});
      const {text, render, main} = await draw(t, page(plan));
      const label = repeated ? 'red · −1' : 'You · −1';
      assert.ok(main.querySelector('[data-art="production box"]') && main.querySelector('[data-art="heat"]'));
      assert.ok(text().includes(label));
      await render(page({...plan, steps: [...plan.steps, {draft: {}}]}));
      assert.ok(text().includes(label));
    });

    test('Target labels, actions and losses with a ' + description, async t => {
      const view = game();
      const prompt: Prompt = {type: 'player', title: {message: 'Decrease heat production of ${0}', data: [{type: 2, value: 'red'}]},
        buttonLabel: 'Choose', players: ['red'], productionLoss: {resource: 'heat', amount: 1}};
      const target = repeated ? 'red' : 'sol (you)';
      const plan: Plan = {name: 'Cloud Seeding', actions: [{type: 'card', cards: ['Cloud Seeding']}],
        steps: [{prompt, draft: {value: 'red'}}]};
      let updated: Plan | undefined;
      const {get, text, id} = await draw(t, h(StagedMove, {
        view, plan, draft: {}, clearance: 0, busy: false, paused: false, update: value => {updated = value;},
        preview: () => assert.fail(), recover: () => assert.fail(), refresh: async () => {},
        cancel: () => assert.fail(), submit: () => assert.fail(),
      }));
      const row = get('[data-role="radio"]');
      assert.equal(row.getAttribute('aria-label'), target);
      assert.equal(text(row), target);
      assert.ok(text().includes('Decrease heat production of ' + target));
      if (repeated) assert.doesNotMatch(text(), /\byou\b|Yourself|sol|terra/i);
      else assert.match(text(), /Only you can lose heat production/);
      assert.equal(buttonTitle(prompt, {value: 'red'}, view), 'Choose · ' + target);
      const loss = lossPreview({...prompt, loss: {target: 'red', amount: 1, resource: 'heat'}}, view);
      assert.equal(loss, repeated ? undefined : 'Your heat · 3 → 2');
      await act(() => {Reflect.get(native(id('stage.next')), 'onPress')({nativeEvent: {timestamp: Date.now() + 2000}});});
      assert.deepEqual(updated?.actions.at(-1), {type: 'player', player: 'red'});
      assert.equal(updated?.steps[0].summary, (repeated ? 'red' : 'You') + ' · −1 heat prod.');
    });
  }
}

test('a repeated target cannot stay selected or be submitted while another is available', async t => {
  const view = structuredClone(before) as unknown as PlayerView;
  const prompt: Prompt = {type: 'player', title: 'Choose player', buttonLabel: 'Choose', players: ['red', 'red', 'blue']};
  const draft = {value: 'red'};
  const change = t.mock.fn();
  const {get, tap, text} = await draw(t, h(PlayForm, {view, prompt, draft, onChange: change}));
  assert.doesNotMatch(text(), /Yourself|sol/);
  assert.ok(!decide(view, prompt, draft).response);
  assert.equal(buttonTitle(prompt, {}, view), 'Choose player');
  await tap(get('[aria-label="luna"]'));
  assert.deepEqual(change.mock.calls[0]?.arguments, [{value: 'blue'}]);
  assert.deepEqual(decide(view, prompt, {value: 'blue'}).response, {type: 'player', player: 'blue'});
  assert.ok(!decide(view, {...prompt, players: ['red', 'red']}, draft).response);
});

test('a repeated sole value leaves Refresh and Back available without a response', async t => {
  const view = structuredClone(before) as unknown as PlayerView;
  const prompt: Prompt = {type: 'player', title: 'Choose player', buttonLabel: 'Choose', players: ['red', 'red']};
  view.waitingFor = prompt;
  const refresh = t.mock.fn(async () => {});
  const cancel = t.mock.fn();
  const {render, tap, id, get} = await draw(t, h(PlaySession, {view, service: 'local', account: 'sol', table: 'one',
    title: 'First', busy: false, onSubmit: () => assert.fail(), onPreview: () => assert.fail(),
    onPreviewFailure: () => assert.fail(), onRematch() {}, onBack: cancel, save() {}, onRefresh: refresh}));
  assert.ok(!get('[data-role="radio"]'));
  await tap('turn.refresh');
  await tap(get('[aria-label="Back to games"]'));
  const plan: Plan = {name: 'Cloud Seeding', actions: [{type: 'card', cards: ['Cloud Seeding']}],
    steps: [{prompt, draft: {value: 'red'}}]};
  await render(h(StagedMove, {view, plan, draft: {}, clearance: 0, paused: false, busy: false, cancel, refresh,
    preview: () => assert.fail(), submit: () => assert.fail(), update: cancel, recover: () => assert.fail()}));
  assert.ok(!get('[data-role="radio"]') && Reflect.get(native(id('stage.next')), 'disabled'));
  await tap('stage.refresh');
  assert.deepEqual(cancel.mock.calls.at(-1)?.arguments, [undefined]);
  await tap('stage.back');
  assert.equal(refresh.mock.callCount(), 2);
  assert.equal(cancel.mock.callCount(), 3);
});

for (const width of [375, 440]) {
  test('a checked target survives shared color but cannot activate a repeated option at ' + width, async t => {
    screen.width = width;
    const view = structuredClone(before) as unknown as PlayerView;
    const submit = t.mock.fn();
    const page = (players: string[], shared = false) => h(PlaySession, {service: 'local', account: 'sol', table: 'one',
      view: {...view, players: shared ? [...view.players, {...view.thisPlayer, name: 'terra'}] : view.players,
        waitingFor: {type: 'player', title: 'Choose player', buttonLabel: 'Choose', players}},
      title: 'First', busy: false, onSubmit: submit, onPreview: () => assert.fail(), onPreviewFailure: () => assert.fail(),
      onRematch() {}, onBack() {}, save() {}, async onRefresh() {}});
    const {id, get, text, tap, render} = await draw(t, page(['red', 'blue']));
    await tap(get('[aria-label="sol (you)"]'));
    const old = Reflect.get(native(id('turn.submit')), 'onPress');
    await render(page(['red', 'blue'], true));
    assert.ok(Reflect.get(native(get('[aria-label="red"]')), 'aria-checked'));
    assert.doesNotMatch(text(), /Yourself|sol \(you\)/);
    assert.equal(id('turn.submit').getAttribute('aria-label'), 'Choose · red');
    await render(page(['red', 'red', 'blue']));
    assert.ok(!get('[aria-label="sol (you)"]') && Reflect.get(native(id('turn.submit')), 'disabled'));
    assert.doesNotMatch(text(), /Yourself|sol \(you\)/);
    await act(() => {old({nativeEvent: {timestamp: Date.now() + 1000}});});
    assert.equal(submit.mock.callCount(), 0);
    await tap(get('[aria-label="luna"]'));
    await act(() => {Reflect.get(native(id('turn.submit')), 'onPress')({nativeEvent: {timestamp: Date.now() + 2000}});});
    assert.equal(submit.mock.callCount(), 1);
    assert.deepEqual(submit.mock.calls[0].arguments[0], {type: 'player', player: 'blue'});
  });
}

test('a staged question repeats neither the page title nor its own instruction', async t => {
  const view = structuredClone(before) as unknown as PlayerView;
  const page = (name: string, prompt: Prompt, draft: Plan['steps'][number]['draft'] = {}) => h(StagedMove, {view, plan: {name, actions: [{type: 'card', cards: [name]}], steps: [{prompt, draft}]},
    draft: {}, clearance: 0, paused: false, busy: false, recover: () => assert.fail(), refresh: async () => {},
    preview: () => assert.fail(), update() {}, cancel: () => assert.fail(), submit: () => assert.fail()});
  const {id, text, render} = await draw(t, page('Aquifer Pumping', {type: 'payment', title: 'Select how to pay for Aquifer Pumping action',
    buttonLabel: 'Pay', amount: 8, paymentOptions: {steel: true}}));
  assert.equal(text().split('Aquifer Pumping').length, 2);
  await render(page('Biomass Combustors', {type: 'player', title: 'Select player to decrease plants production by 1 step(s)',
    buttonLabel: 'Decrease', players: ['red', 'blue']}));
  assert.match(text(), /Choose who loses 1 plant production/);
  assert.doesNotMatch(text(), /Choose a player/);
  assert.equal(id('stage.next').getAttribute('aria-label'), 'Choose player');
  assert.ok(Reflect.get(native(id('stage.next')), 'disabled'));
  await render(page('Flooding', {type: 'or', title: 'Select an option', buttonLabel: 'Save', options: [
    {type: 'player', title: 'Select adjacent player to remove 4 M€ from', buttonLabel: 'Remove credits', players: ['red', 'blue']},
    {type: 'option', title: 'Do nothing', buttonLabel: 'Save'}]}, {index: 0}));
  assert.equal(id('stage.next').getAttribute('aria-label'), 'Choose player');
});

test('only the first Director payment is headed Board of Directors', async t => {
  const view = structuredClone(before) as unknown as PlayerView;
  const name = 'Huge Asteroid';
  view.waitingFor = {type: 'card', title: {message: 'Would you like to pay 12 M€ and one Director to play ${0}', data: [{type: 3, value: name}]},
    buttonLabel: 'Buy', min: 0, max: 1, cards: [{name}]};
  const pay = (amount: number): Prompt => ({type: 'payment', title: 'Select how to pay ' + amount + ' M€', buttonLabel: 'Pay', amount, paymentOptions: {heat: true}});
  const page = (steps: Plan['steps']) => h(StagedMove, {view, plan: {name, actions: [{type: 'card', cards: [name]}], steps},
    draft: {}, clearance: 0, paused: false, busy: false, recover: () => assert.fail(), refresh: async () => {},
    preview: () => assert.fail(), update() {}, cancel: () => assert.fail(), submit: () => assert.fail()});
  const {text, render} = await draw(t, page([{prompt: pay(12), draft: {}}]));
  assert.match(text(), /Board of Directors/);
  await render(page([{prompt: pay(12), draft: {}}, {prompt: pay(5), draft: {}}]));
  assert.doesNotMatch(text(), /Board of Directors/);
});

test('a saved loss option resolves its message against the current roster', async t => {
  const view = structuredClone(before) as unknown as PlayerView;
  const prompt: Prompt = {type: 'or', title: 'Remove plants', buttonLabel: 'Choose', options: [
    {type: 'option', title: {message: 'Remove 2 plants from ${0}', data: [{type: 2, value: 'red'}]},
      buttonLabel: 'Remove', loss: {target: 'red', resource: 'plants', amount: 2}},
  ]};
  const plan: Plan = {name: 'Asteroid', actions: [{type: 'card', cards: ['Asteroid']}, {type: 'or', index: 0}],
    steps: [{prompt, draft: {index: 0}, summary: 'Remove 2 plants from sol (you)'}, {draft: {}}]};
  const page = (view: PlayerView) => h(StagedMove, {view, plan, draft: {}, clearance: 0, paused: false, busy: false,
    recover: () => assert.fail(), refresh: async () => {}, preview: () => assert.fail(),
    update: () => assert.fail(), cancel: () => assert.fail(), submit: () => assert.fail()});
  const {text, render} = await draw(t, page(view));
  assert.match(text(), /Remove 2 plants from sol \(you\)/);
  await render(page({...view, players: [...view.players, {...view.thisPlayer, name: 'terra'}]}));
  assert.match(text(), /Remove 2 plants from red/);
  assert.doesNotMatch(text(), /sol \(you\)/);
});

for (const failed of [true, false]) {
  test('Refresh drops a staged repeated target through reopening after ' + (failed ? 'failure' : 'success'), async t => {
    const view = {...before, waitingFor: {type: 'card', title: 'Play a Prelude', min: 1, max: 1, buttonLabel: 'Play',
      cards: [{name: 'Ecology Experts', stage: true}]}};
    const {open, id, take, calls, press, button, reply} = await app(t);
    await open(view);
    take('/changes');
    await press(id('select.Ecology Experts'));
    await press(id('turn.submit'));
    await reply('/preview', {prompt: {type: 'player', title: 'Choose player', buttonLabel: 'Choose', players: ['red', 'red']}});
    await press(id('stage.refresh'));
    assert.ok(!id('stage.screen'));
    await reply('/view', failed ? {error: 'Busy'} : view, failed ? 503 : 200);
    assert.ok(!id('stage.screen'));
    if (failed) await reply('/view', {}, 503);
    else take('/changes');
    await press(button('Back to games'));
    await reply('/home', home);
    await open(view);
    take('/changes');
    assert.ok(!id('stage.screen') && Reflect.get(native(id('select.Ecology Experts')), 'accessibilityState').checked);
    assert.equal(calls.length, 0);
    await press(id('turn.submit'));
    take('/preview');
    assert.equal(calls.length, 0);
  });
}

test('Flooding keeps a nested choice but updates the saved name when blue becomes ambiguous', async t => {
  const view = structuredClone(before) as unknown as PlayerView;
  const prompt: Prompt = {type: 'or', title: 'Flooding', buttonLabel: 'Choose', options: [
    {type: 'player', title: 'Select adjacent player to remove 4 M€ from', buttonLabel: 'Remove credits', players: ['blue']},
    {type: 'option', title: 'Skip', buttonLabel: 'Skip'},
  ]};
  const plan: Plan = {name: 'Flooding', actions: [{type: 'card', cards: ['Flooding']},
    {type: 'or', index: 0, response: {type: 'player', player: 'blue'}}],
    steps: [{prompt, draft: {index: 0, children: {0: {value: 'blue'}}}, summary: 'Remove M€ · luna'}, {draft: {}}]};
  const pending = {...plan, steps: plan.steps.slice(0, -1)};
  const preview = t.mock.fn(() => new Promise<never>(() => {}));
  const page = (view: PlayerView, plan: Plan) => h(StagedMove, {view, plan, draft: {}, clearance: 0, paused: false, busy: false,
    recover: () => assert.fail(), refresh: async () => {}, preview,
    update: () => assert.fail(), cancel: () => assert.fail(), submit: () => assert.fail()});
  const {text, render} = await draw(t, null);
  for (const state of [pending, plan]) {
    await render(page(view, state));
    assert.match(text(), /Remove M€ · luna/);
    await render(page({...view, players: [...view.players, {...view.players[1], name: 'terra'}]}, state));
    assert.match(text(), /Remove M€ · blue/);
    assert.doesNotMatch(text(), /Remove M€ · luna/);
    await render(page(view, state));
    assert.match(text(), /Remove M€ · luna/);
  }
  assert.equal(preview.mock.callCount(), 1);
  assert.deepEqual(preview.mock.calls[0].arguments, [plan.actions]);
  assert.deepEqual(plan.actions[1], {type: 'or', index: 0, response: {type: 'player', player: 'blue'}});
});

test('a retained target Refresh cannot discard a later staged choice', async t => {
  const view = structuredClone(before) as unknown as PlayerView;
  const prompt: Prompt = {type: 'player', title: 'Choose player', buttonLabel: 'Choose', players: ['red', 'red']};
  const plan: Plan = {name: 'Flooding', actions: [{type: 'card', cards: ['Flooding']}], steps: [{prompt, draft: {}}]};
  const update = t.mock.fn();
  const refresh = t.mock.fn(async () => {});
  const page = (plan: Plan, sheet = false) => h(StagedMove, {view, plan, sheet, draft: {}, clearance: 0, paused: false, busy: false,
    update, refresh, recover: () => assert.fail(), preview: () => assert.fail(), cancel: () => assert.fail(), submit: () => assert.fail()});
  const {id, render} = await draw(t, page(plan));
  const stale = Reflect.get(native(id('stage.refresh')), 'onPress');
  const invoke = (press: typeof stale) => act(() => {press({nativeEvent: {timestamp: Date.now() + 2000}});});
  await render(page(plan, true));
  await invoke(stale);
  await render(page(plan));
  await invoke(stale);
  const previous = Reflect.get(native(id('stage.refresh')), 'onPress');
  await render(page({...plan, steps: [{prompt: {...prompt, players: ['blue']}, draft: {value: 'blue'}}]}));
  await invoke(previous);
  assert.equal(update.mock.callCount(), 0);
  assert.equal(refresh.mock.callCount(), 0);
});

test('production payments keep their previous and resulting levels and their accessible unit', async t => {
  const view = structuredClone(before) as unknown as PlayerView;
  const prompt: Prompt = {type: 'productionToLose', title: 'Reduce production', buttonLabel: 'Choose',
    payProduction: {cost: 1, units: {heat: 2, plants: 0, energy: 0, steel: 0, titanium: 0, megacredits: 0}}};
  const {main, text, get} = await draw(t, h(PlayForm, {view, prompt, draft: {counts: {heat: 1}}, onChange: () => assert.fail()}));
  assert.match(text(), /Heat.*\+2 → \+1/s);
  assert.ok(get('[aria-label^="Decrease Heat"][aria-label*="Production"]'));
  assert.equal(main.querySelectorAll('[data-art="production box"]').length, 6);
});
