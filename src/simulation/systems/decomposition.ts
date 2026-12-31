/**
 * Decomposition. Rot's aerobic path draws the oxygen a carbohydrate's carbon
 * takes, whatever the pool's composition. The airless path draws none and owes
 * it: what it leaves dissolves in the water and takes it there. What the filter
 * has trapped rots on the oxygen its flow brings, shared with the nitrifiers on
 * the media, and what that leaves goes out on the same flow. What rots airless
 * there stays in the media, its debt with it, until the flow washes it out: a
 * stopped filter keeps it all.
 */

import { organicPool, type Effect } from '../core/effects.js';
import type { Resources, SimulationState } from '../state.js';
import type { Filter } from '../equipment/filter.js';
import type { Substrate } from '../equipment/substrate.js';
import type { TunableConfig } from '../config/index.js';
import { mapPools, ORGANIC_POOLS, type OrganicPool } from '../resources/types.js';
import { decompositionDefaults, ROT_ARRHENIUS_TEMP, type DecompositionConfig } from '../config/decomposition.js';
import { WASTE_NUTRIENTS } from '../config/nutrients.js';
import { arrheniusFactor, hourlyDraw, hourlyDraws, monodFactor } from '../core/kinetics.js';
import { C_TO_CO2_MASS_RATIO, C_TO_O2_MASS_RATIO, MG_PER_G } from '../core/chemistry.js';
import { addOrganics, scaleOrganics, sumOrganics, type Organics } from '../core/organics.js';
import { filterFlow, mediaVolume } from '../equipment/filter.js';
import { getPpm } from '../resources/helpers.js';
import { ammoniaIn, mintAmmonia } from './ammonia.js';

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
 * The share of what falls to the floor that stays there, droppings and cells
 * alike: a current lifts the rest back into the water, half of it at
 * `settlingHalfTurnover` tank turnovers an hour.
 */
export function lyingShare({ water, flow }: Pick<Resources, 'water' | 'flow'>, config: DecompositionConfig = decompositionDefaults): number {
  return water > 0 ? 1 / (1 + flow / water / config.settlingHalfTurnover) : 0;
}

/**
 * The rate, per hour, what hangs in the water settles into the bed. Droppings
 * fall centimetres a second, so no depth holds them up: what paces them is
 * working into the bed. Nothing settles without a bed, or without water.
 */
export function settlingRate(tank: SettlingTank, config: DecompositionConfig = decompositionDefaults): number {
  return tank.equipment.substrate.type === 'none' ? 0 : config.settlingRate * lyingShare(tank.resources, config);
}

