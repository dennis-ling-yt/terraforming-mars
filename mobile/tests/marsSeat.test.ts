import assert from 'node:assert/strict';
import {test, type TestContext} from 'node:test';
import {act, createElement as h, Profiler} from 'react';
import {draw, measure, native, screen, unseen} from './draw.ts';
import {before, waiting} from './nextGameApp.ts';
import type {PlayerView} from '../src/game.ts';

const {AccessibilityInfo} = await import('react-native');
const {playerColor} = await import('../src/design.ts');
const {default: PlaySession} = await import('../src/PlaySession.tsx');
const {share} = await import('../src/same.ts');

function play(view: PlayerView, save = () => {}, service = 'local', refreshing = false) {
  return h(PlaySession, {service, view, account: 'sol', table: 'one', refreshing,
    title: 'First', busy: false, save, onBack() {}, onRematch() {}, async onRefresh() {},
    onSubmit: () => assert.fail('Unexpected move'), onPreview: () => assert.fail('Unexpected preview'),
    onPreviewFailure: () => assert.fail()});
}

function announcements(t: TestContext) {
  const messages: string[] = [];
  const previous = AccessibilityInfo.announceForAccessibility;
  AccessibilityInfo.announceForAccessibility = message => messages.push(message);
  t.after(() => { AccessibilityInfo.announceForAccessibility = previous; });
  return messages;
}

function turn() {
  const view = structuredClone(before) as unknown as PlayerView;
  const power = {name: 'Power Plant:SP', calculatedCost: 8, isDisabled: true,
    savings: [{name: 'ThorGate', amount: 3}], rebates: [{name: 'Standard Technology', amount: 3}]};
  view.waitingFor = {type: 'or', title: 'Take your first action', buttonLabel: 'Choose', options: [
    {type: 'card', title: 'Sell patents', buttonLabel: 'Sell', cards: [{name: 'Mine'}]},
    {type: 'option', title: 'Pass for this generation', buttonLabel: 'Pass'},
    {type: 'projectCard', title: 'Standard projects', buttonLabel: 'Build', cards: [power]},
  ]};
  return view;
}

