import {resources} from './design.ts';
import {signed} from './turnGuide.ts';
import type {MoveFeedback} from './moveFeedback.ts';
import type {PublicPlayer, Units} from './game.ts';

// Show production as printed on the player board. TR is separate from M€ production.
export function productionRates(player: PublicPlayer): Units {
  return {
    megacredits: player.megacreditProduction,
    steel: player.steelProduction,
    titanium: player.titaniumProduction,
    plants: player.plantProduction,
    energy: player.energyProduction,
    heat: player.heatProduction,
  };
}

export function balances(player: PublicPlayer) {
  const rates = productionRates(player);
  return (Object.keys(rates) as (keyof Units)[]).map(key => {
    const rate = rates[key];
    const amount = Number.isFinite(player[key]) ? player[key] : undefined;
    return {key, amount, production: Number.isFinite(rate) ? (rate >= 0 ? '+' : '') + rate : undefined};
  });
}

export function stockLabel(player: PublicPlayer, {key, amount, production}: ReturnType<typeof balances>[number],
  change?: MoveFeedback['resources'][keyof Units]) {
  const name = key === 'megacredits' ? 'Megacredits' : resources[key].label;
  let label = name + ', stock ' + (amount ?? 'unavailable') + ', production ' + (production ?? 'unavailable');
  if (key === 'steel' || key === 'titanium') {
    const value = player[`${key}Value`];
    label += Number.isFinite(value) ? ', worth ' + value + ' megacredits each' : ', worth unavailable';
  }
  if (change) {
    const details = [];
    if (change.stock) details.push('stock ' + signed(change.stock));
    if (change.production) details.push('production ' + signed(change.production));
    if (details.length) label += ', change in ' + details.join(', ');
  }
  return label;
}
