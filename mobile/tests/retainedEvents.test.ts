import assert from 'node:assert/strict';
import {test} from 'node:test';
import {act, createElement as h} from 'react';
import {draw, native, screen} from './draw.ts';
import {bundledArt} from './bundledArt.ts';
import {app, before, here, home, waiting} from './nextGameApp.ts';
import type {PlayerView, Prompt} from '../src/game.ts';

const {default: PlaySession} = await import('../src/PlaySession.tsx');

for (const width of [375, 440]) {
  for (const sheet of [false, true]) {
    test('Retry retires on ' + (sheet ? 'a sheet' : 'a tab switch') + ' at ' + width, async t => {
      screen.width = width;
      const {open, calls, take, button, press, id, advanceInput, run} = await app(t);
      const recap = {entries: [{text: 'Mine', parts: [{text: 'Mine', card: 'Mine'}]}]};
      await open({...waiting, recap, computerStatus: 'paused'});
      take('/changes');
      const stale = Reflect.get(native(button('Retry computer turn')), 'onPress');
      for (const target of sheet ? ['Mine', 'Close details'] : ['tab.2', 'tab.0']) {
        await press(sheet ? button(target) : id(target));
        await run(() => stale({nativeEvent: {timestamp: advanceInput(1100), detail: 0}}));
        assert.deepEqual(calls.map(call => call.path), []);
      }
      await press(button('Retry computer turn'));
      assert.deepEqual(take('/retry-computer').body, {id: here.id, marker: waiting.marker});
      assert.equal(calls.length, 0);
    });
  }
}

function callbacks(list: HTMLElement) {
  const props = native(list);
  return {
    layout: (height: number) => props.onLayout({nativeEvent: {layout: {width: 375, height}}}),
    content: (height: number) => Reflect.get(props, 'onContentSizeChange')(375, height),
    scroll: (y: number) => Reflect.get(props, 'onScroll')({nativeEvent: {contentOffset: {y}}}),
  };
}

for (const staged of [false, true]) {
  const list = staged ? 'stage' : 'payment';
  for (const more of [true, false]) {
    test(list + ' ignores late ' + (more ? 'scroll then layout' : 'layout then scroll') + ' after reopening Mine', async t => {
      const prompt: Prompt = {type: 'projectCard', title: 'Play project card', buttonLabel: 'Play',
        cards: [{name: 'Mine', calculatedCost: 4}], paymentOptions: {}};
      const waitingFor = staged ? {type: 'card', title: 'Play a Prelude', min: 1, max: 1, buttonLabel: 'Play',
        cards: [{name: 'Ecology Experts', stage: true}]} : prompt;
      const view = {...before, waitingFor} as unknown as PlayerView;
      const preview = t.mock.fn(async () => ({prompt, player: {megacredits: 20, steel: 4}}));
      const {id, tap} = await draw(t, h(PlaySession, {view, service: 'local', table: 'one', account: 'sol', title: 'Test', busy: false,
        feedback: {resources: {heat: {stock: 2}}, expiresAt: Date.now() + 30000},
        onSubmit: () => assert.fail(), save() {}, onBack() {}, onRematch() {}, async onRefresh() {},
        onPreview: preview, onPreviewFailure: () => assert.fail()}));
      if (staged) {
        await tap('select.Ecology Experts');
        await act(async () => {Reflect.get(native(id('turn.submit')), 'onPress')({nativeEvent: {timestamp: Date.now() + 500}});});
      }
      const picker = id(staged ? 'stage.scroll' : 'turn.scroll');
      const restore = t.mock.fn();
      Object.assign(picker, {scrollTo: restore});
      const back = () => tap(staged ? 'stage.back' : 'payment.change');
      const first = callbacks(picker);
      await act(() => {first.scroll(64);});
      await tap('select.Mine');
      const stale = callbacks(id(list + '.scroll'));
      await act(() => {stale.layout(180); stale.content(480); stale.scroll(20);});
      await back();
      await tap('select.Mine');
      const active = callbacks(id(list + '.scroll'));
      const footer = id(staged ? 'stage.next' : 'turn.submit');
      const check = (visible: boolean) => {
        assert.equal(!!id(list + '.more'), visible);
        if (!staged) assert.equal(!!id('move.line'), visible);
        assert.equal(id(staged ? 'stage.next' : 'turn.submit'), footer);
        assert.ok(!id(list + '.scroll').contains(footer));
      };
      await act(() => {active.layout(220); active.content(500); active.scroll(more ? 0 : 280);});
      check(more);
      const late = [() => stale.scroll(more ? 300 : 0), () => stale.content(more ? 120 : 600), () => stale.layout(more ? 550 : 100)];
      for (const fire of more ? late : late.reverse()) {
        await act(() => {fire();});
        check(more);
      }
      await act(() => {active.scroll(more ? 280 : 0);});
      check(!more);
      await back();
      assert.equal(id(staged ? 'stage.scroll' : 'turn.scroll'), picker);
      if (staged) {
        assert.deepEqual(restore.mock.calls.at(-1)?.arguments, [{y: 64, animated: false}]);
        const returned = callbacks(picker);
        await act(() => {returned.content(more ? 500 : 300);});
        assert.equal(!!id('stage.more'), more);
        for (const old of [first, active]) {
          await act(() => {old.scroll(more ? 280 : 0);});
          assert.equal(!!id('stage.more'), more);
          await act(() => {old.content(more ? 100 : 600);});
          assert.equal(!!id('stage.more'), more);
          await act(() => {old.layout(more ? 550 : 100);});
          assert.equal(!!id('stage.more'), more);
        }
        await act(() => {returned.scroll(more ? 280 : 0);});
        assert.equal(!!id('stage.more'), !more);
      } else assert.ok(!id('move.line'));
      assert.equal(preview.mock.callCount(), staged ? 1 : 0);
    });
  }
}

