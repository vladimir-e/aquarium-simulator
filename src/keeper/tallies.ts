import type { LogEntry } from '../simulation/index.js';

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

/** A death is a life event, not an alert, so only a warning without one counts. */
export const isAlert = ({ severity, event }: LogEntry): boolean => severity === 'warning' && event === undefined;

/** `hours` of a run by what its log says happened in them. */
export function tally(logs: readonly LogEntry[], hours: number): Tallies {
  const tallies: Tallies = { hours, deaths: 0, births: 0, alerts: 0, waterChangedL: 0, foodFedG: 0 };
  for (const log of logs) {
    const { event, count = 1 } = log;
    if (event === 'fish-died' || event === 'plant-died' || event === 'algae-died' || event === 'colony-died') tallies.deaths += count;
    else if (event === 'fry-born' || event === 'eggs-hatched' || event === 'plant-propagated') tallies.births += count;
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
