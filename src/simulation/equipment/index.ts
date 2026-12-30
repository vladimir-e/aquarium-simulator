/**
 * Equipment registry and effect collector.
 */

import { produce } from 'immer';
import type { Effect } from '../core/effects.js';
import type { SimulationState } from '../state.js';
import { calculateTankHeight, calculateTankGlassSurface } from '../core/geometry.js';
import { addOrganics, scaleOrganics } from '../core/organics.js';
import { type OpticsConfig, type TunableConfig } from '../config/index.js';
import {
  heaterUpdate,
  applyHeaterStateChange,
  calculateHeatingRate,
  HEATER_WATTAGE_OPTIONS,
} from './heater.js';
import { clearPlace, waterExtinction } from '../algae/index.js';
import { atoUpdate } from './ato.js';
import { getFilterSurface, getFilterFlow, isFilterAirDriven, type FilterType, type Filter, type FilterSpec, DEFAULT_FILTER, FILTER_TYPES, FILTER_SURFACE, FILTER_SPECS, FILTER_AIR_DRIVEN } from './filter.js';
import { getPowerheadFlow, type PowerheadFlowRate, type Powerhead, DEFAULT_POWERHEAD, POWERHEAD_FLOW_LPH, POWERHEAD_FLOW_RATES } from './powerhead.js';
import {
  getSubstrateSurface,
  getSubstrateOrganicReserve,
  getSubstrateKhReserve,
  getSubstrateNutrients,
  freshSubstrate,
  replaceSubstrate,
  calculateBedLeak,
  calculateSoilExchange,
  substrateUpdate,
  type SubstrateType,
  type Substrate,
  DEFAULT_SUBSTRATE,
  SUBSTRATE_SURFACE_PER_LITER,
  SUBSTRATE_ORGANIC_PER_LITER,
  SUBSTRATE_KH_RESERVE_PER_LITER,
  SUBSTRATE_NUTRIENTS_PER_LITER,
} from './substrate.js';
import {
  calculateHardscapeTotalSurface,
  checkHardscapeCapacity,
  getHardscapeSurface,
  type HardscapeItem,
  calciteSaturation,
  scapeHour,
  type ScapeHour,
  tanninDissociation,
  createHardscapeItem,
  hardscapeUpdate,
  HARDSCAPE_TANNINS,
} from './hardscape.js';
import {
  co2GeneratorUpdate,
  applyCo2GeneratorStateChange,
  calculateCo2Injection,
  formatCo2Rate,
  CO2_MASS_RATE,
  BUBBLE_RATE_OPTIONS,
  type BubbleRate,
} from './co2-generator.js';
import {
  getLightOutput,
  calculateParAtDepth,
  scheduledLightByHour,
  dailyLightIntegral,
  type Light,
  type LightPar,
  DEFAULT_LIGHT,
  LIGHT_PAR_OPTIONS,
  MAX_LIGHT_PAR,
} from './light.js';
import {
  getAirPumpOutput,
  getAirPumpFlow,
  isAirPumpUndersized,
  type AirPump,
  DEFAULT_AIR_PUMP,
  AIR_PUMP_SPEC,
} from './air-pump.js';
import {
  autoDoserUpdate,
  shouldDose,
  type AutoDoser,
  DEFAULT_AUTO_DOSER,
  DOSE_AMOUNT_OPTIONS,
  type DoseAmount,
} from './auto-doser.js';
import {
  autoFeederUpdate,
  type AutoFeeder,
  DEFAULT_AUTO_FEEDER,
  FEED_AMOUNT_OPTIONS,
  MIN_FEED_G,
  MAX_FEED_G,
} from './auto-feeder.js';

