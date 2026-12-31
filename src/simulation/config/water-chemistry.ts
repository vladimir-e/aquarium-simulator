/**
 * Water chemistry tunable configuration — the rates that move alkalinity, and
 * those the bed trades phosphate and iron with the water at.
 */

export interface WaterChemistryConfig {
  /** mg of CaCO3 one calcite rock dissolves per hour at pH 7 in water holding none, and grows by at Ω 4 were it clean */
  calciteDissolutionRate: number;
  /** mg of CaCO3 a litre of water precipitates per hour at a saturation of 2 were its crystals clean, rising with the square of how far past 1 it stands */
  calcitePrecipitationRate: number;
  /** Share of a clean crystal's growth that calcite reaches in tank water, 0–1 */
  calciteGrowthShare: number;
  /** Fraction of a driftwood piece's remaining tannins leached per hour where they dissociate fully */
  tanninLeachRate: number;
  /** pKa of a driftwood's tannins: the pH at which half their acid holds on to its protons */
  tanninPka: number;
  /** Fraction of what the water holds that a bed with every site free takes up per hour: hardness on aqua soil, phosphate on any */
  bedExchangeRate: number;
  /** Hardness the water settles at over an aqua soil bed with half its sites filled, in degrees */
  aquaSoilHalfLoadHardness: number;
  /** Phosphate the water settles at over a bed with half its sites filled, ppm */
  phosphateHalfLoad: number;
  /** mg of phosphate a mg of iron, rusted out in the bed, has sites for */
  phosphatePerIron: number;
  /** Fraction of the dissolved iron that rusts and drops out per hour in oxygenated water */
  ironOxidationRate: number;
  /** Fraction of the bed's iron that dissolves back per hour under water with no oxygen */
  ironReductionRate: number;
  /** Dissolved O2 (mg/L) at which iron rusts at half its rate, and dissolves at half */
  ironOxygenHalfSaturation: number;
}

export const waterChemistryDefaults: WaterChemistryConfig = {
  // Bare calcite at pH 7 dissolves some 0.045 mg/cm² an hour far from saturation
  // (Plummer et al. 1978, Am. J. Sci. 278:179), 18 mg off a rock's 400 cm².
  calciteDissolutionRate: 20,
  // Clean calcite grows in proportion to Ω − 1, some 0.14 g/m² an hour per unit
  // (Inskeep & Bloom 1985, Geochim. Cosmochim. Acta 49:2165). A tank has 0.02 m² a
  // litre of glass and leaves to start it on, and starts it on more the further past
  // saturation it stands, so the square is a smooth shape chosen for both. It meets
  // that law at Ω 10, on 1 % of the surface, set by hand.
  calcitePrecipitationRate: 0.003,
  // Dissolved organics, phosphate and magnesium sit on a crystal's growth sites. At
  // Ω 4.5 half its growth is left on 0.5 mg/L of the strongest natural organics and
  // almost none on 5 (Hoch et al. 2000, Geochim. Cosmochim. Acta 64:61), 6–70 % over
  // three kinds at Ω 5.3 (Lin et al. 2005, Environ. Sci. Technol. 39:6420). Chosen by
  // hand under that, for the few mg/L and the ppm of phosphate a tank holds, rock and
  // scale alike.
  calciteGrowthShare: 0.03,
  // No measurement of a whole piece's pace was found; set by hand, half in three
  // months. Chips give up what they will in days, and keepers see wood tint the
  // water for weeks to months.
  tanninLeachRate: 0.0003,
  tanninPka: 4.5,
  // The water's own way through a bed sets the pace, whatever it trades.
  bedExchangeRate: 0.01,
  aquaSoilHalfLoadHardness: 3,
  // Sands and soils half fill at some tenths of a mg/L of phosphorus. Set by hand.
  phosphateHalfLoad: 1,
  // One phosphate to five irons, set by hand: a fresh floc takes up to one to two,
  // and an ageing one ever less.
  phosphatePerIron: 0.34,
  // Bare iron rusts within the hour at a tank's pH, and a chelate holds it for days.
  // Set by hand between them: half gone in two days, whatever the pH.
  ironOxidationRate: Math.LN2 / 48,
  // Half a bed's iron in a week without oxygen, set by hand.
  ironReductionRate: 0.004,
  ironOxygenHalfSaturation: 0.2,
};

export interface WaterChemistryConfigMeta {
  key: keyof WaterChemistryConfig;
  label: string;
  unit: string;
  min: number;
  max: number;
  step: number;
}

export const waterChemistryConfigMeta: WaterChemistryConfigMeta[] = [
  { key: 'calciteDissolutionRate', label: 'Calcite Dissolution', unit: 'mg/h', min: 0, max: 200, step: 1 },
  { key: 'calcitePrecipitationRate', label: 'Calcite Precipitation', unit: 'mg/L/h at Ω 2', min: 0, max: 0.1, step: 0.001 },
  { key: 'calciteGrowthShare', label: 'Calcite Growth Share', unit: '', min: 0, max: 1, step: 0.01 },
  { key: 'tanninLeachRate', label: 'Tannin Leach', unit: '/h', min: 0, max: 0.01, step: 0.0001 },
  { key: 'tanninPka', label: 'Tannin pKa', unit: 'pH', min: 3, max: 6, step: 0.1 },
  { key: 'bedExchangeRate', label: 'Bed Exchange', unit: '/h', min: 0, max: 0.1, step: 0.005 },
  { key: 'aquaSoilHalfLoadHardness', label: 'Aqua Soil Half-Load Hardness', unit: '°d', min: 0, max: 20, step: 0.5 },
  { key: 'phosphateHalfLoad', label: 'Phosphate Half-Load', unit: 'ppm', min: 0.05, max: 10, step: 0.05 },
  { key: 'phosphatePerIron', label: 'Phosphate on Iron', unit: 'mg/mg', min: 0, max: 2, step: 0.01 },
  { key: 'ironOxidationRate', label: 'Iron Oxidation', unit: '/h', min: 0, max: 1, step: 0.001 },
  { key: 'ironReductionRate', label: 'Iron Reduction', unit: '/h', min: 0, max: 0.1, step: 0.001 },
  { key: 'ironOxygenHalfSaturation', label: 'Iron O2 Half-Saturation', unit: 'mg/L', min: 0.02, max: 2, step: 0.02 },
];
