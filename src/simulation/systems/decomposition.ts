/**
 * Decomposition. Rot's aerobic path draws the oxygen a carbohydrate's carbon
 * takes, whatever the pool's composition. What the filter has trapped rots on
 * the oxygen its flow brings, and what that leaves goes out on the flow: a
 * stopped filter's rots airless and keeps it.
 */

import { organicPool, type Effect } from '../core/effects.js';
import type { Resources, SimulationState } from '../state.js';
import type { Filter } from '../equipment/filter.js';
import type { Substrate } from '../equipment/substrate.js';
import type { System } from './types.js';
import type { TunableConfig } from '../config/index.js';
import { FORAGE_POOLS, mapPools, ORGANIC_POOLS, type OrganicPool } from '../resources/types.js';
import { decompositionDefaults, ROT_ARRHENIUS_TEMP, type DecompositionConfig } from '../config/decomposition.js';
import { WASTE_NUTRIENTS } from '../config/nutrients.js';
import { arrheniusFactor, hourlyDraw, hourlyDraws, monodFactor, monodUptake } from '../core/kinetics.js';
import { C_TO_CO2_MASS_RATIO, C_TO_O2_MASS_RATIO, MG_PER_G } from '../core/chemistry.js';
import { addOrganics, scaleOrganics, sumOrganics, type Organics } from '../core/organics.js';
import { filterFlow, mediaVolume } from '../equipment/filter.js';
import { getPpm } from '../resources/helpers.js';
import { ammoniaIn, mintAmmonia } from './nitrogen-cycle.js';

type DecomposingTank = Pick<SimulationState, 'resources' | 'equipment' | 'tank'>;
type SettlingTank = { resources: Pick<Resources, 'water' | 'flow'>; equipment: { substrate: Pick<Substrate, 'type'> } };
type StrainedTank = SettlingTank & Pick<SimulationState, 'tank'> & { equipment: { filter: Filter } };

/** How fast rot runs at this temperature, against the reference its rates are quoted at. */
export function rotPace(temperature: number): number {
  return arrheniusFactor(temperature, ROT_ARRHENIUS_TEMP);
}

/** The rate, per hour, a pool rots at along each path: aerobic on the oxygen there is, anaerobic on the share it leaves. */
export function rotRates(
  pool: OrganicPool,
  water: Pick<Resources, 'temperature' | 'oxygen'>,
  config: DecompositionConfig = decompositionDefaults
): { aerobic: number; anaerobic: number } {
  const rate = config.rate[pool] * rotPace(water.temperature);
  const oxic = monodFactor(water.oxygen, config.oxygenHalfSaturation);
  return { aerobic: rate * oxic, anaerobic: rate * config.anaerobicShare * (1 - oxic) };
}

/**
 * The rate, per hour, what hangs in the water settles into the bed. Flow keeps
 * particles in suspension, so it halves at `settlingHalfTurnover` tank
 * turnovers an hour. Nothing settles without a bed, or without water.
 */
export function settlingRate(tank: SettlingTank, config: DecompositionConfig = decompositionDefaults): number {
  const { water, flow } = tank.resources;
  if (tank.equipment.substrate.type === 'none' || water <= 0) return 0;
  return config.settlingRate / (1 + flow / water / config.settlingHalfTurnover);
}

/** The rate, per hour, the filter strains it out: a share of what each turnover of the tank through it carries past. */
export function trappingRate({ resources, equipment, tank }: StrainedTank, config: DecompositionConfig = decompositionDefaults): number {
  return resources.water > 0 ? (config.trappedShare * filterFlow(equipment.filter, tank.capacity)) / resources.water : 0;
}

/** mg/L of O₂ among the filter's debris: what its flow brings, less what the debris takes there, and none with no flow. */
export function debrisOxygen(
  { resources: { temperature }, equipment: { filter }, tank }: DecomposingTank,
  oxygen: number,
  config: DecompositionConfig = decompositionDefaults
): number {
  const flow = filterFlow(filter, tank.capacity);
  if (flow <= 0) return 0;
  const demand = filter.debris.carbon * MG_PER_G * C_TO_O2_MASS_RATIO * config.rate.debris * rotPace(temperature);
  return oxygen - monodUptake(oxygen * flow, demand, config.oxygenHalfSaturation * flow) / flow;
}

/** The shares of a pool the hour takes along each path — the aerobic rot, the anaerobic rot, settling and the filter — drawing on it together, each first order. */
export interface PoolShares {
  aerobic: number;
  anaerobic: number;
  settling: number;
  trapping: number;
}

/** What hangs in the water, to settle or be strained out of it. */
const suspended = (pool: OrganicPool): boolean => pool === 'food' || pool === 'waste';

