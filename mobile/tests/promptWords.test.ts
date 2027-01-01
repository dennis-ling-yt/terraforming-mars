import assert from 'node:assert/strict';
import {readdirSync, readFileSync} from 'node:fs';
import {test} from 'node:test';
import {fileURLToPath} from 'node:url';
import ts from 'typescript';
import type {PlayerView, Prompt} from '../src/game.ts';
import {activityText, plainWords, promptLabel, promptTitle} from '../src/promptWords.ts';
import {raw} from './rawPrompt.ts';

const server = fileURLToPath(new URL('../../src/server/', import.meta.url));
// The database, web addresses, and rules this app never turns on. A new folder is read until it is added here.
const off = new Set(['ares', 'automa', 'ceos', 'colonies', 'community', 'database', 'delta', 'moon', 'pathfinders', 'promo', 'routes', 'starwars', 'turmoil',
  'underworld', 'venusNext']);
const unused = /^(?:BuildColony|ChooseAlliedParty|ChoosePolicyBonus|ChoosePoliticalAgenda|Colonies|ColoniesHandler|CorrosiveRainDeferredAction|GiveColonyBonus|IncreaseColonyTrack|RemoveColonyFromGame|RemoveOceanTile|SelectCardDeferred|SelectColony|SelectClaimedUndergroundToken|SelectGlobalEvent)\.ts$/;
const prompt = (title: Prompt['title'], more: Partial<Prompt> = {}): Prompt => ({type: 'option', buttonLabel: 'Confirm', title, ...more});

// Fills in each value once as one and once as several.
function samples(node: ts.Node): Array<string> {
  if (ts.isStringLiteralLike(node)) return [node.text.replace(/\$\{\d+\}/g, 'Luna')];
  if (ts.isTemplateExpression(node)) return ['1', '3'].map(n => node.head.text + node.templateSpans.map(span =>
    (/count|amount|qty|quantity|length/i.test(span.expression.getText()) ? n : 'Microbe') + span.literal.text).join(''));
  if (ts.isCallExpression(node) && node.expression.getText() === 'message' && ts.isStringLiteralLike(node.arguments[0])) {
    const text = node.arguments[0].text;
    const values = [...node.arguments[1]?.getText().matchAll(/\)?\s*\.(\w+)\(/g) ?? []].map(match => match[1])
      .filter(name => ['number', 'string', 'rawString'].includes(name) || /^(?:player|card|cardName|award|milestone|tileType)$/.test(name));
    return ['1', '3'].map(n => text.replace(/\$\{(\d+)\}/g, (_, i) => values[i] === 'number' ? n : values[i] === 'string' ? 'plants' : 'Luna'));
  }
  return [];
}

function prompts() {
  const found: Array<{text: string; at: string; label: boolean}> = [];
  const add = (node: ts.Node | undefined, label: boolean) => {
    if (!node) return;
    const source = node.getSourceFile();
    const at = source.fileName.slice(server.length) + ':' + (source.getLineAndCharacterOfPosition(node.getStart()).line + 1);
    for (const text of samples(node)) found.push({text, at, label});
  };
  const visit = (node: ts.Node): void => {
    if (ts.isImportDeclaration(node)) return;
    if (ts.isNewExpression(node) && /Error$/.test(node.expression.getText())) return;
    if (ts.isCallExpression(node) && /(?:\.log|console\.\w+)$/.test(node.expression.getText())) return;
    if (ts.isNewExpression(node) && /^Select|Options?$/.test(node.expression.getText())) {
      const title = node.expression.getText() === 'SelectPlayer' ? 1 : 0;
      add(node.arguments?.[title], false);
      add(node.arguments?.[title + 1], true);
    } else if (ts.isCallExpression(node) && /\.set(?:Title|ButtonLabel)$/.test(node.expression.getText())) {
      add(node.arguments[0], node.expression.getText().endsWith('Label'));
    } else if ((ts.isPropertyAssignment(node) || ts.isPropertyDeclaration(node) || ts.isParameter(node)) &&
        /^(?:title|buttonLabel|initialActionText)$/.test(node.name.getText())) {
      add(node.initializer, !node.name.getText().startsWith('title'));
    } else if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
        /\b(?:title|buttonLabel|msg)$/.test(node.left.getText())) {
      add(node.right, node.left.getText().endsWith('Label'));
    } else if (!((ts.isCallExpression(node.parent) || ts.isNewExpression(node.parent)) &&
        /^(?:message|Select.+|.*Options?)$/.test(node.parent.expression.getText())) &&
        samples(node).some(text => /\s/.test(text) && raw.test(text))) {
      // Titles also travel through helpers, switches and constants.
      add(node, false);
    }
    ts.forEachChild(node, visit);
  };
  const read = (folder: string) => {
    for (const entry of readdirSync(folder, {withFileTypes: true})) {
      if (entry.isDirectory()) {
        if (!off.has(entry.name)) read(folder + entry.name + '/');
      } else if (entry.name.endsWith('.ts') && !unused.test(entry.name)) {
        const name = folder + entry.name;
        ts.forEachChild(ts.createSourceFile(name, readFileSync(name, 'utf8'), ts.ScriptTarget.Latest, true), visit);
      }
    }
  };
  read(server);
  read(fileURLToPath(new URL('../../src/common/inputs/', import.meta.url)));
  return found;
}

