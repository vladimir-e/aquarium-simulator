/**
 * Water chemistry tunable configuration — the rates that move alkalinity.
 */

export interface WaterChemistryConfig {
  /** mg of CaCO3 one calcite rock dissolves per hour at pH 7 in water holding none */
  calciteDissolutionRate: number;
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
  { key: 'tanninLeachRate', label: 'Tannin Leach', unit: '/h', min: 0, max: 0.01, step: 0.0001 },
  { key: 'tanninPka', label: 'Tannin pKa', unit: 'pH', min: 3, max: 6, step: 0.1 },
  { key: 'aquaSoilExchangeRate', label: 'Aqua Soil Exchange', unit: '/h', min: 0, max: 0.1, step: 0.005 },
  { key: 'aquaSoilHalfLoadHardness', label: 'Aqua Soil Half-Load Hardness', unit: '°d', min: 0, max: 20, step: 0.5 },
];
