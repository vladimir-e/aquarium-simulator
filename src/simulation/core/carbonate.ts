/**
 * pH as the carbonate buffer sets it: CO₂ gives up a proton for every
 * bicarbonate it leaves, so the bicarbonate in the water is the KH and the
 * protons together, and Henderson–Hasselbalch on the pair, in hobby units, is
 * `CO₂ = 3 × (KH + protons) × 10^(7 − pH)`. In buffered water the protons are
 * nothing beside the KH and this is the hobby chart; as KH runs out they are
 * all the acid has made, and pH settles where CO₂ alone holds it. As CO₂ runs
 * out, water's own hydroxide holds the KH. The carbonate past pH 9.5 is left out.
 */

import type { Resources } from '../state.js';
import { CACO3_PER_DEGREE, CACO3_PER_EQUIVALENT } from './chemistry.js';
import { getDkh } from '../resources/helpers.js';

/** The dKH a proton load of pH 7, 10⁻⁴ milliequivalents a litre, spends. */
const NEUTRAL_PROTONS_DKH = (1e-4 * CACO3_PER_EQUIVALENT) / CACO3_PER_DEGREE;

/** mg/L of CO₂ whose bicarbonate, at any pH, is the hydroxide water makes of itself there: what KH stands on once the gas is stripped. */
const HYDROXIDE_CO2 = 3 * NEUTRAL_PROTONS_DKH;

export function carbonatePh(co2: number, dkh: number): number {
  const acid = (Math.max(0, co2) + HYDROXIDE_CO2) / 3;
  // Both forms are the one positive root; each sign of KH takes the one that adds, not cancels.
  const sum = Math.abs(dkh) + Math.sqrt(dkh * dkh + 4 * NEUTRAL_PROTONS_DKH * acid);
  const protons = dkh < 0 ? sum / (2 * NEUTRAL_PROTONS_DKH) : (2 * acid) / sum;
  return 7 - Math.log10(protons);
}

/** The tank's pH, derived from the CO₂ and alkalinity it holds right now. */
export function getPh(resources: Pick<Resources, 'co2' | 'kh' | 'water'>): number {
  return carbonatePh(resources.co2, getDkh(resources.kh, resources.water));
}

/** The same relation read the other way: the dKH that holds `ph` at this CO₂, negative where that takes free acid. */
export function carbonateKh(co2: number, ph: number): number {
  const acid = (Math.max(0, co2) + HYDROXIDE_CO2) / 3;
  const protons = Math.pow(10, 7 - ph);
  return acid / protons - NEUTRAL_PROTONS_DKH * protons;
}
