import {cityReplies, planFor} from './strategy-plan.mjs';

// Hard v2 and v3. All estimates are rebuilt from one seat's model at each decision.
// Only the original prompts can supply a legal action, target, or payment.
import {cardInfo} from '../src/cards.ts';
import {paymentFor} from '../src/decisions.ts';
import {messageText} from '../src/game.ts';
import {turnAction} from '../src/turnGuide.ts';
import {opening, preludePriority} from './hard-opening.mjs';

const limit = (n, hi) => Math.min(hi, Math.max(0, n));
const has = (player, name) => player.tableau.some(c => c.name === name);
const threshold = player => has(player, 'Ecoline') ? 7 : 8;
const city = s => s.tileType === 2 || s.tileType === 3;
const scoreFor = (goal, color) => goal.scores.find(s => s.color === color)?.score;
const requirements = {Mayor: 3, Gardener: 3, Terraformer: 35, Builder: 8};
const tags = (player, key) => player.tags[key] ?? 0;

// Winning ties share 5 VP and suppress second place. Duels have no second place.
function awardMargin(award, color, change = 0) {
  const ours = scoreFor(award, color) + change;
  const rivals = award.scores.filter(s => s.color !== color).map(s => s.score);
  const other = Math.max(...rivals);
  if (ours === other) return 0;
  if (ours > other) return rivals.length === 1 ? 5 : 3;
  return rivals.length > 1 && rivals.filter(n => n > ours).length === 1 ? -3 : -5;
}

function remaining(g, players) {
  const steps = [(8 - g.temperature) / 2, 14 - g.oxygenLevel, 9 - g.oceans];
  for (const p of players) {
    if (g.passedPlayers.includes(p.color)) continue;
    steps[0] = Math.max(0, steps[0] - Math.floor(p.heat / 8));
    steps[1] = Math.max(0, steps[1] - Math.floor(p.plants / threshold(p)));
  }
  const total = steps.reduce((n, step) => n + step, 0);
  // One lingering track tends to finish more slowly than balanced tracks.
  // Blend the table's observed pace with a prior for the first few rounds.
  const past = g.generation - 1;
  const pace = (42 - total + 4 * players.length) / (past + 2);
  return limit(Math.max(total, 1.5 * Math.max(...steps)) / Math.max(pace, 1) - 0.4, 8);
}

