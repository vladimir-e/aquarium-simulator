/**
 * Plant power — leaf area × health, summed across the tank.
 *
 * The same primitive feeds two consumers:
 *   - Fish vitality: `plantPower` saturates a shelter benefit.
 *   - Allelopathy: `plantPower` per litre is the dose that lowers every
 *     bloom's assimilation ceiling.
 *
 * Per-plant contribution is its rate units × `condition / 100`: a full
 * thriving sword counts 2.8, a full monte carlo patch 0.5, a half-grown
 * one half that, and a dying plant (condition 0) nothing. It stays linear
 * in leaf area: what caps the leaf a tank carries is the light its own
 * canopy leaves it, on the plant side.
 */

import type { Plant } from '../tank/state.js';
import { rateUnits, unitOf } from './plants/canopy.js';

export function getPlantPower(plants: readonly Pick<Plant, 'species' | 'budget' | 'condition'>[]): number {
  let total = 0;
  for (const plant of plants) {
    total += rateUnits(unitOf(plant)) * (plant.condition / 100);
  }
  return total;
}