for (const width of [375, 440]) {
  for (const more of [true, false]) {
    test('pending events cannot change a direct fee with overflow ' + more + ' at ' + width, async t => {
      screen.width = width;
      const {promise, resolve} = Promise.withResolvers<{prompt: Prompt}>();
      const view = {...before, waitingFor: {type: 'card', title: 'Play a Prelude', min: 1, max: 1, buttonLabel: 'Play',
        cards: [{name: 'Ecology Experts', stage: true}]}} as unknown as PlayerView;
      const preview = t.mock.fn(() => promise);
      const {id, tap} = await draw(t, h(PlaySession, {view, service: 'local', table: 'one', account: 'sol', title: 'Test', busy: false,
        onSubmit: () => assert.fail(), save() {}, onBack() {}, onRematch() {}, async onRefresh() {},
        onPreview: preview, onPreviewFailure: () => assert.fail()}));
      await tap('select.Ecology Experts');
      await act(() => {Reflect.get(native(id('turn.submit')), 'onPress')({nativeEvent: {timestamp: Date.now() + 500}});});
      const list = id('stage.scroll');
      const old = callbacks(list);
      await act(() => {old.layout(190); old.content(280);});
      await act(async () => resolve({prompt: {type: 'payment', title: 'Pay the fee', buttonLabel: 'Pay', amount: 5, paymentOptions: {steel: true}}}));
      assert.equal(id('stage.scroll'), list);
      const current = callbacks(list);
      await act(() => {current.content(410); current.scroll(more ? 0 : 220);});
      assert.equal(!!id('stage.more'), more);
      const late = [() => old.scroll(more ? 300 : 0), () => old.content(more ? 100 : 650), () => old.layout(more ? 600 : 80)];
      for (const send of more ? late : late.reverse()) {
        await act(() => {send();});
        assert.equal(!!id('stage.more'), more);
      }
      await act(() => {current.scroll(more ? 220 : 0);});
      assert.equal(!!id('stage.more'), !more);
      assert.ok(!list.contains(id('stage.next')));
      assert.equal(preview.mock.callCount(), 1);
    });
  }

  test('a same-height replacement via Cards retains only current payment events at ' + width, async t => {
    await bundledArt(t);
    screen.width = width;
    const cards = [{name: 'Mine', calculatedCost: 4}, {name: 'Research', calculatedCost: 11}];
    const view = {...before, cardsInHand: cards, waitingFor: {type: 'or', title: 'Take your next action', buttonLabel: 'Choose',
      options: [{type: 'projectCard', title: 'Play project card', buttonLabel: 'Play', cards}]}} as unknown as PlayerView;
    const {get, id, tap} = await draw(t, h(PlaySession, {view, service: 'local', table: 'one', account: 'sol', title: 'Test', busy: false,
      feedback: {resources: {heat: {stock: 2}}, expiresAt: Date.now() + 30000},
      onSubmit: () => assert.fail(), save() {}, onBack() {}, onRematch() {}, async onRefresh() {},
      onPreview: () => assert.fail(), onPreviewFailure: () => assert.fail()}));
    await tap('option.0');
    await tap('select.Mine');
    const list = id('payment.scroll');
    const old = callbacks(list);
    await act(() => {old.layout(190); old.content(410);});
    assert.ok(id('payment.more'));
    await tap('tab.2');
    await tap(get('[data-id="cards.hand"] [data-id="details.Research"]'));
    await tap('card.start');
    await tap('draft.replace');
    assert.equal(id('payment.scroll'), list);
    assert.ok(id('payment.more') && id('move.line'));
    await act(() => {old.scroll(220); old.content(130); old.layout(480);});
    assert.ok(id('payment.more') && id('move.line'));
    await act(() => {callbacks(list).scroll(220);});
    assert.ok(!id('payment.more') && !id('move.line'));
  });
}

