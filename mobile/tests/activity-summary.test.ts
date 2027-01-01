import {test} from 'node:test';
import assert from 'node:assert/strict';
import {opponents, presentRows, summary} from '../src/activitySummary.ts';
import type {ActivityEntry, PlayerView, TurnEntry} from '../src/game.ts';

const names = {red: 'Sol', blue: 'Luna'};
function row(text: string, actor: keyof typeof names, ordinal: number, kind?: TurnEntry['kind']): TurnEntry {
  return {text: names[actor] + ' ' + text, actor, generation: 6, ordinal, kind, private: false, timestamp: 1};
}

test('a viewer action in an earlier generation keeps all later plays, including those before an unrelated gain', () => {
  for (const kind of ['card', 'action', 'end', 'pass', 'standard'] as const) {
    const entries = [row('used Fish', 'blue', 1, 'action'), row('played Mine', 'red', 2, kind),
      row('used Fish', 'blue', 3, 'action'), {...row('gained 1 steel', 'red', 1, 'change'), generation: 7},
      {...row('played Pets', 'blue', 2, 'card'), generation: 7}];
    const view = {turnWindow: {entries, scope: 'history'}, thisPlayer: {name: 'Sol'}, color: 'red', game: {generation: 7}};
    assert.deepEqual(opponents(view as PlayerView), [entries[2], entries[4]]);
  }
});

test('what your own action gave another player stands alone in Recap, which does not list that action', () => {
  const history = {actor: 'red', turn: 't', action: 'a'};
  const entries = [{...row('played Mine', 'red', 1, 'card'), history: {...history, effects: []}},
    {...row('gained 2 M€', 'blue', 2, 'change'), history: {...history, counted: true}}];
  const view = {turnWindow: {entries, scope: 'turn'}, thisPlayer: {name: 'Sol'}, color: 'red', game: {generation: 6}};
  const {rows} = presentRows(opponents(view as PlayerView), names, () => undefined, 'red');
  assert.deepEqual(rows.map(r => [r.display?.title, r.history]), [['Received credits', undefined]]);
});

test('short action wording retains recorded quantities without supplying a price', () => {
  assert.equal(summary(row('bought 1 card(s)', 'blue', 1), names)?.title, 'Bought a card');
  assert.equal(summary(row('bought 3 card(s)', 'blue', 1), names)?.title, 'Bought cards');
  assert.equal(summary(row('kept 1 project card', 'blue', 1), names)?.title, 'Kept a card');
  assert.equal(summary(row('gained 2 M€', 'blue', 1), names)?.title, 'Received credits');
  const rows = [
    ['used Convert Heat standard action', 'Converted heat'], ['claimed Builder milestone', 'Claimed Builder'],
    ['funded Banker award', 'Funded Banker'], ['sold 1 patents', 'Sold 1 patent'], ['sold 2 patents', 'Sold 2 patents'],
  ];
  for (const [text, title] of rows) {
    const display = summary(row(text, 'blue', 1), names);
    assert.equal(display?.title, title);
    assert.equal(display?.changes, undefined);
  }
  const first = {...row('took the first action of Vitor corporation', 'blue', 1),
    parts: [{text: 'Luna took the first action of '}, {text: 'Vitor', card: 'Vitor'}, {text: ' corporation'}]};
  assert.deepEqual(summary(first, names), {actor: 'blue', title: 'Used', card: 'Vitor', play: true});
});

for (const {text, card, seats = names, expected} of [
  {text: 'lost 3 plants because of Luna', expected: {title: 'Lost to you', rival: 'you', amount: -3}},
  {text: 'removed 1 Animal from Luna\'s Birds', card: 'Birds', expected: {title: 'Removed from your', rival: 'your', amount: -1}},
  {text: 'stole 2 steel from You', seats: {...names, green: 'You'}, expected: {title: 'Stole from Player “You”', rival: 'Player “You”', amount: 2}},
  {text: 'removed 1 Animal from You\'s Birds', card: 'Birds', seats: {...names, green: 'You'},
    expected: {title: 'Removed from Player “You”’s', rival: 'Player “You”', amount: -1}},
  {text: 'stole 1 energy production from Sol', expected: {title: 'Production fell', rival: undefined, amount: -1}},
]) {
  test('a line for Luna names the other player and the sign in: Sol ' + text, () => {
    const entry = {...row(text, 'red', 1), parts: card ? [{text: 'Sol ' + text.slice(0, -card.length)}, {text: card, card}] : undefined};
    const line = summary(entry, seats, 'blue');
    const [change] = line?.changes ?? [];
    assert.equal(line?.changes?.length, 1);
    assert.deepEqual({title: line.title, rival: line.rival?.name, amount: 'amount' in change && change.amount}, expected);
  });
}