test('every prompt the engine can send with this app’s options reads as plain words', () => {
  const found = prompts();
  for (const known of ['Select card(s) to buy', 'Select how to pay for Luna action', 'Select card to remove 3 Microbe(s)',
    'Select corporation', 'Perform an action from a played card', 'Select space for city tile', 'Select a space with a steel or titanium bonus']) {
    assert.ok(found.some(({text}) => text === known), 'not read from the engine: ' + known);
  }
  const bad = found.flatMap(({text, at, label}) => {
    const shown = label ? promptLabel(prompt('Gain 1 plant', {buttonLabel: text})) : plainWords(text);
    return raw.test(shown) || !shown && text.trim() ? [at + ' · ' + text + ' → ' + shown] : [];
  });
  assert.deepEqual([...new Set(bad)], []);
});

test('titles take their amounts and names from the prompt, and an unknown one keeps its full text', () => {
  const number = (value: number) => ({type: 1, value});
  const text = (value: string) => ({type: 0, value});
  const loss = {message: 'Select player to decrease ${0} production by ${1} step(s)', data: [text('plants'), number(1)]};
  const add = {message: 'Select card to add ${0} ${1}', data: [number(1), text('resources')]};
  for (const [title, expected] of [
    [loss, 'Choose who loses 1 plant production'],
    [{...loss, data: [text('heat'), number(2)]}, 'Choose who loses 2 heat production'],
    [add, 'Add 1 resource to a card'],
    [{...add, data: [number(3), text('Microbe')]}, 'Add 3 microbes to a card'],
    [{message: 'Select how to pay for ${0} action', data: [text('Aquifer Pumping')]}, 'Aquifer Pumping'],
    [{message: 'Remove ${0} plants from ${1}', data: [number(1), text('Bo')]}, 'Remove 1 plant from Bo'],
    ['Select 11 cards to discard', 'Discard 11 cards'],
    ['Select a moon to paint. Then wait.', 'Select a moon to paint. Then wait.'],
    ['Paint 1 moon(s)', 'Paint 1 moon'],
    ['Paint 0 moon(s)', 'Paint 0 moon'],
    ['Select card to remove 2 Animal(s)', 'Remove up to 2 animals from a card'],
    ['Select card to remove 2 Floater(s)', 'Remove 2 floaters from a card'],
    ['Select either Tharsis Tholus, Ascraeus Mons, Pavonis Mons or Arsia Mons', 'Place Lava Flows on a volcano'],
  ] as const) {
    assert.equal(promptTitle(prompt(title as Prompt['title'])), expected);
  }
  const volcano = prompt('Select either Tharsis Tholus, Ascraeus Mons, Pavonis Mons or Arsia Mons', {type: 'space', buttonLabel: 'Place city'});
  assert.equal(promptTitle(volcano), 'Place city on a volcano');
  const buy = (names: Array<string>) => promptTitle(prompt('Select card(s) to buy', {type: 'card', cards: names.map(name => ({name}))}));
  assert.deepEqual([buy(['Mine']), buy(['Mine', 'Fish'])], ['Buy 1 card', 'Buy cards']);
});

test('a button names its move instead of the engine’s default', () => {
  const space = (title: string, buttonLabel = 'Save') => promptLabel(prompt(title, {type: 'space', buttonLabel}));
  assert.equal(space('Convert 8 plants into greenery'), 'Place greenery');
  assert.equal(space('Select space for Natural Preserve tile'), 'Place Natural Preserve');
  assert.equal(space('Select space adjacent to a city tile'), 'Place Industrial Center');
  assert.equal(space('Select space for claim'), 'Claim a space');
  assert.equal(space('Add an ocean'), 'Place ocean');
  assert.equal(space('Select a land space to place an ocean tile', 'Place ocean'), 'Place ocean');
  assert.equal(promptLabel(prompt('Do nothing')), 'Do nothing');
  assert.equal(promptLabel(prompt('steel', {buttonLabel: 'OK'})), 'Increase steel production 1 step');
  assert.equal(promptLabel(prompt('Gain 2 steel', {buttonLabel: 'OK'})), 'Gain 2 steel');
  assert.equal(promptLabel(prompt('')), 'Confirm');
});

test('an award payment names the award that was just funded', () => {
  const award = (name: string, color = 'red') => ({name, color, scores: []});
  const title = (awards: Array<object>, entries: Array<string> = [], incomplete = false) => promptTitle(
    prompt('Select how to pay for award', {type: 'payment'}),
    {color: 'red', game: {awards}, turnWindow: {incomplete, entries: entries.map(text => ({text}))}} as unknown as PlayerView);
  assert.equal(title([award('Banker'), award('Miner', 'blue')]), 'Fund Banker');
  const both = [award('Banker'), award('Miner')];
  assert.equal(title(both, ['Sol funded Banker award', 'Sol funded Miner award', 'Sol gained 1 TR']), 'Fund Miner');
  assert.equal(title(both), 'Fund an award');
  assert.equal(title(both, ['Sol funded Banker award'], true), 'Fund an award');
});

test('a log line without separate card names shows no engine marks', () => {
  assert.equal(activityText('luna used Power Plant:SP standard project'), 'luna used Power Plant standard project');
  assert.equal(activityText('Atlas · Hard CPU drew 1 card(s)'), 'Atlas drew 1 card');
});
