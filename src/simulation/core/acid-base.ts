/** How the water's pH splits what is dissolved in it: ammonia from ammonium, nitrous acid from nitrite. */

import type { Resources } from '../state.js';
import { getPpm } from '../resources/helpers.js';
import { getPh } from './carbonate.js';
import { MW_HNO2, MW_NO2 } from './chemistry.js';
import { KELVIN } from './kinetics.js';

/**
 * Fraction of total ammonia (TAN = NH3 + NH4⁺) that exists as unionized
 * NH3 at the given pH and temperature. The unionized form is what
 * actually crosses gills and poisons fish; NH4⁺ is one to two orders
 * of magnitude less toxic.
 *
 * Emerson et al. (1975): pKa = 0.09018 + 2729.92 / T_K.
 *   f_NH3 = 1 / (1 + 10^(pKa - pH))
 *
 * This is chemistry, not calibration. Reference values
 * at 25 °C: pH 6.5 → 0.18 %; pH 7.0 → 0.56 %; pH 7.5 → 1.77 %;
 * pH 8.0 → 5.37 %; pH 8.5 → 15.3 %. A tank running at pH 6.5 carries
 * ~30× less toxic NH3 than the same TAN at pH 8.0.
 */
export function unionizedAmmoniaFraction(ph: number, temperatureC: number): number {
  const tempK = temperatureC + KELVIN;
  const pKa = 0.09018 + 2729.92 / tempK;
  return 1 / (1 + Math.pow(10, pKa - ph));
}

/**
 * Share of nitrite standing as nitrous acid, HNO₂, at this pH and temperature:
 * tenfold more for each unit the pH falls, 0.05 % at pH 6.5 and 0.7 % at 5.5.
 *
 * Anthonisen et al. (1976): Ka = exp(−2300 / T_K), a pKa of 3.35 at 25 °C.
 */
export function nitrousAcidFraction(ph: number, temperatureC: number): number {
  const pKa = 2300 / (temperatureC + KELVIN) / Math.LN10;
  return 1 / (1 + Math.pow(10, ph - pKa));
}

/** Unionized NH₃ in the water right now, ppm — the share of total ammonia that poisons. */
export function freeAmmoniaPpm(
  resources: Pick<Resources, 'ammonia' | 'water' | 'temperature' | 'co2' | 'kh'>
): number {
  return (
    getPpm(resources.ammonia, resources.water) *
    unionizedAmmoniaFraction(getPh(resources), resources.temperature)
  );
}

/** The part of the nitrite standing as nitrous acid, ppm of HNO₂. */
export function nitrousAcidPpm(
  { nitrite, water, temperature, ph }: Pick<Resources, 'nitrite' | 'water' | 'temperature'> & { ph: number }
): number {
  return getPpm(nitrite, water) * (MW_HNO2 / MW_NO2) * nitrousAcidFraction(ph, temperature);
}