test('a rival gain that the service counts hides only while its action is in the same feed', () => {
  const root = {...row('played Noctis City', 'blue', 1, 'card'), parts: [
    {text: 'Luna played '}, {text: 'Noctis City', card: 'Noctis City'},
  ], history: {actor: 'blue', turn: 't', action: 'a', role: 'action' as const, effects: [
    {kind: 'production' as const, player: 'red', unit: 'megacredits' as const, amount: 1},
    {kind: 'stock' as const, player: 'red', unit: 'megacredits' as const, amount: 2},
  ]}};
  const gain = {...row('gained 2 M€', 'red', 2, 'change'), history: {actor: 'blue', turn: 't', action: 'a', counted: true}};
  const production = {...gain, text: 'Sol gained 1 M€ production', ordinal: 3};
  function list(entries: TurnEntry[], viewer?: string) {
    return presentRows(entries, names, () => undefined, viewer).rows.map(r => r.text);
  }
  assert.deepEqual(list([root, gain, production]), [root.text]);
  assert.deepEqual(list([gain]), [gain.text]);
  for (const extra of [
    {history: undefined}, {history: {...gain.history, action: 'b'}}, {history: {...gain.history, counted: undefined}}, {private: true},
  ]) assert.equal(list([root, {...gain, ...extra}]).length, 2);
  assert.equal(list([{...root, private: true}, gain]).length, 2);
});

test('card resources of the same action show on it, and a line without its id stays', () => {
  const history = {actor: 'blue', action: 'hand', turn: 'turn'};
  const root = {...row('used Regolith Eaters action', 'blue', 1), history: {...history, role: 'action' as const},
    parts: [{text: 'Luna used '}, {text: 'Regolith Eaters', card: 'Regolith Eaters'}, {text: ' action'}]};
  const effects = ['Pets', 'Ecological Zone'].map((card, i) => ({
    ...row('added 1 Animal to ' + card, 'blue', i + 2), history, parts: [{text: 'Luna added 1 Animal to '}, {text: card, card}],
  }));
  const {rows} = presentRows([root, ...effects], names, () => undefined);
  assert.deepEqual(rows.map(r => r.display?.card), ['Regolith Eaters']);
  assert.deepEqual(rows[0].display?.changes, [{kind: 'resource', player: 'blue', unit: 'animal', amount: 2}]);
  const loose = effects.map(e => ({...e, history: {actor: 'blue', action: 'other', turn: 'turn'}}));
  assert.deepEqual(presentRows([root, ...loose], names, () => undefined).rows.map(r => r.display?.card),
    ['Regolith Eaters', 'Pets', 'Ecological Zone']);
});

const played = (card: string, ordinal: number, history: TurnEntry['history']) => ({...row('played ' + card, 'blue', ordinal, 'card'), history,
  parts: [{text: 'Luna played '}, {text: card, card}]});

test('what a play did to the deck shows on it, also when a later line has the same id', () => {
  const opening = {actor: 'blue', action: 'opening', turn: 'opening'};
  const {rows} = presentRows<ActivityEntry>([
    played('Ecoline', 1, {...opening, effects: []}),
    {text: 'Discarded 2 cards Pets, Birds', private: false, timestamp: 1, history: {of: 'opening'}},
    {...row('kept 5 project cards', 'blue', 3), history: {...opening,
      effects: [{kind: 'payment', player: 'blue', unit: 'megacredits', amount: -15}]}},
  ], names, () => undefined);
  assert.deepEqual(rows.map(r => [r.display?.title, r.notes?.length]), [['Played', 1], ['Kept cards', undefined]]);
});

