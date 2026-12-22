import assert from 'node:assert/strict';
import {readdirSync, readFileSync} from 'node:fs';
import {test} from 'node:test';

const literal = /#[\da-f]{3,8}\b|\bfontSize\s*:(?:[^,}]*[?:])?\s*\d/i;
test('literal sizes are found inside a choice, even over several lines', () => {
  assert.match('fontSize: full ?\n  7 : 8', literal);
  assert.doesNotMatch('fontSize: size.small, flex: 1', literal);
});

const src = new URL('../src/', import.meta.url);
for (const file of readdirSync(src).filter(name => name.endsWith('.tsx'))) {
  test(file + ' uses shared colors and type sizes', () => {
    assert.doesNotMatch(readFileSync(new URL(file, src), 'utf8'), literal);
  });
}
