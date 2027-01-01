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

import type { Plant } from '../state.js';
import { CO2_TO_CH2O_MASS_RATIO, CO2_TO_O2_MASS_RATIO, MG_PER_G } from '../core/chemistry.js';
import { inorganicCarbon, usableCarbon } from '../core/carbonate.js';
import { lightSaturationFactor, monodFactor, type ThermalPace } from '../core/kinetics.js';
import { sum } from '../core/sum.js';
import { getCo2HalfSaturation, plantTraits } from '../plants/species.js';
import { metabolicRateUnits, saturationIrradiance } from './flora.js';
import { carbonLeft, type CarbonHour } from './gas-exchange.js';
import { rateUnits, sizeOf } from '../plants/canopy.js';

/** Photosynthesis rate per rate unit of leaf at growth rate 1, per hour. */
// Quoted at 20 °C from 25 °C readings, 1.42× higher on the Arrhenius rise.
export const BASE_PHOTOSYNTHESIS_RATE = 0.7;

/**
 * mg of CO2 carried by one rate unit — an hour of 500 cm² of leaf at growth
 * rate 1 under saturating light and carbon at 25 °C. Photosynthesis fixes it into
 * photosynthate and burning that releases it: one reaction run both ways, so
 * one yield. The oxygen partner derives at `CO2_TO_O2_MASS_RATIO`.
 */
// Pinned against a grown-in planted 150 L — three
// swords, four monte carlo patches, two java ferns and an anubias, all full:
// 13.4 rate units of leaf, 13.3 at their growth rates — which makes 0.5–1
// mg/L/h of gross oxygen through the photoperiod. A rate unit is an hour of
// 500 cm² of leaf at growth rate 1, at 25 °C, full carbon *and* saturating
// light.
// Under the planted preset's 90 PAR and 0.5 bps that tank admits 14–32.
export const CO2_PER_RATE_UNIT = 30.0;

/** One draw on the water's carbon over the hour: the mg of CO₂ it takes in water rich in it, the free CO₂ (mg/L) it takes half that on, and its affinity for bicarbonate. */
export interface CarbonFixer {
  capacity: number;
  co2HalfSaturation: number;
  bicarbonateAffinity: number;
}

/**
 * mg of CO₂ metabolic rate units fix over the hour in water rich in carbon, at
 * their light response `tanh(PAR / Ik)` and their supply pace:
 * `m × lightResponse × BASE_PHOTOSYNTHESIS_RATE × supply × CO2_PER_RATE_UNIT`.
 */
export function carbonCapacity(
  units: number,
  lightResponse: number,
  { supply }: Pick<ThermalPace, 'supply'>
): number {
  return units * lightResponse * BASE_PHOTOSYNTHESIS_RATE * supply * CO2_PER_RATE_UNIT;
}

/** A plant as photosynthesis reads it, at the PAR on its mean leaf: its vigour lifts the ceiling it fixes to. */
export function plantFixer(
  plant: Pick<Plant, 'species' | 'budget' | 'vigour'>,
  par: number,
  pace: Pick<ThermalPace, 'supply'>
): CarbonFixer {
  const traits = plantTraits(plant.species);
  return {
    capacity: carbonCapacity(
      (1 + plant.vigour) * metabolicRateUnits(rateUnits({ species: plant.species, size: sizeOf(plant) }), traits),
      lightSaturationFactor(par, saturationIrradiance(traits)),
      pace
    ),
    co2HalfSaturation: getCo2HalfSaturation(plant.species),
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