test('a card resource spent on a play shows once, as its price', () => {
  const history = {actor: 'blue', action: 'a', turn: 't'};
  for (const {unit, resource, card} of [
    {unit: 'microbes', resource: 'Microbe', card: 'Psychrophiles'},
    {unit: 'spireScience', resource: 'Science', card: 'Spire'},
  ] as const) {
    const spent = {...row('removed 1 ' + resource + " from Luna's " + card, 'blue', 2), history,
      parts: [{text: 'Luna removed 1 ' + resource + " from Luna's "}, {text: card, card}]};
    const payment = {kind: 'payment' as const, player: 'blue', unit, amount: -1};
    for (const price of [{effects: [payment]}, {paid: {[unit]: 1}}]) {
      const {rows} = presentRows([played('Farming', 1, {...history, role: 'action', ...price}), spent], names, () => undefined);
      assert.deepEqual(rows.map(r => r.display?.changes), [[]], card);
    }
  }
});

test('a card resource spent on an unfinished action joins the play that the log names after it', () => {
  const spent = {...row("removed 1 Microbe from Luna's Psychrophiles", 'blue', 1), history: {actor: 'blue'},
    parts: [{text: "Luna removed 1 Microbe from Luna's "}, {text: 'Psychrophiles', card: 'Psychrophiles'}]};
  const show = (paid: {microbes: number} | undefined) =>
    presentRows([spent, played('Mangrove', 2, {actor: 'blue', cost: 10, paid})], names, () => undefined).rows;
  assert.deepEqual(show({microbes: 1}).map(r => r.display?.card), ['Mangrove']);
  assert.equal(show(undefined).length, 2);
});

test('a resource that a corporation adds to itself stays with it when its player also keeps cards', () => {
  const history = {actor: 'blue', action: 'opening', turn: 'opening'};
  const {rows} = presentRows([
    played('Spire', 1, {...history, role: 'action', effects: []}),
    {...row('kept 4 project cards', 'blue', 2), history: {...history,
      effects: [{kind: 'payment', player: 'blue', unit: 'megacredits', amount: -12}]}},
    {...row('added 1 Science to Spire', 'blue', 3), history,
      parts: [{text: 'Luna added 1 Science to '}, {text: 'Spire', card: 'Spire'}]},
  ], names, () => undefined);
  const science = rows.map(r => r.display?.changes?.filter(change => change.kind === 'resource').length ?? 0);
  assert.deepEqual([rows.map(r => r.display?.title), science], [['Played', 'Kept cards'], [1, 0]]);
});

test('an unfinished action takes its saved lines until its player goes on', () => {
  const pending = {actor: 'blue'};
  const lines = [played('Lake Marineris', 1, {...pending, cost: 18}), {...row('gained 2 plants', 'blue', 2, 'change'), history: pending},
    row('passed', 'red', 3, 'pass'), {...row('gained 1 steel', 'blue', 4, 'change'), history: pending}];
  const {rows} = presentRows(lines, names, () => undefined);
  assert.deepEqual(rows.map(r => r.text), [lines[0].text, lines[2].text, lines[3].text]);
  assert.deepEqual(rows[0].display?.changes, [{kind: 'stock', player: 'blue', unit: 'plants', amount: 2}]);
});

test('a loss, a theft and card resources that the service links to a rival show once', () => {
  const effects = [{kind: 'stock' as const, player: 'blue', unit: 'megacredits' as const, amount: 3},
    {kind: 'stock' as const, player: 'red', unit: 'megacredits' as const, amount: -3},
    {kind: 'stock' as const, player: 'red', unit: 'plants' as const, amount: -2}];
  const root = played('Hired Raiders', 1, {actor: 'blue', action: 'a', turn: 't', role: 'action', effects});
  const covered = {history: {actor: 'blue', action: 'a', turn: 't', counted: true}};
  const theft = {...row('stole 3 M€ from Sol', 'blue', 2, 'change'), change: {unit: 'megacredits' as const, amount: 3, from: 'red'}, ...covered};
  const loss = {...row('lost 2 plants because of Luna', 'red', 3, 'change'), ...covered};
  const pets = {...row('added 1 Animal to Pets', 'red', 4), parts: [{text: 'Sol added 1 Animal to '}, {text: 'Pets', card: 'Pets'}], history: {of: 'a'}};
  const {rows} = presentRows([root, theft, loss, pets], names, () => undefined);
  assert.deepEqual(rows.map(r => r.text), [root.text]);
  assert.deepEqual(rows[0].display?.changes, [{kind: 'resource', player: 'red', unit: 'animal', amount: 1}]);
  assert.deepEqual(presentRows([root, pets], names, () => undefined, 'blue').rows.map(r => r.text), [root.text, pets.text]);
});