// Re-export equipment modules
export { heaterUpdate, applyHeaterStateChange, calculateHeatingRate, HEATER_WATTAGE_OPTIONS };
export { atoUpdate };
export { getFilterSurface, getFilterFlow, isFilterAirDriven, type FilterType, type Filter, type FilterSpec, DEFAULT_FILTER, FILTER_TYPES, FILTER_SURFACE, FILTER_SPECS, FILTER_AIR_DRIVEN };
export { getPowerheadFlow, type PowerheadFlowRate, type Powerhead, DEFAULT_POWERHEAD, POWERHEAD_FLOW_LPH, POWERHEAD_FLOW_RATES };
export {
  getSubstrateSurface,
  getSubstrateOrganicReserve,
  getSubstrateKhReserve,
  getSubstrateNutrients,
  freshSubstrate,
  replaceSubstrate,
  calculateBedLeak,
  calculateSoilExchange,
  substrateUpdate,
  type SubstrateType,
  type Substrate,
  DEFAULT_SUBSTRATE,
  SUBSTRATE_SURFACE_PER_LITER,
  SUBSTRATE_ORGANIC_PER_LITER,
  SUBSTRATE_KH_RESERVE_PER_LITER,
  SUBSTRATE_NUTRIENTS_PER_LITER,
};
export {
  calciteSaturation,
  scapeHour,
  type ScapeHour,
  tanninDissociation,
  createHardscapeItem,
  hardscapeUpdate,
  HARDSCAPE_TANNINS,
};
export {
  co2GeneratorUpdate,
  applyCo2GeneratorStateChange,
  calculateCo2Injection,
  formatCo2Rate,
  CO2_MASS_RATE,
  BUBBLE_RATE_OPTIONS,
  type BubbleRate,
};
export {
  getLightOutput,
  calculateParAtDepth,
  scheduledLightByHour,
  dailyLightIntegral,
  type Light,
  type LightPar,
  DEFAULT_LIGHT,
  LIGHT_PAR_OPTIONS,
  MAX_LIGHT_PAR,
};
export {
  getAirPumpOutput,
  getAirPumpFlow,
  isAirPumpUndersized,
  type AirPump,
  DEFAULT_AIR_PUMP,
  AIR_PUMP_SPEC,
};
export {
  autoDoserUpdate,
  shouldDose,
  type AutoDoser,
  DEFAULT_AUTO_DOSER,
  DOSE_AMOUNT_OPTIONS,
  type DoseAmount,
};
export {
  autoFeederUpdate,
  type AutoFeeder,
  DEFAULT_AUTO_FEEDER,
  FEED_AMOUNT_OPTIONS,
  MIN_FEED_G,
  MAX_FEED_G,
};

/**
 * Collects effects from all equipment and applies equipment state changes.
 * Returns the updated state and collected effects.
 */
export function processEquipment(
  state: SimulationState,
  config: TunableConfig
): {
  state: SimulationState;
  effects: Effect[];
} {
  const effects: Effect[] = [];
  let updatedState = state;

  const substrateResult = substrateUpdate(updatedState, config.waterChemistry, config.nutrients);
  effects.push(...substrateResult.effects);
  updatedState = substrateResult.state;

  const hardscapeResult = hardscapeUpdate(updatedState, config.waterChemistry);
  effects.push(...hardscapeResult.effects);
  updatedState = hardscapeResult.state;

  // Process heater
  const heaterResult = heaterUpdate(updatedState);
  effects.push(...heaterResult.effects);
  updatedState = applyHeaterStateChange(updatedState, heaterResult.isOn);

  // Process ATO
  const atoEffects = atoUpdate(updatedState);
  effects.push(...atoEffects);

  // Process CO2 generator
  const co2Result = co2GeneratorUpdate(updatedState);
  effects.push(...co2Result.effects);
  updatedState = applyCo2GeneratorStateChange(updatedState, co2Result.isOn);

  // Process auto doser
  const autoDoserResult = autoDoserUpdate(updatedState, config.nutrients.fertilizerFormula);
  effects.push(...autoDoserResult.effects);
  updatedState = autoDoserResult.state;

  effects.push(...autoFeederUpdate(updatedState, config));

  return { state: updatedState, effects };
}

/**
 * Passive resource values calculated from equipment.
 */
export interface PassiveResourceValues {
  surface: number;
  flow: number;
  light: number;
  aeration: boolean;
}

/**
 * Every cm² of the tank's own a biofilm can colonise, the filter media aside:
 * - Tank glass walls (calculated from capacity)
 * - Substrate (based on type and tank capacity)
 * - Hardscape items (rocks, driftwood, decorations)
 */
export function calculateSurface(state: SimulationState): number {
  const { tank, equipment } = state;

  let surface = calculateTankGlassSurface(tank.capacity);
  surface += getSubstrateSurface(equipment.substrate.type, tank.capacity);
  surface += calculateHardscapeTotalSurface(equipment.hardscape.items);

  return surface;
}

