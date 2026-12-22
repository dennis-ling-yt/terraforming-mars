import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {existsSync, readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {test} from 'node:test';
import {cardWidths, fitName} from '../src/cardGuide.ts';
import {boardIcons, largeCard, resources, smallCard, tags} from '../src/design.ts';
import type {Face, Icon, Info, Production} from '../src/cards.ts';

const load = createRequire(import.meta.url);
const cards: Record<string, Info & {face: Face; w: number[]}> = load('../src/card-data.json');

test('all 287 cards have a type, a face and one width per uppercase name piece', () => {
  assert.equal(Object.keys(cards).length, 287);
  for (const [name, card] of Object.entries(cards)) {
    assert.ok(card.type, name);
    assert.ok(card.face, name);
    assert.equal(card.w.length, name.toUpperCase().split(/ |(?<=-)/).length, name);
    assert.ok(card.w.every((width) => Number.isFinite(width) && width > 0), name);
  }
  assert.deepEqual(cards['Extreme-Cold Fungus'].w, [4.677, 2.434, 3.708]);
});

test('faces contain only printable fields, known symbols and short labels', () => {
  const {art} = load('../scripts/board-art.cjs');
  const labels = new Set<string>();
  const tags = new Set<string>();
  const use = (key: string) => assert.ok(Object.hasOwn(art, key), key);
  function fields(value: object, allowed: string) {
    assert.ok(value && typeof value === 'object' && !Array.isArray(value));
    for (const [key, v] of Object.entries(value)) {
      assert.ok(allowed.split(' ').includes(key), key);
      if (['req', 'fx', 'out'].includes(key)) assert.ok(Array.isArray(v), key);
      if (['any', 'no', 'max', 'or', 'star', 'once'].includes(key)) assert.equal(v, true, key);
      if (['i', 's', 't', 'tag', 'x'].includes(key)) assert.equal(typeof v, 'string', key);
      if (key === 'n') assert.ok(Number.isFinite(v));
    }
  }
  function production(box: Production) {
    fields(box, 'm p star');
    use('production box');
    if (box.star) use('*');
    box.m.forEach(row);
    box.p.forEach(row);
  }
  function icon(a: Icon) {
    if ('i' in a) {
      fields(a, 'i n any tag x no');
      use(a.i);
      if (a.i === 'greenery' && a.tag === 'oxygen') use('greenery^oxygen');
      else if (a.tag !== undefined) use('badge:' + a.tag);
    } else if ('s' in a) {
      fields(a, 's');
      use(a.s);
    } else if ('t' in a) {
      fields(a, 't');
      labels.add(a.t);
    } else {
      fields(a, 'box');
      production(a.box);
    }
  }
  function row(icons: Icon[]) {
    icons.forEach(icon);
  }
  for (const {face, resourceType, tags: printed} of Object.values(cards)) {
    for (const tag of printed) tags.add(tag);
    if (resourceType) use('res-' + resourceType.toLowerCase());
    fields(face, 'req fx prod out vp');
    face.req?.forEach((req) => {
      fields(req, 'i n max any prod');
      use(req.i);
      assert.ok(Number.isFinite(req.n));
      if (req.prod !== undefined) {
        assert.equal(req.prod, true);
        use('production box');
      }
    });
    face.fx?.forEach((fx) => {
      fields(fx, 'c d r or');
      assert.ok(fx.d === '->' || fx.d === ':');
      row(fx.c);
      use(fx.d);
      row(fx.r);
      if (fx.or) use('OR');
    });
    if (face.prod !== undefined) production(face.prod);
    face.out?.forEach(row);
    const vp = face.vp;
    if (typeof vp === 'object') {
      fields(vp, 'points per item star once');
      assert.ok(Number.isFinite(vp.points) && Number.isFinite(vp.per));
      icon(vp.item);
      if (vp.star) use('*');
    } else if (vp !== undefined) assert.ok(Number.isFinite(vp));
  }
  assert.equal(tags.size, 11);
  for (const tag of [...tags, 'event']) use('tag-' + tag);
  for (const key of [
    'titanium', 'steel', 'plants', 'cards', 'heat', 'oceans', 'megacredits', 'res-animal', 'res-microbe', 'energy',
  ]) use(key);
  for (const word of ['VP', 'Prelude', 'Award', 'Ignore global requirements']) labels.delete(word);
  assert.deepEqual(labels, new Set([
    '+/- 2', '-3', 'ACTION:', 'Awards and Milestones', 'Copy A', 'Global requirements',
    'Opponents may not remove your', 'Standard Project', 'Standard projects', 'X', 'next card', 'steal', 'x',
  ]));
});

for (const [name, word] of [
  ['Vitor', 'VP'],
  ['Vitor', 'Award'],
  ['Valley Trust', 'Prelude'],
  ['Ecology Experts', 'Ignore global requirements'],
]) {
  test(name + ' prints the word ' + word, () => assert.ok(JSON.stringify(cards[name].face).includes(JSON.stringify({t: word}))));
}

test('every board image, backdrop and font ships with a literal require', () => {
  type Asset = {file: string; sources: string[]; size?: number; width?: number; height?: number};
  const {art}: {art: Record<string, 'drawn in code' | Asset>} = load('../scripts/board-art.cjs');
  assert.deepEqual(art.font, {file: 'Prototype.ttf', sources: ['Prototype.ttf']});
  assert.deepEqual(art.backdrop, {file: 'stars.png', sources: ['stars.jpg'], width: 444, height: 794});
  const manifest = readFileSync(new URL('../src/boardArt.ts', import.meta.url), 'utf8');
  for (const [key, entry] of Object.entries(art)) {
    if (entry === 'drawn in code') continue;
    assert.ok(entry.sources.length, key);
    const file = './art/board/' + entry.file;
    assert.ok(manifest.includes(JSON.stringify(key) + ': require(' + JSON.stringify(file) + ')'), key);
    const bytes = readFileSync(new URL('../src/' + file, import.meta.url));
    if (file.endsWith('.png')) {
      const [width, height] = [bytes.readUInt32BE(16), bytes.readUInt32BE(20)];
      assert.equal(bytes.readUInt32BE(0), 0x89504e47, key);
      if (entry.size) assert.equal(Math.max(width, height), entry.size * 3, key);
      else assert.deepEqual([width, height], [entry.width, entry.height], key);
    } else {
      assert.deepEqual(bytes, readFileSync(new URL('../../assets/' + entry.sources[0], import.meta.url)));
    }
  }
});

test('the app loads exactly the drawn images, and no two are the same', () => {
  const {art}: {art: Record<string, 'drawn in code' | {file: string; sources: string[]}>} = load('../scripts/board-art.cjs');
  const manifest = readFileSync(new URL('../src/boardArt.ts', import.meta.url), 'utf8');
  const drawn = Object.entries(art).flatMap(([key, entry]) => entry === 'drawn in code' ? [] : [[key, './art/board/' + entry.file]]);
  assert.deepEqual([...manifest.matchAll(/"([^"]+)": require\("([^"]+)"\)/g)].map(match => [match[1], match[2]]).sort(), drawn.sort());
  const seen = new Map<string, string>();
  for (const file of new Set(drawn.map(entry => entry[1]))) {
    const hash = createHash('sha256').update(readFileSync(new URL('../src/' + file, import.meta.url))).digest('hex');
    assert.equal(seen.get(hash), undefined, file);
    seen.set(hash, file);
  }
  for (const [key, source] of [['steel', 'steel'], ['titanium', 'titanium'], ['plants', 'plant'], ['energy', 'power'], ['heat', 'heat']]) {
    const entry = art[key];
    assert.ok(typeof entry === 'object');
    assert.deepEqual(entry.sources, ['resources/' + source + '.png']);
  }
});

