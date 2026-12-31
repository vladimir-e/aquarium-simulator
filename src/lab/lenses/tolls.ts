import type { GaugeId } from '../bands/gauges.js';
import type { Side } from '../bands/bands.js';
import { drawingOf, isAnimal, type Species } from '../draw/catalogue.js';
import type { Toll, Tolls } from '../tank/hour.js';
import { capital } from './balance.js';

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

export const points = (perDay: number): string => perDay.toFixed(perDay >= 9.95 ? 0 : 1);
/** Whether a cost is one there is a figure for. */
const isFelt = ({ perDay }: { perDay: number }): boolean => Number(points(perDay)) > 0;
/** Points a day an organism is said to be losing to something, where nothing is wrong. */
const WORTH_TELLING = 0.5;

export const notableCost = (toll: Toll | undefined): Toll['costs'][number] | null => toll?.costs.find(({ perDay }) => perDay >= WORTH_TELLING) ?? null;

const spent = ({ costs }: Toll): number => costs.reduce((sum, { perDay }) => sum + perDay, 0);

const gravestCost = (toll: Toll | undefined): Toll['costs'][number] | null => toll?.costs.find(isFelt) ?? null;

/** What one species pays and makes back, whichever harm is the gravest. */
export function sayToll(toll: Toll | undefined, from = 'them', they = 'they make'): string | null {
  const cost = gravestCost(toll);
  if (!toll || !cost) return null;
  return `${capital(HARMS[cost.by]!)} takes ${points(cost.perDay)} condition a day from ${from}, ${heals(toll, they)}.`;
}

const heals = (toll: Toll, they = 'they make'): string => (toll.earns > spent(toll) ? `and ${they} back ${points(toll.earns)}` : `more than the ${points(toll.earns)} ${they} back`);

/** Who pays most for a figure out of its band, and whether they can; null for one no condition answers to. */
export function tollOf(gauge: GaugeId, side: Side, tolls: Tolls): string | null {
  const by = gauge === 'oxygen' && side === 'low' ? 'oxygen' : BY[gauge];
  if (!by) return null;
  const payers = (Object.entries(tolls) as [Species, Toll][])
    .filter(([species]) => isAnimal(species))
    .flatMap(([species, toll]) => toll.costs.filter((cost) => cost.by === by && isFelt(cost)).map(({ perDay }) => ({ species, toll, perDay })))
    .sort((a, b) => b.perDay - a.perDay);
  const [most] = payers;
  if (!most) return Object.keys(tolls).some((species) => isAnimal(species as Species)) ? 'It is not hurting anyone yet.' : null;
  return `It costs the ${drawingOf(most.species).many} ${points(most.perDay)} condition a day, ${heals(most.toll)}.`;
}
