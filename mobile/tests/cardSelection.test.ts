import assert from 'node:assert/strict';
import {test} from 'node:test';
import {act, createElement as h} from 'react';
import {draw, measure, native, screen} from './draw.ts';
import type {CardAdvice} from '../src/cardAdvice.ts';
import {c, kinds, layout} from '../src/design.ts';
import {cardGrid} from '../src/presentation.ts';

const {CardRow} = await import('../src/CardRow.tsx');
const {Tableau} = await import('../src/Tableau.tsx');
const {cardInfo} = await import('../src/cards.ts');

function art(root: Element) {
  return Array.from(root.querySelectorAll<HTMLElement>('[data-art]'), image => image.dataset.art);
}

const playable: CardAdvice = {playable: true, label: 'Playable', blockers: []};
const warning: CardAdvice = {...playable, consequence: {
  kind: 'warning', text: '1 of 2', icons: ['temperature', 'oceans'],
  detail: 'Place 1 ocean and raise temperature 1 step instead of 2 each.',
}};

for (const width of [375, 440]) {
  for (const fontScale of [1, 1.6]) {
    const profile = width + ' at ' + fontScale;
    test('printed bands keep the cost, conditions, ordered tags and effects at ' + profile, async t => {
      Object.assign(screen, {width, fontScale});
      const {id, main, render, text} = await draw(t, h(CardRow, {card: {name: 'AI Central'}}));
      const box = native(main.firstElementChild!).style;
      assert.equal(box.width, cardGrid(width, fontScale).width);
      assert.deepEqual([box.borderWidth, box.borderRadius, box.borderColor], [2, 6, c.metal]);
      const face = id('card-effect').parentElement!;
      const [header, band, effects] = face.querySelectorAll<HTMLElement>(':scope > div');
      assert.equal(text(header), '213');
      assert.deepEqual(art(header), ['megacredits', 'tag-science', 'tag-science', 'tag-building']);
      assert.deepEqual(art(effects), ['->', 'cards', 'cards']);
      assert.deepEqual(art(face).slice(-3), ['production box', '-', 'energy']);
      assert.deepEqual((native(band) as {colors?: unknown}).colors, kinds.active);
      assert.equal(text(band), 'AI CENTRAL');
      assert.match(text(face), /Draw 2 cards · 1 VP/);
      assert.ok(native(id('card-effect')).style.fontSize >= (fontScale === 1 ? 11 : 16));
      for (const part of [header, band, effects, id('card-effect')]) {
        assert.ok(native(part).style.paddingHorizontal >= 5);
        assert.equal(native(part).style.marginHorizontal, undefined);
      }
      assert.equal(native(band).style.paddingVertical, 4);
      assert.equal(native(face).style.paddingHorizontal, undefined);
      await render(h(CardRow, {card: {name: 'Research'}}));
      assert.deepEqual(art(main), ['megacredits', 'tag-science', 'tag-science', 'cards', 'cards']);
      await render(h(CardRow, {card: {name: 'Giant Ice Asteroid'}}));
      assert.deepEqual(art(main), ['megacredits', 'tag-space', 'tag-event', 'temperature', 'temperature',
        'oceans', 'oceans', '-', 'plants']);
      assert.ok(native(main.querySelector('[data-art="tag-event"]')!).style.width >= 16);
      await render(h(CardRow, {card: {name: 'Uncatalogued'}}));
      assert.equal(text().replaceAll('\n', ''), 'UNCATALOGUED');
      assert.deepEqual(art(main), []);
      assert.doesNotMatch(id('details.Uncatalogued').getAttribute('aria-label')!, /price|Playable|Blocked/);
    });

    test('the raised selection keeps a wide warning above the independent reader strip at ' + profile, async t => {
      Object.assign(screen, {width, fontScale});
      const card = {name: 'Giant Ice Asteroid'};
      let taps = 0;
      const row = (selected: boolean, advice?: CardAdvice) =>
        h(CardRow, {card, selected, advice, onPress() { taps++; }});
      const {id, text, tap, render, get, main} = await draw(t, row(false, playable));
      const lens = id('details.' + card.name);
      const choice = id('select.' + card.name);
      const strip = id('card.picker');
      const height = native(strip).style.height;
      assert.ok(height > 0 && height < 44);
      assert.equal(text(strip), '');
      assert.doesNotMatch(text(), /Ready/);
      assert.equal(height, 28);
      assert.equal(native(lens).style.width, '100%');
      assert.equal(native(lens).style.height, height);
      assert.equal(native(strip).style.borderTopWidth, 1);
      assert.ok(native(main.firstElementChild!).style.width - 4 >= layout.tap);
      assert.ok(!choice.contains(lens) && !lens.contains(choice));
      assert.equal(id('card.checked'), null);
      await render(row(false, warning));
      assert.equal(native(strip).style.height, height);
      const line = id('card.hint');
      assert.equal(text(line), '1 of 2');
      assert.ok(line.contains(id('card.triangle')));
      assert.deepEqual(art(line), ['temperature', 'oceans']);
      await tap(lens);
      assert.ok(get('aside'));
      assert.equal(taps, 0);
      await tap(get('[aria-label="Close details"]'));
      await tap(choice);
      assert.equal(taps, 1);
      await render(row(true, warning));
      assert.equal(native(strip).style.height, height);
      assert.equal(id('details.' + card.name), lens);
      assert.equal(id('card.hint'), line);
      assert.equal(text(line), '1 of 2');
      assert.ok(line.contains(id('card.triangle')));
      assert.deepEqual(art(line), ['temperature', 'oceans']);
      assert.match(choice.getAttribute('aria-label')!, /Undo selection/);
      assert.equal(native(id('card.outline')).style.borderColor, '#37e8bd');
      const check = id('card.checked');
      assert.ok(choice.contains(check));
      assert.equal(Reflect.get(native(check), 'pointerEvents'), 'none');
      assert.ok(check.querySelector('[data-icon="checkmark"]'));
      assert.equal(native(check).style.backgroundColor, c.selectedTab);
      assert.equal(native(check).style.top, 0);
      assert.ok(native(check).style.height > native(choice).style.paddingTop);
      assert.ok(native(line.querySelector('span')!).style.fontSize >= (fontScale === 1 ? 11 : 16));
      await tap(check);
      assert.equal(taps, 2);
      await render(row(true));
      assert.equal(native(strip).style.height, height);
      assert.ok(id('card.checked'));
      await render(row(false, warning));
      assert.equal(text(id('card.hint')), '1 of 2');
      assert.equal(id('card.checked'), null);
      assert.equal(native(id('card.outline')).style.borderColor, c.metal);
      assert.equal(native(strip).style.height, height);
    });
  }
}