for (const width of [375, 440]) {
  for (const change of ['duplicate', 'reassigned', 'missing', 'same color', 'service']) {
    test('Mars reference and pending choice after ' + change + ' at ' + width, async t => {
      screen.width = width;
      const save = t.mock.fn();
      const show = (view: PlayerView, service?: string) => play(view, save, service);
      const messages = announcements(t);
      const {render, tap, id, get, text} = await draw(t, show(turn()));
      await tap('option.0');
      await tap('select.Mine');
      const count = save.mock.callCount();
      const dots = () => id('tab.0').querySelectorAll('div').length;
      const resting = dots() - 1;
      await tap('tab.1');
      await tap('mars.projects');
      await tap('details.Power Plant:SP');
      const reader = get('aside aside');
      const quoted = () => {
        assert.ok(reader.isConnected);
        assert.match(text(reader), /Play price8 M€.*Standard Technology after payment\+3 M€/);
        assert.match(id('details.Power Plant:SP').getAttribute('aria-label')!, /Play price 8 megacredits/);
      };
      quoted();
      const next = turn();
      if (change === 'duplicate') next.players.push({...next.thisPlayer});
      if (change === 'reassigned') next.players[0] = {...next.players[0], name: 'terra'};
      if (change === 'missing') next.players = [];
      if (change === 'same color') next.players[1].color = next.color;
      await render(show(next, change === 'service' ? 'other' : 'local'));
      if (change === 'service') {
        assert.ok(!get('aside'));
        return;
      }
      assert.ok(reader.isConnected);
      assert.match(id('details.Power Plant:SP').getAttribute('aria-label')!, /Printed price 11 megacredits/);
      assert.doesNotMatch(text(get('aside')), /Play price|Standard Technology|ThorGate/);
      assert.ok(!get('aside [aria-label*="ThorGate"],aside [aria-label*="Standard Technology"],aside [aria-label*="Play price 8"]'));
      if (change !== 'same color') assert.equal(id('tab.0').getAttribute('aria-label'), 'Turn');
      assert.equal(dots(), resting + Number(change === 'same color'));
      assert.ok(!messages.includes('Your turn'));
      await render(show(turn()));
      if (change !== 'same color') {
        assert.equal(id('tab.0').getAttribute('aria-label'), 'Your turn');
        assert.equal(dots(), resting + 1);
        assert.equal(messages.filter(m => m === 'Your turn').length, 1);
      }
      quoted();
      await tap(get('[aria-label="Done"]'));
      await tap('filters.close');
      await tap('tab.0');
      assert.equal(save.mock.callCount(), count);
      if (change !== 'same color') await tap('option.0');
      assert.equal(!!Reflect.get(native(id('select.Mine')), 'accessibilityState').checked, change === 'same color');
    });
  }
  test('waiting prices stay read only and a blank active request loses advice at ' + width, async t => {
    screen.width = width;
    const view = turn();
    view.cardsInHand = [{name: 'Asteroid', calculatedCost: 12, savings: [{name: 'Earth Catapult', amount: 2}]}];
    const idle = {...waiting, cardsInHand: view.cardsInHand} as unknown as PlayerView;
    const {tap, get, id, text, render} = await draw(t, play(idle));
    await tap('tab.2');
    await tap('details.Asteroid');
    assert.match(text(get('aside')), /Earth Catapult −2/);
    assert.match(text(get('aside')), /Play price12 M€/);
    assert.ok(!id('card.start'));
    await tap(get('[aria-label="Done"]'));
    await tap('tab.1');
    await render(play({...view, requestId: ' '}));
    assert.equal(id('tab.0').getAttribute('aria-label'), 'Turn');
    await tap('tab.2');
    await tap('details.Asteroid');
    assert.doesNotMatch(text(get('aside')), /Play price|Earth Catapult/);
    assert.ok(!id('card.start'));
  });

  test('an open tile never assigns a shared color to the first seat at ' + width, async t => {
    screen.width = width;
    const view = turn();
    view.game.spaces = Array.from({length: 61}, (_, i) => ({id: String(i), spaceType: 'land', bonus: []}));
    Object.assign(view.game.spaces[36], {tileType: 2, a9: 'E8', color: 'blue'});
    const {tap, get, id, text, render} = await draw(t, play(view));
    await tap('tab.1');
    assert.equal(id('map.36').getAttribute('aria-label'), 'E8 · City · luna');
    assert.equal(text(id('map.36')), '2');
    await tap('map.36');
    for (const [name, shown] of [['Sol', 'Sol (blue)'], ['you', 'Player “you”']]) {
      await render(play({...view, players: [view.players[0], {...view.players[1], name}]}));
      assert.equal(id('map.36').getAttribute('aria-label'), 'E8 · City · ' + shown);
      assert.ok(text(get('aside')).includes(shown));
    }
    await render(play(view));
    assert.match(text(get('aside')), /luna/);
    assert.doesNotMatch(text(get('aside')), /Seat/);
    const name = Array.from(get('aside').querySelectorAll('span')).find(node => node.textContent === 'luna')!;
    assert.equal(native(name.previousElementSibling!).style.backgroundColor, playerColor('blue'));
    const players = [...view.players, {...view.players[1], name: 'terra'}];
    const [sol, luna] = view.players;
    const unnamed = {...luna};
    Reflect.deleteProperty(unnamed, 'name');
    for (const roster of [players, [...players].reverse(), [sol, unnamed], [sol, {...luna, name: '  '}],
      [sol, luna, unnamed], []]) {
      await render(play({...view, players: roster}));
      for (const label of [text(get('aside')), id('map.36').getAttribute('aria-label')!]) {
        assert.match(label, /blue/);
        assert.doesNotMatch(label, /luna|terra|undefined|Seat |\byou\b/i);
      }
      assert.equal(text(id('map.36')), '');
    }
    await render(play(view));
    assert.match(text(get('aside')), /luna/);
    assert.doesNotMatch(text(get('aside')), /Seat/);
    assert.match(id('map.36').getAttribute('aria-label')!, /luna/);
    for (const [i, players] of [[sol, luna], [luna, sol]].entries()) {
      await render(play({...view, players}));
      assert.equal(text(id('map.36')), String(2 - i));
      assert.equal(text(id('order.ring.blue')), text(id('map.36')));
    }
  });

  test('opening deal tracks validity independently from ID rotation at ' + width, async t => {
    screen.width = width;
    const messages = announcements(t);
    const view = turn();
    view.game.phase = 'research';
    const pick = (title: string, name: string) =>
      ({type: 'card', title, buttonLabel: 'Choose', cards: [{name}], min: 1, max: 1});
    view.waitingFor = {type: 'initialCards', title: 'Opening', buttonLabel: 'Start',
      options: [pick('Corporation', 'ThorGate'), pick('Projects', 'Mine')]};
    const {id, tap, render} = await draw(t, play(waiting as unknown as PlayerView));
    await tap('tab.1');
    const dots = () => id('tab.0').querySelectorAll('div').length;
    const resting = dots();
    for (const [requestId, count] of [['first', 1], ['new', 1], [undefined, 1], [' ', 1], ['restored', 2]] as const) {
      await render(play({...view, requestId}));
      const valid = !!requestId?.trim();
      assert.equal(id('tab.0').getAttribute('aria-label'), valid ? 'Your turn' : 'Turn');
      assert.equal(dots(), resting + Number(valid));
      assert.equal(messages.filter(message => message === 'Your turn').length, count);
    }
    await tap('tab.0');
    await tap('select.ThorGate');
    const selected = () => Reflect.get(native(id('select.ThorGate')), 'accessibilityState').checked;
    assert.ok(selected());
    await tap('tab.1');
    await render(play({...view, requestId: 'rotated'}));
    await tap('tab.0');
    assert.ok(selected());
    assert.equal(messages.filter(message => message === 'Your turn').length, 2);
  });

  for (const control of ['map', 'zoom', 'link']) {
    test('a ' + control + ' press spanning seat loss cannot open a sheet at ' + width, async t => {
      screen.width = width;
      const view = turn();
      view.game.spaces = [{id: '36', spaceType: 'land', a9: 'E8', bonus: [], tileType: 2, color: 'blue'}];
      const {get, id, tap, render} = await draw(t, play(view));
      await tap('tab.1');
      if (control === 'zoom') await tap(get('[aria-label="Zoom"]'));
      const target = control === 'link' ? 'mars.projects' : 'map.36';
      const handler = (name: string) => Reflect.get(native(id(target)), name);
      const event = {nativeEvent: {timestamp: 1200, pageX: 70, pageY: 30}};
      const retained = handler('onPress');
      if (control === 'link') await act(() => handler('onPressIn')(event));
      await render(play({...view, players: []}));
      await render(play(view));
      await act(() => (control === 'link' ? handler('onPress') : retained)(event));
      assert.ok(!get('aside'));
      if (control === 'link') {
        await act(() => handler('onPressIn')(event));
        await act(() => handler('onPress')(event));
        assert.ok(id('details.Power Plant:SP'));
      } else {
        await tap(target);
        assert.match(get('aside').textContent!, /Tharsis · E8/);
      }
    });
  }

  for (const control of ['goal', 'reference', 'filter', 'refresh']) {
    test('a retained ' + control + ' cannot act after recovery at ' + width, async t => {
      screen.width = width;
      const view = turn();
      view.cardsInHand = [{name: 'Mine'}];
      view.game.milestones = [{name: 'Mayor', scores: [{color: view.color, score: 3, claimable: true}]}];
      view.waitingFor!.options!.push({type: 'or', title: 'Claim a milestone', buttonLabel: '', options: [
        {type: 'option', title: 'Mayor', buttonLabel: 'Claim', goal: {action: 'Claim', cost: 8, description: 'Own 3 cities'}},
      ]});
      const save = t.mock.fn();
      const {tap, get, id, text, render} = await draw(t, play(view, save));
      if (control === 'filter') {
        await tap('tab.2');
        await tap('filters.search');
      }
      const query = () => Reflect.get(native(id('filters.query')), 'onChangeText');
      const change = control === 'filter' && query();
      await tap('tab.1');
      if (control === 'goal') await tap('goal.Mayor');
      const target = control === 'goal' ? 'goal.review.Mayor' : 'mars.projects';
      const press = Reflect.get(native(id(target)), 'onPress');
      const refresh = control === 'refresh';
      await render(play(refresh ? view : {...view, players: []}, save, 'local', refresh));
      if (refresh) {
        await act(() => press({nativeEvent: {}}));
        assert.ok(!get('aside'));
      }
      await render(play({...view}, save));
      await act(() => change ? change('private') : press({nativeEvent: {}}));
      assert.ok(!get('aside'));
      assert.equal(save.mock.callCount(), 0);
      assert.equal(Reflect.get(native(id('tab.1')), 'accessibilityState').selected, true);
      if (change) {
        await tap('tab.2');
        assert.ok(!get('[aria-label="Edit search private"]'));
        await tap('filters.search');
        assert.equal(Reflect.get(native(id('filters.query')), 'value'), '');
        await act(() => query()('Mine'));
        assert.equal(Reflect.get(native(id('filters.query')), 'value'), 'Mine');
      } else if (control === 'goal') {
        if (!id(target)) await tap('goal.Mayor');
        await tap(target);
        assert.equal(text(id('turn.submit')), 'Claim Mayor · 8 M€');
      } else {
        await tap(target);
        assert.ok(id('details.Power Plant:SP'));
      }
    });
  }
}

