/**
 * What light loses on the way down — to the water column, the blooms in it and
 * on the leaves, and the leaves above — as distinct from the fixture that
 * emits it.
 */

export interface OpticsConfig {
  /**
   * Beer–Lambert attenuation coefficient of the water column, per cm of
   * depth. Clear freshwater in the 400–700 nm band loses roughly 1 %/cm.
   */
  waterAttenuationPerCm: number;
  /**
   * Beer–Lambert extinction per unit of leaf area index — what a canopy takes
   * from the light below it. Broad-leaved canopies run 0.6–0.8 (Monsi & Saeki);
   * zero is leaves that shade nothing, and light at height is the water's alone.
   */
  leafAttenuationPerLai: number;
  /** Light a gram of a bloom's tissue takes, suspended or coating a surface alike: its absorption cross-section, cm²/g. */
  algaeAbsorption: number;
}

export const opticsDefaults: OpticsConfig = {
  waterAttenuationPerCm: 0.010,
  leafAttenuationPerLai: 0.7,
  // Phytoplankton take 0.01–0.02 m² per mg of chlorophyll, and chlorophyll is
  // 1–2 % of their organic matter: 1,000–4,000 cm² a gram. At 3,000,
  // 0.02 m² a mg on 1.5 % chlorophyll, a full column adds 0.09 /cm, and a full
  // coat passes 41 %.
  algaeAbsorption: 3000,
};

/**
 * Zero is water that takes nothing — the clear-water limit, and meaningful.
 * One takes 63 % of the PAR in the first centimetre, which is no longer water
 * a tank holds. A coefficient outside [0, 1] is a typo, and a negative one is
 * worse than a typo: it turns Beer–Lambert into gain and the light infinite.
 */
export const MAX_WATER_ATTENUATION_PER_CM = 1;

/**
 * Flat, opaque leaves facing an overhead lamp take the most: each layer of leaf
 * area passes e⁻¹ of the light, k = 1. Past twice that a coefficient is a typo,
 * and a runaway one overflows a small crown's self-shade relief to infinite light.
 */
export const MAX_LEAF_ATTENUATION_PER_LAI = 2;

/**
 * Chlorophyll at its absorption peak, at the most of it a cell carries, takes
 * about 12,000 cm² a gram. Past about twice that a coefficient is a typo; a
 * negative one turns a bloom into a light source.
 */
export const MAX_ALGAE_ABSORPTION = 25000;

export interface OpticsConfigMeta {
  key: keyof OpticsConfig;
  label: string;
  unit: string;
  min: number;
  max: number;
  step: number;
}

export const opticsConfigMeta: OpticsConfigMeta[] = [
  {
    key: 'waterAttenuationPerCm',
    label: 'Water Attenuation',
    unit: '/cm',
    min: 0.001,
    max: 0.05,
    step: 0.001,
  },
  {
    key: 'leafAttenuationPerLai',
    label: 'Leaf Attenuation',
    unit: '/LAI',
    min: 0,
    max: 1.2,
    step: 0.05,
  },
  {
    key: 'algaeAbsorption',
    label: 'Algae Absorption',
    unit: 'cm²/g',
    min: 0,
    max: 10000,
    step: 100,
  },
];
