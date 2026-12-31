import type { GaugeId } from '../bands/gauges.js';
import type { Side } from '../bands/bands.js';
import { drawingOf, isAnimal, type Species } from '../draw/catalogue.js';
import { DAY, capital } from '../figures.js';
import type { LabTank } from '../terms.js';
import { courseOf } from './condition.js';

/** What harms an organism, by the engine's name for it, as the subject of what it takes. */
export const HARMS: Record<string, string> = {
  ph: 'pH',
  gh: 'hardness',
  shell: 'soft water on their shells',
  ammonia: 'ammonia',
  nitrite: 'nitrite',
  nitrate: 'nitrate',
  co2: 'CO₂',
  oxygen: 'thin oxygen',
  starvation: 'hunger',
  waterLevel: 'low water',
  flow: 'the current',
  age: 'age',
  light: 'too much light',
  nutrients: 'lack of plant food',
};

/** The harm a figure out of its band does. */
const BY: Partial<Record<GaugeId, string>> = {
  freeAmmonia: 'ammonia',
  ammonia: 'ammonia',
  nitrite: 'nitrite',
  nitrate: 'nitrate',
  co2: 'co2',
  ph: 'ph',
  gh: 'gh',
  level: 'waterLevel',
};

type Lived = Pick<LabTank, 'state' | 'day'>;

interface Cost {
  by: string;
  points: number;
}

/** What the last day took from the condition of the worst off of a species, and what it gave back, in points. */
export interface Toll {
  /** Largest first. */
  costs: Cost[];
  earned: number;
}

export function tollOf({ state, day }: Lived, species: Species): Toll {
  const costs = new Map<string, number>();
  let earned = 0;
  for (const { tick, fares } of day) {
    const fare = fares[species];
    if (!fare || tick <= state.tick - DAY) continue;
    earned += fare.earned;
    for (const [by, amount] of Object.entries(fare.costs)) costs.set(by, (costs.get(by) ?? 0) + amount);
  }
  return { costs: [...costs].map(([by, points]) => ({ by, points })).sort((a, b) => b.points - a.points), earned };
}

export const sayPoints = (points: number): string => points.toFixed(points >= 9.95 ? 0 : 1);
/** Whether a cost is one there is a figure for. */
const isFelt = ({ points }: Cost): boolean => Number(sayPoints(points)) > 0;
/** Points in a day worth a word where nothing is wrong. */
const WORTH_TELLING = 0.5;

export const notableCost = ({ costs }: Toll): Cost | null => costs.find(({ points }) => points >= WORTH_TELLING) ?? null;

/** What a species made of what one harm took from it. */
function madeBack(tank: Lived, species: Species, took: number, who: string): string {
  if (courseOf(tank, species) === 'steady') return `and ${who} made it back`;
  const back = sayPoints(tollOf(tank, species).earned);
  return Number(sayPoints(took)) > Number(back) ? `more than the ${back} ${who} made back` : `and ${who} made back ${back}`;
}

/** What the last day cost a species and gave it back, whichever harm is the gravest. */
export function sayToll(tank: Lived, species: Species, from = 'them', who = 'they'): string | null {
  const cost = tollOf(tank, species).costs.find(isFelt);
  return cost ? `${capital(HARMS[cost.by]!)} took ${sayPoints(cost.points)} condition from ${from} in the last day, ${madeBack(tank, species, cost.points, who)}.` : null;
}

/** Who paid most for a figure out of its band, and whether they could; null for one no condition answers to. */
export function sayCostOf(gauge: GaugeId, side: Side, tank: Lived): string | null {
  const by = gauge === 'oxygen' && side === 'low' ? 'oxygen' : BY[gauge];
  const lived = [...new Set(tank.day.flatMap(({ fares }) => Object.keys(fares) as Species[]))].filter(isAnimal);
  if (!by || lived.length === 0) return null;
  const [most] = lived
    .flatMap((species) => tollOf(tank, species).costs.filter((cost) => cost.by === by && isFelt(cost)).map(({ points }) => ({ species, points })))
    .sort((a, b) => b.points - a.points);
  if (!most) return 'It has not hurt anyone yet.';
  return `It took ${sayPoints(most.points)} condition from the ${drawingOf(most.species).many} in the last day, ${madeBack(tank, most.species, most.points, 'they')}.`;
}