for (const width of [375, 440]) {
  test('Map, goals and a pending greenery follow the same named player at ' + width, async t => {
    screen.width = width;
    const view = turn();
    view.waitingFor = {type: 'space', title: 'Choose a space', buttonLabel: 'Place greenery', spaces: ['26']};
    view.game.gameOptions.showVP = 'yours';
    view.game.spaces = [
      {id: '26', a9: 'D6', spaceType: 'land', bonus: []},
      {id: '35', a9: 'E7', spaceType: 'land', bonus: [], tileType: 2, color: 'blue'},
    ];
    view.placements = [{path: [], spaces: ['26'], color: 'red', tileType: 0, bonuses: true, rate: 2,
      targets: {'26': {bonus: [], oceans: [], own: {greenery: ['26']}, affected: ['35']}}}];
    const scores = [{color: 'red', score: 2}, {color: 'blue', score: 5}];
    view.game.awards = [{name: 'Banker', scores}];
    const [sol, luna] = view.players;
    const unnamed = {...luna};
    Reflect.deleteProperty(unnamed, 'name');
    const {get, id, render, tap, text} = await draw(t, play(view));
    await act(() => measure(id('map.board'), width - 32, 400));
    await tap('map.26');
    await tap('tab.1');
    await tap('goal.Banker');
    for (const rival of [luna, unnamed, {...luna, name: '  '}, luna]) {
      const owner = rival === luna ? 'luna' : 'blue';
      await render(play({...view, players: [sol, rival]}));
      const cell = get('[data-id="mars.scroll"] [data-id="map.35"]');
      assert.equal(cell.getAttribute('aria-label'), 'E7 · City · ' + owner);
      assert.match(text(id('mars.scroll')), new RegExp(owner + '5.*You2'));
      assert.ok(id('goal.Banker').getAttribute('aria-label')!.includes(owner + ' · 5'));
      await tap('tab.0');
      const result = id('placement.result');
      const nearby = owner + '’s city E7';
      assert.ok(text(result).includes(nearby));
      assert.ok(result.getAttribute('aria-label')!.includes(nearby));
      await tap('tab.1');
    }
    const repeated = {...view.game, awards: [{name: 'Banker', scores: [...scores, scores[1]]}]};
    await render(play({...view, game: repeated}));
    assert.match(text(id('mars.scroll')), /blue5blue5You2/);
  });

  test('a blank goal owner retains the public result without reopening a shortcut at ' + width, async t => {
    screen.width = width;
    const view = turn();
    view.waitingFor!.options = [
      {type: 'or', title: 'Claim a milestone', buttonLabel: '', options: [
        {type: 'option', title: 'Mayor', buttonLabel: 'Claim', goal: {action: 'Claim', cost: 8, description: 'Own 3 cities'}},
      ]},
      {type: 'or', title: 'Fund an award', buttonLabel: '', options: [
        {type: 'option', title: 'Banker', buttonLabel: 'Fund', goal: {action: 'Fund', cost: 8, description: 'Highest production'}},
      ]},
    ];
    const {id, render, tap, text} = await draw(t, play(view));
    await tap('tab.1');
    for (const [playerName, rival, expected] of [['', 'luna', 'luna'], ['  ', '  ', 'blue'], ['nova', 'luna', 'nova']]) {
      const goal = {color: 'blue', playerName, scores: []};
      const game = {...view.game, milestones: [{...goal, name: 'Mayor'}], awards: [{...goal, name: 'Banker'}]};
      await render(play({...view, game, players: [view.players[0], {...view.players[1], name: rival}]}));
      for (const [name, status] of [['Mayor', 'Claimed'], ['Banker', 'Funded']]) {
        const row = id('goal.' + name);
        assert.ok(text(row).includes(status + ' · ' + expected));
        assert.ok(row.getAttribute('aria-label')!.includes(status + (status === 'Claimed' ? ' · ' : ' by ') + expected));
        await tap(row);
        assert.ok(text(id('mars.scroll')).includes(status + ' by ' + expected));
        assert.ok(!id('goal.review.' + name));
        await tap(row);
      }
    }
    for (const playerName of ['  ', '']) {
      const goal = {playerName, scores: []};
      const game = {...view.game, milestones: [{...goal, name: 'Mayor'}], awards: [{...goal, name: 'Banker'}]};
      await render(play({...view, game}));
      const used = !!playerName;
      assert.equal(text(id('mars.scroll')).split(used ? '2 slots left' : '3 slots left').length, 3);
      for (const [name, status] of [['Mayor', 'Claimed'], ['Banker', 'Funded']]) {
        const row = id('goal.' + name);
        assert.equal(text(row), name + (used ? status : ''));
        assert.equal(row.getAttribute('aria-label'), name + (used ? '. ' + status : ''));
        await tap(row);
        assert.equal(text(id('mars.scroll')).split(status).length - 1, used ? 2 : 0);
        assert.doesNotMatch(text(id('mars.scroll')), /(?:Claimed|Funded) (?:by|·)/);
        assert.equal(!!id('goal.review.' + name), !used);
        await tap(row);
      }
    }
  });
}

