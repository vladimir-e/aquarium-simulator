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
  nitrificationFactor,
  nitrifierOxygenFactor,
  calculateMaxBacteria,
  calculateSeeding,
  calculateColonyFlows,
  ammoniaIn,
  calculateAmmoniaToNitrite,
  calculateNitriteToNitrate,
  aobCapacity,
  nobCapacity,
  colonyRates,
} from './nitrogen-cycle.js';

export {
  GASES,
  GAS_EXCHANGE_TIER,
  calculateO2Saturation,
  calculateCo2Equilibrium,
  gasEquilibrium,
  gasSolubility,
  waterViscosity,
  schmidtNumber,
  exchangeSurface,
  surfaceDissipation,
  surfaceK600,
  pistonVelocity,
  bubbleTransferUnits,
  exchangeRate,
  gasRelaxation,
  exchangeGases,
  type Gas,
  type GasLevels,
  type Relaxation,
  type ExchangeSurface,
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
import { hourlyExchange, meanOfExp, stockLeft } from '../core/kinetics.js';
import { sum } from '../core/sum.js';
import { temperatureDriftSystem } from './temperature-drift.js';
import { evaporationSystem } from './evaporation.js';
import { decompositionSystem } from './decomposition.js';
import { nitrogenCycleSystem } from './nitrogen-cycle.js';
import { GAS_EXCHANGE_TIER, gasRelaxation, type GasLevels } from './gas-exchange.js';

/** All core systems in the simulation */
export const coreSystems: System[] = [
  temperatureDriftSystem,
  evaporationSystem,
  decompositionSystem,
  nitrogenCycleSystem,
];

/**
 * The oxygen, mg/L, a tier's systems run on: the level all their draws on the
 * one stock leave the water at as the hour ends, so together they never take
 * more than it holds. The tier the air closes solves it in: the stock is what
 * the hour's exchange alone would leave — on what the stages since the hour
 * `began` moved — and each draw takes from it the share the air does not give
 * back within the hour.
 */
export function tierOxygen(
  state: SimulationState,
  tier: EffectTier,
  config: TunableConfig,
  began: GasLevels = state.resources
): number {
  const draws = coreSystems.flatMap((system) => (system.tier === tier && system.oxygenDraw ? [system.oxygenDraw] : []));
  const drawn = (oxygen: number): number => sum(draws.map((draw) => draw(state, oxygen, config)));
  const { oxygen } = state.resources;
  if (tier !== GAS_EXCHANGE_TIER) return stockLeft(oxygen, drawn);

  const { rate, equilibrium } = gasRelaxation(state, 'oxygen', config.gasExchange);
  const exchanged = oxygen + hourlyExchange(oxygen, equilibrium, rate, oxygen - began.oxygen);
  const kept = meanOfExp(-rate);
  return stockLeft(exchanged, (left) => kept * drawn(left));
}