test('production taken from yourself is no change when the card leaves out what it gives', () => {
  for (const [card, expected] of [['Energy Tapping', undefined], ['Hackers', [-1]]] as const) {
    const taken = {...row('stole 1 energy production from Luna', 'blue', 2, 'change'), history: {actor: 'blue', action: 'a', turn: 't'}};
    const {rows} = presentRows([played(card, 1, {...taken.history, role: 'action'}), taken], names, () => undefined);
    assert.deepEqual([rows.length, rows[0].display?.changes?.map(c => 'amount' in c && c.amount)], [1, expected]);
  }
});

test('History names the other cards that an action puts resources on, and Recap only adds them up', () => {
  const history = {actor: 'blue', action: 'a', turn: 't'};
  const root = played('Imported Nitrogen', 1, {...history, role: 'action', effects: []});
  const added = (ordinal: number, name: string, amount: number, card: string, more: object) =>
    ({...row('added ' + amount + ' Animal to ' + card, name === 'Luna' ? 'blue' : 'red', ordinal), history: more,
      text: name + ' added ' + amount + ' Animal to ' + card, parts: [{text: name + ' added ' + amount + ' Animal to '}, {text: card, card}]});
  const lines = [root, added(2, 'Luna', 1, 'Pets', history), added(3, 'Luna', 2, 'Fish', history), added(4, 'Luna', 1, 'Pets', history),
    added(5, 'Luna', 1, 'Imported Nitrogen', history), added(6, 'Sol', 1, 'Birds', {of: 'a'})];
  const show = (nameCards: boolean) => presentRows(lines, names, () => undefined, undefined, undefined, nameCards).rows
    .map(r => r.display?.changes?.map(c => c.kind === 'resource' ? [c.player, c.amount, c.on].filter(Boolean).join(' ') : c));
  assert.deepEqual(show(true), [['blue 2 Pets', 'blue 2 Fish', 'blue 1', 'red 1 Birds']]);
  assert.deepEqual(show(false), [['blue 5', 'red 1']]);
});

test('the names of your own cards join the public line before them and nothing else', () => {
  const bought = {...row('bought 2 card(s)', 'blue', 1), history: {actor: 'blue', paid: {megacredits: 6}}};
  const secret = {text: 'You bought Mine, Pets', actor: undefined, private: true, history: undefined,
    parts: [{text: 'You bought '}, {text: 'Mine', card: 'Mine'}, {text: ', '}, {text: 'Pets', card: 'Pets'}]};
  const own = {...bought, ...secret, ordinal: 2};
  const {rows} = presentRows([bought, own], names, () => undefined, 'blue');
  assert.deepEqual(rows.map(r => r.notes?.map(n => n.text)), [[secret.text]]);
  assert.equal(presentRows([{...bought, text: 'Luna bought 1 card(s)'}, own], names, () => undefined, 'blue').rows.length, 2);
  assert.equal(presentRows([own], names, () => undefined, 'blue').rows.length, 1);
});

test('your card names never join a purchase of another player', () => {
  const bought = {...row('bought 1 card(s)', 'red', 1), history: {actor: 'red'}};
  const own = {...bought, text: 'You bought Mine', actor: undefined, private: true, history: undefined, ordinal: 2,
    parts: [{text: 'You bought '}, {text: 'Mine', card: 'Mine'}]};
  assert.equal(presentRows([bought, own], names, () => undefined, 'blue').rows.length, 2);
  assert.equal(presentRows([bought, own], names, () => undefined, undefined, 'blue').rows.length, 2);
  const shared = {turn: 't', action: 'a'};
  const mine = {...row('bought 1 card(s)', 'blue', 2), history: {...shared, actor: 'blue'}};
  const theirs = played('Research', 1, {...shared, actor: 'red', role: 'action'});
  const {rows} = presentRows([theirs, mine, {...own, ordinal: 3}], names, () => undefined, 'blue');
  assert.ok(rows.every(r => r.display?.actor === 'blue' || !r.notes?.some(n => n.private)));
});