test('the map takes its symbols from the shared icons', () => {
  assert.deepEqual(boardIcons, {volcanic: 'volcano', ocean: 'oceans', card: 'cards'});
  const map = readFileSync(new URL('../src/PlayMap.tsx', import.meta.url), 'utf8');
  const symbols = /const symbols: GameGlyph\[\] = \[([^\]]+)\]/.exec(map)?.[1].match(/[^\s,]+/g);
  assert.deepEqual(symbols, [
    'resources.titanium.icon', 'resources.steel.icon', 'resources.plants.icon', 'boardIcons.card', 'resources.heat.icon',
    'boardIcons.ocean', 'resources.megacredits.icon', "'res-animal'", "'res-microbe'", 'resources.energy.icon',
  ]);
});

const examples: Record<string, Record<string, Face>> = {
  'basic faces': {
    'AI Central': {
      req: [{i: 'tag-science', n: 3}],
      fx: [{c: [], d: '->', r: [{i: 'cards', n: 2}]}],
      prod: {m: [[{i: 'energy'}]], p: []},
      vp: 1,
    },
    'Open City': {
      req: [{i: 'oxygen', n: 12}],
      prod: {m: [[{i: 'energy'}]], p: [[{i: 'megacredits', n: 4}]]},
      out: [[{i: 'city'}, {i: 'plants', n: 2}]],
      vp: 1,
    },
    'Regolith Eaters': {
      fx: [
        {c: [], d: '->', r: [{i: 'res-microbe'}], or: true},
        {c: [{i: 'res-microbe', n: 2}], d: '->', r: [{i: 'oxygen'}]},
      ],
    },
    'Ecoline': {
      fx: [{c: [{i: 'plants', n: 7}], d: '->', r: [{i: 'greenery', tag: 'oxygen'}]}],
      prod: {m: [], p: [[{i: 'plants', n: 2}]]},
      out: [[{i: 'megacredits', n: 36}, {i: 'plants', n: 3}]],
    },
    'Loan': {prod: {m: [[{i: 'megacredits', n: 2}]], p: []}, out: [[{i: 'megacredits', n: 30}]]},
    'Herbivores': {
      req: [{i: 'oxygen', n: 8}],
      fx: [{c: [{i: 'greenery'}], d: ':', r: [{i: 'res-animal'}]}],
      prod: {m: [[{i: 'plants', any: true}]], p: []},
      out: [[{i: 'res-animal'}]],
      vp: {points: 1, per: 2, item: {i: 'res-animal'}},
    },
  },
  'second tags': {
    'Experimental Forest': {out: [[{i: 'greenery', tag: 'oxygen'}, {i: 'cards', n: 2, tag: 'plant'}]]},
    'Soil Bacteria': {
      fx: [{c: [{i: 'tag-plant'}, {s: '/'}, {i: 'tag-microbe'}], d: ':', r: [{i: 'plants'}]}],
      out: [[{i: 'cards', n: 2, tag: 'microbe'}, {i: 'plants', n: 3}]],
    },
    'Acquired Space Agency': {out: [[{i: 'titanium', n: 6}], [{i: 'cards', n: 2, tag: 'space'}]]},
    'Sagitta Frontier Services': {
      fx: [
        {c: [{i: 'no_tags'}], d: ':', r: [{i: 'megacredits', n: 4}]},
        {c: [{i: 'empty_tag'}, {s: '*'}], d: ':', r: [{i: 'megacredits', n: 1}]},
      ],
      prod: {m: [], p: [[{i: 'energy'}, {i: 'megacredits', n: 2}]]},
      out: [[{i: 'megacredits', n: 31}, {i: 'cards', tag: 'no_tags'}]],
    },
    'Nobel Prize': {out: [[{i: 'megacredits', n: 5}, {i: 'cards', n: 2, tag: 'req'}]], vp: 2},
  },
  'production in a trigger': {
    'Suitable Infrastructure': {
      fx: [{c: [{box: {m: [], p: [[{i: 'wild'}]]}}, {s: '*'}], d: ':', r: [{i: 'megacredits', n: 2}]}],
      out: [[{i: 'steel', n: 5}]],
    },
  },
  'sign scope': {
    'Biosphere Support': {prod: {m: [[{i: 'megacredits', n: 1}]], p: [[{i: 'plants', n: 2}]]}},
    'Livestock': {
      req: [{i: 'oxygen', n: 9}],
      fx: [{c: [], d: '->', r: [{i: 'res-animal'}]}],
      prod: {m: [[{i: 'plants'}]], p: [[{i: 'megacredits', n: 2}]]},
      vp: {points: 1, per: 1, item: {i: 'res-animal'}},
    },
  },
  'printed production rows': {
    'Farming': {
      req: [{i: 'temperature', n: 4}],
      prod: {m: [], p: [[{i: 'megacredits', n: 2}], [{i: 'plants', n: 2}]]},
      out: [[{i: 'plants', n: 2}]],
      vp: 2,
    },
    'Society Support': {prod: {m: [[{i: 'megacredits', n: 1}]], p: [[{i: 'plants'}], [{i: 'energy'}, {i: 'heat'}]]}},
    'Nitrogen-Rich Asteroid': {
      prod: {m: [], p: [[{i: 'plants'}, {s: 'OR'}], [{i: 'tag-plant', n: 3}, {s: ':'}, {i: 'plants', n: 4}]]},
      out: [[{i: 'tr', n: 2}, {i: 'temperature'}]],
    },
  },
  'star after production': {
    'Mining Rights': {
      prod: {m: [], p: [[{i: 'steel'}, {s: 'OR'}, {i: 'titanium'}]], star: true},
      out: [[{i: 'tile-mining-rights'}, {s: '*'}]],
    },
  },
  'labels and output rows': {
    'Robotic Workforce': {prod: {m: [], p: [[{i: 'tag-building'}]]}, out: [[{t: 'Copy A'}]]},
    'Hired Raiders': {
      out: [
        [{t: 'steal'}, {i: 'steel', n: 2, any: true}],
        [{s: 'OR'}],
        [{t: 'steal'}, {i: 'megacredits', n: 3, any: true}],
      ],
    },
  },
  'empty action result': {
    'Board of Directors': {fx: [{c: [{t: 'ACTION:'}], d: '->', r: []}], out: [[{i: 'res-director', n: 4}]]},
  },
  'indirect production': {
    'Industrial Complex': {prod: {m: [], p: [[{i: 'one'}]], star: true}, out: [[{i: 'megacredits', n: -18}]]},
    'Huge Asteroid': {out: [[{i: 'temperature', n: 3}], [{i: 'megacredits', n: -5}]]},
  },
  'alternatives across rows': {
    'Imported Hydrogen': {
      out: [
        [
          {i: 'plants', n: 3},
          {s: 'OR'},
          {i: 'res-microbe', n: 3},
          {s: '*'},
          {s: 'OR'},
          {i: 'res-animal', n: 2},
          {s: '*'},
        ],
        [{i: 'oceans'}],
      ],
    },
  },
  'empty action omitted': {
    'Business Network': {prod: {m: [[{i: 'megacredits', n: 1}]], p: []}},
  },
  'text inside an icon': {
    'Helion': {
      fx: [{c: [], d: ':', r: [{t: 'x'}, {i: 'heat'}, {s: '='}, {i: 'megacredits', x: 'x'}]}],
      prod: {m: [], p: [[{i: 'heat', n: 3}]]},
      out: [[{i: 'megacredits', n: 42}]],
    },
  },
  'crossed out icon': {
    'Preservation Program': {fx: [{c: [], d: ':', r: [{i: 'tr', no: true}]}], out: [[{i: 'tr', n: 5}]]},
  },
  'negative amounts': {
    'Indentured Workers': {fx: [{c: [{t: 'next card'}], d: ':', r: [{i: 'megacredits', n: -8}]}], vp: -1},
  },
  'overrides': {
    'Viral Enhancers': {
      fx: [
        {
          c: [{i: 'tag-plant'}, {s: '/'}, {i: 'tag-microbe'}, {s: '/'}, {i: 'tag-animal'}],
          d: ':',
          r: [
            {i: 'plants'},
            {s: '/'},
            {i: 'res-microbe'},
            {s: '*'},
            {s: '/'},
            {i: 'res-animal'},
            {s: '*'},
          ],
        },
      ],
    },
    'Olympus Conference': {
      fx: [
        {
          c: [{i: 'tag-science'}],
          d: ':',
          r: [{i: 'res-science'}, {s: 'OR'}, {s: '-'}, {i: 'res-science'}, {s: '+'}, {i: 'cards'}],
        },
      ],
      vp: 1,
    },
    'Tharsis Republic': {
      fx: [
        {
          c: [{i: 'city', any: true}, {s: '*'}],
          d: ':',
          r: [{box: {m: [], p: [[{i: 'megacredits', n: 1}]]}}],
        },
        {c: [{i: 'city'}], d: ':', r: [{i: 'megacredits', n: 3}]},
      ],
      out: [[{i: 'megacredits', n: 40}, {i: 'city'}]],
    },
    'Insulation': {prod: {m: [[{t: 'X'}, {i: 'heat'}]], p: [[{i: 'megacredits', x: 'x'}]]}},
  },
  'requirements': {
    'Advanced Ecosystems': {req: [{i: 'tag-plant', n: 1}, {i: 'tag-animal', n: 1}, {i: 'tag-microbe', n: 1}], vp: 3},
    'Fusion Power': {req: [{i: 'tag-power', n: 2}], prod: {m: [], p: [[{i: 'energy', n: 3}]]}},
    'Rad-Suits': {req: [{i: 'city', n: 2, any: true}], prod: {m: [], p: [[{i: 'megacredits', n: 1}]]}, vp: 1},
    'Asteroid Mining Consortium': {
      req: [{i: 'titanium', n: 1, prod: true}],
      prod: {m: [[{i: 'titanium', any: true}]], p: [[{i: 'titanium'}]]},
      vp: 1,
    },
    'Search For Life': {
      req: [{i: 'oxygen', n: 6, max: true}],
      fx: [
        {
          c: [{i: 'megacredits', n: 1}],
          d: '->',
          r: [{i: 'tag-microbe'}, {s: '*'}, {s: ':'}, {i: 'res-science'}],
        },
      ],
      vp: {points: 3, per: 3, item: {i: 'res-science'}, once: true},
    },
    'Artificial Lake': {req: [{i: 'temperature', n: -6}], out: [[{i: 'oceans'}, {s: '*'}]], vp: 1},
    'Algae': {req: [{i: 'oceans', n: 5}], prod: {m: [], p: [[{i: 'plants', n: 2}]]}, out: [[{i: 'plants'}]]},
    'Ecological Zone': {
      req: [{i: 'greenery', n: 1}],
      fx: [{c: [{i: 'tag-animal'}, {s: '/'}, {i: 'tag-plant'}], d: ':', r: [{i: 'res-animal'}]}],
      out: [[{i: 'tile-ecological-zone'}, {s: '*'}]],
      vp: {points: 1, per: 2, item: {i: 'res-animal'}},
    },
  },
  'points': {
    'Capital': {
      req: [{i: 'oceans', n: 4}],
      prod: {m: [[{i: 'energy', n: 2}]], p: [[{i: 'megacredits', n: 5}]]},
      out: [[{i: 'tile-capital'}]],
      vp: {points: 1, per: 1, item: {i: 'oceans'}, star: true},
    },
    'Immigration Shuttles': {
      prod: {m: [], p: [[{i: 'megacredits', n: 5}]]},
      vp: {points: 1, per: 3, item: {i: 'city', any: true}},
    },
  },
};

