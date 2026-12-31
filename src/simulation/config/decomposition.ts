/**
 * Decomposition tunable configuration: how fast each organic pool rots, how
 * temperature and oxygen pace it, and how fast what hangs in the water settles
 * into the bed or is strained out by the filter.
 */

import type { OrganicPool } from '../resources/types.js';
import type { VectorMeta } from './nutrients.js';

/** T_A of rot, in kelvin: twice as fast at 30 °C as at 20. A mixed microbial community has no optimum inside tank range. */
export const ROT_ARRHENIUS_TEMP = 6160;

export interface DecompositionConfig {
  /** First-order rate each pool rots at, per hour, at the reference temperature in oxygenated water. */
  rate: Record<OrganicPool, number>;
  /** Dissolved O2 (mg/L) at which the aerobic path runs at half its rate. */
  oxygenHalfSaturation: number;
  /** The anaerobic path's pace as a share of the aerobic one, in water with no oxygen. */
  anaerobicShare: number;
  /** First-order rate, per hour, food and standing waste settle into the bed in still water. */
  settlingRate: number;
  /** Tank turnovers per hour at which flow halves settling. */
  settlingHalfTurnover: number;
  /** Share of the food and standing waste a filter traps each time it turns the tank over. */
  trappedShare: number;
}

// What the labile share leaves behind: a half-life of two weeks, ten days at
// 25 °C, the pace a fresh bag of soil's organics run down at.
const MULM_RATE = Math.LN2 / 340;

export const decompositionDefaults: DecompositionConfig = {
  rate: {
    // Uneaten flake fouls inside a day: half of it gone in about 20 h, 14 at 25 °C.
    food: 0.035,
    // Feces and soft shed tissue are labile: half gone in two days, a day and a half at 25 °C.
    waste: Math.LN2 / 51,
    // A body goes in days: half in four, three at 25 °C. Set by hand midway
    // between large carcasses in lakes and streams, 0.05 to 0.07 a day at 11 °C
    // or so (Glassic et al. 2023; Weaver et al. 2015), a tenth a day at 20, and the
    // week to ten days keepers give a small fish in a warm tank.
    carrion: Math.LN2 / 105,
    mulm: MULM_RATE,
    debris: MULM_RATE,
  },
  // Aerobic heterotrophs are the least oxygen-fussy organisms in the tank —
  // ASM1 carries them at 0.2 mg/L, half the value it gives autotrophs.
  oxygenHalfSaturation: 0.2,
  // Anoxic sediment mineralises detritus several times slower than oxic
  // sediment does: a fifth of the aerobic pace.
  anaerobicShare: 0.2,
  settlingRate: 0.1,
  // Set by hand, and it decides whether a sunny window goes green: overfed and
  // fertilised, one is 64 % covered inside eight weeks at 2, 39 at 4 and 3 at 8.
  settlingHalfTurnover: 4,
  // Most droppings lie on the floor and only drift past the intake. Set by hand,
  // so that a canister catches about as much as settles into the bed under it.
  trappedShare: 0.005,
};

export interface DecompositionConfigMeta {
  key: Exclude<keyof DecompositionConfig, 'rate'>;
  label: string;
  unit: string;
  min: number;
  max: number;
  step: number;
}

export const rotRateMeta: VectorMeta<OrganicPool>[] = [
  { key: 'food', label: 'Food rot rate', unit: '/hr at 20 °C', min: 0.005, max: 0.5, step: 0.005 },
  { key: 'waste', label: 'Waste rot rate', unit: '/hr at 20 °C', min: 0.002, max: 0.2, step: 0.001 },
  { key: 'carrion', label: 'Body rot rate', unit: '/hr at 20 °C', min: 0.0005, max: 0.05, step: 0.0005 },
  { key: 'mulm', label: 'Mulm rot rate', unit: '/hr at 20 °C', min: 0.0002, max: 0.02, step: 0.0001 },
  { key: 'debris', label: 'Filter debris rot rate', unit: '/hr at 20 °C', min: 0.0002, max: 0.02, step: 0.0001 },
];

export const decompositionConfigMeta: DecompositionConfigMeta[] = [
  { key: 'oxygenHalfSaturation', label: 'Rot O2 Half-Saturation', unit: 'mg/L', min: 0.02, max: 2, step: 0.02 },
  { key: 'anaerobicShare', label: 'Anaerobic Share', unit: 'of aerobic', min: 0, max: 1, step: 0.05 },
  { key: 'settlingRate', label: 'Settling Rate', unit: '/hr', min: 0, max: 1, step: 0.01 },
  { key: 'settlingHalfTurnover', label: 'Settling Half-Turnover', unit: 'turnovers/hr', min: 0.5, max: 20, step: 0.5 },
  { key: 'trappedShare', label: 'Trapped Share', unit: 'per turnover', min: 0, max: 0.1, step: 0.001 },
];
