// Preferences are in the same approximate cash units as hard.mjs. They never
// grant an action or look at other players' hands, picks, or saved ballots.
import {cardInfo} from '../src/cards.ts';
import {messageText} from '../src/game.ts';

const perJovian = new Set(['Ganymede Colony', 'Io Mining Industries', 'Water Import From Europa']);
const oneShot = 'Terraforming Ganymede';
const animals = new Set(['Birds', 'Fish', 'Predators', 'Livestock']);
const deliveries = new Map([['Large Convoy',4], ['Imported Hydrogen',2], ['Imported Nitrogen',2]]);
const discounts = new Set(['Quantum Extractor','Mass Converter','Space Station']);
const tag = (info, name) => info.type !== 'event' && info.tags.includes(name);
const triggers = info => Number(tag(info,'animal')) + Number(tag(info,'plant'));
const scoresJovians = name => name === oneShot || perJovian.has(name);

// Only a new benefit from playing a before b. Printed points, current tag
// totals and discounts already earned by a card on the table are scored elsewhere.
function link(a, b, info, plantTags, incomeTime) {
  if (a === 'Ecological Zone') return 4 * triggers(info);
  if (a === 'Decomposers' || a === 'Viral Enhancers') return 3 * (triggers(info) + Number(tag(info,'microbe')));
  if (discounts.has(a) && info.tags.includes('space')) return 2;
  if (animals.has(a) && deliveries.has(b)) return 4 * deliveries.get(b);
  if (a === 'Mars University' || a === 'Olympus Conference') return tag(info,'science') ? 3 : 0;
  if (tag(cardInfo(a),'plant')) {
    if (b === 'Insects') return Math.min(9, incomeTime * 2.5);
    if (b === 'Nitrogen-Rich Asteroid' && plantTags === 2) return Math.min(16, incomeTime * 6);
  }
  if (tag(cardInfo(a),'jovian') && scoresJovians(b)) return 7;
  return 0;
}

function animalCount(menu) {
  const match = /^(?:Select card to add|Add) (\d+) animals?(?: to .+)?$/i.exec(messageText(menu.title));
  return match ? Number(match[1]) : 0;
}

