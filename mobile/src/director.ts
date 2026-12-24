import {cardInfo} from './cards.ts';
import type {PlayerView, Prompt} from './game.ts';

export function directorPreview(prompt: Prompt, view: PlayerView) {
  const card = prompt.cards![0];
  const extra = Math.max(0, -(cardInfo(card.name).startingMegaCredits ?? 0));
  const total = 12 + extra;
  const {megacredits, heat, tableau} = view.thisPlayer;
  // An older server may only provide the printed cost and the initial warning.
  const spendable = prompt.director?.spendable ??
    megacredits + (tableau.some(c => c.name === 'Helion') ? heat : 0);
  const usesHeat = spendable > megacredits;
  const warned = !!card.warnings?.includes('preludeFizzle');
  const placementUnknown = !prompt.director && card.name === 'Aquifer Turbines' && spendable < total && !warned;
  const shortfall = prompt.director?.shortfall ?? Math.max(0, total - spendable);
  const discarded = prompt.director?.discarded ?? (warned || (!placementUnknown && shortfall > 0));
  const paidLabel = discarded || placementUnknown ? 'Spend 12 M€ + 1 Director' : `Play for ${total} M€ + 1 Director`;
  const warning = placementUnknown ? 'The ocean bonus must cover the shortfall or the Prelude will be discarded for 15 M€.'
    : shortfall > 0 ? `${shortfall} M€ short of the ${spendable + shortfall} M€ needed to play.`
    : undefined;
  const outcome = discarded ? 'The Prelude will be discarded. Receive 15 M€.'
    : extra ? `12 M€ for the action + ${extra} M€ for the Prelude.` : undefined;
  const placement = !discarded && !placementUnknown && spendable < total
    ? 'Choose an ocean space that covers the difference.' : undefined;
  const balance = discarded
    ? `${spendable} → ${spendable + 3} M€${usesHeat ? ' including heat' : ''}`
    : usesHeat && extra ? `${megacredits} M€ + ${spendable - megacredits} heat available` : undefined;
  return {paidLabel, warning, outcome, placement, balance, discarded};
}
