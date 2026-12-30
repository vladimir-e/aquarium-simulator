/**
 * Water chemistry tunable configuration — the rates that move alkalinity.
 */

export interface WaterChemistryConfig {
  /** mg of CaCO3 one calcite rock dissolves per hour at pH 7 in water holding none */
  calciteDissolutionRate: number;
  /** mg of CaCO3 a litre of water precipitates per hour at a saturation of 2, rising with the square of how far past 1 it stands */
  calcitePrecipitationRate: number;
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
  calciteDissolutionRate: 20,
  // Clean calcite grows some 0.14 g/m² an hour per unit of Ω past 1 (Inskeep &
  // Bloom 1985, Geochim. Cosmochim. Acta 49:2165), so 1 % of a tank's glass and
  // leaves carrying any gives 0.25 mg/L/h at Ω 10. The engine's Ω, all GH read as
  // calcium and no activity correction, stands at about three times the real one there.
  calcitePrecipitationRate: 0.0003,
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
  { key: 'calcitePrecipitationRate', label: 'Calcite Precipitation', unit: 'mg/L/h at Ω 2', min: 0, max: 0.01, step: 0.0001 },
  { key: 'tanninLeachRate', label: 'Tannin Leach', unit: '/h', min: 0, max: 0.01, step: 0.0001 },
  { key: 'tanninPka', label: 'Tannin pKa', unit: 'pH', min: 3, max: 6, step: 0.1 },
  { key: 'aquaSoilExchangeRate', label: 'Aqua Soil Exchange', unit: '/h', min: 0, max: 0.1, step: 0.005 },
  { key: 'aquaSoilHalfLoadHardness', label: 'Aqua Soil Half-Load Hardness', unit: '°d', min: 0, max: 20, step: 0.5 },
];