/** The rate, per hour, the filter strains it out: a share of what each turnover of the tank through it carries past. */
export function trappingRate({ resources, equipment, tank }: StrainedTank, config: DecompositionConfig = decompositionDefaults): number {
  return resources.water > 0 ? (config.trappedShare * filterFlow(equipment.filter, tank.capacity)) / resources.water : 0;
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

/** The pool an hour meets and what it loses at its shares: what rots, what settles into the bed and what the filter traps, and the mg of oxygen the rot takes and leaves owed. */
export interface PoolHour {
  met: Organics;
  shares: PoolShares;
  rotted: Organics;
  settled: Organics;
  trapped: Organics;
  oxygen: number;
  owed: number;
}

/** mg of O₂ it takes to burn a share of the carbon in these. */
const oxygenFor = ({ carbon }: Organics, share = 1): number => carbon * MG_PER_G * share * C_TO_O2_MASS_RATIO;

/** A pool's hour at these shares, pro-rata on everything it holds. */
export function decompose(organics: Organics, shares: PoolShares): PoolHour {
  const rot = rotShare(shares);
  return {
    met: organics,
    shares,
    rotted: scaleOrganics(organics, rot),
    settled: scaleOrganics(organics, shares.settling),
    trapped: scaleOrganics(organics, shares.trapping),
    oxygen: oxygenFor(organics, shares.aerobic),
    owed: oxygenFor(organics, shares.anaerobic),
  };
}

/** mg of O₂ the filter's debris breathes in an hour, by the mg/L of it inside. */
export function debrisBreath(tank: DecomposingTank, config: DecompositionConfig = decompositionDefaults): (inside: number) => number {
  const { equipment: { filter: { debris } }, resources: { temperature } } = tank;
  if (debris.carbon <= 0) return () => 0;
  return (oxygen) => oxygenFor(debris, poolShares('debris', { temperature, oxygen }, tank, config).aerobic);
}

/** Every pool's hour on water the hour leaves at `oxygen` mg/L, and the filter's media at `inFilter`. */
export function decomposePools(
  tank: DecomposingTank,
  oxygen: number,
  inFilter: number,
  config: DecompositionConfig = decompositionDefaults
): Record<OrganicPool, PoolHour> {
  const { temperature } = tank.resources;
  return mapPools((pool) => {
    const reached = pool === 'debris' ? inFilter : oxygen;
    return decompose(organicPool(tank, pool), poolShares(pool, { temperature, oxygen: reached }, tank, config));
  });
}

/** Share of what has rotted airless in the filter its flow carries out over the hour: next to all of it while it runs. */
export const flushedShare = ({ equipment: { filter }, tank }: Pick<SimulationState, 'equipment' | 'tank'>): number =>
  hourlyDraw(filterFlow(filter, tank.capacity) / mediaVolume(filter.type));

/** What the filter's flow carries out over the hour of all that has rotted in it, and what stays. */
export interface FilterFlush {
  flushed: Organics;
  /** What the hour leaves of `septic`. */
  held: Organics;
  /** mg of O₂ what is flushed has yet to take. */
  owed: number;
}

/** The filter's flush over an hour that does this to its debris. */
export function filterFlush(
  tank: Pick<SimulationState, 'equipment' | 'tank'>,
  { met, shares }: Pick<PoolHour, 'met' | 'shares'>
): FilterFlush {
  const airless = addOrganics(tank.equipment.filter.septic, scaleOrganics(met, shares.anaerobic));
  const washed = scaleOrganics(airless, flushedShare(tank));
  return {
    flushed: addOrganics(scaleOrganics(met, shares.aerobic), washed),
    held: addOrganics(airless, scaleOrganics(washed, -1)),
    owed: oxygenFor(washed),
  };
}

/** mg of the owed oxygen the water pays in an hour it leaves at `oxygen` mg/L: what airless rot leaves is labile, and goes at the pace of waste. */
export function owedPaid(
  { oxygenOwed, temperature }: Pick<Resources, 'oxygenOwed' | 'temperature'>,
  oxygen: number,
  config: DecompositionConfig = decompositionDefaults
): number {
  return oxygenOwed * hourlyDraw(rotRates('waste', { temperature, oxygen }, config).aerobic);
}

function mineralise(part: OrganicPool, organics: Organics, water: number): Effect[] {
  const source = 'decomposition';
  return [
    ...mintAmmonia(ammoniaIn(organics), 'passive', source, part),
    ...WASTE_NUTRIENTS.map((nutrient): Effect => ({ tier: 'passive', resource: nutrient, delta: organics.nutrients[nutrient], source, part })),
    { tier: 'passive', resource: 'co2', delta: getPpm(organics.carbon * MG_PER_G * C_TO_CO2_MASS_RATIO, water), source, part },
  ];
}

function poolEffects(pool: OrganicPool, { rotted, settled, trapped, oxygen }: PoolHour, water: number): Effect[] {
  const effects: Effect[] = [
    { tier: 'passive', resource: pool, delta: scaleOrganics(rotted, -1), source: 'decomposition', part: pool },
    { tier: 'passive', resource: 'oxygen', delta: -getPpm(oxygen, water), source: 'decomposition', part: pool },
  ];
  const move = (organics: Organics, resource: 'mulm' | 'debris', source: string): void => {
    if (organics.grams <= 0) return;
    effects.push(
      { tier: 'passive', resource: pool, delta: scaleOrganics(organics, -1), source, part: pool },
      { tier: 'passive', resource, delta: organics, source, part: pool }
    );
  };
  move(settled, 'mulm', 'settling');
  move(trapped, 'debris', 'filter');
  return effects;
}

/** The hour's rot, the filter's media standing at `inFilter` mg/L of O₂. */
export function decomposition(state: SimulationState, config: TunableConfig, oxygen: number, inFilter: number): Effect[] {
  const { water } = state.resources;
  const hours = decomposePools(state, oxygen, inFilter, config.decomposition);
  const { septic } = state.equipment.filter;
  const { flushed, held, owed: washedOut } = filterFlush(state, hours.debris);
  const effects = ORGANIC_POOLS.flatMap((pool) => (hours[pool].met.grams > 0 ? poolEffects(pool, hours[pool], water) : []));
  const kept = sumOrganics(held, scaleOrganics(septic, -1));
  if (kept.grams !== 0) effects.push({ tier: 'passive', resource: 'septic', delta: kept, source: 'filter' });
  for (const pool of ORGANIC_POOLS) {
    const [released, owed] = pool === 'debris' ? [flushed, washedOut] : [hours[pool].rotted, hours[pool].owed];
    if (released.grams > 0) effects.push(...mineralise(pool, released, water));
    if (owed > 0) effects.push({ tier: 'passive', resource: 'oxygenOwed', delta: owed, source: 'airless-rot', part: pool });
  }

  const paid = owedPaid(state.resources, oxygen, config.decomposition);
  if (paid > 0) {
    effects.push(
      { tier: 'passive', resource: 'oxygenOwed', delta: -paid, source: 'airless-rot' },
      { tier: 'passive', resource: 'oxygen', delta: -getPpm(paid, water), source: 'airless-rot' }
    );
  }
  return effects;
}