for (const [rule, group] of Object.entries(examples)) {
  for (const [name, expected] of Object.entries(group)) {
    test(rule + ' on ' + name, () => assert.deepEqual(cards[name].face, expected));
  }
}

type Outcomes = Record<string, Record<string, number>>;
const {projects, preludes, corporations}: Record<string, Outcomes> = load('./qa-cards-outcomes.cjs');

test('printed production matches the engine for both the player and rivals', () => {
  const resources: Record<string, string> = {
    megacredit: 'megacredits', steel: 'steel', titanium: 'titanium', plant: 'plants', energy: 'energy', heat: 'heat',
  };
  const outcomes = {...projects, ...preludes, ...corporations};
  assert.deepEqual(Object.keys(outcomes).sort(), Object.keys(cards).sort());
  const differences: string[] = [];
  for (const [name, changes] of Object.entries(outcomes)) {
    const {prod} = cards[name].face;
    for (const [field, delta] of Object.entries(changes)) {
      const match = /^(rival)?(megacredit|steel|titanium|plant|energy|heat)Production$/i.exec(field);
      if (!match || !delta) continue;
      const resource = resources[match[2].toLowerCase()];
      const side = delta < 0 ? 'm' : 'p';
      const amount = prod?.[side].flat().reduce((sum, a) =>
        'i' in a && a.i === resource && !!a.any === !!match[1] ? sum + (a.n ?? 1) : sum, 0);
      const variable = prod?.star || (prod && [...prod.m, ...prod.p].flat().some((a) =>
        ('s' in a && ['/', 'OR', ':'].includes(a.s)) || 't' in a || 'x' in a ||
        ('i' in a && ['wild', 'one'].includes(a.i))));
      if (!amount) differences.push(name + ' ' + field);
      else if (!variable) {

        // Immigrant City's own effect returns one step of the two it spends.
        const returned = name === 'Immigrant City' && field === 'megacreditProduction' ? 1 : 0;
        assert.equal(amount, Math.abs(delta) + returned, name + ' ' + field);
      }
    }
  }
  assert.deepEqual(differences.sort(), [
    'Huge Asteroid heatProduction',
    ...Object.keys(resources).map((key) => 'Industrial Complex ' + key + 'Production'),
    'Robotic Workforce energyProduction',
    'Saturn Systems megacreditProduction',
  ].sort());
});

