/**
 * How far an organism's hardiness carries an edge, and how a published lethal
 * concentration reads into one.
 *
 * Under a steady damage D %/h, against the b %/h of its deficit a clean, fed
 * tank earns back, condition runs 100 − (D/b)(1 − e^−bt). The toxin severities
 * are rated so that the e-folds a published 96-hour LC50 stands past the edge
 * charge the damage that empties that curve over those hours; read the other
 * way, a species' own LC50 gives it its own edge on the same rating.
 */

/** Hours a 96-hour LC50 is read over. */
const LETHAL_HOURS = 96;

/** The %/h of its deficit the tank the severities are rated against earns back. */
const RATED_INCOME = 0.01;

/** Damage, %/h, that takes a whole condition to 0 over those hours against that income. */
export const LETHAL_DAMAGE = (100 * RATED_INCOME) / (1 - Math.exp(-RATED_INCOME * LETHAL_HOURS));

/** How far past the edge an organism of hardiness 1 tolerates. */
export const HARDY_TOLERANCE = 2;

/** How far out an organism of this hardiness carries each edge: × for a toxin, ÷ for oxygen. */
export function toleranceFactor(hardiness: number): number {
  return HARDY_TOLERANCE ** hardiness;
}

/** The edge, ppm before hardiness, that puts a species' 96-hour LC50 where the severity rates one. */
export function toxinEdgeFromLC50(lc50: number, hardiness: number, severity: number): number {
  return lc50 / (Math.exp(LETHAL_DAMAGE / severity) * toleranceFactor(hardiness));
}

/** The 96-hour LC50, ppm, a severity puts on an organism of this hardiness holding that edge. */
export function lc50FromToxinEdge(edge: number, hardiness: number, severity: number): number {
  return edge * Math.exp(LETHAL_DAMAGE / severity) * toleranceFactor(hardiness);
}
