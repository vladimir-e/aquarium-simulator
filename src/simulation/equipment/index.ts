/**
 * Equipment registry and effect collector.
 */

import { produce } from 'immer';
import { andThen, book, moveBy, moveTo, unmoved, type Acted, type Amounts, type MovingAct } from '../core/acts.js';
import { applyEffects, type Effect } from '../core/effects.js';
import type { SimulationState } from '../state.js';
import { calculateFloorArea, calculateTankHeight, calculateTankGlassSurface } from '../core/geometry.js';
import { boundCarbon } from '../core/carbonate.js';
import { sum } from '../core/sum.js';
import { getDkh } from '../resources/helpers.js';
import { COLONY_KEYS, STOCK_KEYS, stockHeld, STOCKS, type Habitat } from '../resources/index.js';
import { NO_ORGANICS, scaleOrganics } from '../core/organics.js';
import {
  heaterUpdate,
  applyHeaterStateChange,
  calculateHeatingRate,
  HEATER_WATTAGE_OPTIONS,
} from './heater.js';
import { clearPlace, waterExtinction } from '../algae/index.js';
import { atoUpdate } from './ato.js';
import { isPowered } from './power.js';
import { getFilterSurface, getFilterFlow, filterFlow, isFilterAirDriven, type FilterType, type Filter, type FilterSpec, DEFAULT_FILTER, FILTER_TYPES, FILTER_SURFACE, FILTER_SPECS, FILTER_AIR_DRIVEN } from './filter.js';
import { getPowerheadFlow, type PowerheadFlowRate, type Powerhead, DEFAULT_POWERHEAD, POWERHEAD_FLOW_LPH, POWERHEAD_FLOW_RATES } from './powerhead.js';
import {
  getSubstrateSurface,
  getSubstrateOrganicReserve,
  getSubstrateNutrients,
  freshSubstrate,
  replaceSubstrate,
  bedExchange,
  calculateBedLeak,
  calculateIronRusted,
  calculatePhosphateExchange,
  calculateSoilExchange,
  hardnessSites,
  phosphateSites,
  substrateUpdate,
  type SubstrateType,
  type Substrate,
  DEFAULT_SUBSTRATE,
  SUBSTRATE_SURFACE_PER_LITER,
  SUBSTRATE_ORGANIC_PER_LITER,
  SUBSTRATE_HARDNESS_SITES_PER_LITER,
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
  MIN_FEED_G,
  MAX_FEED_G,
} from './auto-feeder.js';

// Re-export equipment modules
export { endOutages, isPowered, POWERED_DEVICES, type Powered, type PoweredDevice } from './power.js';
export { heaterUpdate, applyHeaterStateChange, calculateHeatingRate, HEATER_WATTAGE_OPTIONS };
export { atoUpdate };
export { getFilterSurface, getFilterFlow, filterFlow, isFilterAirDriven, type FilterType, type Filter, type FilterSpec, DEFAULT_FILTER, FILTER_TYPES, FILTER_SURFACE, FILTER_SPECS, FILTER_AIR_DRIVEN };
export { getPowerheadFlow, type PowerheadFlowRate, type Powerhead, DEFAULT_POWERHEAD, POWERHEAD_FLOW_LPH, POWERHEAD_FLOW_RATES };
export {
  getSubstrateSurface,
  getSubstrateOrganicReserve,
  getSubstrateNutrients,
  freshSubstrate,
  replaceSubstrate,
  bedExchange,
  calculateBedLeak,
  calculateIronRusted,
  calculatePhosphateExchange,
  calculateSoilExchange,
  hardnessSites,
  phosphateSites,
  substrateUpdate,
  type SubstrateType,
  type Substrate,
  DEFAULT_SUBSTRATE,
  SUBSTRATE_SURFACE_PER_LITER,
  SUBSTRATE_ORGANIC_PER_LITER,
  SUBSTRATE_HARDNESS_SITES_PER_LITER,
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
  return [{ tier: 'active', resource: 'co2', delta, cause: 'bicarbonate' }];
}

/**
 * Collects effects from all equipment and applies equipment state changes.
 * Returns the updated state and collected effects.
 */
