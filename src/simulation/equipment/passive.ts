/** What the equipment sets afresh each hour: surface, flow, light and air. */

import { produce } from 'immer';
import type { SimulationState } from '../state.js';
import { getHourOfDay } from '../core/clock.js';
import { calculateTankGlassSurface, calculateTankHeight } from '../core/geometry.js';
import { waterExtinction } from '../algae/index.js';
import { filterFlow, getFilterSurface, isFilterAirDriven } from './filter.js';
import { getPowerheadFlow } from './powerhead.js';
import { getSubstrateSurface } from './substrate.js';
import { calculateHardscapeTotalSurface } from './hardscape.js';
import { calculateParAtDepth, getLightOutput, scheduledLightByHour } from './light.js';
import { getAirPumpFlow, getAirPumpOutput } from './air-pump.js';
import { isPowered } from './power.js';

/**
 * Passive resource values calculated from equipment.
 */
export interface PassiveResourceValues {
  surface: number;
  flow: number;
  light: number;
  airFlow: number;
}

/**
 * Every colonisable cm² the tank's water runs over: the walls, the floor — the
 * bed's top where there is one — and the hardscape.
 */
export function calculateSurface({ tank, equipment }: SimulationState): number {
  return calculateTankGlassSurface(tank.capacity) + calculateHardscapeTotalSurface(equipment.hardscape.items);
}

/** Every colonisable cm²: the open surfaces, the bed's grains and the filter media. */
export const colonisableSurface = (state: SimulationState): number =>
  calculateSurface(state) +
  getSubstrateSurface(state.equipment.substrate.type, state.tank.capacity) +
  getFilterSurface(state.equipment.filter.type);

/**
 * Calculates passive resources from all equipment.
 * Called each tick to recalculate surface, flow, light, and air flow based on current state.
 *
 * Light sources:
 * - Light fixture (when powered and its schedule active), rated at the water
 *   surface and attenuated down the column to the substrate by the water and
 *   the blooms suspended in it
 *
 * Air flow sources:
 * - Air pump (when powered)
 * - Air-driven filter (sponge filter), on a pump of its own
 */
export function calculatePassiveResources(state: SimulationState): PassiveResourceValues {
  const { tank, equipment } = state;

  const surface = calculateSurface(state);

  const light = calculateParAtDepth(
    getLightOutput(equipment.light, getHourOfDay(state)),
    calculateTankHeight(tank.capacity),
    waterExtinction(state)
  );

  return { surface, light, flow: calculateCirculation(state), airFlow: calculateAirFlow(state) };
}

/** L/h moving through the tank: the filter, the powerhead and the uplift of the air pump's bubbles, whichever run. */
export function calculateCirculation({ tank, equipment: { filter, powerhead, airPump } }: Pick<SimulationState, 'tank' | 'equipment'>): number {
  return (
    filterFlow(filter, tank.capacity) +
    (isPowered(powerhead) ? getPowerheadFlow(powerhead.flowRateGPH) : 0) +
    (isPowered(airPump) ? getAirPumpFlow(tank.capacity) : 0)
  );
}

/** L/h of air bubbling through the tank: a pump for the stone and another to lift an air-driven filter, whichever run. */
export function calculateAirFlow({ tank, equipment: { airPump, filter } }: SimulationState): number {
  const pumps = [isPowered(airPump), isPowered(filter) && isFilterAirDriven(filter.type)].filter(Boolean).length;
  return pumps * getAirPumpOutput(tank.capacity);
}

/** The light history of a tank that has run its fixture's schedule all along, through its water as it stands. */
export function scheduledLightHistory(
  state: Pick<SimulationState, 'tank' | 'equipment' | 'algae'>
): number[] {
  return scheduledLightByHour(
    state.equipment.light,
    calculateTankHeight(state.tank.capacity),
    waterExtinction(state)
  );
}

/**
 * Write the passive readings off the tank as it stands, at its hour. At hour
 * zero the tank has lived no day yet, so its light history is the schedule it
 * was lit to; past it, the history is the hours the tick recorded.
 */
export function writePassiveResources(draft: SimulationState): void {
  const passive = calculatePassiveResources(draft);
  draft.resources.surface = passive.surface;
  draft.resources.flow = passive.flow;
  draft.resources.light = passive.light;
  draft.resources.airFlow = passive.airFlow;
  if (draft.tick !== 0) return;
  scheduledLightHistory(draft).forEach((par, hour) => {
    draft.resources.lightByHour[hour] = par;
  });
}

/** The tank with its passive readings settled: the same state when none moved. */
export function settlePassiveResources(state: SimulationState): SimulationState {
  return produce(state, (draft) => writePassiveResources(draft));
}
