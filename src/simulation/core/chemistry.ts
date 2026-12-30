/**
 * Molecular weights, the mass ratios derived from them, and the protons each
 * nitrogen process moves.
 *
 * These are measurements of the physical world, not tunables: nothing in
 * `config/` may restate one, and a system that converts between two compounds
 * converts through this module so the whole engine agrees on the arithmetic.
 *
 * A ratio named `X_TO_Y_MASS_RATIO` is the mass of Y per unit mass of X in a
 * reaction that carries one mole of X to one mole of Y.
 */

export const MG_PER_G = 1000;

/** Elemental carbon (g/mol). */
export const MW_C = 12.01;
/** Elemental nitrogen (g/mol). */
export const MW_N = 14.01;
/** Ammonia (g/mol). */
export const MW_NH3 = 17.03;
/** Nitrite, NO2⁻ (g/mol). */
export const MW_NO2 = 46.01;
/** Nitrous acid, HNO2 (g/mol). */
export const MW_HNO2 = 47.01;
/** Nitrate, NO3⁻ (g/mol). */
export const MW_NO3 = 62.0;
/** Molecular oxygen (g/mol). */
export const MW_O2 = 32.0;
/** Water (g/mol). */
export const MW_H2O = 18.02;
/** Carbon dioxide (g/mol). */
export const MW_CO2 = 44.01;
/** Carbohydrate, CH2O: photosynthate as a budget counts it (g/mol). */
export const MW_CH2O = 30.03;
/** Add-my-Pet's reserve, CH1.8O0.5N0.15: a fish's organics as its budget counts them (g per C-mole). */
export const MW_RESERVE = 23.9;
/** Elemental phosphorus (g/mol). */
export const MW_P = 30.97;
/** Phosphate, PO4³⁻ (g/mol). */
export const MW_PO4 = 94.97;

/** ≈ 1.216. */
export const N_TO_NH3_MASS_RATIO = MW_NH3 / MW_N;
/** ≈ 4.425. The nitrate that carries a gram of nitrogen, the unit every nitrogen content is counted in. */
export const N_TO_NO3_MASS_RATIO = MW_NO3 / MW_N;
/** ≈ 3.066. The phosphate that carries a gram of phosphorus. */
export const P_TO_PO4_MASS_RATIO = MW_PO4 / MW_P;
/** ≈ 2.702. */
export const NH3_TO_NO2_MASS_RATIO = MW_NO2 / MW_NH3;
/** ≈ 1.348. */
export const NO2_TO_NO3_MASS_RATIO = MW_NO3 / MW_NO2;
/**
 * ≈ 0.275. The reduction a plant runs on the nitrate it takes before building
 * it into protein, NO3⁻ → NH4⁺: the ammonia that carries a gram of nitrate's
 * nitrogen.
 */
export const NO3_TO_NH3_MASS_RATIO = MW_NH3 / MW_NO3;

/**
 * ≈ 0.727. 6CO2 + 6H2O → C6H12O6 + 6O2 is 1:1 in moles, so a gram of CO2 fixed
 * releases 32/44 of a gram of oxygen. Respiration runs the same reaction
 * backwards at the same ratio.
 */
export const CO2_TO_O2_MASS_RATIO = MW_O2 / MW_CO2;
/** ≈ 3.664. The CO2 a gram of organic carbon leaves as once oxidised. */
export const C_TO_CO2_MASS_RATIO = MW_CO2 / MW_C;
/** ≈ 2.664. The oxygen oxidising a gram of carbohydrate's carbon takes, CH2O + O2 → CO2 + H2O. */
export const C_TO_O2_MASS_RATIO = MW_O2 / MW_C;
/**
 * ≈ 0.682. CO2 + H2O → CH2O + O2, per gram of CO2: the photosynthate it fixes
 * into, and respiration burns back out of.
 */
export const CO2_TO_CH2O_MASS_RATIO = MW_CH2O / MW_CO2;
/** ≈ 0.400. The carbon in a gram of plant or algal tissue, reserve or buffer. */
export const CH2O_TO_C_MASS_RATIO = MW_C / MW_CH2O;
const RESERVE_N_PER_C = 0.15;
/**
 * N:P 15, soft tissue's. A whole fish runs 2.5–3 % P dry, most of it in a
 * skeleton the reserve does not build.
 */
const RESERVE_P_PER_C = 0.01;

/** ≈ 0.503. The carbon in a gram of a fish's organics. */
export const RESERVE_TO_C_MASS_RATIO = MW_C / MW_RESERVE;
/** ≈ 0.088. The nitrogen in a gram of a fish's organics. */
export const RESERVE_TO_N_MASS_RATIO = (RESERVE_N_PER_C * MW_N) / MW_RESERVE;
/** ≈ 0.013. The phosphorus in a gram of a fish's organics. */
export const RESERVE_TO_P_MASS_RATIO = (RESERVE_P_PER_C * MW_P) / MW_RESERVE;
/**
 * ≈ 1.456. CH1.8O0.5N0.15 + 1.0875 O2 → CO2 + 0.15 NH3 + 0.675 H2O: the oxygen
 * burning a gram of a fish's organics takes, C + (H − 3N)/4 − O/2 moles a C-mole.
 */
export const O2_PER_RESERVE_BURNED = ((1 + (1.8 - 3 * RESERVE_N_PER_C) / 4 - 0.5 / 2) * MW_O2) / MW_RESERVE;

/**
 * ≈ 2.819. NH4⁺ + 1.5 O2 → NO2⁻ + 2H⁺ + H2O, read per gram of ammonia. Per
 * gram of nitrogen instead it is the 3.43 the wastewater texts quote.
 */
export const O2_PER_NH3_OXIDIZED = (1.5 * MW_O2) / MW_NH3;
/**
 * ≈ 0.348. NO2⁻ + 0.5 O2 → NO3⁻, per gram of nitrite — 1.14 per gram of
 * nitrogen, and 4.57 for both steps together.
 */
export const O2_PER_NO2_OXIDIZED = (0.5 * MW_O2) / MW_NO2;

/** Calcium carbonate (g/mol). */
export const MW_CACO3 = 100.09;
/** Calcium oxide (g/mol). */
export const MW_CAO = 56.08;

/** ≈ 17.848. mg/L of CaCO3 in one German degree of hardness, dKH or dGH alike: 10 mg/L of CaO. */
export const CACO3_PER_DEGREE = (10 * MW_CACO3) / MW_CAO;

/** ≈ 50.05. mg of CaCO3 in a milliequivalent of alkalinity: the bicarbonate one proton spends. */
export const CACO3_PER_EQUIVALENT = MW_CACO3 / 2;

/**
 * Protons the water gives up per nitrogen each process carries, and so
 * equivalents of KH it gains — negative where the process releases them:
 * - mint: ammonia minted from organic nitrogen takes one up, NH3 + H⁺ → NH4⁺
 * - nitrify: NH4⁺ + 1.5 O2 → NO2⁻ + 2H⁺ + H2O releases two, the 7.14 mg of
 *   CaCO3 per mg of nitrogen the wastewater texts quote
 * - ammoniumUptake: a cell pushes one out for each NH4⁺ it takes up
 * - nitrateUptake: and takes one in with each NO3⁻
 */
export const PROTONS_PER_N = {
  mint: 1,
  nitrify: -2,
  ammoniumUptake: -1,
  nitrateUptake: 1,
} as const;

/** mg of KH, as CaCO3, a process carrying this much nitrogen moves: signed, the KH gained. */
export function alkalinityMoved(mmolN: number, protons: number): number {
  return mmolN * protons * CACO3_PER_EQUIVALENT;
}
