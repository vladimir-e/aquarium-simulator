import type { LogEntry, SimulationState } from '../simulation/index.js';

/** What a run added up to. */
export interface Tallies {
  hours: number;
  /** What the tank lost: fish, plant units, whole colonies, and blooms there was any of to see. */
  deaths: number;
  /** What the tank added to itself: fry born live or hatched, and plant offshoots. */
  births: number;
  alerts: number;
  waterChangedL: number;
  /** Grams fed by hand: an auto feeder's ration is not in it. */
  foodFedG: number;
}

export const NO_TALLIES: Readonly<Tallies> = { hours: 0, deaths: 0, births: 0, alerts: 0, waterChangedL: 0, foodFedG: 0 };

/** A death is a life event, not an alert, so only a warning without one counts. */
const isAlert = ({ severity, event }: LogEntry): boolean => severity === 'warning' && event === undefined;

const died = ({ deaths }: SimulationState): number => Object.values(deaths).reduce((sum, { count }) => sum + count, 0);

/** A run from the tank it started on to the one it left: its deaths off the state, the rest off the lines it logged on the way. */
export function tally(start: SimulationState, end: SimulationState): Tallies {
  const tallies: Tallies = { ...NO_TALLIES, hours: end.tick - start.tick, deaths: died(end) - died(start) };
  for (const log of end.logs.slice(start.logs.length)) {
    const { event, count = 1 } = log;
    if (event === 'fry-born' || event === 'eggs-hatched' || event === 'plant-propagated') tallies.births += count;
    else if (event === 'water-changed') {
      const removed = log.quantities?.[0];
      if (removed?.kind === 'volume') tallies.waterChangedL += removed.liters;
    } else if (event === 'fed') {
      const food = log.quantities?.[0];
      if (food?.kind === 'mass') tallies.foodFedG += food.grams;
    } else if (isAlert(log)) tallies.alerts += 1;
  }
  return tallies;
}

export const addTallies = (a: Tallies, b: Tallies): Tallies => ({
  hours: a.hours + b.hours,
  deaths: a.deaths + b.deaths,
  births: a.births + b.births,
  alerts: a.alerts + b.alerts,
  waterChangedL: a.waterChangedL + b.waterChangedL,
  foodFedG: a.foodFedG + b.foodFedG,
});
