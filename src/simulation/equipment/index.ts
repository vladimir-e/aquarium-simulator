/**
 * Equipment registry and effect collector.
 */

import { produce } from 'immer';
import { applyEffects, type Effect } from '../core/effects.js';
import type { SimulationState } from '../state.js';
import { calculateFloorArea, calculateTankHeight, calculateTankGlassSurface } from '../core/geometry.js';
import { boundCarbon } from '../core/carbonate.js';
import { sum } from '../core/sum.js';
import { getDkh } from '../resources/helpers.js';
import { COLONY_KEYS, type Habitat } from '../resources/types.js';
import { addOrganics, NO_ORGANICS, scaleOrganics } from '../core/organics.js';
import { type OpticsConfig, type TunableConfig } from '../config/index.js';
import {
  heaterUpdate,
  applyHeaterStateChange,
  calculateHeatingRate,
  HEATER_WATTAGE_OPTIONS,
} from './heater.js';
import { clearPlace, waterExtinction } from '../algae/index.js';
import { atoUpdate } from './ato.js';
import { getFilterSurface, getFilterFlow, filterFlow, isFilterAirDriven, type FilterType, type Filter, type FilterSpec, DEFAULT_FILTER, FILTER_TYPES, FILTER_SURFACE, FILTER_SPECS, FILTER_AIR_DRIVEN } from './filter.js';
import { getPowerheadFlow, type PowerheadFlowRate, type Powerhead, DEFAULT_POWERHEAD, POWERHEAD_FLOW_LPH, POWERHEAD_FLOW_RATES } from './powerhead.js';
import {
  getSubstrateSurface,
  getSubstrateOrganicReserve,
  getSubstrateKhReserve,
  getSubstrateNutrients,
  freshSubstrate,
  replaceSubstrate,
  bedExchange,
  calculateBedLeak,
  calculateIronRusted,
  calculatePhosphateExchange,
  calculateSoilExchange,
  phosphateSites,
  substrateUpdate,
  type SubstrateType,
  type Substrate,
  DEFAULT_SUBSTRATE,
  SUBSTRATE_SURFACE_PER_LITER,
  SUBSTRATE_ORGANIC_PER_LITER,
  SUBSTRATE_KH_RESERVE_PER_LITER,
  SUBSTRATE_NUTRIENTS_PER_LITER,
  SUBSTRATE_PHOSPHATE_SITES_PER_LITER,
} from './substrate.js';
import {
  calculateHardscapeTotalSurface,
  checkHardscapeCapacity,
  getHardscapeSurface,
  type HardscapeItem,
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
export { getFilterSurface, getFilterFlow, filterFlow, isFilterAirDriven, type FilterType, type Filter, type FilterSpec, DEFAULT_FILTER, FILTER_TYPES, FILTER_SURFACE, FILTER_SPECS, FILTER_AIR_DRIVEN };
export { getPowerheadFlow, type PowerheadFlowRate, type Powerhead, DEFAULT_POWERHEAD, POWERHEAD_FLOW_LPH, POWERHEAD_FLOW_RATES };
export {
  getSubstrateSurface,
  getSubstrateOrganicReserve,
  getSubstrateKhReserve,
  getSubstrateNutrients,
  freshSubstrate,
  replaceSubstrate,
  bedExchange,
  calculateBedLeak,
  calculateIronRusted,
  calculatePhosphateExchange,
  calculateSoilExchange,
  phosphateSites,
  substrateUpdate,
  type SubstrateType,
  type Substrate,
  DEFAULT_SUBSTRATE,
  SUBSTRATE_SURFACE_PER_LITER,
  SUBSTRATE_ORGANIC_PER_LITER,
  SUBSTRATE_KH_RESERVE_PER_LITER,
  SUBSTRATE_NUTRIENTS_PER_LITER,
  SUBSTRATE_PHOSPHATE_SITES_PER_LITER,
};
export {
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
 * The CO₂ the bicarbonate gives up to the acid of the bed and the wood, less
 * what it takes to dissolve the rock: the KH these moved is protons', so the
 * carbon it stood for stays in the water.
 */
function bicarbonateFreed({ resources: { co2, kh, water } }: SimulationState, effects: readonly Effect[]): Effect[] {
  const moved = sum(effects.flatMap((effect) => (effect.resource === 'kh' ? [effect.delta] : [])));
  if (moved === 0) return [];
  const delta = boundCarbon(co2, getDkh(kh, water)) - boundCarbon(co2, getDkh(kh + moved, water));
  return [{ tier: 'active', resource: 'co2', delta, source: 'bicarbonate' }];
}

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
  /** The top-off's, already in the state. */
  toppedOff: Effect[];
} {
  const effects: Effect[] = [];
  // The top-off is in the water before anything meters into it.
  const toppedOff = atoUpdate(state);
  let updatedState = applyEffects(state, toppedOff);

  const substrateResult = substrateUpdate(updatedState, config.waterChemistry, config.nutrients);
  effects.push(...substrateResult.effects);
  updatedState = substrateResult.state;

  const hardscapeResult = hardscapeUpdate(updatedState, config.waterChemistry);
  effects.push(...hardscapeResult.effects);
  updatedState = hardscapeResult.state;
  effects.push(...bicarbonateFreed(updatedState, effects));

  // Process heater
  const heaterResult = heaterUpdate(updatedState);
  effects.push(...heaterResult.effects);
  updatedState = applyHeaterStateChange(updatedState, heaterResult.isOn);

  // Process CO2 generator
  const co2Result = co2GeneratorUpdate(updatedState);
  effects.push(...co2Result.effects);
  updatedState = applyCo2GeneratorStateChange(updatedState, co2Result.isOn);

  // Process auto doser
  const autoDoserResult = autoDoserUpdate(updatedState, config.nutrients.fertilizerFormula);
  effects.push(...autoDoserResult.effects);
  updatedState = autoDoserResult.state;

  effects.push(...autoFeederUpdate(updatedState, config));

  return { state: updatedState, effects, toppedOff };
}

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
 * - Light fixture (when enabled and schedule active), rated at the water
 *   surface and attenuated down the column to the substrate by the water and
 *   the blooms suspended in it
 *
 * Air flow sources:
 * - Air pump (when enabled)
 * - Air-driven filter (sponge filter), on a pump of its own
 */
export function calculatePassiveResources(
  state: SimulationState,
  optics: OpticsConfig
): PassiveResourceValues {
  const { tank, equipment, tick } = state;
  const hourOfDay = tick % 24;

  const surface = calculateSurface(state);

  const light = calculateParAtDepth(
    getLightOutput(equipment.light, hourOfDay),
    calculateTankHeight(tank.capacity),
    waterExtinction(state, optics)
  );

  return { surface, light, flow: calculateCirculation(state), airFlow: calculateAirFlow(state) };
}

/** L/h moving through the tank: the filter, the powerhead and the uplift of the air pump's bubbles, whichever run. */
export function calculateCirculation({ tank, equipment: { filter, powerhead, airPump } }: Pick<SimulationState, 'tank' | 'equipment'>): number {
  return (
    filterFlow(filter, tank.capacity) +
    (powerhead.enabled ? getPowerheadFlow(powerhead.flowRateGPH) : 0) +
    (airPump.enabled ? getAirPumpFlow(tank.capacity) : 0)
  );
}

/** L/h of air bubbling through the tank: a pump for the stone and another to lift an air-driven filter, whichever run. */
function calculateAirFlow({ tank, equipment: { airPump, filter } }: SimulationState): number {
  const pumps = [airPump.enabled, filter.enabled && isFilterAirDriven(filter.type)].filter(Boolean).length;
  return pumps * getAirPumpOutput(tank.capacity);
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
  draft.resources.airFlow = passive.airFlow;
  if (draft.tick !== 0) return;
  scheduledLightHistory(draft, optics).forEach((par, hour) => {
    draft.resources.lightByHour[hour] = par;
  });
}

/** The tank with its passive readings settled under `optics`: the same state when none moved. */
export function settlePassiveResources(state: SimulationState, optics: OpticsConfig): SimulationState {
  return produce(state, (draft) => writePassiveResources(draft, optics));
}

/** Leave this share of every colony in a habitat. */
function thin({ resources }: SimulationState, habitat: Habitat, kept: number): void {
  for (const key of Object.values(COLONY_KEYS[habitat])) resources[key] *= kept;
}

/** Take a share of the bed's biofilm, 0–1: what lives among its grains and what coats its top. A bare floor gives up none. */
function scrapeBed(draft: SimulationState, share: number): void {
  if (draft.equipment.substrate.type === 'none') return;
  const topKept = 1 - (share * calculateFloorArea(draft.tank.capacity)) / calculateSurface(draft);
  thin(draft, 'surface', topKept);
  thin(draft, 'bed', 1 - share);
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

  return produce(state, (draft) => {
    scrapeBed(draft, 1);
    draft.equipment.substrate = laid;
    draft.algae = clearPlace(state, 'floor');
  });
}

/** Take a share of the media's biofilm and one of the debris in them, 0–1 each. Whoever opens a filter pours its water out, and what has rotted in it with that. */
export function openMedia(draft: SimulationState, taken: { biofilm: number; debris: number }): void {
  const { filter } = draft.equipment;
  thin(draft, 'media', 1 - taken.biofilm);
  filter.debris = addOrganics(scaleOrganics(filter.debris, 1 - taken.debris));
  filter.septic = NO_ORGANICS;
}

/**
 * Take the filter off and fit another: the media leave with everything living
 * on them and trapped in them, the new one's arrive sterile, and the water moves as it drives it.
 *
 * Returns the same state when the filter is already of that type.
 */
export function swapFilter(state: SimulationState, type: FilterType): SimulationState {
  if (state.equipment.filter.type === type) return state;
  return produce(state, (draft) => {
    draft.equipment.filter.type = type;
    openMedia(draft, { biofilm: 1, debris: 1 });
    draft.resources.flow = calculateCirculation(draft);
    draft.resources.airFlow = calculateAirFlow(draft);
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

  scrapeBed(draft, stirred);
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
    thin(draft, 'surface', kept);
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
