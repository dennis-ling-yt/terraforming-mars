import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import {createElement as h} from 'react';
import {draw, native} from './draw.ts';
import {compactHeader, readerSize, smallCard} from '../src/design.ts';

const {CardFace} = await import('../src/CardFace.tsx');
const {cardInfo} = await import('../src/cards.ts');
const names = Object.keys(JSON.parse(readFileSync(new URL('../src/card-data.json', import.meta.url), 'utf8')));

test('printed tags keep catalog order and duplicates, adding one Event only on event faces', async t => {
  const {main, render} = await draw(t, null);
  for (const name of names) {
    const info = cardInfo(name);
    const original = info.tags.slice();
    const expected = info.type === 'event' ? [...original, 'event'] : original;
    for (const form of ['column', 'full', 'reader'] as const) {
      if (form !== 'full' && info.type !== 'event') continue;
      const width = form === 'reader' ? 310 : 108;
      const measurements = form === 'reader' ? readerSize(width) : smallCard;
      await render(h(CardFace, {name, info, width, cost: info.cost, measurements, form: form === 'column' ? form : 'full'}));
      const header = main.firstElementChild!.firstElementChild!;
      const printed = Array.from(header.children).find(node => String(native(node).style.marginLeft) === 'auto');
      const images = Array.from(printed?.querySelectorAll('i') ?? []);
      assert.deepEqual(images.map(image => image.dataset.art), expected.map(tag => 'tag-' + tag), name + ' ' + form);
      assert.deepEqual(info.tags, original);
      if (measurements === smallCard && info.face?.req && expected.length >= 2) {
        assert.equal(native(images[0]).style.width, compactHeader.tag, name);
      }
    }
  }
});
