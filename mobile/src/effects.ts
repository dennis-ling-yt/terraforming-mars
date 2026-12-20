import {actionEffects} from './effects-actions.ts';
import {automatedEffects} from './effects-automated.ts';
import {openingEffects} from './effects-opening.ts';

// Standard projects have their own identifiers, even when a project card shares the title.
export const standardDescriptions: Record<string, string> = {
  'Sell Patents': 'Discard project cards for 1 M€ each.',
  'Power Plant:SP': 'Increase energy production one step.',
  'Asteroid:SP': 'Raise the temperature one step.',
  Aquifer: 'Place an ocean tile.',
  Greenery: 'Place a greenery tile and raise oxygen one step.',
  City: 'Place a city tile and increase M€ production one step.',
};
const standardEffects = {
  'Sell Patents': 'Gain 1 M€ per discarded card',
  'Power Plant:SP': '+1 energy production',
  'Asteroid:SP': 'Raise temperature 1 step',
  Aquifer: 'Place an ocean',
  Greenery: 'Place greenery and raise oxygen',
  City: 'Place a city, +1 M€ production',
};

// Presentation only. Details, eligibility and payments still come from the engine.
const effects: Record<string, string> = {
  ...actionEffects,
  ...automatedEffects,
  ...openingEffects,
  ...standardEffects,
};

export function cardEffect(name: string): string | undefined {
  return Object.hasOwn(effects, name) ? effects[name] : undefined;
}
