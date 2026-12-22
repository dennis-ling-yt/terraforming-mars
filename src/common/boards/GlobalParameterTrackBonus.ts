/**
 * A bonus printed on a global-parameter track, granted to the player who raises the parameter
 * across the threshold value (upward).
 *
 * Player benefits (production, cards, a colony, TR) are skipped during the solar (World Government)
 * phase; `ocean`/`temperature` apply regardless and can cascade.
 */
export type GlobalParameterTrackBonus =
  'heatproduction' |
  'ocean' |
  'temperature' |
  'plant' |
  'drawcard' |
  'colony' |
  'tr';

/**
 * A threshold on a global-parameter track and the bonus granted when the track rises from below
 * `value` to at-or-above it.
 */
export type GlobalParameterThreshold = {
  value: number;
  bonus: GlobalParameterTrackBonus;
};