test('an amount that the totals of its action leave out keeps its line', () => {
  const history = {actor: 'blue', action: 'a', turn: 't'};
  const root = played('Research', 1, {...history, role: 'action', effects: [{kind: 'draw', player: 'blue', amount: 2}]});
  const rating = {...row('gained 1 TR from Research', 'blue', 2, 'change'), history: {...history, role: 'result' as const},
    parts: [{text: 'Luna gained 1 TR from '}, {text: 'Research', card: 'Research'}]};
  assert.equal(presentRows([root, rating], names, () => undefined).rows.length, 2);
  root.history!.effects!.push({kind: 'tr', player: 'blue', amount: 1});
  assert.equal(presentRows([root, rating], names, () => undefined).rows.length, 1);
});

test('gains and losses that cancel within an action add no line to it', () => {
  const history = {actor: 'blue', action: 'a', turn: 't'};
  const root = played('Nitrophilic Moss', 1, {...history, role: 'action', effects: []});
  const lines = [row('lost 2 plants', 'blue', 2, 'change'), row('gained 2 plants', 'blue', 3, 'change')];
  const show = (counted?: true) => presentRows([root, ...lines.map(line => ({...line, history: {...history, counted}}))], names, () => undefined).rows;
  assert.equal(show().length, 3, 'nothing says that the totals hold them');
  const rows = show(true);
  assert.equal(rows.length, 1);
  assert.deepEqual(rows[0].display?.changes, []);
});

test('a purchase that joins an action without totals keeps its price', () => {
  const history = {actor: 'blue', action: 'a', turn: 't'};
  const root = played('Inventors’ Guild', 1, {...history, role: 'action'});
  const {rows} = presentRows([root, {...row('bought 1 card(s)', 'blue', 2), history: {...history, paid: {megacredits: 3}}}], names, () => undefined);
  assert.deepEqual(rows.map(r => r.display?.changes), [[{kind: 'payment', player: 'blue', unit: 'megacredits', amount: -3},
    {kind: 'draw', player: 'blue', amount: 1}]]);
});

test('steps of the engine are not listed', () => {
  const steps = ['Generation 3', 'First player this generation is Luna', 'Final greenery placement', 'This game id was abc'];
  const entries = steps.map((text, i) => ({...row('', 'blue', i), text, actor: undefined}));
  assert.equal(presentRows([...entries, row('passed', 'blue', 9, 'pass')], names, () => undefined).rows.length, 1);
});

test('a World Government confirmation stays visible unless the action records that global change', () => {
  const history = {turn: 'turn', action: 'first', actor: 'blue'};
  const card = 'World Government Advisor';
  const root = {...row('used ' + card + ' action', 'blue', 1), history: {...history, role: 'action' as const},
    parts: [{text: 'Luna used '}, {text: card, card}, {text: ' action'}]};
  const oxygen = {...row('acted as World Government and increased oxygen level', 'blue', 2), history};
  const measured = {...root, history: {...root.history, effects: [{kind: 'global' as const, unit: 'oxygen' as const, amount: 1}]}};
  assert.equal(presentRows([root, oxygen], names, () => undefined).rows.length, 2);
  assert.equal(presentRows([measured, oxygen], names, () => undefined).rows.length, 1);
  assert.deepEqual(['increased oxygen level', 'increased temperature', 'placed an ocean']
    .map(step => summary(row('acted as World Government and ' + step, 'blue', 2), names)?.changes), [
    [{kind: 'global', unit: 'oxygen', amount: 1}], [{kind: 'global', unit: 'temperature', amount: 2}], [{kind: 'global', unit: 'oceans', amount: 1}],
  ]);
});

test('a bracketed price without payment metadata uses only the recorded resources', () => {
  const root = row('played Mine [ -2 steel -1 M€ ]', 'blue', 1, 'card');
  root.parts = [{text: 'Luna played '}, {text: 'Mine', card: 'Mine'}, {text: ' [ -2 steel -1 M€ ]'}];
  assert.deepEqual(summary(root, names)?.changes, [
    {kind: 'payment', player: 'blue', unit: 'steel', amount: -2},
    {kind: 'payment', player: 'blue', unit: 'megacredits', amount: -1},
  ]);
  assert.equal(summary({...root, history: {actor: 'blue', paid: {steel: 2, megacredits: 1}}}, names)?.changes, undefined);
  assert.equal(summary({...root, text: 'Luna played Fish'}, names), undefined);
});

