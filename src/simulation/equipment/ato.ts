/**
 * Auto Top-Off (ATO) equipment - refills the tank from the tap once its level
 * drops past a threshold.
 */

import type { Effect } from '../core/effects.js';
import type { SimulationState } from '../state.js';
import { isPowered } from './power.js';
import { addTapWater, BLENDED } from '../core/blending.js';

/**
 * Water level threshold as fraction of capacity.
 * ATO triggers when water level falls below this threshold.
 */
export const WATER_LEVEL_THRESHOLD = 0.99;

/** Litres the ATO adds this tick: back to full once the level has dropped past its threshold. */
export function atoRefill(ato: SimulationState['equipment']['ato'], water: number, capacity: number): number {
  return isPowered(ato) && water < capacity * WATER_LEVEL_THRESHOLD ? capacity - water : 0;
}

export function atoUpdate({ resources, environment, equipment, tank }: SimulationState): Effect[] {
  const refill = atoRefill(equipment.ato, resources.water, tank.capacity);
  if (refill <= 0) return [];
  const filled = addTapWater(resources, environment, refill);
  return BLENDED.flatMap((resource) => {
    const delta = filled[resource] - resources[resource];
    return delta === 0 ? [] : [{ tier: 'immediate', resource, delta, source: 'ato' }];
  });
}