/** Every colonisable cm², the filter media's with the tank's own. */
export const colonisableSurface = (state: SimulationState): number =>
  calculateSurface(state) + getFilterSurface(state.equipment.filter.type);

/**
 * Calculates passive resources from all equipment.
 * Called each tick to recalculate surface, flow, light, and aeration based on current state.
 *
 * Flow sources:
 * - Filter (when enabled)
 * - Powerhead (when enabled)
 * - Air pump (when enabled, small contribution from bubble uplift)
 *
 * Light sources:
 * - Light fixture (when enabled and schedule active), rated at the water
 *   surface and attenuated down the column to the substrate by the water and
 *   the blooms suspended in it
 *
 * Aeration sources:
 * - Air pump (when enabled)
 * - Air-driven filter (sponge filter)
 */
export function calculatePassiveResources(
  state: SimulationState,
  optics: OpticsConfig
): PassiveResourceValues {
  const { tank, equipment, tick } = state;
  const hourOfDay = tick % 24;

  const surface = calculateSurface(state);

  // Flow rate (scaled to tank capacity)
  let flow = 0;
  if (equipment.filter.enabled) {
    flow += getFilterFlow(equipment.filter.type, tank.capacity);
  }
  if (equipment.powerhead.enabled) {
    flow += getPowerheadFlow(equipment.powerhead.flowRateGPH);
  }
  // Air pump adds small flow from bubble uplift
  if (equipment.airPump.enabled) {
    flow += getAirPumpFlow(tank.capacity);
  }

  const light = calculateParAtDepth(
    getLightOutput(equipment.light, hourOfDay),
    calculateTankHeight(tank.capacity),
    waterExtinction(state, optics)
  );

  // Aeration: active if air pump is on OR filter is air-driven (sponge)
  const filterAerates = equipment.filter.enabled && isFilterAirDriven(equipment.filter.type);
  const aeration = equipment.airPump.enabled || filterAerates;

  return { surface, flow, light, aeration };
}

/** The light history of a tank that has run its fixture's schedule all along, through its water as it stands. */
export function scheduledLightHistory(
  state: Pick<SimulationState, 'tank' | 'equipment' | 'algae'>,
  optics: OpticsConfig
): number[] {
  return scheduledLightByHour(
    state.equipment.light,
    calculateTankHeight(state.tank.capacity),
    waterExtinction(state, optics)
  );
}

/**
 * Write the passive readings off the tank as it stands, at its hour. At hour
 * zero the tank has lived no day yet, so its light history is the schedule it
 * was lit to; past it, the history is the hours the tick recorded.
 */
export function writePassiveResources(draft: SimulationState, optics: OpticsConfig): void {
  const passive = calculatePassiveResources(draft, optics);
  draft.resources.surface = passive.surface;
  draft.resources.flow = passive.flow;
  draft.resources.light = passive.light;
  draft.resources.aeration = passive.aeration;
  if (draft.tick !== 0) return;
  scheduledLightHistory(draft, optics).forEach((par, hour) => {
    draft.resources.lightByHour[hour] = par;
  });
}

/** The tank with its passive readings settled under `optics`: the same state when none moved. */
export function settlePassiveResources(state: SimulationState, optics: OpticsConfig): SimulationState {
  return produce(state, (draft) => writePassiveResources(draft, optics));
}

/**
 * The share of the biofilm on its own surfaces a tank keeps when the bed
 * currently in it comes out.
 *
 * That colony is a stock spread over the glass, the bed and the scape, so a bed
 * that carries most of that surface carries most of it away in the bucket, and
 * whatever is laid in its place arrives sterile. The media's colony sits in the
 * filter and never notices.
 *
 * A bed that stays put costs nothing, but that is not a question about types:
 * a fresh bag of the same soil is still a new bed. The callers that can leave
 * the bed alone recognise it by identity before they ask this.
 */
export function biofilmKept(state: SimulationState): number {
  const bed = state.equipment.substrate;
  const surface = calculateSurface(state);
  const lost = getSubstrateSurface(bed.type, state.tank.capacity);
  return surface > 0 ? 1 - lost / surface : 1;
}

/**
 * Pull the bed out and lay a different one in its place: the biofilm that
 * lived on it and the film on the floor go out with it, and the new bed
 * arrives sterile and bare.
 *
 * Returns the same state when the bed is already of that type.
 */