test('plain project points match the engine except for resources scored on other cards', () => {
  const differences: string[] = [];
  for (const [name, change] of Object.entries(projects)) {
    const {vp} = cards[name].face;
    if (typeof vp !== 'object' && (vp ?? 0) !== (change.vp ?? 0)) differences.push(name);
  }
  assert.deepEqual(differences.sort(), ["CEO's Favorite Project", 'Eos Chasma National Park', 'Imported Nitrogen']);
});

const engine = new URL('../../src/genfiles/cards.json', import.meta.url);
const built = existsSync(engine);
type EngineCard = {name: string; module: string; type: string; compatibility: string[]};
const source: EngineCard[] = built ? JSON.parse(readFileSync(engine, 'utf8')) : [];
const deck = source.filter((card) =>
  ['base', 'corpera', 'prelude', 'prelude2'].includes(card.module) && !card.compatibility.length &&
  !card.type.startsWith('standard_') && card.name !== 'Beginner Corporation');
const byName = new Map(deck.map((card) => [card.name, card]));

test('faces match the current engine and its printed rows', {skip: !built}, () => {
  const {face, lost, nameWidths} = load('../scripts/face.cjs');
  assert.deepEqual(deck.map((card) => card.name).sort(), Object.keys(cards).sort());
  assert.deepEqual(nameWidths('M W'), [0.832, 0.877]);
  for (const original of deck) {
    const {name} = original;
    const result = face(original);
    assert.equal(lost(original, result), undefined, name);
    assert.deepEqual(result, cards[name].face, name);
    assert.deepEqual(nameWidths(name), cards[name].w, name);
  }
});

