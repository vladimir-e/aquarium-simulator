/** What of a tank can be lived on. */

import type { SimulationState } from '../tank/state.js';
import { calculateTankGlassSurface } from '../base/geometry.js';
import { getFilterSurface } from './filter.js';
import { calculateHardscapeTotalSurface } from './hardscape.js';
import { getSubstrateSurface } from './substrate.js';

type Surfaced = Pick<SimulationState, 'tank' | 'equipment'>;

/**
 * Every colonisable cm² the tank's water runs over: the walls, the floor — the
 * bed's top where there is one — and the hardscape.
 */
export function calculateSurface({ tank, equipment }: Surfaced): number {
  return calculateTankGlassSurface(tank.capacity) + calculateHardscapeTotalSurface(equipment.hardscape.items);
}

/** Every colonisable cm²: the open surfaces, the bed's grains and the filter media. */
export const colonisableSurface = (state: Surfaced): number =>
  calculateSurface(state) +
  getSubstrateSurface(state.equipment.substrate.type, state.tank.capacity) +
  getFilterSurface(state.equipment.filter.type);