for (const [width, height] of [[375, 667], [440, 956]]) {
  test('a production sign stays with its first resource on the grid and reader at ' + width, async t => {
    Object.assign(screen, {width, height});
    const {render, tap, id, get} = await draw(t, null);
    for (const [name, icon] of [['Birds', 'plants'], ['AI Central', 'energy'], ['Strip Mine', 'energy']]) {
      const card = {name, facts: name === 'Birds' ? {targets: {unit: 'plants' as const, eligible: 0, count: 2, onlySelf: false}} : undefined};
      await render(h(CardRow, {card, onPress() { assert.fail(); }}));
      const check = (root: Element) => {
        const loss = root.querySelector('[data-art="-"]')!.parentElement!;
        assert.notEqual(native(loss).style.flexWrap, 'wrap');
        assert.equal(art(loss)[1], icon);
      };
      check(id('details.' + name).parentElement!);
      await tap('details.' + name);
      check(id('reader.face'));
      await tap(get('[aria-label="Close details"]'));
      assert.doesNotMatch(id('select.' + name).getAttribute('aria-label')!, /\.\. Select/);
    }
  });
}

test('the longest production row can wrap inside a three-column face', async t => {
  const {get} = await draw(t, h(CardRow, {card: {name: 'Nitrogen-Rich Asteroid'}}));
  const plate = get('[data-art="production box"]').parentElement!.parentElement!;
  const condition = plate.lastElementChild!;
  assert.deepEqual(art(condition), ['tag-plant', 'tag-plant', 'tag-plant', ':', 'plants']);
  assert.equal(condition.textContent, '4');
  assert.equal(native(plate.parentElement!).style.maxWidth, '100%');
  assert.equal(native(plate).style.flexShrink, 1);
  assert.equal(native(condition).style.flexWrap, 'wrap');
});

