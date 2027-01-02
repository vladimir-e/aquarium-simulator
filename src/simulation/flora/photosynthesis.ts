/**
 * Photosynthesis — plants and algae alike.
 *
 * Light and carbon set the photosynthate each flora is offered over the hour,
 * all of it drawn on the one stock of dissolved carbon. What its reserve takes
 * of that is fixed: it draws its CO₂ and releases its O₂. Carbon taken as
 * bicarbonate leaves its hydroxide behind, so the KH stands and pH rises. What
 * it burns — upkeep, the overhead of building, repair, structure lost starving —
 * releases the CO₂ back and takes the O₂, on the same yield.
 */

import type { Plant } from '../tank/state.js';
import { CO2_TO_CH2O_MASS_RATIO, CO2_TO_O2_MASS_RATIO, MG_PER_G } from '../base/chemistry.js';
import { inorganicCarbon, usableCarbon } from '../base/carbonate.js';
import { lightSaturationFactor, monodFactor, type ThermalPace } from '../base/kinetics.js';
import { sum } from '../base/sum.js';
import { getCo2HalfSaturation, plantTraits } from './plants/species.js';
import { saturationIrradiance } from './flora.js';
import type { FloraParams } from './flora-budget.js';
import { carbonLeft } from '../water/gas-exchange.js';
import type { CarbonHour } from '../tank/system.js';

/** One draw on the water's carbon over the hour: the mg of CO₂ it takes in water rich in it, the free CO₂ (mg/L) it takes half that on, and its affinity for bicarbonate. */
export interface CarbonFixer {
  capacity: number;
  co2HalfSaturation: number;
  bicarbonateAffinity: number;
}

/**
 * mg of CO₂ a flora that assimilates `ceiling` grams of photosynthate an hour at
 * its most fixes over this one in water rich in carbon, at its light response
 * `tanh(PAR / Ik)` and its supply pace.
 */
export const carbonCapacity = (ceiling: number, lightResponse: number, { supply }: Pick<ThermalPace, 'supply'>): number =>
  carbonGases(ceiling * lightResponse * supply).co2;

/** A plant as photosynthesis reads it, at the PAR on its mean leaf: it fixes to the ceiling its own budget's params set its tissue. */
export function plantFixer(
  { species, budget }: Pick<Plant, 'species' | 'budget'>,
  { pAm }: Pick<FloraParams, 'pAm'>,
  par: number,
  pace: Pick<ThermalPace, 'supply'>
): CarbonFixer {
  const traits = plantTraits(species);
  return {
    capacity: carbonCapacity(pAm * budget.structure, lightSaturationFactor(par, saturationIrradiance(traits)), pace),
    co2HalfSaturation: getCo2HalfSaturation(species),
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
