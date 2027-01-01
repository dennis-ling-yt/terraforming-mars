// This module gets exactly one seat's decision model. No engine, RNG, deck,
// account, log or other private hands are available to the policy.
import {decide, openingBudget, paymentFor, productionLimit, target, isDirectorOffer} from '../src/decisions.ts';
import {messageText} from '../src/game.ts';
import {turnAction} from '../src/turnGuide.ts';
import {hardStrategy} from './hard.mjs';
import {cardInfo} from '../src/cards.ts';

const units = ['megacredits', 'steel', 'titanium', 'plants', 'energy', 'heat'];
const stock = {megacredits: 1, steel: 1.65, titanium: 2.6, plants: 2.4, energy: 1, heat: 1.45};
function noise(key) {
  let hash = 2166136261;
  for (const char of key) hash = Math.imul(hash ^ char.charCodeAt(0), 16777619);
  hash = Math.imul(hash ^ (hash >>> 16), 2246822519);
  return (hash >>> 0) / 4294967296;
}

// Rows A–I widen to nine spaces at E and then narrow again.
function adjacent(a, b) {
  if (!a.a9 || !b.a9 || a === b) return false;
  const x = s => 2 * Number(s.slice(1)) + Math.abs(s.charCodeAt(0) - 69);
  const dy = Math.abs(a.a9.charCodeAt(0) - b.a9.charCodeAt(0));
  return dy <= 1 && Math.abs(x(a.a9) - x(b.a9)) + dy === 2;
}

function payment(v, p, card) {
  const counts = {};
  const {methods, cost} = paymentFor(v, p, {}, card);
  let remaining = cost;
  // Spend restricted stock before flexible cash. Conserve heat and plants
  // for conversions unless using them is necessary to afford this move.
  for (const {key, rate, max} of methods) {
    if (key === 'heat' || key === 'plants') continue;
    counts[key] = Math.min(max, Math.floor(remaining / rate));
    remaining -= counts[key] * rate;
  }
  for (const {key, rate, max} of methods) {
    const {short} = paymentFor(v, p, {counts}, card);
    if (short <= 0) break;
    counts[key] = Math.min(max, (counts[key] ?? 0) + Math.ceil(short / rate));
  }
  return {counts, cards: card ? [card.name] : []};
}

