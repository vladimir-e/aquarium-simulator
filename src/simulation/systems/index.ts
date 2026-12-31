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
  decompositionSystem,
  rotPace,
  poolShares,
  rotShare,
  lostShare,
  decompose,
  decomposePools,
  filterFlush,
  type PoolShares,
  type PoolHour,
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

export {
  nitrogenCycleSystem,
  nitrifierPace,
  nitrifierOxygenFactor,
  calculateMaxBacteria,
  calculateSeeding,
  calculateColonyFlows,
  ammoniaIn,
  freeAmmoniaPpm,
  nitrousAcidFraction,
  unionizedAmmoniaFraction,
  colonyQuarters,
  colonyCapacity,
  colonyHour,
  colonyRates,
  nitrify,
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
  type VitalityFactor,
  type VitalityInput,
  type VitalityResult,
  type VitalityBreakdown,
} from './vitality.js';

import type { System } from './types.js';
import { temperatureDriftSystem } from './temperature-drift.js';
import { evaporationSystem } from './evaporation.js';
import { decompositionSystem } from './decomposition.js';
import { nitrogenCycleSystem } from './nitrogen-cycle.js';

/** All core systems in the simulation */
export const coreSystems: System[] = [
  temperatureDriftSystem,
  evaporationSystem,
  decompositionSystem,
  nitrogenCycleSystem,
];