function placements(v, adjacent, cycles, awardDelta, plan) {
  const {game: g, thisPlayer: me} = v;
  const cells = new Map(g.spaces.map(s => [s.id, s]));
  const around = new Map();
  function neighbors(s) {
    if (!around.has(s)) around.set(s, g.spaces.filter(t => adjacent(s, t)));
    return around.get(s);
  }
  const open = g.spaces.filter(s => s.tileType === undefined && (!s.color || s.color === me.color));
  const land = open.filter(s => s.spaceType === 'land' && s.id !== '31');
  const final = v.waitingFor.title === 'Place any final greenery from plants';
  const plantCost = threshold(me);
  const plants = me.plants + (final ? 0 : me.plantProduction);
  const risk = plan && !final ? cityReplies(v, cycles, neighbors, city) : undefined;
  const contested = plan && v.players.some(p => p.color !== me.color && p.megacredits >= 25 &&
    !g.passedPlayers.includes(p.color));
  function spot(s, kind) {
    if (!s) return {value: 0, cash: 0};
    const edges = neighbors(s);
    const cash = 2 * edges.filter(t => t.tileType === 1).length;
    const bonusPlants = s.bonus.filter(b => b === 2).length;
    const scoresAgain = plants % plantCost + bonusPlants >= plantCost;
    const metal = s.bonus.filter(b => b === 0 || b === 1).length;
    let value = cash * (final ? 0.05 : 1) + (scoresAgain ? 9 : cycles > 0 ? 3 * bonusPlants : 0);
    value += (cycles > 0 ? 3 : 1) * s.bonus.filter(b => b === 3).length;
    value += metal * ((cycles ? 2 : 0.1) + (has(me, 'Mining Guild') ? cycles : 0));
    if (metal) value += awardDelta('Miner', metal);
    if (kind === 'city') {
      const trees = edges.filter(t => t.tileType === 0).length;
      value += trees * 10;
      const empty = edges.filter(t => t.spaceType === 'land' && t.tileType === undefined).length;
      value += empty * (cycles ? 1.2 : 0.15);
      // An owned land claim cannot be stolen. An open scoring site can.
      const urgent = contested && !s.color && trees >= 2;
      if (urgent) value += trees >= 3 ? 8 : 4;
      return {value, cash, urgent, id:s.id};
    }
    if (kind === 'greenery') {
      if (risk) value -= risk(s);
      for (const t of edges.filter(city)) value += t.color === me.color ? 10 : -(v.players.length === 2 ? 10 : 6);
    }
    return {value, cash};
  }
  const best = new Map();
  function site(kind) {
    if (!best.has(kind)) {
      let possible = kind === 'ocean' ? open.filter(s => s.spaceType === 'ocean') : land;
      if (kind === 'city') possible = land.filter(s => !neighbors(s).some(city));
      if (kind === 'greenery') {
        const near = land.filter(s => neighbors(s).some(t => t.color === me.color && t.tileType !== undefined));
        if (near.length) possible = near;
      }
      best.set(kind, possible.map(s => spot(s, kind)).sort((a,b) => b.value - a.value)[0] ?? {value: 0, cash: 0});
    }
    return best.get(kind);
  }
  const location = (id, title) => spot(cells.get(id), /city/i.test(title) ? 'city'
    : /greenery/i.test(title) ? 'greenery' : 'other').value;
  return {site, location};
}