test('a taken goal tells its owner from another player of the same name', async t => {
  const view = turn();
  const [own, rival] = view.players;
  const goal = {color: rival.color, playerName: 'Atlas', scores: []};
  const game = {...view.game, milestones: [{...goal, name: 'Mayor'}]};
  const {id, render, tap, text} = await draw(t, play({...view, game,
    players: [own, {...rival, name: 'Atlas'}, {...rival, name: 'Atlas', color: 'yellow'}]}));
  await tap('tab.1');
  assert.ok(text(id('goal.Mayor')).includes('Claimed · Atlas (blue)'));
  await render(play({...view, game, players: [own, {...rival, name: 'Atlas'}]}));
  assert.match(text(id('goal.Mayor')), /Claimed · Atlas$/);
});

test('a fresh Enter can reopen Standard projects after focus moved before release', async t => {
  const {id, tap, get} = await draw(t, play(turn()));
  await tap('tab.1');
  const handler = (name: string) => Reflect.get(native(id('mars.projects')), name);
  const enter = {nativeEvent: {key: 'Enter', repeat: false, detail: 0}, timeStamp: 1200};
  await act(() => {
    handler('onPressIn')(enter);
    handler('onKeyDown')(enter);
    handler('onPress')(enter);
  });
  assert.ok(id('details.Power Plant:SP'));
  await act(() => handler('onBlur')({}));
  await tap('filters.close');
  const preventDefault = t.mock.fn();
  await act(() => handler('onKeyDown')({nativeEvent: {key: 'Enter', repeat: true}, preventDefault}));
  assert.equal(preventDefault.mock.callCount(), 1);
  await act(() => handler('onKeyDown')({nativeEvent: {key: ' ', repeat: true}, preventDefault}));
  assert.equal(preventDefault.mock.callCount(), 1);
  assert.ok(!get('aside'));
  await act(() => {
    handler('onKeyDown')(enter);
    handler('onPress')(enter);
  });
  assert.ok(id('details.Power Plant:SP'));
});

