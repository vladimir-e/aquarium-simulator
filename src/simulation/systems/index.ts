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
  LID_MULTIPLIERS,
  getLidMultiplier,
} from './evaporation.js';

export {
  decompositionSystem,
  rotPace,
  poolShares,
  rotShare,
  decompose,
  decomposePools,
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
  unionizedAmmoniaFraction,
  colonyQuarters,
  colonyCapacity,
  colonyHour,
  colonyRates,
  nitrify,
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
  withSource,
  type Gas,
  type GasHour,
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
import type { EffectTier } from '../core/effects.js';
import type { SimulationState } from '../state.js';
import type { TunableConfig } from '../config/index.js';
import { stockLeft } from '../core/kinetics.js';
import { sum } from '../core/sum.js';
import type { GasHour } from './gas-exchange.js';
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

/**
 * The oxygen, mg/L, a tier's systems run on: the level all their draws leave
 * the hour at together, so they never take more than it offers.
 */
export function tierOxygen(
  state: SimulationState,
  tier: EffectTier,
  config: TunableConfig,
  hour: GasHour = { untouched: state.resources.oxygen, kept: 1 }
): number {
  const draws = coreSystems.flatMap((system) =>
    system.tier === tier && system.oxygenDraw ? [system.oxygenDraw(state, config)] : []
  );
  return stockLeft(Math.max(0, hour.untouched), (oxygen) => hour.kept * sum(draws.map((draw) => draw(oxygen))));
}
