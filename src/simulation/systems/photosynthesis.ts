/**
 * Photosynthesis — plants and algae alike.
 *
 * Light and carbon set the photosynthate each flora is offered over the hour,
 * all of it drawn on the one stock of dissolved carbon. What its reserve takes
 * of that is fixed: it draws its CO₂ and releases its O₂. Carbon taken as
 * bicarbonate leaves its hydroxide behind, so the KH stands and pH rises. What it burns — upkeep, the overhead
 * of building, repair, structure lost starving — releases the CO₂ back and
 * takes the O₂, on the same yield.
 */

import type { Plant } from '../state.js';
import type { PlantsConfig } from '../config/plants.js';
import { plantsDefaults } from '../config/plants.js';
import { CO2_TO_CH2O_MASS_RATIO, CO2_TO_O2_MASS_RATIO, MG_PER_G } from '../core/chemistry.js';
import { inorganicCarbon, usableCarbon } from '../core/carbonate.js';
import { lightSaturationFactor, monodFactor, type ThermalPace } from '../core/kinetics.js';
import { sum } from '../core/sum.js';
import { getCo2HalfSaturation, plantTraits } from '../plants/species.js';
import { metabolicRateUnits, saturationIrradiance } from './flora.js';
import { carbonLeft, type CarbonHour } from './gas-exchange.js';
import { rateUnits, sizeOf } from '../plants/canopy.js';

/** One draw on the water's carbon over the hour: the mg of CO₂ it takes in water rich in it, the free CO₂ (mg/L) it takes half that on, and its affinity for bicarbonate. */
export interface CarbonFixer {
  capacity: number;
  co2HalfSaturation: number;
  bicarbonateAffinity: number;
}

/**
 * mg of CO₂ metabolic rate units fix over the hour in water rich in carbon, at
 * their light response `tanh(PAR / Ik)` and their supply pace:
 * `m × lightResponse × basePhotosynthesisRate × supply × co2PerRateUnit`.
 */
export function carbonCapacity(
  units: number,
  lightResponse: number,
  { supply }: Pick<ThermalPace, 'supply'>,
  plantsConfig: PlantsConfig = plantsDefaults
): number {
  return units * lightResponse * plantsConfig.basePhotosynthesisRate * supply * plantsConfig.co2PerRateUnit;
}

/** A plant as photosynthesis reads it, at the PAR on its mean leaf: its vigour lifts the ceiling it fixes to. */
export function plantFixer(
  plant: Pick<Plant, 'species' | 'budget' | 'vigour'>,
  par: number,
  pace: Pick<ThermalPace, 'supply'>,
  plantsConfig: PlantsConfig = plantsDefaults
): CarbonFixer {
  const traits = plantTraits(plant.species);
  return {
    capacity: carbonCapacity(
      (1 + plant.vigour) * metabolicRateUnits(rateUnits({ species: plant.species, size: sizeOf(plant) }), traits),
      lightSaturationFactor(par, saturationIrradiance(traits, plantsConfig)),
      pace,
      plantsConfig
    ),
    co2HalfSaturation: getCo2HalfSaturation(plant.species, plantsConfig),
    bicarbonateAffinity: traits.bicarbonateAffinity,
  };
}

/**
 * mg of CO₂ each fixer is offered over the hour, in the order handed in, all
 * drawn on the one stock of carbon and what the surface trades it, each on its
 * own curve read at the water they leave the hour in together. The curve is
 * the two-substrate Monod, free CO₂ and bicarbonate competing for one enzyme,
 * which is one Monod on `usableCarbon`.
 */
export function offerCarbon(fixers: readonly CarbonFixer[], hour: CarbonHour, waterVolume: number): number[] {
  const offered = (level: number): number[] => {
    const carbon = inorganicCarbon(level, hour.dkh);
    return fixers.map(
      ({ capacity, co2HalfSaturation, bicarbonateAffinity }) =>
        capacity * monodFactor(usableCarbon(carbon, bicarbonateAffinity), co2HalfSaturation)
    );
  };
  if (waterVolume <= 0 || fixers.every(({ capacity }) => capacity === 0)) return fixers.map(() => 0);
  return offered(carbonLeft(hour, (level) => sum(offered(level)) / waterVolume));
}

/** Grams of photosynthate this many mg of CO₂ fix into. */
export function photosynthateOf(co2: number): number {
  return (co2 * CO2_TO_CH2O_MASS_RATIO) / MG_PER_G;
}

/** mg of each gas grams of photosynthate fixed or burned moves. */
interface CarbonGases {
  co2: number;
  oxygen: number;
}

export function carbonGases(grams: number): CarbonGases {
  const co2 = (grams * MG_PER_G) / CO2_TO_CH2O_MASS_RATIO;
  return { co2, oxygen: co2 * CO2_TO_O2_MASS_RATIO };
}
