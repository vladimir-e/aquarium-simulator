/**
 * Plants — the canopy and the light at each plant's height. The flora pass
 * (`flora/`) runs them through their hour beside the blooms.
 */

import type { SimulationState } from '../state.js';
import { calculateTankHeight } from '../core/geometry.js';
import type { LightLoss } from '../algae/light-loss.js';
import { canopyLight, lightAtHeight, unitOf, type FloorLight, type PlantLight } from './canopy.js';

/**
 * Every plant's light, in `plants` order, where this much of it lands at the
 * floor through water and blooms that take this `loss`. One O(N²) canopy pass.
 */
export function readPlantLight(
  { plants, tank: { capacity } }: Pick<SimulationState, 'plants' | 'tank'>,
  floor: FloorLight,
  loss: LightLoss
): PlantLight[] {
  const depth = calculateTankHeight(capacity);
  return canopyLight(plants, capacity, loss).map((canopy, i) => lightAtHeight(unitOf(plants[i]), canopy, floor, depth));
}

export { offerCarbon, plantFixer } from '../systems/photosynthesis.js';
export type { CarbonFixer } from '../systems/photosynthesis.js';
export {
  LEAF_AREA_PER_RATE_UNIT,
  plantHeight,
  leafArea,
  rateUnits,
  tissueMass,
  sizeOf,
  unitOf,
  canopyLight,
  floorCover,
  floorShade,
  floorLight,
  isOvergrown,
} from './canopy.js';
export type { CanopyLight, FloorLight, LightPath, PlantLight, Planted, Unit } from './canopy.js';
export { MIN_PLANTABLE_SIZE, isPlantableSize } from './create-plant.js';
export {
  speciesDemand,
  formHalfSaturations,
  formShares,
  bedPool,
  tankPools,
  plantFeeder,
  poolDraws,
  nutrientsIn,
} from '../systems/nutrients.js';
export type { Feeder, NutrientPool, TankPools, PoolDraw } from '../systems/nutrients.js';
export {
  computePlantVitality,
  buildPlantStressors,
  buildPlantBenefits,
  plantNitrateEdge,
} from '../systems/plant-vitality.js';
