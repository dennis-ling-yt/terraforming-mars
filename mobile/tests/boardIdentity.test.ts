import {openBoard} from './openBoard.ts';
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {act, createElement as h} from 'react';
import {draw, measure, native, screen} from './draw.ts';
import {bundledArt} from './bundledArt.ts';
import {waiting} from './nextGameApp.ts';
import type {PlayerView} from '../src/game.ts';

const {GameHeader} = await import('../src/GameHeader.tsx');
const {default: PlaySession} = await import('../src/PlaySession.tsx');
const {default: ReviewSheet} = await import('../src/ReviewSheet.tsx');

const owner = {...waiting.thisPlayer, victoryPointsBreakdown: {total: 47}};
const rival = {...owner, name: 'luna', victoryPointsBreakdown: {total: 56}, megacredits: 11};
function game(players = [rival, owner]) {
  return structuredClone({...waiting, game: {...waiting.game, phase: 'end'}, players,
    thisPlayer: {...owner, victoryPointsBreakdown: {total: 915}}}) as unknown as PlayerView;
}
function play(view: PlayerView) {
  return h(PlaySession, {view, service: 'local', table: 'one', account: 'sol', title: 'Test', busy: false,
    onSubmit: () => assert.fail(), save() {}, onBack() {}, onRematch() {}, async onRefresh() {},
    onPreview: () => assert.fail(), onPreviewFailure: () => assert.fail()});
}

test('Draft shows the private score only for a uniquely seated viewer', async t => {
  const {render, id, text, get} = await draw(t, null);
  for (const duplicate of [false, true]) {
    const view = game(duplicate ? [owner, {...owner}] : [rival, owner]);
    view.game.phase = 'drafting';
    view.game.gameOptions.showVP = 'yours';
    view.requestId = 'pick';
    view.waitingFor = {type: 'card', title: 'Keep one card', min: 1, max: 1, buttonLabel: 'Select',
      cards: [{name: 'Birds'}, {name: 'Mine'}]};
    await render(play(view));
    if (duplicate) {
      assert.doesNotMatch(text(), /915/);
      assert.ok(!get('[aria-label*="915"]') && !id('game.stock'));
    } else {
      assert.match(text(), /915 VP/);
      assert.equal(text(id('game.ownScore')), '915 VP');
      assert.ok(get('[aria-label*="(you)"]'));
      assert.equal(id('game.ownScore').getAttribute('aria-label'), 'Your score, 915 victory points');
    }
  }
});

