/**
 * Core systems registry.
 */

export type { System } from './types.js';

export {
  temperatureDriftSystem,
  calculateTemperatureDrift,
  ambientTemperature,
} from './temperature-drift.js';

export {
  evaporationSystem,
  calculateEvaporation,
  calculateEvaporationRatePerDay,
  LID_TRANSMISSION,
} from './evaporation.js';

export {
  decomposition,
  rotPace,
  poolShares,
  rotShare,
  lostShare,
  decompose,
  decomposePools,
  filterFlush,
  owedPaid,
  type PoolShares,
  type PoolHour,
  type FilterFlush,
} from './decomposition.js';

export { offerCarbon } from './photosynthesis.js';

export {
  saturationIrradiance,
  dailyLightEdge,
  floraPace,
  growthTaper,
  floraStressors,
  floraBenefits,
  type FloraTraits,
  type FloraVitalityInput,
} from './flora.js';

export { microbialSystem } from './microbes.js';

export { ammoniaIn } from './ammonia.js';

export {
  nitrifierPace,
  nitrifierOxygenFactor,
  calculateMaxBacteria,
  calculateSeeding,
  calculateColonyFlows,
  freeAmmoniaPpm,
  nitrousAcidFraction,
  unionizedAmmoniaFraction,
  colonyQuarters,
  colonyCapacity,
  colonyHour,
  colonyRates,
  nitrify,
  nitrifyAtRest,
  nitrifyTank,
  secondStep,
  shear,
  sustainedColony,
  type ColonyRates,
  type Nitrified,
  type NitrifierWater,
  type Quarters,
} from './nitrogen-cycle.js';

export {
  exchangeRates,
  gasHours,
  gasSaturation,
  hourEnd,
  surfaceExchange,
  carbonLeft,
  type Gas,
  type CarbonHour,
  type GasHour,
  type GasHours,
} from './gas-exchange.js';

export {
  computeVitality,
  hardened,
  HEALTHY_CONDITION,
  type VitalityFactor,
  type VitalityInput,
  type VitalityResult,
  type VitalityBreakdown,
} from './vitality.js';

import type { System } from './types.js';
import { temperatureDriftSystem } from './temperature-drift.js';
import { evaporationSystem } from './evaporation.js';
import { microbialSystem } from './microbes.js';

/** All core systems in the simulation */
export const coreSystems: System[] = [
  temperatureDriftSystem,
  evaporationSystem,
  microbialSystem,
];
