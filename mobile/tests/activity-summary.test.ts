import {test} from 'node:test';
import assert from 'node:assert/strict';
import {opponents, presentRows, summary} from '../src/activitySummary.ts';
import type {PlayerView, TurnEntry} from '../src/game.ts';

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

test('short action wording retains recorded quantities without supplying a price', () => {
  assert.equal(summary(row('bought 1 card(s)', 'blue', 1), names)?.title, 'Bought a card');
  assert.equal(summary(row('bought 3 card(s)', 'blue', 1), names)?.title, 'Bought cards');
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

test('a rival gain stays until its exact measured source is visible in the same feed', () => {
  const root = {...row('played Noctis City', 'blue', 1, 'card'), parts: [
    {text: 'Luna played '}, {text: 'Noctis City', card: 'Noctis City'},
  ], history: {actor: 'blue', turn: 't', action: 'a', role: 'action' as const, effects: [
    {kind: 'production' as const, player: 'red', unit: 'megacredits' as const, amount: 1},
    {kind: 'stock' as const, player: 'red', unit: 'megacredits' as const, amount: 2},
  ]}};
  const gain = {...row('gained 2 M€', 'red', 2, 'change'), history: {coveredBy: 'a'}};
  const production = {...gain, text: 'Sol gained 1 M€ production', ordinal: 3};
  function list(entries: TurnEntry[], viewer?: string) {
    return presentRows(entries, names, () => undefined, viewer).rows.map(r => r.text);
  }
  assert.deepEqual(list([root, gain, production]), [root.text]);
  assert.deepEqual(list([gain]), [gain.text]);
  assert.deepEqual(list([root, gain], 'blue'), [root.text, gain.text]);
  assert.deepEqual(list([root, gain, gain]), [root.text, gain.text]);
  for (const extra of [
    {history: undefined}, {history: {actor: 'red', coveredBy: 'b'}}, {text: 'Sol gained 2 steel'},
    {text: 'Sol gained 2 M€ production'}, {text: 'Sol gained 1 M€'}, {private: true},
  ]) assert.equal(list([root, {...gain, ...extra}]).length, 2);
  for (const extra of [{private: true}, {history: {...root.history, effects: []}}, {text: 'Unreadable'}]) {
    assert.equal(list([{...root, ...extra}, gain]).length, 2);
  }
});

test('only a confirmed source can take a card resource and no passive gain becomes a new play', () => {
  const history = {actor: 'blue', action: 'hand', turn: 'turn'};
  const root = {...row('used Regolith Eaters action', 'blue', 1), history: {...history, role: 'action' as const},
    parts: [{text: 'Luna used '}, {text: 'Regolith Eaters', card: 'Regolith Eaters'}, {text: ' action'}]};
  const effects = ['Pets', 'Ecological Zone'].map((card, i) => ({
    ...row('added 1 Animal to ' + card, 'blue', i + 2), history, parts: [{text: 'Luna added 1 Animal to '}, {text: card, card}],
  }));
  const {rows} = presentRows([root, ...effects], names, () => undefined);
  assert.deepEqual(rows.map(r => r.display?.card), ['Regolith Eaters', 'Pets', 'Ecological Zone']);
  assert.equal(rows.filter(r => r.display?.play).length, 1);
  assert.equal(rows[0].display?.changes, undefined);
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
  assert.equal(summary(discard, names)?.title, 'Discarded 3 cards');
  assert.equal(summary(tag, names)?.title, 'No tags on');
  assert.equal(presentRows([root, ocean, discard, tag], names, () => undefined).rows.length, 1);
  const afterViewerTrigger = {...ocean, ordinal: 3};
  assert.equal(presentRows([root, afterViewerTrigger], names, () => undefined).rows.length, 1);
  assert.equal(presentRows([afterViewerTrigger, root], names, () => undefined).rows.length, 2);
  assert.equal(presentRows([root, {...ocean, history: undefined}], names, () => undefined).rows.length, 2);
});
