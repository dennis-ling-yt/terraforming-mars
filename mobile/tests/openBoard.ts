import assert from 'node:assert/strict';

export async function openBoard(tap: (name: string) => void, color: string) {
  const find = (name: string) => document.querySelector('[data-id="' + name + '"]');
  await tap('tab.4');
  if (find('players.menu')) await tap('players.menu');
  await tap('players.switch.' + color);
  assert.ok(find('board.' + color));
}
