/**
 * How far an organism's hardiness carries an edge, and how a published lethal
 * concentration or temperature reads into one.
 *
 * Under a steady damage D %/h, against the b %/h of its deficit a clean, fed
 * tank earns back, condition runs 100 − (D/b)(1 − e^−bt). The toxin severities
 * are rated so that the e-folds a published 96-hour LC50 stands past the edge
 * charge the damage that empties that curve over those hours; read the other
 * way, a species' own LC50 gives it its own edge on the same rating.
 *
 * A lethal temperature is read by the trial it was found in. Water held at it
 * for 96 hours and water moved a degree a day until the animal dies are one
 * integration, of the same charge against the same income over two courses of
 * temperature. The third kind, `lives`, is no integration but a convention: the
 * figure is the edge. It carries three sorts, and each species says which its
 * own is: an incipient lethal temperature, where half survive an indefinite
 * exposure; a summary's sentence; and water its kind winters in, only a bound.
 *
 * Half are dead at an incipient limit, yet it is read as the edge, where the
 * injury starts, because the energy budget already charges a warm fish. Ten
 * guppies kept 90 days, their edge at 32.5 °C, leave 9 at health 77 at 32.2 °C,
 * 9 at 70 at 32.5, 6 at 8 at 32.7, and none past day 16 at 33: the engine's own
 * indefinite limit falls just above the edge, by Gibson's "slightly above 32".
 */

import { risingRoot } from '../core/kinetics.js';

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

/** The trial a lethal temperature, °C, comes from. */
export type ThermalFigure =
  /** Held there, half are dead in 96 hours. */
  | { held: number }
  /** Water warmed or cooled a degree a day kills them on reaching it. */
  | { ramped: number }
  /** Read as the edge itself: a 50 % limit of indefinite exposure, a summary's sentence or a bound. */
  | { lives: number };

/** °C an hour of a trial that moves a degree a day. */
const RAMP = 1 / 24;

/** Condition lost by water `degrees` past the edge, reached at that pace from it, at a damage of `severity` a degree. */
function lostToRamp(degrees: number, severity: number): number {
  const hours = degrees / RAMP;
  return (severity * RAMP * (hours - (1 - Math.exp(-RATED_INCOME * hours)) / RATED_INCOME)) / RATED_INCOME;
}

/** °C past an animal's edge that the trial's figure stands, at a damage of `severity` a degree. */
function degreesPast(figure: ThermalFigure, severity: number): number {
  if ('held' in figure) return LETHAL_DAMAGE / severity;
  if ('ramped' in figure) return risingRoot((degrees) => lostToRamp(degrees, severity) - 100, 0, 100);
  return 0;
}

const celsius = (figure: ThermalFigure): number => Object.values(figure)[0];

/** Where cold starts to harm an animal of this figure, °C. */
export const coldEdge = (figure: ThermalFigure, severity: number): number => celsius(figure) + degreesPast(figure, severity);

/** Where heat does, °C. */
export const heatEdge = (figure: ThermalFigure, severity: number): number => celsius(figure) - degreesPast(figure, severity);