for (const width of [375, 440]) {
  for (const loss of ['missing', 'reassigned', 'duplicate']) {
    test('pending preview reopens once and is discarded on ' + loss + ' seat at ' + width, async t => {
      screen.width = width;
      const view = {...before, waitingFor: {type: 'card', title: 'Play a Prelude', min: 1, max: 1, buttonLabel: 'Play',
        cards: [{name: 'Ecology Experts', stage: true}]}};
      const {open, id, take, calls, press, button, reply, run} = await app(t);
      const back = async () => {
        await press(button('Back to games'));
        await reply('/home', home);
      };
      await open(view);
      take('/changes');
      await press(id('select.Ecology Experts'));
      await press(id('turn.submit'));
      const initial = take('/preview');
      await back();
      await open(view);
      const resumed = take('/preview');
      assert.deepEqual(resumed.body, initial.body);
      const players = loss === 'missing' ? [] : loss === 'duplicate' ? [...view.players, {...view.thisPlayer}] :
        [{...view.thisPlayer, name: 'Nova'}, view.players[1]];
      await reply('/changes', {changed: true});
      await reply('/view', {...view, players});
      await run(() => {
        initial.reply({boundary: 'draw'});
        resumed.reply({boundary: 'draw'});
      });
      assert.ok(!id('stage.screen') && !id('turn.submit'));
      await run(() => t.mock.timers.tick(1000));
      await reply('/changes', {changed: true});
      await reply('/view', view);
      await run(() => t.mock.timers.tick(2000));
      take('/changes');
      assert.ok(!id('stage.screen'));
      assert.ok(Reflect.get(native(id('turn.submit')), 'disabled'));
      assert.equal(calls.length, 0);
    });
  }

  for (const displayed of [false, true]) {
    test('seat loss hides a ' + (displayed ? 'visible' : 'new') + ' lost reply at ' + width, async t => {
      screen.width = width;
      const view = {...before, waitingFor: {type: 'projectCard', title: 'Play project card', buttonLabel: 'Play',
        cards: [{name: 'Comet', calculatedCost: 20}], paymentOptions: {}}};
      const {open, id, get, press, submit, run, text, reply, take, calls} = await app(t);
      await open(view);
      await press(id('select.Comet'));
      const move = await submit();
      await run(() => move.reply({}, 503));
      assert.ok(id('turn.refresh'));
      assert.match(text(), /Comet/);
      if (displayed) {
        await reply('/view', view);
        assert.match(text(), /Play Comet.*still pending/);
        await reply('/changes', {changed: true});
      }
      await reply('/view', {...view, players: [...view.players, {...view.thisPlayer}]});
      assert.doesNotMatch(text(), /Comet|still pending|decision changed/);
      assert.ok(!get('[aria-label*="Comet"]') && !id('turn.submit') && id('turn.refresh'));
      await run(() => t.mock.timers.tick(1000));
      await reply('/changes', {changed: true});
      await reply('/view', view);
      await run(() => t.mock.timers.tick(2000));
      assert.doesNotMatch(text(), /still pending|decision changed/);
      assert.ok(!id('payment.scroll'));
      take('/changes');
      assert.equal(calls.length, 0);
    });
  }
}

for (const width of [375, 440]) {
  for (const [kind, requestId] of [['payment', undefined], ['Draft', '  '], ['preview', 12]] as const) {
    test(kind + ' requires a fresh request and deliberate activation at ' + width, async t => {
      screen.width = width;
      const {open, id, calls, press, run, take, reply, advanceInput} = await app(t);
      const staged = kind === 'preview';
      const name = staged ? 'Ecology Experts' : 'Mine';
      const view = {...before, requestId: ' original ', game: {...before.game, phase: kind === 'Draft' ? 'drafting' : 'action'},
        waitingFor: kind === 'payment' ? {type: 'projectCard', title: 'Play project card', buttonLabel: 'Play',
          cards: [{name, calculatedCost: 4}], paymentOptions: {}} :
          {type: 'card', title: staged ? 'Play a Prelude' : 'Keep a card', min: 1, max: 1, buttonLabel: 'Choose',
            cards: [{name, stage: staged}, {name: 'Birds'}]}};
      await open(view);
      await press(id('select.' + name));
      const old = Reflect.get(native(id('turn.submit')), 'onPress');
      const stale = () => run(() => old({nativeEvent: {timestamp: advanceInput(1000), detail: 0}}));
      await reply('/changes', {changed: true});
      await reply('/view', {...view, requestId, marker: '8:2:v2'});
      await stale();
      assert.ok(Reflect.get(native(id('turn.submit')), 'disabled'));
      assert.ok(id('details.' + name));
      const watch = take('/changes');
      assert.equal(calls.length, 0);
      await press(id('turn.refresh'));
      assert.ok(watch.signal.aborted);
      await reply('/view', view);
      await stale();
      const current = take('/changes');
      assert.equal(calls.length, 0);
      assert.ok(!id('payment.scroll') && !id('stage.screen'));
      await press(id('select.' + name));
      await press(id('turn.submit'));
      const sent = take(staged ? '/preview' : '/move');
      assert.equal(Reflect.get(sent.body, 'requestId'), view.requestId);
      assert.equal(current.signal.aborted, !staged);
      assert.equal(calls.length, 0);
    });
  }
}