function strategy(v, level) {
  const {game: g, thisPlayer: me} = v;
  const easy = level === 'easy', hard = level === 'hard';
  const steps = (8 - g.temperature) / 2 + 14 - g.oxygenLevel + 9 - g.oceans;
  const future = Math.min(6, steps / (v.players.length * 1.55));
  const seed = [v.color, g.generation, g.step, me.megacredits, ...v.cardsInHand.map(c => c.name)].join('/');
  const variation = key => noise(seed + key) * (easy ? 10 : hard ? 0.2 : 3);
  const production = {megacredits: 1, titanium: 2.2, plants: 2, steel: 1.4, energy: 1.6, heat: 1.2};
  const tr = 6 + future;
  const rivals = v.players.filter(p => p.color !== v.color);
  const next = v.players[(v.players.findIndex(p => p.color === v.color) + 1) % v.players.length];
  const claimSoon = g.milestones.some(m => m.scores.some(s => s.color === v.color && s.claimable));
  const canConvert = (player, key) => player[key] >= 8;
  const threatensHeat = hard && canConvert(next, 'heat') && !g.passedPlayers.includes(next.color);
  const oceanBonus = g.temperature === -2 && g.oceans < 9;
  const greeneryChain = g.oxygenLevel === 7 && g.temperature < 8;
  // Estimate the marginal value of ending now from visible positions only.
  const rivalTR = Math.max(...rivals.map(p => p.terraformRating));
  const endValue = hard && steps <= 2 ? Math.max(-5, Math.min(5, me.terraformRating - rivalTR)) : 0;
  const draftTarget = g.phase === 'drafting' && hard ?
    rivals.find(p => typeof v.waitingFor.title !== 'string' && v.waitingFor.title.data[0]?.value === p.color) : undefined;
  const benefits = {...stock, city: 13, greenery: g.oxygenLevel < 14 ? tr + 7 : 7,
    temperature: g.temperature < 8 ? tr : 0, oxygen: g.oxygenLevel < 14 ? tr : 0,
    oceans: g.oceans < 9 ? tr + 4 : 0, tr, card: 3, cards: 3};
  function value(groups = [], rates) {
    return groups.reduce((sum, group) => {
      const sign = group.some(x => x.s === '-') ? -1 : 1;
      return sum + group.reduce((n, x) => n + (rates[x.i] ?? 0) * (Number(x.n) || 1) *
        (x.any && sign < 0 ? 0.25 : sign), 0);
    }, 0);
  }
  function cardScore(c) {
    const info = cardInfo(c.name), face = info.face ?? {};
    const cost = c.calculatedCost ?? info.cost ?? 0;
    const income = value(face.prod?.p, production) - value(face.prod?.m, production);
    const points = typeof face.vp === 'number' ? face.vp : face.vp ? 1 : 0;
    const basic = value(face.out, benefits) + income * (easy ? 2 : hard ? future : Math.min(5, Math.ceil(future))) +
      points * (hard && future < 2 ? 8 : 5) + (face.fx?.length ? 2 * future : 0);
    const steel = info.tags.includes('building') ? me.steel * me.steelValue : 0;
    const titanium = info.tags.includes('space') ? me.titanium * me.titaniumValue : 0;
    const synergy = info.tags.reduce((n, tag) => n + Math.min(2, me.tags?.[tag] ?? 0), 0);
    const denial = draftTarget ? info.tags.reduce((n, tag) => n + Math.min(1, draftTarget.tags?.[tag] ?? 0), 0) : 0;
    const discount = easy ? 0 : Math.min(cost, steel + titanium) * (hard ? 0.45 : 0.25) + synergy + denial;
    return variation(c.name) + (easy ? 0.5 : 1) * (basic + discount - cost);
  }
  function location(id, title) {
    const s = g.spaces.find(a => a.id === id);
    if (!s || easy) return variation(id);
    let score = variation(id) + s.bonus.reduce((n, b) => n + ([3, 2, 2.5, 3, 1, 10, 1][b] ?? 1), 0);
    for (const a of g.spaces.filter(t => adjacent(s, t))) {
      if (a.tileType === 1) score += 2;
      if (/city/i.test(title) && a.tileType === 0) score += 6;
      if (/greenery|convert .*plants/i.test(title) && [2, 3].includes(a.tileType)) score += a.color === v.color ? 7 : -4;
      if (hard && /city/i.test(title) && a.spaceType === 'land' && a.tileType === undefined) score += 1;
    }
    // A greenery can trigger a free ocean. Consider both placements together,
    // including ocean rebates and plants that enable a second conversion.
    if (hard && /greenery|convert .*plants/i.test(title) && greeneryChain && oceanBonus) {
      const oceans = g.spaces.filter(t => t.spaceType === 'ocean' && t.tileType === undefined && t !== s);
      score += Math.max(0, ...oceans.map(t => (adjacent(s, t) ? 2 : 0) +
        t.bonus.reduce((n, b) => n + ([3, 2, 2.5, 3][b] ?? 1), 0)));
    }
    return score;
  }
  // Compare spending now against a second action paid for with the balance.
  // Only count an enabled follow-up that can be paid for entirely in cash.
  function followUp(c) {
    if (!hard || me.actionsTakenThisRound || v.waitingFor.type !== 'or') return 0;
    const balance = me.megacredits - (c.calculatedCost ?? cardInfo(c.name).cost ?? 0);
    let best = 0;
    for (const o of v.waitingFor.options) {
      if (o.type !== 'projectCard') continue;
      for (const other of o.cards) {
        if (other.isDisabled || other.name === c.name || other.calculatedCost > balance) continue;
        if (other.name === 'Greenery' && g.oxygenLevel < 14) best = Math.max(best, 5);
        else if (other.name === 'Asteroid:SP' && g.temperature < 8) best = Math.max(best, 3);
        else if (cardInfo(other.name).type) best = Math.max(best, Math.min(5, cardScore(other) / 2));
      }
    }
    return best;
  }
  function project(c, standard) {
    if (!standard) return 15 + Math.max(-12, Math.min(20, cardScore(c))) + followUp(c);
    if (!easy && claimSoon && me.megacredits < 8) return -1;
    const bonus = !easy && ([-26, -22].includes(g.temperature) || oceanBonus);
    const scores = {Aquifer: g.oceans < 9 ? 10 : -5,
      'Asteroid:SP': g.temperature < 8 ? (bonus ? 23 : 11) : -5,
      Greenery: g.oxygenLevel < 14 ? (!easy && greeneryChain ? 24 : 14) : 4};
    const score = scores[c.name] ?? -5;
    if (score < 0) return score;
    // Keep accumulating oxygen money if greenery is the only progress left.
    return score + followUp(c) + endValue + variation(c.name) + (g.generation >= 12 ? 50 : easy ? 3 : 0);
  }
  function option(p, o) {
    const kind = turnAction(p, o);
    const title = messageText(o.title);
    if (kind === 'claim') return easy ? 16 : 90;
    if (kind === 'heat') return g.temperature === 8 ? -1 : 60 + (threatensHeat && oceanBonus ? 9 : 0);
    if (kind === 'plants') return easy ? 58 : greeneryChain ? 75 : 65;
    if (kind === 'activate') return easy ? 15 : 26;
    if (kind === 'standard' || kind === 'project')
      return Math.max(-10, ...o.cards.filter(c => !c.isDisabled).map(c => project(c, kind === 'standard')));
    if (kind === 'sell' || kind === 'end') return -20;
    if (kind === 'pass') return 0;
    if (kind === 'fund') return easy ? -1 : Math.max(...o.options.map(a => option(o, a)));
    if (o.goal?.action === 'Claim') {
      const goal = g.milestones.find(m => m.name === title);
      return hard && goal?.scores.some(s => s.color !== v.color && s.claimable) ? 30 : 10;
    }
    if (o.goal?.action === 'Fund') {
      const scores = g.awards.find(a => a.name === title)?.scores ?? [];
      const lead = (scores.find(a => a.color === v.color)?.score ?? 0) -
        Math.max(0, ...scores.filter(a => a.color !== v.color).map(a => a.score));
      return lead > 0 && future < 4 ? 14 + lead : -2;
    }
    if (o.loss) return o.loss.target === v.color ? -10 : 10;
    if (/^pass|^do nothing|^skip|^decline/i.test(title)) return 0;
    return 5 + variation(title);
  }
  return {cardScore, project, location, option, easy, hard, claimSoon};
}

