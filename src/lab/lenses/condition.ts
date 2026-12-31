import type { SimulationState } from '../../index.js';
import type { Species } from '../draw/catalogue.js';
import { DAY } from '../figures.js';
import type { LabTank } from '../terms.js';

/** Good health. A condition settles where what harms it meets what mends it, a little under 100, and breathes by the day. */
export const WELL = 80;

/** Points a condition has to move by in a day to be going anywhere. */
const MOVED = 1;

type Lived = Pick<LabTank, 'state' | 'day'>;

/** The condition of every one of a species, a colony's as one. */
export const conditionsOf = ({ fish, colonies, plants }: SimulationState, species: Species): number[] => [
  ...fish.filter((one) => one.species === species).map(({ health }) => health),
  ...[...colonies, ...plants].filter((one) => one.species === species).map(({ condition }) => condition),
];

/** How far the worst off of a species has come since this hour yesterday, in points; null with no day of it on record. */
export function sinceYesterday({ state, day }: Lived, species: Species): number | null {
  const was = day.find(({ tick }) => tick === state.tick - DAY)?.fares[species];
  const now = conditionsOf(state, species);
  return was && now.length > 0 ? Math.min(...now) - was.condition : null;
}

export type Course = 'falling' | 'steady' | 'mending';

export function courseOf(tank: Lived, species: Species): Course | null {
  const moved = sinceYesterday(tank, species);
  if (moved === null) return null;
  return moved <= -MOVED ? 'falling' : moved >= MOVED ? 'mending' : 'steady';
}
