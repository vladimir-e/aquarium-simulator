import type { Resources } from '../tank/state.js';
import { mapForms, type FormVector, type NutrientForm } from '../base/nutrients.js';
import type { TankPools } from '../flora/nutrients.js';

export const ZERO_FORMS: Readonly<FormVector> = Object.freeze(mapForms(() => 0));

/** A tank whose bed holds a copy of what its water does: every plant reads the water's shares, wherever it feeds. */
export function mirroredPools(water: Pick<Resources, NutrientForm | 'water'>): TankPools {
  return [
    { stock: water, volume: water.water },
    { stock: mapForms((f) => water[f]), volume: water.water },
  ];
}
