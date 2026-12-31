/**
 * The waste pool: what stands in the tank, what feeds it each hour, and what
 * leaves it. Every rate is the engine's own: what the next tick's plants and
 * blooms shed and its livestock pass and shed, what its colonies eat of the
 * pool, and what that tick's decomposition rots, settles and strains out of the
 * rest. The dead are a pool of their own, and no source here.
 */

import {
  lostShare,
  rotPace,
  rotShare,
  type Organics,
  type SimulationState,
} from '../../simulation/index.js';
import { getPpm, ORGANIC_POOLS, type OrganicPool } from '../../simulation/resources/index.js';
import { sum } from '../../simulation/core/sum.js';
import type { HourAhead } from './ahead.js';

export type WasteSourceKey = 'livestock' | 'plants' | 'algae';

export interface WasteSource {
  key: WasteSourceKey;
  label: string;
  /** What it feeds the pool an hour, its content with it. */
  inflow: Organics;
  gramsPerHour: number;
  /** Share of the hour's production, 0–1. */
  share: number;
}

export interface WasteInflowReadout {
  perHour: number;
  sources: WasteSource[];
}

/** One organic pool's hour: the grams it meets, the shares of them that rot, settle and the filter traps, and the O₂ its rot takes, mg/L. */
export interface PoolRot {
  key: OrganicPool;
  label: string;
  grams: number;
  rots: number;
  settles: number;
  traps: number;
  oxygen: number;
}

export interface WasteReadout extends WasteInflowReadout {
  /** Waste standing in the tank, grams. */
  standing: number;
  /** Grams rotting this hour. */
  rotted: number;
  /** Grams settling into the bed this hour. */
  settled: number;
  /** Grams the filter traps this hour. */
  trapped: number;
  /** Grams the colonies eat this hour. */
  grazed: number;
  /** Grams the hour takes out of the pool, those four together. */
  drained: number;
  /** Share of the pool the hour's grazing, rot, settling and the filter take together. */
  lost: number;
  /** Every pool the tank holds: food and waste in the water, bodies while any lie there, mulm while it has a bed, and debris once the filter has trapped some. */
  pools: PoolRot[];
  /** How fast rot runs at the water's temperature, 1 at 20 °C. */
  pace: number;
}

const POOL_LABEL: Record<OrganicPool, string> = {
  food: 'Food',
  waste: 'Waste',
  carrion: 'Bodies',
  mulm: 'Mulm',
  debris: 'Filter debris',
};

const LABEL: Record<WasteSourceKey, string> = {
  livestock: 'Livestock',
  plants: 'Plants',
  algae: 'Algae',
};

export function wasteInflow(ahead: HourAhead): WasteInflowReadout {
  const inflow: Record<WasteSourceKey, Organics> = {
    livestock: ahead.livestockWaste,
    plants: ahead.shedding,
    algae: ahead.bloomWaste,
  };

  const perHour = Object.values(inflow).reduce((total, organics) => total + organics.grams, 0);
  const sources = (Object.keys(LABEL) as WasteSourceKey[]).map((key) => ({
    key,
    label: LABEL[key],
    inflow: inflow[key],
    gramsPerHour: inflow[key].grams,
    share: perHour > 0 ? inflow[key].grams / perHour : 0,
  }));

  return { perHour, sources };
}

/** Share of a pool the colonies eat over the hour, ahead of its rot. */
export function grazedShare(ahead: HourAhead, pool: OrganicPool): number {
  const eaten = ahead.grazed[pool];
  const byFish = pool === 'food' || pool === 'carrion' ? sum(ahead.fish.map((fish) => fish.eaten[pool].grams)) : 0;
  return eaten > 0 ? eaten / (eaten + byFish + ahead.rot[pool].met.grams) : 0;
}

function poolRot(ahead: HourAhead, pool: OrganicPool): PoolRot {
  const { met, shares, oxygen } = ahead.rot[pool];
  return {
    key: pool,
    label: POOL_LABEL[pool],
    grams: met.grams,
    rots: rotShare(shares),
    settles: shares.settling,
    traps: shares.trapping,
    oxygen: getPpm(oxygen, ahead.water),
  };
}

export function wasteReadout(
  state: SimulationState,
  ahead: HourAhead
): WasteReadout {
  const r = state.resources;
  const { waste } = ahead.rot;
  const grazed = ahead.grazed.waste;
  const held: Partial<Record<OrganicPool, boolean>> = {
    carrion: r.carrion.grams > 0,
    mulm: state.equipment.substrate.type !== 'none',
    debris: state.equipment.filter.debris.grams > 0,
  };
  return {
    ...wasteInflow(ahead),
    standing: r.waste.grams,
    rotted: waste.rotted.grams,
    settled: waste.settled.grams,
    trapped: waste.trapped.grams,
    grazed,
    drained: waste.rotted.grams + waste.settled.grams + waste.trapped.grams + grazed,
    lost: 1 - (1 - grazedShare(ahead, 'waste')) * (1 - lostShare(waste.shares)),
    pools: ORGANIC_POOLS.filter((pool) => held[pool] ?? true).map((pool) => poolRot(ahead, pool)),
    pace: rotPace(r.temperature),
  };
}

/**
 * Where the pool levels off. What feeds it over an hour lands at its end, so
 * the level is where the share the colonies and decomposition take of what
 * stands equals the production.
 */
export function wasteLevel(readout: WasteReadout): number {
  return readout.perHour / readout.lost;
}

export function wasteSummary(readout: WasteReadout): string {
  if (readout.perHour <= 0) return 'Nothing is producing waste.';

  const level = wasteLevel(readout);
  const drift =
    readout.standing < level * 0.98
      ? 'climbing to'
      : readout.standing > level * 1.02
        ? 'falling to'
        : 'holding at';

  const drains = `${readout.grazed > 0 ? 'grazed, ' : ''}rotting, settling and trapped by the filter`;
  return `Producing ${readout.perHour.toFixed(3)} g/h against ${readout.drained.toFixed(3)} g/h ${drains} — standing waste is ${drift} ${level.toFixed(3)} g.`;
}