const mutations: [string, string, (f: Face) => void][] = [
  ['Space Station', 'discount sign flipped', (f) => { f.fx![0].r[0] = {i: 'megacredits', n: 2}; }],
  ['Ironworks', 'arrow changed to a colon', (f) => { f.fx![0].d = ':'; }],
  ['Peroxide Power', 'loss moved to the gains', (f) => { f.prod!.p.unshift(f.prod!.m.pop()!); }],
  ['Mining Expedition', 'output rows joined', (f) => { f.out = [f.out!.flat()]; }],
  ['Artificial Lake', 'requirement removed', (f) => { delete f.req; }],
  ['Birds', 'points denominator changed', (f) => { if (typeof f.vp === 'object') f.vp.per = 2; }],
  ['Tardigrades', 'points removed', (f) => { delete f.vp; }],
  ['Industrial Center', 'box removed from action', (f) => { f.fx![0].r = []; }],
  ['Open City', 'icon removed', (f) => { f.out![0].pop(); }],
  ['Open City', 'amount changed', (f) => { f.prod!.p[0][0] = {i: 'megacredits', n: 3}; }],
  ['Hackers', 'outline removed', (f) => { Reflect.deleteProperty(f.prod!.m[0][1], 'any'); }],
  ['Farming', 'gain rows joined', (f) => { f.prod!.p = [f.prod!.p.flat()]; }],
  ['Nitrogen-Rich Asteroid', 'row break after OR removed', (f) => { f.prod!.p = [f.prod!.p.flat()]; }],
  ['Mining Rights', 'star after the box removed', (f) => { delete f.prod!.star; }],
  ['Imported Hydrogen', 'pieces reordered', (f) => { f.out![0].reverse(); }],
  ['Imported Hydrogen', 'rows swapped', (f) => { f.out!.reverse(); }],
  ['Rad-Suits', 'all players mark removed', (f) => { delete f.req![0].any; }],
  ['Dust Seals', 'maximum changed to minimum', (f) => { delete f.req![0].max; }],
  ['Search For Life', 'once removed', (f) => { if (typeof f.vp === 'object') delete f.vp.once; }],
  ['Capital', 'points star removed', (f) => { if (typeof f.vp === 'object') delete f.vp.star; }],
  ['Experimental Forest', 'second tag removed', (f) => { Reflect.deleteProperty(f.out![0][1], 'tag'); }],
  ['Preservation Program', 'cross removed', (f) => { Reflect.deleteProperty(f.fx![0].r[0], 'no'); }],
  ['Insulation', 'requirement invented', (f) => { f.req = [{i: 'oceans', n: 3}]; }],
];
for (const [name, change, mutate] of mutations) {
  test('lost detects ' + change + ' on ' + name, {skip: !built}, () => {
    const {lost} = load('../scripts/face.cjs');
    const original = byName.get(name);
    const copy = structuredClone(cards[name].face);
    assert.equal(lost(original, copy), undefined);
    mutate(copy);
    assert.ok(lost(original, copy));
  });
}