/** A pool's shares in this water, at the oxygen the hour leaves it at, settling into this tank's bed and trapped in its filter. */
export function poolShares(
  pool: OrganicPool,
  water: Pick<Resources, 'temperature' | 'oxygen'>,
  tank: StrainedTank,
  config: DecompositionConfig = decompositionDefaults
): PoolShares {
  const { aerobic, anaerobic } = rotRates(pool, water, config);
  const [settling, trapping] = suspended(pool) ? [settlingRate(tank, config), trappingRate(tank, config)] : [0, 0];
  const [oxic, anoxic, settled, trapped] = hourlyDraws([aerobic, anaerobic, settling, trapping]);
  return { aerobic: oxic, anaerobic: anoxic, settling: settled, trapping: trapped };
}

export const rotShare = (shares: PoolShares): number => shares.aerobic + shares.anaerobic;

/** Share of a pool the hour takes altogether. */
export const lostShare = (shares: PoolShares): number => rotShare(shares) + shares.settling + shares.trapping;

/** The pool an hour meets and what it loses at its shares: what rots, what settles into the bed and what the filter traps, and the mg of oxygen the rot takes. */
export interface PoolHour {
  met: Organics;
  shares: PoolShares;
  rotted: Organics;
  settled: Organics;
  trapped: Organics;
  oxygen: number;
}

/** A pool's hour at these shares, pro-rata on everything it holds. */
export function decompose(organics: Organics, shares: PoolShares): PoolHour {
  const rot = rotShare(shares);
  return {
    met: organics,
    shares,
    rotted: scaleOrganics(organics, rot),
    settled: scaleOrganics(organics, shares.settling),
    trapped: scaleOrganics(organics, shares.trapping),
    oxygen: organics.carbon * MG_PER_G * shares.aerobic * C_TO_O2_MASS_RATIO,
  };
}

/** Every pool's hour on water the hour leaves at `oxygen` mg/L. */
export function decomposePools(
  tank: DecomposingTank,
  oxygen: number,
  config: DecompositionConfig = decompositionDefaults
): Record<OrganicPool, PoolHour> {
  const { temperature } = tank.resources;
  return mapPools((pool) => {
    const reached = pool === 'debris' ? debrisOxygen(tank, oxygen, config) : oxygen;
    return decompose(organicPool(tank, pool), poolShares(pool, { temperature, oxygen: reached }, tank, config));
  });
}

/** What the filter's flow carries out over the hour of all that has rotted in it, `rotted` this hour's: next to all of it while it runs. */
export function filterFlush({ equipment: { filter }, tank }: Pick<SimulationState, 'equipment' | 'tank'>, rotted: Organics): Organics {
  const flushed = hourlyDraw(filterFlow(filter, tank.capacity) / mediaVolume(filter.type));
  return scaleOrganics(addOrganics(filter.septic, rotted), flushed);
}

function mineralise(organics: Organics, water: number): Effect[] {
  const source = 'decomposition';
  return [
    ...mintAmmonia(ammoniaIn(organics), 'passive', source),
    ...WASTE_NUTRIENTS.map((nutrient): Effect => ({ tier: 'passive', resource: nutrient, delta: organics.nutrients[nutrient], source })),
    { tier: 'passive', resource: 'co2', delta: getPpm(organics.carbon * MG_PER_G * C_TO_CO2_MASS_RATIO, water), source },
  ];
}

function poolEffects(pool: OrganicPool, { rotted, settled, trapped, oxygen }: PoolHour, water: number): Effect[] {
  const effects: Effect[] = [
    { tier: 'passive', resource: pool, delta: scaleOrganics(sumOrganics(rotted, settled, trapped), -1), source: 'decomposition' },
    { tier: 'passive', resource: 'oxygen', delta: -getPpm(oxygen, water), source: 'decomposition' },
  ];
  if (settled.grams > 0) effects.push({ tier: 'passive', resource: 'mulm', delta: settled, source: 'settling' });
  if (trapped.grams > 0) effects.push({ tier: 'passive', resource: 'debris', delta: trapped, source: 'filter' });
  return effects;
}

export const decompositionSystem = {
  id: 'decomposition',
  tier: 'passive',

  update(state: SimulationState, config: TunableConfig, oxygen: number): Effect[] {
    const { water } = state.resources;
    const hours = decomposePools(state, oxygen, config.decomposition);
    const inFilter = hours.debris.rotted;
    const flushed = filterFlush(state, inFilter);
    const released = sumOrganics(flushed, ...FORAGE_POOLS.map((pool) => hours[pool].rotted));
    const effects = ORGANIC_POOLS.flatMap((pool) => (hours[pool].met.grams > 0 ? poolEffects(pool, hours[pool], water) : []));
    const kept = sumOrganics(inFilter, scaleOrganics(flushed, -1));
    if (kept.grams !== 0) effects.push({ tier: 'passive', resource: 'septic', delta: kept, source: 'filter' });
    if (released.grams > 0) effects.push(...mineralise(released, water));
    return effects;
  },
} satisfies System;
