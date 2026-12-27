// Standard research only. Each seat locks an order before the next original
// pack is revealed. Never send this server-side ballot collection to a client.
import {GameError} from '../src/game.ts';

function requireRank(ok) {
  if (!ok) throw new GameError(400, 'Check the card order and try again.');
}
function source(draft, seat, turn) {
  const n = draft.packs.length;
  const direction = draft.generation % 2 === 0 ? 1 : -1;
  return (seat - direction * turn + n * draft.size) % n;
}

export function beginRanking(generation, packs) {
  requireRank(Number.isSafeInteger(generation) && generation >= 2);
  requireRank(Array.isArray(packs) && packs.length >= 2 && packs.length <= 5);
  const size = packs[0]?.length;
  requireRank(size >= 1 && size <= 4 && packs.every(p => Array.isArray(p) && p.length === size &&
    p.every(name => typeof name === 'string' && !!name)));
  requireRank(new Set(packs.flat()).size === size * packs.length);
  return {generation, size, packs:packs.map(pack => pack.slice()), orders:packs.map(() => [])};
}

export function nextPack(draft, seat) {
  requireRank(Number.isInteger(seat) && seat >= 0 && seat < draft.packs.length);
  const index = draft.orders[seat].length;
  // The fourth card arrives automatically. Reuse a previous ranking when
  // a two-player pack comes back with just two cards.
  const total = Math.max(1, Math.min(draft.packs.length, draft.size - 1));
  if (index >= total) return;
  const cards = draft.packs[source(draft, seat, index)];
  return {generation:draft.generation, index, total, minimum:cards.length, cards:cards.slice()};
}

export function rankPack(draft, seat, response) {
  const pack = nextPack(draft, seat);
  if (!pack || response?.index !== pack.index || response.generation !== pack.generation) {
    throw new GameError(409, 'This pack has changed. Refresh to continue.');
  }
  const order = response.cards;
  requireRank(Array.isArray(order) && order.length === pack.cards.length &&
    new Set(order).size === order.length && order.every(name => pack.cards.includes(name)));
  const orders = draft.orders.slice();
  orders[seat] = [...orders[seat], order.slice()];
  return {...draft, orders};
}

// Each pack travels independently. The exact same order of picks is then
// supplied to the existing engine, including its automatic final pass.
export function resolveRanking(draft) {
  if (draft.orders.some((_, seat) => nextPack(draft, seat))) return;
  const available = draft.packs.map(pack => new Set(pack));
  const turns = [];
  for (let turn = 0; turn < draft.size; turn++) {
    turns.push(draft.orders.map((orders, seat) => {
      const pack = available[source(draft, seat, turn)];
      const name = pack.size === 1 ? pack.values().next().value :
        orders[turn % draft.packs.length].find(card => pack.has(card));
      requireRank(pack.delete(name));
      return name;
    }));
  }
  return turns;
}
