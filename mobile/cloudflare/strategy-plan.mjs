// A plan is reconstructed from this seat's cards and public boards. No extra
// game snapshots, searches of the deck, or knowledge of opponents' hands.
import {combinations} from './combinations.mjs';
import {cardInfo} from '../src/cards.ts';

const science = info => info.type === 'event' ? 0 : info.tags.filter(t => t === 'science').length;
const threshold = info => info.face?.req?.find(r => r.i === 'tag-science')?.n ?? 0;
const research = new Map([
  ['AI Central', 4], ['Mars University', 2], ['Olympus Conference', 2],
  ['Development Center', 2], ["Inventors' Guild", 2], ['Research Outpost', 2],
  ['Anti-Gravity Technology', 3], ['Earth Catapult', 3], ['Mass Converter', 2],
  ['Quantum Extractor', 2], ['Viral Enhancers', 2], ['Advanced Alloys', 1],
]);
function synergies(board, info) {
  const tags = info.tags;
  let value = 0;
  if (tags.includes('science')) {
    if (board.has('Mars University')) value += 3 * tags.filter(t => t === 'science').length;
    if (board.has('Olympus Conference')) value += 2 * tags.filter(t => t === 'science').length;
  }
  if (tags.includes('space')) {
    if (board.has('Space Station')) value += 2;
    if (board.has('Mass Converter')) value += 2;
    if (board.has('Quantum Extractor')) value += 2;
    if (info.type === 'event' && board.has('Optimal Aerobraking')) value += 4;
  }
  if (board.has('Viral Enhancers') && tags.some(t => ['plant','animal','microbe'].includes(t))) value += 3;
  return value;
}
// Early on, a duel has many more actions per player before Mars fills.
// As the observed generation pace becomes useful, fade out the seat prior.
// Do not let a late, slow table make a long investment on the final turn.
export function tableStyle(players, generation, cycles) {
  const evidence = Math.min(1, Math.max(0, (cycles - 1) / 3));
  const prior = Math.min(1, 3 / Math.max(1, generation));
  const size = (players - 2) / 3;
  const rush = size * prior * evidence;
  const invest = (1 - size) * prior * evidence;
  return {engine: 1 + 0.14 * invest - 0.32 * rush, points: 2.5 * rush, rush};
}

