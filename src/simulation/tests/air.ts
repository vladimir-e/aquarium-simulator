import type { SimulationState } from '../state.js';
import type { GasHours } from '../systems/gas-exchange.js';

let isShutOut = false;

/** The hour a tank's gases open on, or one no gas crosses the surface in while `airless` runs: what a test mocks `gasHours` with. */
export function underAir({ resources }: Pick<SimulationState, 'resources'>, hours: GasHours): GasHours {
  return isShutOut ? { oxygen: { untouched: resources.oxygen, kept: 1 }, co2: { ...hours.co2, rate: 0 } } : hours;
}

/** Runs the tank with the air shut out of it. */
export function airless<T>(run: () => T): T {
  isShutOut = true;
  try {
    return run();
  } finally {
    isShutOut = false;
  }
}
