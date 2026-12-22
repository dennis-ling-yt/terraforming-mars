import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {test} from 'node:test';

const load = createRequire(import.meta.url);
const cards: Record<string, {type: string}> = load('../src/card-data.json');
const projects = ['City', 'Greenery', 'Aquifer', 'Power Plant:SP', 'Asteroid:SP', 'Sell Patents'];
const scenes = [
  'city',
  'dome',
  'rocket',
  'satellite',
  'asteroid',
  'planet',
  'forest',
  'farm',
  'wildlife',
  'microbe',
  'ocean',
  'mine',
  'factory',
  'solar',
  'reactor',
  'laboratory',
  'tower',
  'trade',
  'rover',
  'volcano',
  'glacier',
  'orbital',
  'wind',
];

test('each deck card and standard project has exactly one illustration', () => {
  // Loading the module also checks for duplicate assignments within or across groups.
  const subjects: Record<string, string> = load('../scripts/subjects.cjs');
  assert.equal(Object.keys(cards).length, 287);
  const expectedNames = [...Object.keys(cards), ...projects];
  assert.equal(new Set(expectedNames).size, 293);
  assert.deepEqual(Object.keys(subjects).sort(), expectedNames.sort());
  assert.deepEqual(new Set(Object.values(subjects)), new Set(scenes));
});

test('subject follows the scene even for cards with a different gameplay tag', () => {
  const subjects: Record<string, string> = load('../scripts/subjects.cjs');
  assert.equal(subjects['Ice Asteroid'], 'asteroid');
  assert.equal(subjects['Ice Cap Melting'], 'glacier');
  assert.equal(subjects['Ants'], 'wildlife');
  assert.equal(subjects['Lava Tube Settlement'], 'volcano');
  assert.equal(subjects['Dome Farming'], 'dome');
  assert.equal(subjects['Orbital Construction Yard'], 'orbital');
  assert.equal(subjects['Point Luna'], 'planet');
  assert.equal(subjects['Spire'], 'tower');
  assert.equal(subjects['Soil Bacteria'], 'microbe');
  assert.equal(subjects['Power Plant:SP'], subjects['Power Plant']);
  assert.equal(subjects['Asteroid:SP'], subjects['Asteroid']);
});

import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {boardIcons, tags, resources} from '../src/design.ts';

test('every illustration ships with the app as a distinct 800 × 400 image', () => {
  const manifest = readFileSync(new URL('../src/artwork.ts', import.meta.url), 'utf8');
  const seen = new Set<string>();
  const subjects = load('../scripts/subjects.cjs');
  for (const name of [...Object.keys(subjects), 'Mars Table']) {
    const id = createHash('sha256').update(name).digest('hex').slice(0, 12);
    const file = './art/' + id + '.png';
    assert.ok(manifest.includes(JSON.stringify(name) + ': require(' + JSON.stringify(file) + ')'), name);
    const image = readFileSync(new URL('../src/art/' + id + '.png', import.meta.url));
    assert.equal(image.readUInt32BE(0), 0x89504e47);
    assert.equal(image.readUInt32BE(16), 800);
    assert.equal(image.readUInt32BE(20), 400);
    const digest = createHash('sha256').update(image).digest('hex');
    assert.ok(!seen.has(digest), name);
    seen.add(digest);
  }
});
test('the shared symbol dictionary covers every deck tag and all six stocks', () => {
  const deck: Record<string, {tags: string[]}> = load('../src/card-data.json');
  assert.deepEqual(
    new Set(Object.values(deck).flatMap((card) => card.tags)),
    new Set(Object.keys(tags)),
  );
  assert.deepEqual(Object.keys(resources), [
    'megacredits',
    'steel',
    'titanium',
    'plants',
    'energy',
    'heat',
  ]);
  for (const symbol of [...Object.values(tags), ...Object.values(resources)]) {
    assert.ok(symbol.icon && symbol.label && symbol.color);
  }
});

test('game symbols distinguish card tags, map spaces and resources', () => {
  assert.equal(tags.microbe.icon, 'microbe-cell');
  assert.equal(tags.jovian.icon, 'jovian-bands');
  assert.equal(new Set(Object.values(tags).map(({icon}) => icon)).size, Object.keys(tags).length);
  assert.equal(resources.steel.icon, 'steel-tools');
  assert.equal(resources.megacredits.icon, 'banknote');
  assert.deepEqual(boardIcons, {volcanic: 'volcano', ocean: 'ocean-wave', card: 'playing-card'});
  assert.equal(resources.titanium.icon, 'titanium-plate');
  assert.equal(tags.building.icon, resources.steel.icon);
  assert.equal(tags.space.icon, 'rocket');
  assert.equal(new Set(Object.values(resources).map(({icon}) => icon)).size, 6);
});