test('Final scores names the viewer by color and name or leaves the personal finish out', async t => {
  const {render, id, text, get} = await draw(t, play(game()));
  assert.match(text(), /luna wins.*56\sVP.*You finished #2 of 2/);
  assert.ok(get('[aria-label="#1  luna, 20 TR, 56 VP"]'));
  assert.ok(get('[aria-label="#2  sol (you), 20 TR, 47 VP"]'));
  assert.ok(id('review.open'));
  await render(play(game([{...rival, name: 'Sol', color: 'blue'}, owner])));
  assert.match(text(), /Sol \(blue\) wins.*#1 {2}Sol \(blue\).*#2 {2}sol \(red\) \(you\)/);
  assert.ok(get('[aria-label="#1  Sol (blue), 20 TR, 56 VP"]'));
  await render(play(game([owner, {...owner}])));
  assert.doesNotMatch(text(), /You finished|You tied|915/);
  assert.ok(!id('review.open') && !get('[aria-label*="(you)"]'));
  assert.ok(Reflect.get(native(id('player.red')), 'disabled'));
});

test('same-color boards keep distinct stock, owner controls and scroll positions', async t => {
  const {main, get, id, tap, text} = await draw(t, play(game()));
  function board(title: string, total: number) {
    const boards = [...main.querySelectorAll<HTMLElement>('[data-id="board.red"]')].filter(el => !el.closest('[hidden]'));
    assert.equal(boards.length, 1);
    assert.ok(text(id('players.switcher')).includes(title) && text(boards[0]).includes(total + ' VP'));
    assert.ok(!id('cards.side.hand') && !id('cards.side.board'));
    assert.doesNotMatch(text(), /915/);
    return boards[0];
  }
  const seat = async (name: string) => {
    await tap('players.all');
    await tap(get('[data-id="comparison.row.red"][aria-label^="' + name + '"]'));
  };
  const scroll = (list: HTMLElement, y: number) => act(() => {
    Reflect.get(native(list), 'onScroll')({nativeEvent: {contentOffset: {y}}});
  });
  await tap(get('[aria-label^="#1  luna"]'));
  const other = board('luna', 56);
  assert.ok(get('[aria-label^="luna, Megacredits, stock 11"]'));
  assert.ok(get('[aria-label*="stock 11,"]'));
  await scroll(other, 85);
  await seat('sol (you)');
  const self = board('You', 47);
  assert.ok(id('board.stock.red').closest('[hidden]'));
  await scroll(self, 36);
  for (const [list, name, y] of [[other, 'luna', 85], [self, 'sol', 36]] as const) {
    const restore = t.mock.fn();
    Object.assign(list, {scrollTo: restore});
    await scroll(list, 0);
    await seat(name);
    assert.deepEqual(restore.mock.calls.map(call => call.arguments), [[{y, animated: false}]]);
  }
  await tap('tab.0');
  await tap(get('[aria-label^="#2  sol (you)"]'));
  board('You', 47);
});

for (const missing of [true, false]) {
  test('a rival becoming ' + (missing ? 'absent' : 'ambiguous') + ' returns to Final scores', async t => {
    const {get, tap, render, text} = await draw(t, play(game()));
    await tap(get('[aria-label^="#1  luna"]'));
    await render(play(game(missing ? [owner] : [rival, {...rival}, owner])));
    assert.match(text(), /Final scores/);
    assert.doesNotMatch(text(), /My board/);
    if (!missing) assert.ok(Reflect.get(native(get('[aria-label*="luna"][data-role="button"]')), 'disabled'));
  });
}

test('an obsolete inventory selection cannot transfer a change to a same-color rival', async t => {
  const view = game();
  view.game.phase = 'action';
  const changes = {resources: {heat: {stock: 2}}, expiresAt: Date.now() + 3000};
  const {render, get, id} = await draw(t, null);
  for (const player of [view.thisPlayer, view.players[0], view.thisPlayer]) {
    await render(h(GameHeader, {view, player, changes, busy: false, title: 'Test', onBack() {}}));
    assert.ok(id('stock.highlight') && get('[aria-label*="change in stock +2"]'));
    assert.match(id('stock.megacredits').getAttribute('aria-label')!, new RegExp('stock ' + view.thisPlayer.megacredits + ','));
    assert.ok(!id('board.stock.' + rival.color));
  }
});

test('Game review keeps both named columns and breakdown notices on reorder', async t => {
  const errors = t.mock.method(console, 'error');
  const {render, text, get, main} = await draw(t, null);
  for (const total of [56, 34]) {
    const view = game([{...rival, victoryPointsBreakdown: {total}}, owner]);
    await render(h(ReviewSheet, {view, close() {}}));
    assert.equal(main.querySelectorAll('[data-id="review.red"]').length, 2);
    for (const player of view.players) {
      assert.ok(get('[aria-label="' + player.name + ', Total VP, ' + player.victoryPointsBreakdown.total + '"]'));
    }
    const names = total === 56 ? 'luna and sol' : 'sol and luna';
    assert.equal(text().split('Breakdown unavailable').length, 2);
    assert.equal(text().split('Breakdown unavailable for ' + names).length, 2);
  }
  assert.ok(!errors.mock.calls.some(call => /same key/.test(String(call.arguments))));
});

for (const width of [375, 440]) {
  test('a duplicate viewer after a Draft pick keeps inspection and public scores at ' + width, async t => {
    await bundledArt(t);
    screen.width = width;
    const view = game([owner, {...rival, color: 'blue'}]);
    view.game.phase = 'drafting';
    view.game.gameOptions.showVP = 'yours';
    view.requestId = 'pick';
    view.waitingFor = {type: 'card', title: 'Keep one card', min: 1, max: 1, buttonLabel: 'Select',
      cards: [{name: 'Birds'}, {name: 'Mine'}]};
    const {id, get, text, render, tap} = await draw(t, play(view));
    await tap('select.Birds');
    assert.equal(Reflect.get(native(id('turn.submit')), 'disabled'), false);
    assert.match(text(), /915 VP/);
    const duplicate = {...view, players: [...view.players, {...view.players[0]}]};
    await render(play(duplicate));
    assert.doesNotMatch(text(), /You|915/);
    assert.ok(!get('[aria-label*="915"],[aria-label*="(you)"]'));
    assert.ok(Reflect.get(native(id('turn.submit')), 'disabled'));
    await tap('turn.submit');
    await tap('details.Birds');
    assert.ok(get('aside [data-id="reader.face"]'));
    await tap(get('[aria-label="Close details"]'));
    await render(play({...duplicate, game: {...view.game, gameOptions: {...view.game.gameOptions, showVP: 'all'}}}));
    assert.ok(get('[aria-label*="47 victory points"]') && get('[aria-label*="56 victory points"]'));
    assert.doesNotMatch(text(), /915/);
  });
}

test('duplicate rivals stay read-only through Scores and Pace updates with a black seat', async t => {
  const errors = t.mock.method(console, 'error');
  const black = {...owner, color: 'black', name: 'mars'};
  const {main, render, id, tap} = await draw(t, null);
  for (const others of [[rival, {...rival}, black], [black, {...rival}, rival], [black, rival]]) {
    const view = game([...others, owner]);
    for (const p of view.players) p.victoryPointsByGeneration = [20, p.victoryPointsBreakdown.total];
    await render(play(view));
    const rivals = [...main.querySelectorAll('[data-id="player.red"][aria-label*="luna"]')];
    assert.equal(rivals.length, others.length - 1);
    for (const row of rivals) assert.equal(!!Reflect.get(native(row), 'disabled'), rivals.length === 2);
    await tap('review.open');
    assert.equal(main.querySelectorAll('[data-id="review.red"]').length, others.length);
    await tap('review.tab.pace');
    await act(() => measure(id('review.chart.red'), 255, 114));
    assert.equal(main.querySelectorAll('[data-id="review.point.red.1"]').length, others.length);
    const {c} = await import('../src/design.ts');
    const outlines = [...main.querySelectorAll('[data-id="review.outline.black"]')];
    assert.equal(outlines.length, 3);
    for (const outline of outlines) {
      const icons = outline.querySelectorAll('u');
      const shape = others.length === 3 ? 'triangle' : 'square';
      assert.equal(icons.length, shape === 'triangle' ? 4 : 1);
      for (const icon of icons) {
        assert.equal(icon.getAttribute('data-icon'), shape);
        assert.equal(icon.getAttribute('data-color'), c.white);
      }
    }
    assert.equal(main.querySelectorAll('[aria-label^="luna"][aria-label$="56 VP"]').length, rivals.length);
    assert.equal(native(id('review.line.black.1')).style.backgroundColor, c.metal);
    await tap('review.tab.scores');
    await tap('review.close');
  }
  assert.ok(!errors.mock.calls.some(call => /same key/.test(String(call.arguments))));
});

for (const width of [375, 440]) {
  for (const loss of ['duplicate', 'reassigned', 'empty']) {
    test(loss + ' viewer hides private cards and stops retained actions at ' + width, async t => {
      await bundledArt(t);
      screen.width = width;
      const view = game([owner, {...rival, color: 'blue'}]);
      view.game.phase = 'action';
      view.requestId = 'play';
      view.cardsInHand = [{name: 'AI Central'}];
      view.players[1].tableau = [{name: 'Fish'}];
      view.waitingFor = {type: 'card', title: 'Play a Prelude', buttonLabel: 'Play', min: 1, max: 1,
        cards: [{name: 'Ecology Experts', stage: true}]};
      view.recap = {sinceMove: true, entries: [{timestamp: 1, private: true, text: 'Private event', parts: [{text: 'Private event'}]}]};
      const read = t.mock.fn(async () => {});
      const show = (next: PlayerView) => h(PlaySession, {...play(next).props, onRefresh: read});
      const {render, tap, text, id, get} = await draw(t, show(view));
      await tap('select.Ecology Experts');
      await render(show({...view}));
      assert.ok(!Reflect.get(native(id('turn.submit')), 'disabled'));
      const old = Reflect.get(native(id('turn.submit')), 'onPress');
      const players = loss === 'empty' ? [] : loss === 'duplicate' ? [...view.players, {...view.players[0]}] : view.players.slice(1);
      await render(show({...view, players}));
      const stale = () => act(() => {old({nativeEvent: {timestamp: Date.now() + 2000, detail: 0}});});
      await stale();
      assert.doesNotMatch(text(), /Private event|AI Central|915/);
      assert.ok(!get('[aria-label*="Private event"]'));
      assert.ok(!id('recap.toggle') && !id('game.stock') && !id('turn.submit'));
      await tap('tab.2');
      assert.match(text(), loss === 'empty' ? /Cards unavailable/ : /Hand unavailable/);
      assert.ok(!id('cards.hand') && !get('[aria-label*="AI Central"],[aria-label*="915"]'));
      if (players.length) {
        await tap('cards.side.board');
        await tap('details.Fish');
        assert.ok(!id('card.start'));
        await tap(get('[aria-label="Close details"]'));
        assert.ok(!id('board.compare'));
        await tap('tab.4');
        assert.ok(Reflect.get(native(id('comparison.row.blue')), 'disabled'));
        await tap('tab.2');
      }
      await tap('cards.return');
      await tap('turn.refresh');
      assert.equal(read.mock.callCount(), 1);
      await render(show(view));
      await stale();
      assert.ok(Reflect.get(native(id('turn.submit')), 'disabled'));
      await tap('select.Ecology Experts');
      assert.ok(!Reflect.get(native(id('turn.submit')), 'disabled'));
      await tap('tab.2');
      assert.ok(id('cards.hand') && id('details.AI Central'));
    });
  }
}

const {default: Activity} = await import('../src/Activity.tsx');
const {Goals} = await import('../src/Goals.tsx');

for (const width of [375, 440]) {
  for (const loss of ['missing', 'reassigned', 'duplicate']) {
    test('History drops private readers and requires a fresh reply after ' + loss + ' at ' + width, async t => {
      screen.width = width;
      const view = game([owner, {...rival, color: 'green'}]);
      view.game.phase = 'action';
      const players = loss === 'missing' ? [] : loss === 'duplicate' ? [...view.players, {...view.players[0]}] :
        [{...view.players[0], name: 'Nova'}, view.players[1]];
      const lost = {...view, players};
      const pending: Array<(reply: Response) => void> = [];
      t.mock.method(globalThis, 'fetch', () => new Promise<Response>(resolve => pending.push(resolve)));
      const show = (next: PlayerView, revision = 'same') => h(Activity, {view: next, id: 'one', token: 'local', revision,
        visible: true, foreground: true, clearance: 64, names: {}, spaces: [], locate() {}, expired: () => assert.fail()});
      const {main, render, tap, id, text, get} = await draw(t, show(view));
      const rows = [{timestamp: 1, text: 'Public turn', private: false}, {timestamp: 2, text: 'Unknown visibility'},
        {timestamp: 3, text: 'Mine', private: true, parts: [{text: 'Mine', card: 'Mine'}]}];
      const deliver = (status = 200) => act(async () => pending.shift()!(Response.json(rows, {status})));
      await deliver();
      const link = get('[aria-label="Mine"]');
      const oldLink = Reflect.get(native(link), 'onPress');
      const invoke = (press: typeof oldLink) => act(() => {press({nativeEvent: {timestamp: Date.now() + 1500, detail: 0}});});
      await tap(link);
      assert.ok(id('reader.face'));
      await render(show(view, 'same2'));
      const late = pending.shift()!;
      await render(show(lost, 'same2'));
      const check = () => {
        assert.match(text(), /Public turn/);
        assert.doesNotMatch(main.textContent!, /Mine|Only you|Unknown visibility/);
        assert.ok(!id('reader.face') && !get('[aria-label*="Mine"]'));
      };
      check();
      await act(async () => late(Response.json(rows)));
      await invoke(oldLink);
      check();
      await deliver(503);
      check();
      const retry = get('[aria-label="Retry"]');
      const oldRetry = Reflect.get(native(retry), 'onPress');
      await tap(retry);
      await deliver();
      check();
      await render(show(view, 'same2'));
      await invoke(oldLink);
      await invoke(oldRetry);
      check();
      assert.equal(pending.length, 1);
      await deliver();
      assert.ok(get('[aria-label="Mine"]'));
      assert.equal(pending.length, 0);
    });
  }

  test('Goals use personal progress only for a unique roster and score at ' + width, async t => {
    screen.width = width;
    const errors = t.mock.method(console, 'error');
    const {render, id, tap, text} = await draw(t, null);
    for (const status of ['valid', 'missing', 'reassigned', 'same color', 'duplicate score', 'missing rival score']) {
      const view = game([owner, {...rival, color: 'blue'}]);
      view.game.phase = 'action';
      if (status === 'missing') view.players = [];
      if (status === 'reassigned') view.players[0].name = 'Nova';
      if (status === 'same color') view.players[1].color = 'red';
      const scores = [{color: 'red', score: 7}, {color: status === 'duplicate score' ? 'red' : 'blue', score: 2}];
      if (status === 'missing rival score') {
        view.players.push({...view.players[1], color: 'green', name: 'Nova'});
        scores.push({color: 'blue', score: 8});
      }
      view.requestId = 'claim';
      view.waitingFor = {type: 'or', title: 'Take your next action', buttonLabel: '', options: [
        {type: 'or', title: 'Claim', buttonLabel: '', options: [
          {type: 'option', title: 'Builder', buttonLabel: 'Claim', goal: {action: 'Claim', cost: 8, description: 'Build'}}]}]};
      view.game.milestones = [{name: 'Builder', scores}];
      view.game.awards = [{name: 'Banker', scores, color: 'red'}];
      await render(h(Goals, {view, reading: false, onChoose: () => assert.fail()}));
      const label = (name: string) => id('goal.' + name).getAttribute('aria-label')!;
      assert.match(label('Banker'), /Funded/);
      const personal = status === 'valid' || status === 'missing rival score';
      assert.equal(label('Builder').includes('7'), personal);
      assert.equal(text().includes('Your score'), status === 'valid');
      for (const name of ['Builder', 'Banker']) {
        await tap('goal.' + name);
        if (name === 'Builder') assert.equal(!!id('goal.review.Builder'), personal);
        assert.match(text(), /7/);
        assert.match(text(), /2/);
        if (!personal) assert.doesNotMatch(text(), /\bYou(?:r)?\b/);
        await tap('goal.' + name);
      }
    }
    assert.ok(!errors.mock.calls.some(call => /same key/.test(String(call.arguments))));
  });
}

for (const width of [375, 440]) {
  test('a disappearing live rival restores Hand without losing scroll or the pending choice at ' + width, async t => {
    await bundledArt(t);
    screen.width = width;
    const view = game([owner, {...rival, color: 'green'}]);
    view.game.phase = 'action';
    view.requestId = 'pick';
    view.cardsInHand = [{name: 'Research'}];
    view.waitingFor = {type: 'card', title: 'Choose card', buttonLabel: 'Choose', cards: [{name: 'Mine'}], min: 1, max: 1};
    const {render, tap, id} = await draw(t, play(view));
    await tap('select.Mine');
    await tap('tab.2');
    const hand = id('cards.scroll');
    const restore = t.mock.fn();
    Object.assign(hand, {scrollTo: restore});
    const scroll = (y: number) => act(() => {Reflect.get(native(hand), 'onScroll')({nativeEvent: {contentOffset: {y}}});});
    await scroll(73);
    await openBoard(tap, 'green');
    await scroll(0);
    await render(play({...view, players: view.players.slice(0, 1)}));
    assert.ok(Reflect.get(native(id('players.all')), 'accessibilityState').selected);
    await tap('tab.2');
    assert.equal(id('cards.scroll'), hand);
    assert.ok(!hand.closest('[hidden]') && id('details.Research'));
    assert.deepEqual(restore.mock.calls.at(-1)?.arguments, [{y: 73, animated: false}]);
    await tap('tab.0');
    assert.ok(Reflect.get(native(id('select.Mine')), 'accessibilityState').checked);
  });
}

for (const width of [375, 440]) {
  test('a shared pass color leaves the active rival visible and accessible at ' + width, async t => {
    Object.assign(screen, {width, height: width === 375 ? 667 : 956});
    const view = game();
    view.game.phase = 'action';
    view.players[0].isActive = true;
    view.game.passedPlayers = ['red'];
    const {get, text, render} = await draw(t, play(view));
    for (const players of [view.players, [...view.players].reverse()]) {
      await render(play({...view, players}));
      assert.match(text(), /luna’s turn/);
      assert.ok(get('[data-id="seat.red"][aria-label^="luna, Active"]'));
      assert.ok(!get('[aria-label*="Passed"]'));
      assert.doesNotMatch(text(), /Passed|915/);
    }
    await render(play({...view, players: [view.players[1], {...view.players[0], color: 'blue'}]}));
    assert.ok(get('[data-id="seat.red"][aria-label*="Passed"]'));
    assert.ok(get('[data-id="seat.blue"][aria-label*="Active"]'));
  });

  test('a lone unnamed passed seat keeps its public label at ' + width, async t => {
    Object.assign(screen, {width, height: width === 375 ? 667 : 956});
    const view = game();
    view.game.phase = 'action';
    const [other] = view.players;
    other.color = 'green';
    other.name = ' ';
    other.isActive = true;
    view.game.passedPlayers = ['green'];
    const {get, id, text, tap, render} = await draw(t, play(view));
    assert.ok(get('[data-id="seat.green"][aria-label*="Passed"]'));
    await tap('tab.2');
    await tap('cards.side.board');
    await tap('tab.4');
    function passed() {
      assert.match(text(id('comparison.row.green')), /Unk/);
      assert.ok(id('comparison.row.green').querySelector('[data-id="seat.check"]'));
      assert.match(id('comparison.row.green').getAttribute('aria-label')!, /Unknown player.*Passed/);
    }
    passed();
    const next = structuredClone(view);
    Reflect.deleteProperty(next.players[0], 'name');
    await render(play(next));
    passed();
  });
}