for (const width of [375, 440]) {
  test('opening text hints leave the Fish lens clear at ' + width, async t => {
    Object.assign(screen, {width, fontScale: 1});
    const conditions = [
      {text: '−30°', icons: ['temperature'], detail: 'Below 2°C'},
      {text: 'No target', icons: [], detail: 'Nobody can lose plant production.'},
    ];
    const {id, main, text} = await draw(t, h(CardRow, {card: {name: 'Fish'}, conditions, onPress() {}}));
    await act(() => main.querySelectorAll('[data-id="card.measure"]').forEach((node, i) => measure(node, [37, 53, 15][i], 16)));
    const line = id('card.hint');
    assert.equal(text(line), '−30°No target');
    await act(() => main.querySelectorAll('[data-id="card.measure"]').forEach((node, i) => measure(node, [37, 109, 15][i], 16)));
    assert.equal(text(line), '−30°+1');
    assert.ok(native(line).style.paddingRight >= layout.gap);
    assert.equal(native(id('details.Fish')).style.width, '100%');
    assert.equal(native(id('details.Fish')).style.height, 28);
    assert.ok(Array.from(line.children).every(node => node.getAttribute('data-id') === 'card.measure'));
  });
}

test('the three-column opening fits both deficits, and a blocked offer only opens details', async t => {
  const conditions = [
    {text: '0', icons: ['tag-science'], detail: '0 of 3 science tags.'},
    {text: '0', icons: ['energy'], production: true, detail: 'No energy production.'},
  ];
  const row = (selected: boolean, isDisabled = false) => h(CardRow, {
    card: {name: 'AI Central', isDisabled}, conditions, selected, onPress() { assert.fail('Unexpected selection'); },
  });
  const {id, main, render, text, tap, get} = await draw(t, row(false));
  const height = native(id('card.picker')).style.height;
  await act(() => main.querySelectorAll('[data-id="card.measure"]').forEach((item, i) => measure(item, [24, 27, 16][i], 16)));
  assert.equal(text(id('card.hint')), '00');
  assert.deepEqual(art(id('card.hint')), ['tag-science', 'production box', 'energy']);
  await render(row(true));
  assert.ok(id('select.AI Central').contains(id('card.checked')));
  assert.equal(text(id('card.hint')), '00');
  assert.deepEqual(art(id('card.hint')), ['tag-science', 'production box', 'energy']);
  assert.equal(native(id('card.picker')).style.height, height);
  await render(row(false, true));
  await tap('select.AI Central');
  assert.ok(get('aside'));
  assert.equal(get('[aria-label="Select card"]'), null);
});

test('played cards retain production, output, resources and action status', async t => {
  const tableau = [{name: 'Fish', resources: 7}, {name: 'Mine'}, {name: 'Research'}];
  const board = (status: 'Action ready' | 'Used this generation') => h(Tableau, {
    player: {tableau, tags: {}} as import('../src/game.ts').PublicPlayer, grouped: false,
    cards: tableau.map(card => ({card, info: cardInfo(card.name), status: card.name === 'Fish' ? status : undefined})),
  });
  const {id, text, render} = await draw(t, board('Action ready'));
  const fish = id('details.Fish').parentElement!;
  assert.match(id('details.Fish').getAttribute('aria-label')!, /Action ready.*7 animals/);
  assert.match(text(fish), /7✓/);
  assert.deepEqual(art(fish), ['megacredits', 'tag-animal', '->', 'res-animal', 'production box', '-', 'plants',
    'res-animal', 'res-animal']);
  assert.ok(art(id('details.Mine').parentElement!).includes('steel'));
  assert.equal(art(id('details.Research').parentElement!).filter(icon => icon === 'cards').length, 2);
  await render(board('Used this generation'));
  assert.match(text(fish), /7Used/);
  assert.match(id('details.Fish').getAttribute('aria-label')!, /Used this generation/);
});