// New games and local matches use the same policy. Saved seats retain their version.
export function newStrategyVersion(level) {
  return level === 'hard' ? 3 : 1;
}

// Keep alternate legal candidates for prompts whose constraints can only be
// checked by the rules engine. Never mutate the game to evaluate a candidate.
export function choices(v, level, strategyVersion = 1) {
  // Passing after one action gives up the later turns too, so weigh a Fast mode second action like a first one.
  if (v.game.gameOptions?.fastModeOption) v = {...v, thisPlayer: {...v.thisPlayer, actionsTakenThisRound: 0}};
  const base = strategy(v, level);
  const ai = level === 'hard' && [2, 3].includes(strategyVersion) ? hardStrategy(v, base, adjacent, payment, strategyVersion) : base;
  const pay = (p, card) => ai.payment ? ai.payment(p, card) : payment(v, p, card);
  function drafts(p) {
    const title = messageText(p.title), options = p.options ?? [];
    const enabled = (p.cards ?? []).filter(c => !c.isDisabled);
    const ranked = (items, score) => items.map(item => ({item, score: score(item)}))
      .sort((a, b) => b.score - a.score).map(x => x.item);
    switch (p.type) {
      case 'initialCards':
      case 'and': {
        const opening = p.type === 'initialCards' && ai.opening?.(p);
        if (opening) return [opening];
        const children = {};
        for (const [i, o] of options.entries()) {
          if (p.type === 'initialCards' && i === options.length - 1) {
            const {balance, price} = openingBudget(v, p, {children});
            const limit = price ? Math.floor((balance ?? 0) / price) : o.max;
            const keep = ranked(o.cards.filter(c => !c.isDisabled), ai.cardScore);
            const good = keep.filter(c => ai.cardScore(c) >= 1).length;
            const count = Math.min(limit, o.max, ai.easy ? 4 : Math.min(5, Math.max(2, good)));
            children[i] = {cards: keep.slice(0, Math.max(0, count)).map(c => c.name)};
          } else children[i] = drafts(o)[0];
        }
        return [{children}];
      }
      case 'or':
        return ranked([...options.keys()], i => ai.option(p, options[i])).flatMap(index =>
          drafts(options[index]).map(child => ({index, children: {[index]: child}})));
      case 'projectCard': {
        const score = c => ai.project(c, title === 'Standard projects', p);
        const projects = ranked(enabled, score);
        const order = ai.sequence && title === 'Play project card' ? ai.sequence(projects, score) : projects;
        return order.map(c => pay(p, c));
      }
      case 'payment': return [pay(p)];
      case 'card': {
        const min = p.min ?? 1, max = Math.min(p.max ?? 1, enabled.length);
        const discard = /discard|sell patents/i.test(title);
        const cards = ranked(enabled, c => ai.cardScore(c, p) * (discard ? -1 : 1));
        if (min === 1 && max === 1) return cards.map(c => ({cards: [c.name]}));
        let count = title === 'Sell patents' && ai.saleCount ? Math.min(max, ai.saleCount()) : min;
        if (p.purchaseCost !== undefined && !isDirectorOffer(p)) {
          const reserve = ai.claimSoon && !ai.easy ? 8 : 0;
          const cash = Math.floor(Math.max(0, v.thisPlayer.megacredits - reserve) / (p.purchaseCost || 1));
          const good = cards.filter(c => ai.cardScore(c) > (ai.hard ? 1 : -2)).length;
          count = Math.min(max, cash, ai.easy ? 1 : Math.min(3, good));
          if (ai.purchase && count && v.game.phase === 'research') {
            count = Math.min(count, ai.purchase(cards, p.purchaseCost, v.thisPlayer.megacredits - reserve));
          }
        } else if (!discard && !isDirectorOffer(p)) count = max;
        return [...new Set([Math.max(min, count), min])].map(n => ({cards: cards.slice(0, n).map(c => c.name)}));
      }
      case 'option': return [{}];
      case 'player': return ranked(p.players, ai.target ?? (color => color === v.color ? -1 : 1)).map(value => ({value}));
      case 'space': return ranked(p.spaces, id => ai.location(id, title)).map(value => ({value}));
      case 'amount': return [p.max ?? 0, p.min ?? 0].map(amount => ({amount}));
      case 'resource': return ranked(p.include, key => stock[key] * (/discard|lose/i.test(title) ? -1 : 1))
        .map(value => ({value}));
      case 'resources':
      case 'productionToLose': {
        const counts = {};
        let left = target(p);
        for (const key of ranked(units, k => stock[k] * (p.payProduction ? -1 : 1))) {
          counts[key] = Math.min(left, p.payProduction ? productionLimit(p, key) : left);
          left -= counts[key];
        }
        return [{counts}];
      }
      default: return [];
    }
  }
  if (v.waitingFor.type === 'rankPack') {
    const {cards, index, generation} = v.waitingFor;
    const sorted = cards.map(card => ({name:card.name, score:ai.cardScore(card, v.waitingFor)}))
      .sort((a,b) => b.score - a.score);
    return [{type:'rankPack', index, generation, cards:sorted.map(item => item.name)}];
  }
  return drafts(v.waitingFor).map(d => decide(v, v.waitingFor, d).response).filter(Boolean);
}
