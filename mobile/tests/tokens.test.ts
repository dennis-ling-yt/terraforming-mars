import assert from 'node:assert/strict';
import {readdirSync, readFileSync} from 'node:fs';
import {test} from 'node:test';

const src = new URL('../src/', import.meta.url);
for (const file of readdirSync(src).filter(name => name.endsWith('.tsx'))) {
  test(file + ' uses shared colors and type sizes', () => {
    const lines = readFileSync(new URL(file, src), 'utf8').split('\n');
    assert.deepEqual(lines.filter(line => /#[\da-f]{3,8}\b|\bfontSize\s*:(?:[^,}]*[?:])?\s*\d/i.test(line)), []);
  });
}
