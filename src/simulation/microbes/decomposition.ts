/**
 * Decomposition. Rot's aerobic path draws the oxygen a carbohydrate's carbon
 * takes, whatever the pool's composition. The airless path draws none and owes
 * it: what it leaves dissolves in the water and takes it there. What the filter
 * has trapped rots on the oxygen its flow brings, shared with the nitrifiers on
 * the media, and what that leaves goes out on the same flow. What rots airless
 * there stays in the media, its debt with it, until the flow washes it out: a
 * stopped filter keeps it all.
 */

import { movedOrganics, type Effect } from '../tank/effects.js';
import type { Conditions } from '../tank/conditions.js';
import type { SimulationState } from '../tank/state.js';
import { WASTE_NUTRIENTS } from '../base/nutrients.js';
import { mapPools, ORGANIC_POOLS, stockHeld, SUSPENDED_POOLS, type OrganicPool, type SuspendedPool } from '../tank/resources/index.js';
import { arrheniusFactor, hourlyDraw, hourlyDraws, monodFactor } from '../base/kinetics.js';
import { C_TO_CO2_MASS_RATIO, C_TO_O2_MASS_RATIO, MG_PER_G } from '../base/chemistry.js';
import { isNoFlow, scaleOrganics, sumOrganics, type Organics } from '../base/organics.js';
import { filterFlow, mediaVolume } from '../equipment/filter.js';
import type { FilterType } from '../tank/fittings.js';
import { getPpm } from '../base/concentration.js';
import { ammoniaIn, mintAmmonia } from './ammonia.js';

/** T_A of rot, in kelvin: twice as fast at 30 °C as at 20. A mixed microbial community has no optimum inside tank range. */
export const ROT_ARRHENIUS_TEMP = 6160;

// What the labile share leaves behind: a half-life of two weeks, ten days at
// 25 °C, the pace a fresh bag of soil's organics run down at.
const MULM_RATE = Math.LN2 / 340;

/** First-order rate each pool rots at, per hour, at the reference temperature in oxygenated water. */
export const ROT_RATE: Record<OrganicPool, number> = {
  // Uneaten flake fouls inside a day: half of it gone in about 20 h, 14 at 25 °C.
  food: 0.035,
  // Feces and soft shed tissue are labile: half gone in two days, a day and a half at 25 °C.
  waste: Math.LN2 / 51,
  // A body goes in days: half in four, three at 25 °C. Set by hand midway
  // between large carcasses in lakes and streams, 0.05 to 0.07 a day at 11 °C
  // or so (Glassic et al. 2023; Weaver et al. 2015), a tenth a day at 20, and the
  // week to ten days keepers give a small fish in a warm tank.
  carrion: Math.LN2 / 105,
  mulm: MULM_RATE,
  debris: MULM_RATE,
};

/** Dissolved O2 (mg/L) at which the aerobic path runs at half its rate. */
// Aerobic heterotrophs are the least oxygen-fussy organisms in the tank —
// ASM1 carries them at 0.2 mg/L, half the value it gives autotrophs.
export const ROT_OXYGEN_HALF_SATURATION = 0.2;

/** The anaerobic path's pace as a share of the aerobic one, in water with no oxygen. */
// Anoxic sediment mineralises detritus several times slower than oxic
// sediment does: a fifth of the aerobic pace.
export const ANAEROBIC_SHARE = 0.2;

/** First-order rate, per hour, food and standing waste settle into the bed in still water. */
export const SETTLING_RATE = 0.1;

/** Tank turnovers per hour at which flow halves settling. */
// Set by hand, and it decides whether a sunny window goes green: overfed and
// fertilised, one is 64 % covered inside eight weeks at 2, 39 at 4 and 3 at 8.
export const SETTLING_HALF_TURNOVER = 4;

/** Share of the food and standing waste a filter traps each time it turns the tank over. */
// Most droppings lie on the floor and only drift past the intake. Set by hand,
// so that a canister catches about as much as settles into the bed under it.
export const TRAPPED_SHARE = 0.005;

/** What of a tank rot and the nitrifiers work on: its water with all it holds, its bed, and the filter with what lies in it. */
export type MicrobeTank = Pick<SimulationState, 'resources' | 'equipment'>;

/** How fast rot runs at this temperature, against the reference its rates are quoted at. */
export function rotPace(temperature: number): number {
  return arrheniusFactor(temperature, ROT_ARRHENIUS_TEMP);
}