test('recorded totals already include ocean, discard and zero-tag credits', () => {
  const history = {turn: 'turn', action: 'one', actor: 'blue'};
  const root = {...row('played Mine', 'blue', 1), history: {...history, role: 'action' as const,
    effects: [{kind: 'stock' as const, player: 'blue', unit: 'megacredits' as const, amount: 12}]},
  parts: [{text: 'Luna played '}, {text: 'Mine', card: 'Mine'}]};
  const ocean = {...row('gained 2 M€ from 1 ocean(s)', 'blue', 2), history};
  const discard = {...row('gained 6 M€ by discarding 3 cards', 'blue', 3), history};
  const tag = {...row('gained 4 M€ for playing Mine, which has no tags.', 'blue', 4), history,
    parts: [{text: 'Luna gained 4 M€ for playing '}, {text: 'Mine', card: 'Mine'}, {text: ', which has no tags.'}]};
  assert.equal(summary(discard, names)?.title, 'Discarded');
  assert.equal(summary(tag, names)?.title, 'No tags on');
  const {rows} = presentRows([root, ocean, discard, tag], names, () => undefined);
  assert.equal(rows.length, 1);
  assert.deepEqual(rows[0].display?.changes, [{kind: 'draw', player: 'blue', amount: -3}]);
  const afterViewerTrigger = {...ocean, ordinal: 3};
  assert.equal(presentRows([root, afterViewerTrigger], names, () => undefined).rows.length, 1);
  assert.equal(presentRows([afterViewerTrigger, root], names, () => undefined).rows.length, 1);
  assert.equal(presentRows([root, {...ocean, history: undefined}], names, () => undefined).rows.length, 2);
});

test('totals of one play never stand for a play with the same id that has none', () => {
  const history = {actor: 'blue', action: 'a', turn: 't', role: 'action' as const};
  const measured = played('Donation', 1, {...history, effects: [{kind: 'stock', player: 'blue', unit: 'plants', amount: 3}]});
  const bare = played('Biolab', 2, history);
  const gain = {...row('gained 2 plants', 'blue', 3, 'change'), history: {actor: 'blue', action: 'a', turn: 't'}};
  const {rows} = presentRows([measured, bare, gain], names, () => undefined);
  assert.deepEqual(rows.map(r => r.display?.changes ?? []), [[], [{kind: 'stock', player: 'blue', unit: 'plants', amount: 2}]]);
});

test('a card bought by an action that also drew one still shows', () => {
  const history = {actor: 'blue', action: 'a', turn: 't'};
  const root = played('Search For Life', 1, {...history, role: 'action', effects: [{kind: 'draw', player: 'blue', amount: 1}]});
  const {rows} = presentRows([root, {...row('bought 1 card(s)', 'blue', 2), history}], names, () => undefined);
  assert.deepEqual(rows.map(r => r.display?.changes), [[{kind: 'draw', player: 'blue', amount: 1}]]);
});

test('buying nothing is not an action', () => {
  assert.deepEqual(summary(row('bought 0 card(s)', 'blue', 1), names), {actor: 'blue', title: 'Bought no cards'});
  assert.deepEqual(summary(row('kept 0 project cards', 'blue', 1), names), {actor: 'blue', title: 'Kept no cards'});
});

test('a loss of card resources keeps its sentence when the owner is unknown', () => {
  const line = {...row('removed 1 Microbe from Vega\'s Tardigrades', 'blue', 1),
    parts: [{text: 'Luna removed 1 Microbe from Vega\'s '}, {text: 'Tardigrades', card: 'Tardigrades'}]};
  assert.equal(summary(line, names)?.changes, undefined);
});

test('a line without an id does not join an action that already has one', () => {
  const lines = [played('Lake Marineris', 1, {actor: 'blue'}), played('Biolab', 2, {actor: 'blue', action: 'a', turn: 't'}),
    {...row('gained 1 steel', 'blue', 3, 'change'), history: {actor: 'blue'}}];
  assert.equal(presentRows(lines, names, () => undefined).rows.length, 3);
});
