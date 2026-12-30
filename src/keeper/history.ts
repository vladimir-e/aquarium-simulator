import type { SimulationState } from '../simulation/index.js';
import { HOURS_PER_DAY } from './schedule.js';

/** Mid-afternoon, lights on — when a keeper reaches for the test kit, before the day's chores. */
export const SAMPLE_HOUR = 14;

/** The tank as it stood at each sampled hour, oldest first. */
export type History = SimulationState[];

export type Sampler = (history: History, state: SimulationState) => void;

/** Records a state once a day at the sample hour, and at any tick asked for beside it. */
export function sampler(sampleAt: Iterable<number> = []): Sampler {
  const asked = new Set(sampleAt);
  return (history, state) => {
    if (state.tick % HOURS_PER_DAY === SAMPLE_HOUR || asked.has(state.tick)) history.push(state);
  };
}
