/**
 * Water chemistry tunable configuration — the rates that move alkalinity.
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
  /** Fraction of the water's exchangeable hardness a fresh aqua soil bed takes up per hour */
  aquaSoilExchangeRate: number;
  /** Hardness the water settles at over an aqua soil bed with half its sites filled, in degrees */
  aquaSoilHalfLoadHardness: number;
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
  // Phosphate at the ppm a tank holds, magnesium and dissolved organics sit on a
  // crystal's growth sites and slow it ten to a hundred times. Chosen by hand as the
  // middle of that, for the rock and the scale alike.
  calciteGrowthShare: 0.03,
  tanninLeachRate: 0.0003,
  tanninPka: 4.5,
  aquaSoilExchangeRate: 0.01,
  aquaSoilHalfLoadHardness: 3,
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
  { key: 'aquaSoilExchangeRate', label: 'Aqua Soil Exchange', unit: '/h', min: 0, max: 0.1, step: 0.005 },
  { key: 'aquaSoilHalfLoadHardness', label: 'Aqua Soil Half-Load Hardness', unit: '°d', min: 0, max: 20, step: 0.5 },
];
