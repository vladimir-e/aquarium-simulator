/**
 * Evaporation — water leaving as vapour across the surface the gases cross, on
 * the gap between the vapour pressure at the water and the room's own. The air
 * over the surface is what resists it, so how the water under it moves is left
 * out. A lid holds a saturated layer in and passes a share.
 *
 * Only water goes: all that is dissolved in it stays and concentrates, the
 * oxygen and the carbon in all its forms too.
 */

import type { Effect } from '../core/effects.js';
import type { SimulationState, LidType } from '../state.js';
import type { System } from './types.js';
import type { TunableConfig } from '../config/index.js';
import { type EvaporationConfig, evaporationDefaults } from '../config/evaporation.js';
import { freeCo2, totalCarbon } from '../core/carbonate.js';
import { HOURS_PER_DAY } from '../core/clock.js';
import { saturationVapourPressure, vapourDensity } from '../core/gases.js';
import { calculateWaterSurface } from '../core/geometry.js';
import { getDkh } from '../resources/helpers.js';

/** Share of the open surface's vapour each lid lets past. */
export const LID_TRANSMISSION: Record<LidType, number> = {
  none: 1,
  mesh: 0.75,
  full: 0.25,
  sealed: 0,
};

const CM2_PER_M2 = 1e4;
const G_PER_L = 1000;

type EvaporatingTank = Pick<SimulationState, 'tank' | 'environment'> & {
  resources: Pick<SimulationState['resources'], 'water' | 'temperature'>;
  equipment: Pick<SimulationState['equipment'], 'lid'>;
};

/** Litres that leave over the hour. */
export function calculateEvaporation(
  { tank, resources, environment, equipment }: EvaporatingTank,
  config: EvaporationConfig = evaporationDefaults
): number {
  const { water, temperature } = resources;
  const room = (environment.roomHumidity / 100) * saturationVapourPressure(environment.roomTemperature);
  const deficit = Math.max(0, saturationVapourPressure(temperature) - room);
  const surface = calculateWaterSurface(tank.capacity) / CM2_PER_M2;
  const open = (config.airTransfer * surface * vapourDensity(deficit, temperature)) / G_PER_L;
  return Math.min(Math.max(0, water), LID_TRANSMISSION[equipment.lid.type] * open);
}

/** The same as a percentage of the standing water a day. */
export function calculateEvaporationRatePerDay(tank: EvaporatingTank, config: EvaporationConfig = evaporationDefaults): number {
  const { water } = tank.resources;
  return water > 0 ? (100 * HOURS_PER_DAY * calculateEvaporation(tank, config)) / water : 0;
}

export const evaporationSystem = {
  id: 'evaporation',
  tier: 'immediate',

  update(state: SimulationState, config: TunableConfig): Effect[] {
    const { water, oxygen, co2, kh } = state.resources;
    const lost = calculateEvaporation(state, config.evaporation);
    if (lost === 0) return [];
    const left = water - lost;
    const dried: Effect = { tier: 'immediate', resource: 'water', delta: -lost, source: 'evaporation' };
    if (left <= 0) return [dried];
    const carbon = (totalCarbon(co2, getDkh(kh, water)) * water) / left;
    return [
      dried,
      { tier: 'immediate', resource: 'oxygen', delta: (oxygen * lost) / left, source: 'evaporation' },
      { tier: 'immediate', resource: 'co2', delta: freeCo2(carbon, getDkh(kh, left)) - co2, source: 'evaporation' },
    ];
  },
} satisfies System;