export function planFor(v, cycles, recipient) {
  const me = v.thisPlayer;
  const board = new Set(me.tableau.map(c => c.name));
  const count = (me.tags.science ?? 0) + (me.tags.wild ?? 0);
  const owned = [...v.cardsInHand, ...(v.draftedCards ?? [])];
  const scienceNeeded = owned.map(c => threshold(cardInfo(c.name))).filter(n => n > count);
  const style = tableStyle(v.players.length, v.game.generation, cycles);
  const combos = combinations(v, cycles, recipient, style);
  const buildTime = Math.min(1, cycles / 3) * style.engine;
  const rivals = v.players.filter(p => p.color !== me.color);
  const passing = new Set(recipient?.tableau.map(c => c.name));
  const strength = p => p.tableau.reduce((s,c) => s + (research.get(c.name) ?? 0),0)
    + Math.min(5, p.tags.science ?? 0) + (p.megacreditProduction ?? 0) / 3;
  const lead = strength(me) - Math.max(...rivals.map(strength));
  // Slow down optional spending on tracks with a stronger recurring engine.
  // Never postpone an actual finish, or pay for a long-term plan on the last turn.
  const tempo = cycles > 1 && v.game.generation < 10 ? Math.max(-7, Math.min(7, lead * 1.6)) : 0;

  function value(c, info, playing) {
    const gain = science(info);
    const need = threshold(info);
    const missing = Math.max(0, need - count);
    const reachable = missing <= 1 || (missing <= 2 && cycles >= 4);
    let score = synergies(board, info) + combos.value(c,info,playing);
    // Drawing into a discount or tag engine increases the number of
    // projects we can actually choose from without another research fee.
    if (gain && !missing) {
      const draws = (info.face?.out ?? []).flat().find(item => item.i === 'cards');
      if (draws) score += buildTime * 2 * (draws.n ?? 1);
      score += buildTime * (gain * 1.75 + (count >= 1 && count < 5 ? 1 : 0));
      if (scienceNeeded.some(n => count + gain >= n)) score += buildTime * 14;
      else if (scienceNeeded.length) score += buildTime * 3;
    }
    if (reachable) {
      score += Math.min(4, cycles) * style.engine * (research.get(c.name) ?? 0) * (missing ? 0.55 : 1);
      if (need && !missing) score += 4 * buildTime;
      if (['AI Central','Development Center'].includes(c.name) && me.energyProduction <= 0) score -= 4;
    }
    if (!playing && recipient) {
      const other = (recipient.tags.science ?? 0) + (recipient.tags.wild ?? 0);
      // Deny the next seat only when they can plausibly profit. This premium
      // never follows a denied card into the purchase or play decision.
      const threat = (need && other >= need ? 10 : 0) + (gain && other >= 2 ? 3 : 0) +
        synergies(passing, info) + ((need <= other) ? 2 * (research.get(c.name) ?? 0) : 0);
      score += Math.min(14, threat) / Math.sqrt(rivals.length);
    }
    // An engine needs resources to play its cards. Count reliable, early
    // income more than higher tag density with no active payoff.
    if (cycles >= 2 && !missing) {
      const income = (info.face?.prod?.p ?? []).flat().reduce((sum, x) =>
        sum + (x.n ?? 1) * ({megacredits:1,steel:1.1,titanium:1.5,plants:1.6}[x.i] ?? 0),0);
      if (income && !(info.face.prod.p.some(group => group.some(x => x.s === '/'))))
        score += style.engine * Math.min(playing ? 12 : 6, income * (cycles - 1));
    }
    return score;
  }
  function purchase(cards, price, cash) {
    if (!price) return cards.length;
    // Save enough to play the best affordable project this generation.
    const costs = [...v.cardsInHand, ...cards.slice(0,1)].map(c => {
      const info = cardInfo(c.name);
      const metal = (info.tags.includes('building') ? me.steel * me.steelValue : 0) +
        (info.tags.includes('space') ? me.titanium * me.titaniumValue : 0);
      return Math.max(0,(c.calculatedCost ?? info.cost ?? 0)-metal);
    }).filter(n => n <= cash - price);
    const reserve = Math.max(0,...costs);
    const budget = Math.floor((cash - reserve) / price);
    return Math.min(budget, v.cardsInHand.length >= 4 ? 1 : 2);
  }
  return {value, tempo, purchase, style, combos};
}

// Estimate the strongest single reply, not the sum of mutually exclusive
// cities. Only the newly exposed scoring opportunities affect the comparison.
export function cityReplies(v, cycles, neighbors, city) {
  const {game:g, thisPlayer:me} = v;
  const live = v.players.filter(p => p.color !== me.color && !g.passedPlayers.includes(p.color));
  const canPay = live.some(p => p.megacredits >= 25);
  const possible = live.some(p => p.megacredits + p.steel * p.steelValue >= 14);
  const urgency = canPay ? 1 : possible ? 0.7 : cycles >= 1 ? 0.45 : 0;
  const sites = new Map();
  function exposure(s) {
    if (!urgency) return 0;
    let worst = 0;
    for (const next of neighbors(s)) {
      if (next.spaceType !== 'land' || next.id === '31' || next.tileType !== undefined ||
          next.color === me.color || (next.color && !live.some(p => p.color === next.color))) continue;
      if (!sites.has(next)) {
        const edges = neighbors(next);
        sites.set(next, edges.some(city) ? 0 : edges.filter(t => t.tileType === 0).length);
      }
      const trees = sites.get(next);
      if (trees) worst = Math.max(worst, trees === 1 ? 5 : 11);
    }
    return worst * urgency;
  }
  return exposure;
}