/** The rate, per hour, a pool rots at along each path at this `rotPace`: aerobic on the oxygen there is, anaerobic on the share it leaves. */
export function rotRates(pool: OrganicPool, pace: number, oxygen: number): { aerobic: number; anaerobic: number } {
  const rate = ROT_RATE[pool] * pace;
  const oxic = monodFactor(oxygen, ROT_OXYGEN_HALF_SATURATION);
  return { aerobic: rate * oxic, anaerobic: rate * ANAEROBIC_SHARE * (1 - oxic) };
}

/**
 * The share of what falls to the floor that stays there, droppings and cells
 * alike: a current lifts the rest back into the water, half of it at
 * `SETTLING_HALF_TURNOVER` tank turnovers an hour.
 */
export function lyingShare(water: number, flow: number): number {
  return water > 0 ? 1 / (1 + flow / water / SETTLING_HALF_TURNOVER) : 0;
}

/**
 * The rate, per hour, what hangs in the water settles into the bed. Droppings
 * fall centimetres a second, so no depth holds them up: what paces them is
 * working into the bed. Nothing settles without a bed, or without water.
 */
export function settlingRate(tank: MicrobeTank, flow: number): number {
  return tank.equipment.substrate.type === 'none' ? 0 : SETTLING_RATE * lyingShare(tank.resources.water, flow);
}

/** The rate, per hour, the filter running at this many L/h strains it out: a share of what each turnover of the tank through it carries past. */
export function trappingRate(water: number, flow: number): number {
  return water > 0 ? (TRAPPED_SHARE * flow) / water : 0;
}

/** The shares of a pool the hour takes along each path — the aerobic rot, the anaerobic rot, settling and the filter — drawing on it together, each first order. */
export interface PoolShares {
  aerobic: number;
  anaerobic: number;
  settling: number;
  trapping: number;
}

const isSuspended = (pool: OrganicPool): pool is SuspendedPool => (SUSPENDED_POOLS as readonly OrganicPool[]).includes(pool);

/** What the whole of an hour's rot goes by, whatever its pools hold and its oxygen stands at. */
export interface OpenRot {
  tank: SimulationState['tank'];
  /** L */
  water: number;
  /** `rotPace` in it. */
  pace: number;
  /** Per hour. */
  settling: number;
}

export const openRot = (
  { resources, equipment, tank }: Pick<SimulationState, 'resources' | 'equipment' | 'tank'>,
  { flow }: Pick<Conditions, 'flow'>
): OpenRot => ({
  tank,
  water: resources.water,
  pace: rotPace(resources.temperature),
  settling: settlingRate({ resources, equipment }, flow),
});

/** The rot's paces in the tank it finds. */
export interface Rot extends OpenRot {
  /** L/h */
  filterFlow: number;
  /** Per hour. */
  trapping: number;
  /** `flushedShare` of the filter. */
  flushed: number;
}

/** The filter runs by the debris it still holds: it clogs on that, and what the colonies graze of it in the hour frees it. */
export function rotIn(opened: OpenRot, { equipment: { filter } }: MicrobeTank): Rot {
  const flow = filterFlow(filter, opened.tank.capacity);
  return { ...opened, filterFlow: flow, trapping: trappingRate(opened.water, flow), flushed: flushedShare(filter.type, flow) };
}

/** A pool's shares of an hour it stands at `oxygen` mg/L for. */
function sharesAt(pool: OrganicPool, { pace, settling, trapping }: Pick<Rot, 'pace' | 'settling' | 'trapping'>, oxygen: number): PoolShares {
  const { aerobic, anaerobic } = rotRates(pool, pace, oxygen);
  const moving = isSuspended(pool) ? [settling, trapping] : [0, 0];
  const [oxic, anoxic, settled, trapped] = hourlyDraws([aerobic, anaerobic, ...moving]);
  return { aerobic: oxic, anaerobic: anoxic, settling: settled, trapping: trapped };
}

/** A pool's shares of an hour in this tank, which it leaves at `oxygen` mg/L. */
export const poolShares = (
  pool: OrganicPool,
  state: Pick<SimulationState, 'resources' | 'equipment' | 'tank'>,
  conditions: Pick<Conditions, 'flow'>,
  oxygen: number
): PoolShares => sharesAt(pool, rotIn(openRot(state, conditions), state), oxygen);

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
export function debrisBreath(rot: Rot, debris: Organics): (inside: number) => number {
  if (debris.carbon <= 0) return () => 0;
  return (oxygen) => oxygenFor(debris, sharesAt('debris', rot, oxygen).aerobic);
}