// The app draws these four by hand. Review the drawing in face.cjs when the engine's print changes.
test('the hand-drawn cards still match the print they were drawn from', {skip: !built}, () => {
  const print = (name: string) => createHash('sha256')
    .update(JSON.stringify((byName.get(name) as {metadata?: {renderData?: unknown}}).metadata?.renderData)).digest('hex').slice(0, 12);
  assert.deepEqual(['Viral Enhancers', 'Olympus Conference', 'Tharsis Republic', 'Insulation'].map(print),
    ['c8d66033e8fd', '9a0e79070c96', '57e4032ec811', '09ed415f47c4']);
});

test('missing or empty printed rows have an empty face', () => {
  const {face} = load('../scripts/face.cjs');
  assert.deepEqual(face({name: 'Fixture', metadata: {}}), {});
  assert.deepEqual(face({name: 'Fixture', metadata: {renderData: {rows: [[], [null, 'text']]}}}), {});
});

test('unsupported print data reports the card and the problem', () => {
  const {face} = load('../scripts/face.cjs');
  const {checkArt} = load('../scripts/board-art.cjs');
  const print = (...nodes: object[]) => face({name: 'Fixture', metadata: {renderData: {rows: [nodes]}}});
  const box = {is: 'production-box', rows: [[]]};
  const text = {is: 'item', type: 'text', text: '-X', size: 'M'};
  const heat = {is: 'item', type: 'heat', amount: 1};
  assert.throws(() => print({is: 'symbol', type: '%'}), /Fixture: unknown symbol/);
  assert.throws(() => print({is: 'tile', tile: 99}), /Fixture: unknown tile/);
  assert.throws(() => print({is: 'colony'}), /Fixture: unknown node/);
  assert.throws(() => face({name: 'Fixture', metadata: {}, requirements: [{venus: 4}]}), /Fixture: unknown requirement/);
  assert.throws(() => print(box, box), /Fixture: two production boxes/);
  assert.throws(() => print({...box, rows: [[text, heat]]}), /Fixture: text inside a production box/);
  assert.throws(() => print({is: 'effect', rows: [[], []]}), /Fixture: effect with 2 rows/);
  assert.throws(() => print({is: 'effect', rows: [[], [{is: 'symbol', type: '+'}], []]}), /Fixture: unknown delimiter/);
  assert.throws(() => print({is: 'corp-box-effect', rows: [[heat]]}), /Fixture: heat in a corporation box/);
  assert.throws(() => checkArt('Fixture', print({is: 'item', type: 'colonies'})), /Fixture: unknown icon colonies/);
  assert.throws(() => checkArt('Fixture', {out: [[{i: 'cards', tag: 'moon'}]]}), /Fixture: unknown icon badge:moon/);
  assert.throws(() => checkArt('Fixture', {out: [[{s: '%'}]]}), /Fixture: unknown icon %/);
});