const placing = {type: 'space', title: 'Choose a space', buttonLabel: 'Place greenery', spaces: ['28', '30']};
for (const [place, path, back, prompt] of [
  ['in view', ['tab.1'], undefined],
  ['zoomed', ['tab.1', 'Zoom'], undefined],
  ['behind another tab', ['tab.1', 'tab.2'], 'tab.1'],
  ['zoomed behind another tab', ['tab.1', 'Zoom', 'tab.2'], 'tab.1'],
  ['prepared before its first visit', [], 'tab.1'],
  ['open for placing a tile', [], undefined, placing],
  ['zoomed for placing a tile', ['Zoom'], undefined, placing],
  ['open for placing behind another tab', ['tab.3'], 'tab.0', placing],
] as const) {
  test('every tile of a map ' + place + ' takes the numbers of the next generation', async t => {
    Object.assign(screen, {width: 440, height: 956});
    const view = structuredClone(before) as unknown as PlayerView;
    view.waitingFor = (prompt ?? undefined) as PlayerView['waitingFor'];
    view.game.spaces = Array.from({length: 62}, (_, id) => ({id: id < 61 ? String(id) : 'c01', spaceType: id < 61 ? 'land' : 'colony', bonus: [],
      ...(id === 61 || !(id % 4)) && {tileType: 2, color: id % 8 ? 'blue' : 'red'}}));

    // Reads the page after every commit, because each one can reach the screen.
    const drawn: Array<[string, string]> = [];
    const page = (next: PlayerView) => h(Profiler, {id: 'page', onRender: () => {
      const shown = Array.from(window.document.querySelectorAll('[data-id="map.8"]')).filter(cell => !cell.closest('[hidden], ' + unseen));
      for (const cell of shown) drawn.push([cell.textContent!, window.document.querySelector('[data-id="order.ring.red"]')!.textContent!]);
    }}, play(next));
    const {main, id, get, tap, text, render} = await draw(t, page(view));
    for (const step of path) await tap(step === 'Zoom' ? get('[aria-label="Zoom"]') : step);
    const maps = () => Array.from(main.querySelectorAll('[data-id="map.board"]'));
    const check = (players: PlayerView['players']) => {
      assert.ok(maps().length);
      for (const map of maps()) {
        for (const {id: space, color} of view.game.spaces) {
          const number = String(players.findIndex(player => player.color === color) + 1 || '');
          const cell = map.querySelector<HTMLElement>('[data-id="map.' + space + '"]');
          assert.ok(cell, space);
          assert.equal(text(cell), number, space);
        }
      }
      for (const [i, {color}] of players.entries()) assert.equal(text(id('order.ring.' + color)), String(i + 1));
    };
    check(view.players);
    const cells = maps().map(map => map.querySelector('[data-id="map.8"]'));

    // The app keeps the unchanged parts of a refreshed game, so every tile is the same object as before.
    const players = [...view.players].reverse();
    const later = share(view, structuredClone({...view, players, game: {...view.game, generation: 3}}));
    assert.equal(later.game.spaces, view.game.spaces);
    await render(page(later));
    if (back) await tap(back);
    check(players);
    const now = maps().map(map => map.querySelector('[data-id="map.8"]'));
    assert.ok(cells.every((cell, i) => cell === now[i]), 'the map was drawn anew');
    assert.ok(drawn.length);
    for (const [tile, ring] of drawn) assert.equal(tile, ring);
    if (path.some(step => step === 'Zoom')) assert.ok(get('[aria-label="Fit"]'));
  });
}
