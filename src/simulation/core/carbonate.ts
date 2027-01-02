/**
 * The carbonate system: CO₂ gives up a proton for every bicarbonate it leaves,
 * and bicarbonate another for every carbonate, so alkalinity is the
 * bicarbonate, twice the carbonate and the hydroxide, less the protons. In
 * hobby units the first pair is `CO₂ = 3 × (KH + protons) × 10^(7 − pH)`: in
 * buffered water at the pH fish live at the rest is nothing beside the KH, and
 * this is the hobby chart. As KH runs out the protons are all the acid has
 * made, and pH settles where CO₂ alone holds it; as CO₂ runs out, carbonate and
 * then water's own hydroxide hold the KH.
 *
 * The CO₂ and the alkalinity fix all of it, so the carbon bound as bicarbonate
 * and carbonate is read off the two and never stored.
 */

import { CACO3_PER_DEGREE, CACO3_PER_EQUIVALENT, MG_PER_G, MW_CACO3, MW_CO2 } from './chemistry.js';
import { risingRoot } from './kinetics.js';
import { getDkh, getPpm } from '../resources/helpers.js';

/** The water a pH is read off: its free CO₂ in mg/L, its KH in mg of CaCO3, and its litres. */
export interface CarbonateWater {
  co2: number;
  kh: number;
  water: number;
}

/** The water calcite meets, its GH in mg of CaCO3 too. */
export interface CalciteWater extends CarbonateWater {
  gh: number;
}

/** The dKH a proton load of pH 7, 10⁻⁴ milliequivalents a litre, spends. */
const NEUTRAL_PROTONS_DKH = (1e-4 * CACO3_PER_EQUIVALENT) / CACO3_PER_DEGREE;

/** Carbonate standing per bicarbonate at pH 7: its second pKa is 10.33. */
const NEUTRAL_CARBONATE = 10 ** (7 - 10.33);

/** mg/L of CO₂ in a dKH of bicarbonate, a mole to the equivalent. */
export const CO2_PER_DEGREE = (CACO3_PER_DEGREE / CACO3_PER_EQUIVALENT) * MW_CO2;

const NEWTON_STEPS = 50;
const NEWTON_TOLERANCE = 1e-13;

/** Protons as a multiple of neutral water's, where the charges in it balance. */
function protonsAt(co2: number, dkh: number): number {
  const neutral = co2 / 3;
  const acid = neutral + NEUTRAL_PROTONS_DKH;
  // Without carbonate it is a quadratic. Both forms are its one positive root; each sign of KH takes the one that adds, not cancels.
  const sum = Math.abs(dkh) + Math.sqrt(dkh * dkh + 4 * NEUTRAL_PROTONS_DKH * acid);
  let protons = dkh < 0 ? sum / (2 * NEUTRAL_PROTONS_DKH) : (2 * acid) / sum;
  // The carbonate makes it a cubic, convex from there up, so Newton overshoots once and closes from above.
  const carbonate = 2 * NEUTRAL_CARBONATE * neutral;
  for (let i = 0; i < NEWTON_STEPS; i++) {
    const excess = ((NEUTRAL_PROTONS_DKH * protons + dkh) * protons - acid) * protons - carbonate;
    const step = excess / ((3 * NEUTRAL_PROTONS_DKH * protons + 2 * dkh) * protons - acid);
    protons -= step;
    if (Math.abs(step) <= NEWTON_TOLERANCE * protons) break;
  }
  return protons;
}

export function carbonatePh(co2: number, dkh: number): number {
  return 7 - Math.log10(protonsAt(Math.max(0, co2), dkh));
}

/** The tank's pH, derived from the CO₂ and alkalinity it holds right now. */
export function getPh(resources: CarbonateWater): number {
  return carbonatePh(resources.co2, getDkh(resources.kh, resources.water));
}

/** The same relation read the other way: the dKH that holds `ph` at this CO₂, negative where that takes free acid. */
export function carbonateKh(co2: number, ph: number): number {
  const protons = Math.pow(10, 7 - ph);
  const bicarbonate = Math.max(0, co2) / 3 / protons;
  return (
    bicarbonate * (1 + (2 * NEUTRAL_CARBONATE) / protons) + NEUTRAL_PROTONS_DKH / protons - NEUTRAL_PROTONS_DKH * protons
  );
}

/** Dissolved inorganic carbon by the form it stands in, mg/L, each as the CO₂ it carries. */
export interface InorganicCarbon {
  co2: number;
  bicarbonate: number;
  carbonate: number;
}

