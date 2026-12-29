import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {test} from 'node:test';

test('the hex mask has no alpha breaks across either shoulder', () => {
  const {PNG} = createRequire(import.meta.url)('pngjs');
  const {data, width, height} = PNG.sync.read(readFileSync(new URL('../src/art/hex.png', import.meta.url)));
  assert.ok(width >= 67 * 3);
  for (let y = 0; y < height; y++) {
    const inset = Math.max(0, Math.abs((y + 0.5) / height - 0.5) * 2 - 0.5) * width;
    for (let x = 0; x < width; x++) {
      const edge = Math.min(x + 0.5, width - x - 0.5) - inset;
      const alpha = data[(y * width + x) * 4 + 3];
      if (edge >= 2) assert.equal(alpha, 255);
      if (edge <= -2) assert.equal(alpha, 0);
    }
  }
});