export function rescape(state: SimulationState, type: SubstrateType): SimulationState {
  const bed = state.equipment.substrate;
  const laid = replaceSubstrate(bed, type, state.tank.capacity);
  if (laid === bed) return state;

  const kept = biofilmKept(state);

  return produce(state, (draft) => {
    draft.equipment.substrate = laid;
    draft.resources.surfaceAob *= kept;
    draft.resources.surfaceNob *= kept;
    draft.resources.surface = calculateSurface(draft);
    draft.algae = clearPlace(state, 'floor');
  });
}

/**
 * Take the filter off and fit another: the media leave with everything living
 * on them, and the new one's arrive sterile.
 *
 * Returns the same state when the filter is already of that type.
 */
export function swapFilter(state: SimulationState, type: FilterType): SimulationState {
  if (state.equipment.filter.type === type) return state;
  return produce(state, (draft) => {
    draft.equipment.filter.type = type;
    draft.resources.mediaAob = 0;
    draft.resources.mediaNob = 0;
  });
}

/**
 * Stir up a share of the bed, 0–1: the organics that share still holds come
 * loose into the water as waste, and the biofilm on it is scraped off.
 *
 * Mutates a draft, so every move that digs into the bed can charge for it
 * inside its own `produce`.
 */
export function disturbBed(draft: SimulationState, share: number): void {
  const stirred = Math.max(0, Math.min(1, share));
  const bed = draft.equipment.substrate;
  const released = scaleOrganics(bed.organicReserve, stirred);
  bed.organicReserve = addOrganics(bed.organicReserve, scaleOrganics(released, -1));
  draft.resources.waste = addOrganics(draft.resources.waste, released);

  const kept = 1 - stirred * (1 - biofilmKept(draft));
  draft.resources.surfaceAob *= kept;
  draft.resources.surfaceNob *= kept;
}

/**
 * Set a piece on the bed. It arrives sterile and bare, so a bloom on the
 * surfaces spreads its tissue over more of them, and a tank with no slot left
 * refuses it.
 */
export function placeHardscape(state: SimulationState, item: HardscapeItem): SimulationState {
  if (!checkHardscapeCapacity(state.equipment.hardscape.items, state.tank.hardscapeSlots).ok) {
    return state;
  }
  return produce(state, (draft) => {
    draft.equipment.hardscape.items.push(item);
    draft.resources.surface = calculateSurface(draft);
  });
}

/**
 * Lift pieces out: the biofilm and the film on them leave with them, and the
 * patches of bed they sat on — one slot's share each — are disturbed together.
 *
 * Returns the same state when no piece has any of those ids.
 */
export function liftHardscape(state: SimulationState, ...ids: string[]): SimulationState {
  const lifted = state.equipment.hardscape.items.filter((i) => ids.includes(i.id));
  if (lifted.length === 0) return state;

  const surface = calculateSurface(state);
  const liftedSurface = lifted.reduce((sum, i) => sum + getHardscapeSurface(i.type), 0);
  const kept = surface > 0 ? 1 - liftedSurface / surface : 1;
  const hardscape = calculateHardscapeTotalSurface(state.equipment.hardscape.items);

  return produce(state, (draft) => {
    draft.algae = clearPlace(state, 'hardscape', hardscape > 0 ? liftedSurface / hardscape : 0);
    draft.resources.surfaceAob *= kept;
    draft.resources.surfaceNob *= kept;
    draft.equipment.hardscape.items = draft.equipment.hardscape.items.filter(
      (i) => !ids.includes(i.id)
    );
    draft.resources.surface = calculateSurface(draft);
    if (state.tank.hardscapeSlots > 0) disturbBed(draft, lifted.length / state.tank.hardscapeSlots);
  });
}

/**
 * Lift every piece at once and set each back fresh and sterile. A swap, so no
 * slot is asked for: a tank carrying more pieces than slots keeps them all.
 */
export function resetHardscape(state: SimulationState): SimulationState {
  const { items } = state.equipment.hardscape;
  const lifted = liftHardscape(state, ...items.map((i) => i.id));
  if (lifted === state) return state;
  return produce(lifted, (draft) => {
    draft.equipment.hardscape.items = items.map((i) => createHardscapeItem(i.id, i.type));
    draft.resources.surface = calculateSurface(draft);
  });
}