export function hardStrategy(v, base, adjacent, pay, version = 2) {
  const {game: g, thisPlayer: me, waitingFor: prompt} = v;
  const rivals = v.players.filter(p => p.color !== me.color);
  const owned = new Set(me.tableau.map(c => c.name));
  const cycles = remaining(g, v.players);
  const last = cycles < 0.5;
  const weight = last ? 10 : 7;
  const tr = weight + cycles + (owned.has('Terraforming Deal') ? 2 : 0);
  const advance = (8 - g.temperature) / 2 + 14 - g.oxygenLevel + 9 - g.oceans;
  // The engine clears scores for all unclaimed goals after the third slot.
  const fundable = g.awards.filter(a => !a.color && a.scores.length);
  const claims = g.milestones.filter(m => !m.color && m.scores.length);
  const claimSoon = claims.some(m => m.scores.some(s => s.color === me.color && s.claimable));
  const leader = Math.max(...rivals.map(p => p.terraformRating));
  const draftTarget = g.phase === 'drafting' ? rivals.find(p => prompt.title?.data?.[0]?.value === p.color) : undefined;
  const hand = v.cardsInHand;
  const plantCost = threshold(me);
  const energyShort = hand.some(c => cardInfo(c.name).face?.prod?.m.flat().some(x =>
    x.i === 'energy' && !x.any && (x.n ?? 1) === me.energyProduction + 1));
  const rates = {megacredits: 1, steel: 1.25, titanium: 2, plants: 2.75, energy: energyShort ? 2 : 1.05, heat: g.temperature < 8 ? 1.35 : 0};
  const stock = {megacredits: 1, steel: 1.6, titanium: 2.5, plants: 2.5, heat: rates.heat, cards: 3, card: 3};
  const funded = new Map(g.awards.filter(a => a.color).map(a => [a.name, a]));
  function awardDelta(name, change) {
    const a = funded.get(name);
    if (!a || !change) return 0;
    return (awardMargin(a, me.color, change) - awardMargin(a, me.color)) * weight / (1 + cycles);
  }
  const plan = version === 3 ? planFor(v, cycles, draftTarget) : undefined;
  const {site, location} = placements(v, adjacent, cycles, awardDelta, plan);
  function unlock(name, gain, cash) {
    const goal = claims.find(m => m.name === name);
    const current = goal && scoreFor(goal, me.color);
    if (current === undefined || !gain || current >= requirements[name]) return 0;
    if (current + gain < requirements[name]) return 2;
    if (cash < 8) return last ? 0 : 9;
    return (5 * weight - 8) * (me.actionsTakenThisRound ? 0.55 : 1);
  }

  // Rank reversals from paying with metals matter especially for Miner.
  // A restricted payment should not give away an award to save spare cash.
  function payment(p, card) {
    const draft = pay(v, p, card);
    if (!funded.has('Miner') || !last) return draft;
    const metals = (draft.counts.steel ?? 0) + (draft.counts.titanium ?? 0);
    if (metals && awardDelta('Miner', -metals) < 0 && paymentFor(v, p, {}, card).short <= 0) return {...draft, counts: {}};
    return draft;
  }

  function global(temp, oxygen, water) {
    const oxy = Math.min(14 - g.oxygenLevel, oxygen);
    const heat = Math.min((8 - g.temperature) / 2, temp + Number(g.oxygenLevel < 8 && g.oxygenLevel + oxy >= 8));
    const end = g.temperature + heat * 2;
    const oceans = Math.min(9 - g.oceans, water + Number(g.temperature < 0 && end >= 0));
    const prod = [-24, -20].filter(n => g.temperature < n && end >= n).length;
    return {steps: heat + oxy + oceans, extra: prod * rates.heat * cycles + (oceans ? site('ocean').value + 3 * (oceans - 1) : 0)};
  }
  function quantity(group, info) {
    const [item, op, divisor] = group;
    if (op?.s !== '/' || !divisor?.i) return item.n ?? 1;
    const key = divisor.i.replace('tag-', '');
    const value = key === 'city' ? g.spaces.filter(city).length : key === 'event' ?
      v.players.reduce((n,p) => n + tags(p, key), 0) : divisor.any ?
      rivals.reduce((n,p) => n + tags(p, key), 0) : tags(me,key) + info.tags.filter(t => t === key).length;
    return Math.floor(value / (divisor.n ?? 1));
  }
  function value(c, standard, p) {
    const info = cardInfo(c.name);
    const face = info.face ?? {};
    const printed = c.calculatedCost ?? info.cost ?? 0;
    const rebate = (owned.has('CrediCor') && (info.cost ?? printed) >= 20 ? 4 : 0) +
      (standard && owned.has('Standard Technology') ? 3 : 0) +
      (info.type === 'event' && owned.has('Interplanetary Cinematics') ? 2 : 0);
    const paymentPlan = p && paymentFor(v, p, payment(p,c), c).payment;
    const cash = paymentPlan?.megacredits ?? printed;
    const supplies = paymentPlan ? printed - cash :
      Math.min(printed, (info.tags.includes('space') ? me.titanium * me.titaniumValue : 0) +
        (info.tags.includes('building') ? me.steel * me.steelValue : 0));
    let points = Number(face.vp) || 0;
    let score = rebate + supplies * 0.6 - printed;
    const prod = {}, output = {};
    for (const [field, sign] of [['p',1], ['m',-1]]) {
      for (const group of face.prod?.[field] ?? []) {
        for (const item of group) {
          if (item.s === 'OR' || item.s === '/') break;
          if (!item.i) continue;
          const delta = sign * (group[0] === item ? quantity(group, info) : item.n ?? 1);
          if (item.any && sign < 0) {
            const key = item.i === 'plants' ? 'plantProduction' : item.i + 'Production';
            if (rivals.some(r => r[key] >= -delta)) {
              score -= delta * rates[item.i] * cycles / rivals.length;
              continue;
            }
          }
          prod[item.i] = (prod[item.i] ?? 0) + delta;
        }
      }
    }
    for (const group of face.out ?? []) {
      // The minus sign applies only to the next resource. Mining Expedition
      // removes a rival's plants and awards us steel in the same icon row.
      let sign = 1;
      for (const item of group) {
        if (item.s === '-') sign = -1;
        if (item.s === 'OR' || item.s === '/') break;
        if (!item.i) continue;
        const amount = group[0] === item ? quantity(group, info) : item.n ?? 1;
        if (item.any && sign < 0) {
          const damage = Math.min(amount, Math.max(...rivals.map(r => r[item.i] ?? 0)));
          score += damage * (stock[item.i] ?? 0) / rivals.length;
        } else output[item.i] = (output[item.i] ?? 0) + amount * sign;
        sign = 1;
      }
    }
    if (standard) {
      if (c.name === 'City') {output.city = 1; prod.megacredits = 1;}
      if (c.name === 'Greenery') output.greenery = 1;
      if (c.name === 'Aquifer') output.oceans = 1;
      if (c.name === 'Asteroid:SP') output.temperature = 1;
      if (c.name === 'Power Plant:SP') {
        if (!energyShort) return -15;
        prod.energy = 1;
      }
    }
    if (c.name === 'Nitrogen-Rich Asteroid') prod.plants = tags(me,'plant') >= 3 ? 4 : 1;
    const existing = me.plants + me.plantProduction;
    const newPlants = (prod.plants ?? 0) + (output.plants ?? 0);
    for (const key in prod) score += prod[key] * (rates[key] ?? 0) * cycles;
    for (const key in output) score += output[key] * (stock[key] ?? 0) * (last ? 0.22 : 1);
    if (newPlants) points += Math.floor((existing + newPlants) / plantCost) - Math.floor(existing / plantCost);
    if (energyShort && prod.energy > 0) score += 8;
    const cities = output.city || output['tile-capital'] || 0;
    const trees = output.greenery ?? 0;
    const offMap = c.name === 'Ganymede Colony' || c.name === 'Phobos Space Haven';
    const where = cities && !offMap ? site('city') : trees ? site('greenery') : undefined;
    const after = me.megacredits - cash + rebate + (where?.cash ?? 0);
    const {steps, extra} = global(output.temperature ?? 0, (output.oxygen ?? 0) + trees, output.oceans ?? 0);
    const raises = steps + (output.tr ?? 0);
    score += raises * tr + extra + (where?.value ?? 0);
    if (cities && !offMap && !last) score += 6 + (me.plantProduction >= 2 ? 5 : 0);
    points += trees;
    score += Math.max(unlock('Mayor', cities, after), unlock('Gardener', trees, after),
      unlock('Terraformer', raises, after), unlock('Builder', Number(info.tags.includes('building')), after));
    if (funded.size) {
      const spent = (paymentPlan?.steel ?? 0) + (paymentPlan?.titanium ?? 0);
      score += awardDelta('Banker', prod.megacredits) + awardDelta('Miner', (prod.steel ?? 0) + (prod.titanium ?? 0) - spent) +
        awardDelta('Landlord', Number(!!(cities || trees || Object.keys(output).some(k => k.startsWith('tile-'))))) +
        awardDelta('Scientist', info.tags.filter(t => t === 'science').length);
    }
    if (face.vp?.item?.i === 'tag-jovian') points += tags(me, 'jovian') + Number(info.tags.includes('jovian'));
    if (c.name === 'Immigration Shuttles') points += Math.floor(g.spaces.filter(city).length / 3);
    if (face.vp?.item?.i?.startsWith('res-') && info.hasAction && !face.vp.once) {
      points += Math.floor((1 + Math.min(4, cycles)) / face.vp.per) * face.vp.points;
    }
    if (info.tags.includes('jovian')) {
      points += me.tableau.filter(c => cardInfo(c.name).face?.vp?.item?.i === 'tag-jovian').length;
      if (rivals.some(r => has(r,'Saturn Systems'))) score -= cycles / rivals.length;
      if (owned.has('Saturn Systems')) score += cycles;
    }
    if (draftTarget) {
      const share = 1 / rivals.length;
      if (info.tags.includes('jovian') && has(draftTarget, 'Saturn Systems')) score += 2 * cycles * share;
      score += info.tags.reduce((n,t) => n + Math.min(2, tags(draftTarget,t)), 0) * share;
    }
    if (face.fx?.length) score += cycles * (info.hasAction ? 2 : 1.2);
    if (c.name === 'Earth Catapult' || c.name === 'Standard Technology') score += 2 * cycles;
    if (c.name === 'Optimal Aerobraking' || c.name === 'AI Central') score += 2 * cycles;
    if (!p) {
      for (const req of face.req ?? []) {
        if (req.i.startsWith('tag-')) score -= 4 * Math.max(0, req.n - tags(me,req.i.slice(4)) - tags(me,'wild'));
        const current = {temperature:g.temperature, oxygen:g.oxygenLevel, oceans:g.oceans}[req.i];
        if (current !== undefined && current > req.n && req.max) return -100;
        if (current !== undefined && current < req.n && !req.max) score -= 5;
      }
    }
    if (plan) {
      // Count immediate printed points and board progress, never speculative
      // endgame resources from future activations.
      const secured = (Number(face.vp) || 0) + raises + trees;
      if (secured > 0) score += plan.style.points * secured;
      if (!standard) score += plan.value(c, info, !!p);
      if (steps && !trees && steps < advance) score -= plan.tempo * (1 - plan.style.rush);
      if (standard && steps && cycles > 2 && steps === 1 && !extra && g.generation < 10) score -= 10 * (1 - plan.style.rush);
    }
    score += points * weight;
    if (!p) return score;
    if (standard && (output.temperature || output.oceans) && !steps) return -15;
    if (last) {
      // Saving for the next generation has little value once tracks close.
      // Cash still breaks ties. Pass over pure income unless it wins Banker.
      score += 0.8 * cash - 0.75 * rebate;
      if (!advance && !raises && points <= 0 && !where && !output.cards &&
          !info.hasAction && score <= 0) return -1;
    }
    if (steps && g.generation >= 12) score += 30;
    // Compare affordable scoring follow-ups after the actual cash payment.
    // Recompute on the next prompt. Never count the same metal twice.
    if (!me.actionsTakenThisRound && after > 0) {
      let second = 0;
      for (const menu of prompt.options ?? []) {
        if (menu.type !== 'projectCard') continue;
        for (const other of menu.cards) {
          if (other.isDisabled || c.name === other.name || other.calculatedCost > after) continue;
          const vp = Number(cardInfo(other.name).face?.vp) || 0;
          if (vp > 0) second = Math.max(second, Math.min(8, 3 * vp));
          if (other.name === 'Greenery' && g.oxygenLevel < 14) second = Math.max(second, 5);
        }
      }
      score += second;
    }
    // With two actions, secure a valuable open city before converting.
    // Raise only that move, so another standard project cannot displace
    // the conversion just because a City was also on the menu.
    if (standard && c.name === 'City' && where?.urgent && score > 0 &&
        prompt.title === 'Take your first action' && g.oxygenLevel !== 7 &&
        prompt.options.some(o => turnAction(prompt, o) === 'plants' && o.spaces.some(id => id !== where.id)) &&
        site('greenery').value < 6) {
      score = Math.max(score, 62);
    }
    if (standard && steps) score += 9;
    return score + (standard ? 1 : 5);
  }

  const memo = new Map();
  function project(c, standard, menu) {
    if (!memo.has(c)) memo.set(c, value(c, standard, menu));
    return memo.get(c);
  }
  function activation(c) {
    if (['Birds','Livestock','Fish','Predators','Security Fleet','Physics Complex','Main Belt Asteroids'].includes(c.name)) return 36;
    if (['United Nations Mars Initiative','Caretaker Contract'].includes(c.name)) return 38;
    if (['Space Elevator','Electro Catapult','Martian Rails','AI Central'].includes(c.name)) return 26;
    if (['Underground Detonations','Space Mirrors','Industrial Center','Robinson Industries'].includes(c.name)) return cycles > 3 ? 14 : -4;
    if (['Water Import From Europa','Aquifer Pumping'].includes(c.name)) return g.oceans < 9 ? 21 : -5;
    if (c.name === 'World Government Advisor') return advance <= 2 && me.terraformRating > leader ? 6 : -5;
    return last && (cardInfo(c.name).face?.fx?.[0]?.c.some(x => x.i === 'megacredits')) ? -2 : 12;
  }
  function cardScore(c, menu) {
    const animal = menu && plan?.combos.animalTarget(c,menu);
    if (animal !== undefined) return animal;
    if (menu?.selectBlueCardAction) return activation(c);
    if (menu?.title === 'Select prelude card to play') {
      // The engine rechecks affordability after every Prelude. Keep a fizzle
      // as a fallback only, since another card may fund it first.
      if (c.warnings?.includes('preludeFizzle')) return Number.MIN_SAFE_INTEGER;
      return preludePriority(c.name);
    }
    return project(c, false);
  }
  function funding(name) {
    const award = fundable.find(a => a.name === name);
    if (!award || awardMargin(award,me.color) <= 0) return -5;
    const lead = scoreFor(award,me.color) - Math.max(...rivals.map(r => scoreFor(award,r.color)));
    if (cycles > 3 && lead < 3) return -5;
    return 30 + Math.min(10,lead) - 4 * cycles - 3 * funded.size;
  }
  function saleCount() {
    const need = [claimSoon && 8, last && g.oxygenLevel < 14 && 23, last && g.temperature < 8 && 14,
      last && g.oceans < 9 && 18].filter(n => n > me.megacredits).sort((a,b) => a-b)[0];
    if (!need || need > me.megacredits + hand.length) return 0;
    return need - me.megacredits;
  }
  function option(p, o) {
    if (p.title === 'Place any final greenery from plants') {
      if (o.type !== 'space') return 0;
      return 10 + awardDelta('Landlord', 1) + Math.max(...o.spaces.map(id => location(id, 'greenery')));
    }
    const kind = turnAction(p, o);
    if (kind === 'project' || kind === 'standard') {
      return Math.max(-20, ...o.cards.filter(c => !c.isDisabled).map(c => project(c, kind === 'standard', o)));
    }
    if (kind === 'activate') return Math.max(-10, ...o.cards.filter(c => !c.isDisabled).map(activation));
    if (kind === 'fund') return Math.max(-5, ...o.options.map(a => option(o,a)));
    if (o.goal?.action === 'Fund') return funding(messageText(o.title));
    if (kind === 'sell') return saleCount() ? (claimSoon && me.megacredits < 8 ? 50 : 1) : -10;
    if (kind === 'end') return advance && me.actionsTakenThisRound && rivals.some(p => !g.passedPlayers.includes(p.color)) ? 0.1 : -5;
    if (kind === 'heat' && g.temperature < 8) {
      const swing = awardDelta('Thermalist', -8);
      if (last && swing < -20 && g.temperature !== -2 && g.generation < 12) return -1;
      return 60 + swing + (g.temperature === -2 ? 12 : 0);
    }
    if (kind === 'plants') return 62 + (g.oxygenLevel === 7 ? 15 : 0);
    if (/^Increase .* production 1 step$/.test(messageText(o.title))) {
      const key = messageText(o.title).split(' ')[1];
      if (key in rates) return rates[key] * cycles + (key === 'energy' && energyShort ? 5 : 0);
    }
    if (o.loss) return o.loss.target === me.color ? -10 :
      o.loss.amount * (stock[o.loss.resource] ?? 1) * target(o.loss.target);
    return plan?.combos.option(p,o) ?? base.option(p,o);
  }
  function target(color) {
    if (color === me.color) return -1;
    return rivals.find(p => p.color === color)?.terraformRating === leader ? 1.5 : 1;
  }
  return {...base, option, project, payment, cardScore, target, saleCount, location, purchase: plan?.purchase,
    sequence: plan?.combos.sequence,
    opening: p => opening(v,p,cardScore,plan?.style,plan?.combos)};
}
