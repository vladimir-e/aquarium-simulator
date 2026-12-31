import type { SimulationState } from '../../index.js';
import type { Species } from '../draw/catalogue.js';
import { DAY } from '../figures.js';
import type { LabTank } from '../terms.js';

/** Good health. A condition settles where what harms it meets what mends it, a little under 100, and breathes by the day. */
export const WELL = 80;

/** Points a condition has to gain or lose in a day to be going anywhere. */
const GOING = 1;

export type Lived = Pick<LabTank, 'state' | 'day'>;

interface One {
  id: string;
  condition: number;
}

/** Everyone of a species, a colony as one. */
const onesOf = ({ fish, colonies, plants }: SimulationState, species: Species): One[] => [
  ...fish.filter((one) => one.species === species).map(({ id, health }) => ({ id, condition: health })),
  ...colonies.filter((one) => one.species === species).map(({ condition }) => ({ id: species, condition })),
  ...plants.filter((one) => one.species === species).map(({ id, condition }) => ({ id, condition })),
];

export const conditionsOf = (state: SimulationState, species: Species): number[] => onesOf(state, species).map(({ condition }) => condition);

export interface Cost {
  /** The engine's name for what took it. */
  by: string;
  points: number;
}

/** What the last day took from the condition of one, and what it gave back, in points. */
export interface Toll {
  /** Hours since its record begins: a day, or fewer for one that came later. */
  hours: number;
  /** Largest first. */
  costs: Cost[];
  earned: number;
  /** What it earned less all it lost. */
  net: number;
  /** Its condition as its record begins. */
  began: number;
}

/** Null for one no hour has passed over. */
export function tollOn({ state, day }: Lived, species: Species, id: string): Toll | null {
  const lived = day.flatMap(({ tick, fares }) => {
    const fare = tick > state.tick - DAY ? fares[species]?.[id] : undefined;
    return fare ? [{ tick, ...fare }] : [];
  });
  const [first] = lived;
  if (!first) return null;
  const lost = (costs: Record<string, number>): number => Object.values(costs).reduce((sum, points) => sum + points, 0);
  const costs = new Map<string, number>();
  for (const hour of lived) for (const [by, points] of Object.entries(hour.costs)) costs.set(by, (costs.get(by) ?? 0) + points);
  return {
    hours: state.tick - first.tick + 1,
    costs: [...costs].map(([by, points]) => ({ by, points })).sort((a, b) => b.points - a.points),
    earned: lived.reduce((sum, { earned }) => sum + earned, 0),
    net: lived.reduce((sum, hour) => sum + hour.earned - lost(hour.costs), 0),
    began: first.condition - first.earned + lost(first.costs),
  };
}

export type Course = 'falling' | 'steady' | 'mending';

/** Which way its hours took one. Less than a day of them shows a fall and no more: the rest may be the hour of the day. */
export function courseOn({ hours, net }: Toll): Course | null {
  if (net <= -GOING) return 'falling';
  if (hours < DAY) return null;
  return net >= GOING ? 'mending' : 'steady';
}

/** The one a species is judged by. */
export interface Judge extends One {
  toll: Toll;
  course: Course | null;
  isWeakest: boolean;
}

/**
 * The weakest of a species whose course can be told, by its own hours, so nobody
 * who comes or goes moves it; where none can, the weakest with an hour on record.
 */
export function judgeOf(tank: Lived, species: Species): Judge | null {
  const all = onesOf(tank.state, species).sort((a, b) => a.condition - b.condition);
  const judges = all.flatMap((one, i): Judge[] => {
    const toll = tollOn(tank, species, one.id);
    return toll ? [{ ...one, toll, course: courseOn(toll), isWeakest: i === 0 }] : [];
  });
  return judges.find(({ course }) => course !== null) ?? judges[0] ?? null;
}

export const courseOf = (tank: Lived, species: Species): Course | null => judgeOf(tank, species)?.course ?? null;

/** Whether everyone of a species whose course can be told is falling. */
export const allFall = (tank: Lived, species: Species): boolean =>
  onesOf(tank.state, species).every(({ id }) => {
    const toll = tollOn(tank, species, id);
    const course = toll && courseOn(toll);
    return course === null || course === 'falling';
  });
