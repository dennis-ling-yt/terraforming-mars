// Opening evaluation only reads the deal, public spaces, and printed card data.
// Costs are rough M€-equivalent preferences. The engine still resolves every effect.
import {cardInfo} from '../src/cards.ts';

const units = {megacredits: 1, plants: 2.6, titanium: 1.8, steel: 1.2, energy: 1.3, heat: 1.2};
const rate = {...units, plants: 2.8, titanium: 2, steel: 1.35};
const count = (group, key) => group?.flat().reduce((n, item) => n + (item.i === key && !item.any ? item.n ?? 1 : 0), 0) ?? 0;
const production = (face, key) => count(face?.prod?.p, key) - count(face?.prod?.m, key);
const powers = {
  'Tharsis Republic': 18, 'United Nations Mars Initiative': 16, 'Saturn Systems': 9,
  'Point Luna': 8, 'Valley Trust': 19, 'CrediCor': 9, 'EcoTec': 10, 'Vitor': 9,
  'Palladin Shipping': 9, 'Helion': 5, 'Ecoline': 7, 'Mining Guild': 12, 'Spire': 6,
};
const effects = {
  'Preservation Program': -37, 'Board of Directors': 20, 'Main Belt Asteroids': 23,
  'Suitable Infrastructure': 19, 'Terraforming Deal': 24, 'Space Lanes': 10, 'Recession': 12,
  'Soil Bacteria': 6, 'Research Network': 8, 'Project Eden': -14, 'Floating Trade Hub': 10,
};

function value(name, cycles, style) {
  const {face = {}} = cardInfo(name);
  let result = powers[name] ?? effects[name] ?? 0;
  for (const key in units) result += count(face.out, key) * units[key] + production(face, key) * cycles * rate[key];
  const tr = ['tr','oceans','temperature','oxygen','greenery'].reduce((n, k) => n + count(face.out, k), 0);
  return result + (cycles + 6) * tr + 4 * count(face.out, 'oceans') + 11 * count(face.out, 'city') +
    9 * count(face.out, 'greenery') + 3 * count(face.out, 'cards') + (7 + (style?.points ?? 0)) * (Number(face.vp) || 0);
}

// Re-evaluate which Prelude to play first after the other player's placements.
// A cash gain can fund an expensive Prelude. Raise minimums before raising a
// production that Industrial Complex would otherwise cover.
export function preludePriority(name) {
  if (name === 'Industrial Complex') return 80;
  if (name === 'Eccentric Sponsor' || name === 'Ecology Experts') return -50;
  if (name === 'Preservation Program') return -30;
  if (name === 'Terraforming Deal' || name === 'Suitable Infrastructure') return 60;
  return cardInfo(name).startingMegaCredits ?? 0;
}

export function opening(view, prompt, cardScore, style, combos) {
  const [corporations, preludes, projects] = prompt.options;
  if (prompt.options.length !== 3 || preludes.min !== 2 || preludes.max !== 2) return;
  const cycles = (8 - view.players.length * 0.55) * (style?.engine ?? 1);
  const options = menu => menu.cards.filter(c => !c.isDisabled).map(c => ({
    name: c.name, info: cardInfo(c.name), value: value(c.name, cycles, style),
  }));
  const corps = options(corporations), starts = options(preludes);
  const cards = projects.cards.filter(c => !c.isDisabled).map(card => ({
    name: card.name, info: cardInfo(card.name), score: cardScore(card) + 0.5 * (combos?.connections(card,cardInfo(card.name),false,projects.cards) ?? 0),
  }));
  const oceans = view.game.spaces.filter(s => s.spaceType === 'ocean' && s.tileType === undefined)
    .map(s => s.bonus.filter(b => b === 2).length).sort((a,b) => b-a);
  let best;
  for (const corp of corps) {
    const fee = corp.info.cardCost ?? view.thisPlayer.cardCost;
    for (const first of starts) for (const second of starts) {
      if (first === second) continue;
      const sequence = [corp, first, second];
      const sum = get => sequence.reduce((n, item) => n + get(item.info.face), 0);
      const cash = corp.info.startingMegaCredits;
      const mid = cash + (first.info.startingMegaCredits ?? 0);
      const reserve = Math.min(cash, mid, mid + (second.info.startingMegaCredits ?? 0));
      const cap = Math.min(projects.max, fee ? Math.floor(reserve / fee) : projects.max);
      const eden = sequence.some(c => c.name === 'Project Eden');
      if (cap < (eden ? 3 : projects.min)) continue;
      const plants = sum(f => count(f?.out, 'plants')) + oceans.slice(0, sum(f => count(f?.out, 'oceans'))).reduce((a,b) => a+b, 0);
      const steel = sum(f => count(f?.out, 'steel')) * 2;
      const titanium = sum(f => count(f?.out, 'titanium')) * (corp.name === 'PhoboLog' ? 4 : 3);
      const energy = sum(f => production(f, 'energy'));
      const sponsor = sequence.some(c => c.name === 'Eccentric Sponsor');
      let score = corp.value + first.value + second.value + (plants >= (corp.name === 'Ecoline' ? 7 : 8) ? 10 : 0);
      if (preludePriority(first.name) < preludePriority(second.name)) score -= 1;
      if (first.name === 'Industrial Complex' || second.name === 'Industrial Complex') {
        const before = first.name === 'Industrial Complex' ? [corp] : [corp, first];
        for (const key in rate) {
          const prior = before.reduce((n, c) => n + production(c.info.face, key), 0);
          score += cycles * rate[key] * Math.max(0, 1 - prior);
        }
      }
      const ranked = cards.map(({name, info, score}) => {
        const needs = count(info.face?.prod?.m, 'energy');
        const material = (info.tags.includes('space') ? titanium : 0) + (info.tags.includes('building') ? steel : 0);
        const rebate = (corp.name === 'Teractor' && info.tags.includes('earth') ? 3 : 0) +
          (corp.name === 'CrediCor' && info.cost >= 20 ? 4 : 0);
        return {name, value: score + rebate + 0.55 * Math.min(material, info.cost) +
          (sponsor ? 0.6 * Math.min(25, info.cost) : 0) + (needs ? energy >= needs ? 5 : -6 : 0)};
      }).sort((a,b) => b.value - a.value);
      const good = ranked.filter(c => c.value > fee).length;
      const kept = ranked.slice(0, Math.min(cap, Math.max(eden ? 5 : 2, Math.min(5, good))));
      score += kept.reduce((n, c) => n + 0.35 * Math.min(18, c.value - fee), 0);
      if (!best || score > best.score) best = {score, children: {
        0: {cards: [corp.name]}, 1: {cards: [first.name, second.name]}, 2: {cards: kept.map(c => c.name)},
      }};
    }
  }
  if (best) return {children: best.children};
}
