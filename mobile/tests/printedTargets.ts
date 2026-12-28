import assert from 'node:assert/strict';
import {act} from 'react';
import {native} from './draw.ts';

export async function targets(list: Element, name: string, x = 70, y = 9) {
  const row = list.querySelector('[data-id="details.' + name + '"]')!.parentElement!;
  const tags = Array.from(row.querySelectorAll('[data-art^="tag-"]'), icon => icon.parentElement!)
    .find(parent => native(parent).onLayout)!;
  const height = native(tags.firstElementChild!).style.height;
  const width = height * tags.children.length + native(tags).style.gap * (tags.children.length - 1);
  const layout = {x, y, width, height};
  await act(() => native(tags).onLayout({nativeEvent: {layout}}));
  const strip = row.querySelector<HTMLElement>('[data-id="card.tagStrip"]')!;
  assert.equal(strip.parentElement, row);
  assert.equal(strip.getAttribute('aria-hidden'), 'true');
  const style = native(strip).style;
  assert.ok(style.zIndex > native(row.querySelector('[data-id^="details."]')!).style.zIndex);
  assert.ok(style.padding > 0);
  assert.deepEqual([style.left + style.padding, style.top + style.padding], [x, y]);
  assert.equal(Reflect.get(native(strip), 'onStartShouldSetResponder')(), true);
  const hits = Array.from(strip.children) as HTMLElement[];
  assert.equal(hits.length, tags.children.length);
  assert.equal(style.gap, native(tags).style.gap);
  for (const hit of hits) {
    assert.equal(Reflect.get(native(hit), 'accessible'), false);
    assert.ok(!Reflect.get(native(hit), 'hitSlop'));
    assert.deepEqual([native(hit).style.width, native(hit).style.height], [height, height]);
  }
  return hits;
}
