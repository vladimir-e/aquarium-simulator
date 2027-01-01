import type { SimulationState } from '../state.js';

export const HOURS_PER_DAY = 24;

export function getHourOfDay(state: Pick<SimulationState, 'tick'>): number {
  return state.tick % HOURS_PER_DAY;
}