/** Every pool's hour on water the hour leaves at `oxygen` mg/L, and the filter's media at `inFilter`. */
export const decomposePools = (rot: Rot, tank: MicrobeTank, oxygen: number, inFilter: number): Record<OrganicPool, PoolHour> =>
  mapPools((pool) => decompose(stockHeld(tank, pool), sharesAt(pool, rot, pool === 'debris' ? inFilter : oxygen)));

/** Share of what has rotted airless in a filter its flow, L/h, carries out over the hour: next to all of it while it runs. */
export const flushedShare = (type: FilterType, flow: number): number => hourlyDraw(flow / mediaVolume(type));

/** What the filter's flow carries out over the hour of all that has rotted in it, and what stays. */
export interface FilterFlush {
  flushed: Organics;
  /** What the hour leaves of `septic`. */
  held: Organics;
  /** mg of O₂ what is flushed has yet to take. */
  owed: number;
}

/** The flush of a filter holding this `septic`, over an hour that does this to its debris and carries out `share` of what rots airless. */
export function filterFlush(septic: Organics, share: number, { met, shares }: Pick<PoolHour, 'met' | 'shares'>): FilterFlush {
  const airless = sumOrganics(septic, scaleOrganics(met, shares.anaerobic));
  const washed = scaleOrganics(airless, share);
  return {
    flushed: sumOrganics(scaleOrganics(met, shares.aerobic), washed),
    held: sumOrganics(airless, scaleOrganics(washed, -1)),
    owed: oxygenFor(washed),
  };
}

/** mg of the oxygen owed the water pays in an hour it leaves at `oxygen` mg/L: what airless rot leaves is labile, and goes at the pace of waste. */
export const owedPaid = (owed: number, pace: number, oxygen: number): number =>
  owed * hourlyDraw(rotRates('waste', pace, oxygen).aerobic);

function mineralise(part: OrganicPool, organics: Organics, water: number): Effect[] {
  const by = { cause: 'decomposition', part } as const;
  return [
    ...mintAmmonia(ammoniaIn(organics), by),
    ...WASTE_NUTRIENTS.map((nutrient): Effect => ({ resource: nutrient, delta: organics.nutrients[nutrient], ...by })),
    { resource: 'co2', delta: getPpm(organics.carbon * MG_PER_G * C_TO_CO2_MASS_RATIO, water), ...by },
  ];
}

function poolEffects(pool: OrganicPool, { rotted, settled, trapped, oxygen }: PoolHour, water: number): Effect[] {
  const effects: Effect[] = [
    { resource: pool, delta: scaleOrganics(rotted, -1), cause: 'decomposition', part: pool },
    { resource: 'oxygen', delta: -getPpm(oxygen, water), cause: 'decomposition', part: pool },
  ];
  if (!isSuspended(pool)) return effects;
  const move = (organics: Organics, resource: 'mulm' | 'debris', cause: 'settling' | 'filter'): void => {
    if (isNoFlow(organics)) return;
    effects.push(
      { resource: pool, delta: scaleOrganics(organics, -1), cause, part: pool },
      { resource, delta: organics, cause, part: pool }
    );
  };
  move(settled, 'mulm', 'settling');
  move(trapped, 'debris', 'filter');
  return effects;
}

/** The rot of this tank's pools on `oxygen` mg/L, the filter's media standing at `inFilter`. */
export function decomposition(rot: Rot, tank: MicrobeTank, oxygen: number, inFilter: number): Effect[] {
  const { water } = rot;
  const hours = decomposePools(rot, tank, oxygen, inFilter);
  const { septic } = tank.equipment.filter;
  const { flushed, held, owed: washedOut } = filterFlush(septic, rot.flushed, hours.debris);
  const effects = ORGANIC_POOLS.flatMap((pool) => (isNoFlow(hours[pool].met) ? [] : poolEffects(pool, hours[pool], water)));
  const kept = sumOrganics(held, scaleOrganics(septic, -1));
  effects.push(...movedOrganics('septic', kept, { cause: 'filter', part: 'debris' }));
  for (const pool of ORGANIC_POOLS) {
    const [released, owed] = pool === 'debris' ? [flushed, washedOut] : [hours[pool].rotted, hours[pool].owed];
    if (!isNoFlow(released)) effects.push(...mineralise(pool, released, water));
    if (owed > 0) effects.push({ resource: 'oxygenOwed', delta: owed, cause: 'airless-rot', part: pool });
  }

  const paid = owedPaid(tank.resources.oxygenOwed, rot.pace, oxygen);
  if (paid > 0) {
    effects.push(
      { resource: 'oxygenOwed', delta: -paid, cause: 'airless-rot' },
      { resource: 'oxygen', delta: -getPpm(paid, water), cause: 'airless-rot' }
    );
  }
  return effects;
}
