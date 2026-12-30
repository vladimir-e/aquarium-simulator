import type { SimulationState } from '../state.js';
import { getAirPumpFlow } from './air-pump.js';
import { getFilterFlow } from './filter.js';
import { getPowerheadFlow } from './powerhead.js';

/** L/h moving through the tank: the filter, the powerhead and the uplift of the air pump's bubbles, whichever run. */
export function calculateCirculation({ tank, equipment }: Pick<SimulationState, 'tank' | 'equipment'>): number {
  const { filter, powerhead, airPump } = equipment;
  return (
    (filter.enabled ? getFilterFlow(filter.type, tank.capacity) : 0) +
    (powerhead.enabled ? getPowerheadFlow(powerhead.flowRateGPH) : 0) +
    (airPump.enabled ? getAirPumpFlow(tank.capacity) : 0)
  );
}