export function processEquipment(state: SimulationState): {
  state: SimulationState;
  effects: Effect[];
  /** The top-off's, already in the state. */
  toppedOff: Effect[];
} {
  const effects: Effect[] = [];
  // The top-off is in the water before anything meters into it.
  const toppedOff = atoUpdate(state);
  let updatedState = applyEffects(state, toppedOff);

  effects.push(...substrateUpdate(updatedState));

  effects.push(...hardscapeUpdate(updatedState));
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
  const autoDoserResult = autoDoserUpdate(updatedState);
  effects.push(...autoDoserResult.effects);
  updatedState = autoDoserResult.state;

  effects.push(...autoFeederUpdate(updatedState));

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
 * - Light fixture (when powered and its schedule active), rated at the water
 *   surface and attenuated down the column to the substrate by the water and
 *   the blooms suspended in it
 *
 * Air flow sources:
 * - Air pump (when powered)
 * - Air-driven filter (sponge filter), on a pump of its own
 */
export function calculatePassiveResources(state: SimulationState): PassiveResourceValues {
  const { tank, equipment, tick } = state;
  const hourOfDay = tick % 24;

  const surface = calculateSurface(state);

  const light = calculateParAtDepth(
    getLightOutput(equipment.light, hourOfDay),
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
function calculateAirFlow({ tank, equipment: { airPump, filter } }: SimulationState): number {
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

/** This share of every colony in a habitat. */
const thinned = ({ resources }: SimulationState, habitat: Habitat, kept: number): Amounts =>
  Object.fromEntries(Object.values(COLONY_KEYS[habitat]).map((colony) => [colony, resources[colony] * kept]));

/** What is left of the bed's biofilm with a share of it taken, 0–1: of what lives among its grains and what coats its top. A bare floor gives up none. */
function scrapedBed(state: SimulationState, share: number): Amounts {
  if (state.equipment.substrate.type === 'none') return {};
  const topKept = 1 - (share * calculateFloorArea(state.tank.capacity)) / calculateSurface(state);
  return { ...thinned(state, 'surface', topKept), ...thinned(state, 'bed', 1 - share) };
}

const BED_STOCKS = STOCK_KEYS.filter((stock) => STOCKS[stock].at === 'bed' || STOCKS[stock].at === 'bedNutrients');

/** What a bed holds of every stock kept in it. */
const heldInBed = (state: SimulationState, substrate: Substrate): Amounts =>
  Object.fromEntries(BED_STOCKS.map((stock) => [stock, stockHeld({ ...state, equipment: { ...state.equipment, substrate } }, stock)]));

/**
 * Pull the bed out and lay a different one in its place: all it held, the
 * biofilm that lived on it and the film on the floor go out with it, and the
 * new bed arrives sterile and bare, with what is in the bag. Both are booked,
 * the one out and the other in.
 *
 * Returns the same state when the bed is already of that type.
 */
export function rescape(state: SimulationState, type: SubstrateType): Acted {
  const bed = state.equipment.substrate;
  const laid = replaceSubstrate(bed, type, state.tank.capacity);
  if (laid === bed) return unmoved(state);

  const swapped = produce(state, (draft) => {
    draft.equipment.substrate.type = type;
    draft.algae = clearPlace(state, 'floor');
  });
  const cleared = moveTo('layBed', swapped, { ...scrapedBed(state, 1), ...heldInBed(state, DEFAULT_SUBSTRATE) });
  return andThen(cleared, (bare) => moveTo('layBed', bare, heldInBed(state, laid)));
}

/** Take a share of the media's biofilm and one of the debris in them, 0–1 each. Whoever opens a filter pours its water out, and what has rotted in it with that. */
export function openMedia(state: SimulationState, act: MovingAct, taken: { biofilm: number; debris: number }): Acted {
  const { debris } = state.equipment.filter;
  return moveTo(act, state, { ...thinned(state, 'media', 1 - taken.biofilm), debris: scaleOrganics(debris, 1 - taken.debris), septic: NO_ORGANICS });
}

/**
 * Take the filter off and fit another: the media leave with everything living
 * on them and trapped in them, the new one's arrive sterile, and the water moves as it drives it.
 *
 * Returns the same state when the filter is already of that type.
 */
export function swapFilter(state: SimulationState, type: FilterType): Acted {
  if (state.equipment.filter.type === type) return unmoved(state);
  const { state: opened, transfers } = openMedia(state, 'setDevice', { biofilm: 1, debris: 1 });
  const fitted = produce(opened, (draft) => {
    draft.equipment.filter.type = type;
    draft.resources.flow = calculateCirculation(draft);
    draft.resources.airFlow = calculateAirFlow(draft);
  });
  return { state: fitted, transfers };
}

/**
 * Stir up a share of the bed, 0–1: the organics that share still holds come
 * loose into the water as waste, and the biofilm on it is scraped off.
 */
export function disturbBed(state: SimulationState, act: MovingAct, share: number): Acted {
  const stirred = Math.max(0, Math.min(1, share));
  const released = scaleOrganics(state.equipment.substrate.organicReserve, stirred);
  const scraped = moveTo(act, state, scrapedBed(state, stirred));
  return andThen(scraped, (bed) => moveBy(act, bed, { mulm: scaleOrganics(released, -1), waste: released }));
}

/** A piece carries its own tannins in and out of the tank, so they move with it, and are only put on the books here. */
const tanninsIn = (items: readonly HardscapeItem[]): number => sum(items.map(({ tannins }) => tannins));

/**
 * Set a piece on the bed. It arrives sterile and bare, so a bloom on the
 * surfaces spreads its tissue over more of them, and a tank with no slot left
 * refuses it.
 */
export function placeHardscape(state: SimulationState, item: HardscapeItem): Acted {
  if (!checkHardscapeCapacity(state.equipment.hardscape.items, state.tank.hardscapeSlots).ok) {
    return unmoved(state);
  }
  const placed = produce(state, (draft) => {
    draft.equipment.hardscape.items.push(item);
    draft.resources.surface = calculateSurface(draft);
  });
  return { state: placed, transfers: book('placeHardscape', 'tannins', tanninsIn([item])) };
}

/**
 * Lift pieces out: the biofilm and the film on them leave with them, and the
 * patches of bed they sat on — one slot's share each — are disturbed together.
 *
 * Returns the same state when no piece has any of those ids.
 */
export function liftHardscape(state: SimulationState, ids: readonly string[], act: 'liftHardscape' | 'resetHardscape' = 'liftHardscape'): Acted {
  const lifted = state.equipment.hardscape.items.filter((i) => ids.includes(i.id));
  if (lifted.length === 0) return unmoved(state);

  const surface = calculateSurface(state);
  const liftedSurface = lifted.reduce((sum, i) => sum + getHardscapeSurface(i.type), 0);
  const kept = surface > 0 ? 1 - liftedSurface / surface : 1;
  const hardscape = calculateHardscapeTotalSurface(state.equipment.hardscape.items);

  const bared = produce(state, (draft) => {
    draft.algae = clearPlace(state, 'hardscape', hardscape > 0 ? liftedSurface / hardscape : 0);
    draft.equipment.hardscape.items = draft.equipment.hardscape.items.filter(
      (i) => !ids.includes(i.id)
    );
    draft.resources.surface = calculateSurface(draft);
  });
  const out = { state: bared, transfers: book(act, 'tannins', -tanninsIn(lifted)) };
  const scraped = andThen(out, () => moveTo(act, bared, thinned(state, 'surface', kept)));
  const { hardscapeSlots } = state.tank;
  return hardscapeSlots > 0 ? andThen(scraped, (left) => disturbBed(left, act, lifted.length / hardscapeSlots)) : scraped;
}

/**
 * Lift every piece at once and set each back fresh and sterile. A swap, so no
 * slot is asked for: a tank carrying more pieces than slots keeps them all.
 */
export function resetHardscape(state: SimulationState): Acted {
  const { items } = state.equipment.hardscape;
  if (items.length === 0) return unmoved(state);
  const fresh = items.map((i) => createHardscapeItem(i.id, i.type));
  return andThen(liftHardscape(state, items.map((i) => i.id), 'resetHardscape'), (lifted) => ({
    state: produce(lifted, (draft) => {
      draft.equipment.hardscape.items = fresh;
      draft.resources.surface = calculateSurface(draft);
    }),
    transfers: book('resetHardscape', 'tannins', tanninsIn(fresh)),
  }));
}