export function inorganicCarbon(co2: number, dkh: number): InorganicCarbon {
  const free = Math.max(0, co2);
  const protons = protonsAt(free, dkh);
  const bicarbonate = (CO2_PER_DEGREE * free) / 3 / protons;
  return { co2: free, bicarbonate, carbonate: (bicarbonate * NEUTRAL_CARBONATE) / protons };
}

/** mg/L of CO₂ bound as bicarbonate and carbonate. */
export function boundCarbon(co2: number, dkh: number): number {
  const { bicarbonate, carbonate } = inorganicCarbon(co2, dkh);
  return bicarbonate + carbonate;
}

/** mg/L of CO₂ in the water in all its forms. */
export const totalCarbon = (co2: number, dkh: number): number => co2 + boundCarbon(co2, dkh);

/** The CO₂ (mg/L) that stands free where water of this KH holds `carbon` mg/L of it in all its forms. */
export const freeCo2 = (carbon: number, dkh: number): number =>
  risingRoot((co2) => totalCarbon(co2, dkh) - carbon, 0, carbon);

/** The free CO₂ water is worth to a leaf: what it holds, and its bicarbonate at the leaf's affinity for it. */
export const usableCarbon = ({ co2, bicarbonate }: InorganicCarbon, bicarbonateAffinity: number): number =>
  co2 + bicarbonateAffinity * bicarbonate;

/** The forms `carbon` mg/L of CO₂ stands in at this pH. */
export function carbonAt(carbon: number, ph: number): InorganicCarbon {
  const protons = acidity(ph);
  const bicarbonate = CO2_PER_DEGREE / 3 / protons;
  const carbonate = (bicarbonate * NEUTRAL_CARBONATE) / protons;
  const co2 = carbon / (1 + bicarbonate + carbonate);
  return { co2, bicarbonate: co2 * bicarbonate, carbonate: co2 * carbonate };
}

/** [H⁺] in units of pH 7's. */
export const acidity = (ph: number): number => Math.pow(10, 7 - ph);

/** Calcite's solubility product at 25 °C, CaCO₃ ⇌ Ca²⁺ + CO₃²⁻. */
const CALCITE_SOLUBILITY = 10 ** -8.48;

/** Calcium's share of the hardness, set by hand at fresh water's usual 3 : 1 over magnesium by equivalents. */
const CALCIUM_SHARE = 0.75;

/** Debye–Hückel's A, water's at 25 °C. */
const DEBYE_HUCKEL = 0.509;

/** The ionic strength the Davies equation holds to, mol/L: past it its linear term runs away. */
const DAVIES_LIMIT = 0.5;

/** An ion's activity over its concentration at this ionic strength, mol/L: the Davies equation, held at its limit. */
export function activityCoefficient(charge: number, ionicStrength: number): number {
  const strength = Math.min(ionicStrength, DAVIES_LIMIT);
  const root = Math.sqrt(strength);
  return 10 ** (-DEBYE_HUCKEL * charge * charge * (root / (1 + root) - 0.3 * strength));
}

/**
 * Ionic strength, mol/L, of water of this hardness and alkalinity, mg/L as
 * CaCO₃, its charges balanced: divalent hardness against bicarbonate, and
 * whichever runs over against a monovalent ion, chloride or sodium.
 */
export function ionicStrength(hardness: number, alkalinity: number): number {
  return (hardness + 2 * Math.max(hardness, alkalinity)) / MW_CACO3 / MG_PER_G;
}

/** Calcite's saturation Ω, {Ca²⁺}{CO₃²⁻} over the solubility product, where water holds `carbonate` mg/L of it as CO₂ and this hardness and alkalinity, mg/L as CaCO₃. */
export function saturationOf(carbonate: number, hardness: number, alkalinity: number): number {
  const strength = ionicStrength(hardness, alkalinity);
  const calcium = activityCoefficient(2, strength) * ((CALCIUM_SHARE * hardness) / MW_CACO3 / MG_PER_G);
  // The carbonate is read off the bicarbonate's concentration at the zero-strength pKa, so the coefficient it lacks is the bicarbonate's.
  const carbonateActivity = activityCoefficient(1, strength) * (carbonate / MW_CO2 / MG_PER_G);
  return (calcium * carbonateActivity) / CALCITE_SOLUBILITY;
}

/** The water's calcite saturation Ω: calcite, a rock's or a shell's, dissolves below 1 and grows above it. */
export function calciteSaturation({ co2, kh, gh, water }: CalciteWater): number {
  return saturationOf(inorganicCarbon(co2, getDkh(kh, water)).carbonate, getPpm(gh, water), getPpm(kh, water));
}