export function combinations(v, cycles, recipient, style) {
  const me = v.thisPlayer;
  const board = new Map(me.tableau.map(c => [c.name,c]));
  const jovians = me.tags.jovian ?? 0;
  const plants = me.tags.plant ?? 0;
  const incomeTime = cycles * style.engine;
  const budget = me.megacredits + Math.min(2,cycles) *
    Math.max(0,me.terraformRating + (me.megacreditProduction ?? 0));
  const metal = (a, b = a) =>
    (a.tags.includes('space') || b.tags.includes('space') ? me.titanium * me.titaniumValue : 0) +
    (a.tags.includes('building') || b.tags.includes('building') ? me.steel * me.steelValue : 0);
  const hand = v.game.phase === 'drafting' ? [...v.cardsInHand,...(v.draftedCards ?? [])] : v.cardsInHand;
  const menu = v.waitingFor;
  const playOffer = [menu,...(menu.options ?? [])].find(o => o.type === 'projectCard' && o.title !== 'Standard projects');
  const legal = new Set(playOffer?.cards?.filter(c => !c.isDisabled).map(c => c.name));
  const hasAnimal = me.tableau.some(c => animals.has(c.name));
  const closing = cycles < 0.5;
  const cost = c => c.calculatedCost ?? cardInfo(c.name).cost ?? 0;

  // The two strongest links compete for the same cash and remaining turns.
  // Compare the orders of a pair, and discount the fallback. Neither card
  // contributes twice to the same link (e.g. two Jovian multipliers).
  function connections(c, info, playing, pool = hand) {
    let best = 0, second = 0, delay = 0;
    for (const other of pool) {
      const name = other.name;
      if (name === c.name) continue;
      const forward = link(c.name, name, cardInfo(name), plants, incomeTime);
      const backward = link(name, c.name, info, plants, incomeTime);
      if (!forward && !backward) continue;
      const price = cost(c) + cost(other);
      const support = cardInfo(name);
      const materials = metal(info,support);
      if (price > budget + materials || (playing && closing && !legal.has(name))) continue;
      const now = price <= me.megacredits && legal.has(name);
      if (playing && backward > forward && !perJovian.has(c.name) && (now || !closing)) {
        delay = Math.max(delay, backward * (now ? 0.9 : 0.35));
      }
      const potential = playing ? forward : Math.max(forward, backward);
      const value = potential * (now ? 1 : playing ? 0.65 : 0.8);
      if (value > best) {second = best; best = value;}
      else if (value > second) second = value;
    }
    return Math.min(18, best + 0.4 * second) - delay;
  }

  function value(c, info, playing) {
    const name = c.name;
    let score = connections(c,info,playing);
    if (board.has('Ecological Zone')) score += triggers(info) * 4;
    if (board.has('Decomposers')) score += (triggers(info) + Number(tag(info,'microbe'))) * 2.5;
    if (name === 'Ecological Zone') score += 8; // Both of its own tags trigger.
    if (name === 'Viral Enhancers' || name === 'Decomposers') score += Math.min(8, incomeTime * 2);
    if (hasAnimal && deliveries.has(name)) {
      // For an exclusive choice, only credit the improvement over the plants
      // the face evaluator already counted. Imported Nitrogen grants both.
      const alt = name === 'Imported Hydrogen' ? 3 : name === 'Large Convoy' ? 5 : 0;
      score += Math.max(0, deliveries.get(name) * (closing ? 10 : 7) - alt * (closing ? 0.55 : 2.5));
    }
    if (!playing && scoresJovians(name)) {
      if (jovians >= 2 && cost(c) <= budget + metal(info)) score += 7;
      if (recipient && (recipient.tags.jovian ?? 0) >= 2) {
        // The next seat may never see a late pack in a ranked draft.
        const reach = menu.type === 'rankPack' ? (menu.cards.length - menu.index) / menu.cards.length : 1;
        const threat = Math.min(24, 6 * (recipient.tags.jovian + 1));
        score += threat * reach / Math.sqrt(v.players.length - 1);
      }
    }
    if (!playing && name === 'Insects' && plants >= 2) score += Math.min(6, incomeTime * 2);
    return score;
  }

  // When the best project pays out once, compare playing its enabler first.
  // Both must be offered now and fit in cash alone. Never count a future draw,
  // shared metal or a hypothetical discount as money for the second move.
  function sequence(cards, score) {
    if (cards.length < 2 || menu.title !== 'Take your first action' || me.actionsTakenThisRound) return cards;
    const [payoff, ...rest] = cards;
    if (perJovian.has(payoff.name) || score(payoff) <= 0) return cards;
    const info = cardInfo(payoff.name);
    const first = rest.find(c => {
      if (cost(c) + cost(payoff) > me.megacredits || score(c) <= 0) return false;
      const before = link(c.name,payoff.name,info,plants,incomeTime);
      const after = link(payoff.name,c.name,cardInfo(c.name),plants,incomeTime);
      return before > after && before >= 3;
    });
    return first ? [first, ...cards.filter(c => c !== first)] : cards;
  }

  function animalTarget(c, prompt) {
    const amount = animalCount(prompt);
    if (!amount) return;
    const vp = cardInfo(c.name).face?.vp;
    if (vp?.item?.i !== 'res-animal') return 0;
    const held = board.get(c.name)?.resources ?? 0;
    return (Math.floor((held+amount)/vp.per) - Math.floor(held/vp.per)) * vp.points * 9;
  }
  function option(p,o) {
    if (o.type !== 'option' && o.type !== 'card') return;
    if (!p.options?.some(x => /^Gain (3|5) plants$/.test(messageText(x.title)))) return;
    const qty = animalCount(o);
    if (qty) {
      if (o.cards) return Math.max(0,...o.cards.filter(c => !c.isDisabled).map(c => animalTarget(c,o)));
      return animalTarget({name:o.title?.data?.[1]?.value},o);
    }
    const plants = /^Gain (3|5) plants$/.exec(messageText(o.title));
    if (plants) {
      const n = Number(plants[1]), need = board.has('Ecoline') ? 7 : 8;
      const converts = me.plants % need + n >= need;
      return converts ? (v.game.oxygenLevel < 14 ? 19 : 10) : closing ? 0.5 : 2 * n;
    }
  }
  return {value, animalTarget, option, connections, sequence};
}