test('names fit in two lines at every board and hand width and text scale', () => {
  for (const width of [440, 402, 393, 375, 365, 344, 340, 320]) {
    for (const scale of [0.8, 1, 1.2, 1.5]) {
      const {board, hand} = cardWidths(width, scale);
      for (const [outer, measurements] of [[board, smallCard], [hand, largeCard]] as const) {
        const inner = (outer - 2 * measurements.pad) / Math.max(scale, 1);
        for (const [name, {w}] of Object.entries(cards)) {
          const fit = fitName(w, inner, measurements.name, name);
          const context = [name, width, scale, outer].join(' ');
          assert.ok(fit.size >= 9 && fit.size <= measurements.name[0], context);
          assert.ok(fit.lines === 1 || fit.lines === 2, context);
          assert.equal(fit.text.split('\n').length, fit.lines, context);
          assert.equal(fit.text.replace(/-\n/g, '-').replace(/\n/g, ' '), name.toUpperCase(), context);
          const words = [...w];
          for (const line of fit.text.split('\n')) {
            const spaces = line.split(' ').length - 1;
            const length = words.splice(0, line.split(/ |(?<=-)(?=.)/).length).reduce((sum, piece) => sum + piece, 0);
            assert.ok((length + spaces * 0.282) * fit.size * 1.02 <= inner, context);
          }
          assert.equal(words.length, 0, context);
        }
      }
    }
  }
  assert.equal(fitName(cards['World Government Advisor'].w, 109, smallCard.name).size, 10);
});

test('the shared symbol dictionary covers every deck tag and all six stocks', () => {
  assert.deepEqual(new Set(Object.values(cards).flatMap(card => card.tags)), new Set(Object.keys(tags)));
  assert.deepEqual(Object.keys(resources), ['megacredits', 'steel', 'titanium', 'plants', 'energy', 'heat']);
  for (const [name, symbol] of Object.entries(tags)) assert.equal(symbol.icon, 'tag-' + name);
  for (const [name, symbol] of Object.entries(resources)) assert.equal(symbol.icon, name);
  for (const symbol of [...Object.values(tags), ...Object.values(resources)]) assert.ok(symbol.label);
});
