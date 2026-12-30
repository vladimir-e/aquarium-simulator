/**
 * The waste pool: what stands in the tank, what feeds it each hour, and what
 * leaves it. Every rate is the engine's own: what the next tick's plants and
 * blooms shed and its livestock pass and shed, what its colonies eat of the
 * pool, and what that tick's decomposition rots and settles out of the rest. A death's one-off lump is an event, not a
 * rate, so no source counts it.
 */

import {
  ALGAE_KINDS,
  addOrganics,
  rotPace,
  rotShare,
  type Organics,
  type SimulationState,
} from '../../simulation/index.js';
import { getPpm, ORGANIC_POOLS, type OrganicResourceKey } from '../../simulation/resources/index.js';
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

/** One organic pool's hour: the grams it meets, the shares of them that rot and settle, and the O₂ its rot takes, mg/L. */
export interface PoolRot {
  key: OrganicResourceKey;
  label: string;
  grams: number;
  rots: number;
  settles: number;
  oxygen: number;
}

export interface WasteReadout extends WasteInflowReadout {
  /** Waste standing in the tank, grams. */
  standing: number;
  /** Grams rotting this hour. */
  rotted: number;
  /** Grams settling into the bed this hour. */
  settled: number;
  /** Grams the colonies eat this hour. */
  grazed: number;
  /** Share of the pool the hour's grazing, rot and settling take together. */
  lost: number;
  /** Every pool the tank holds: food and waste in the water, and mulm while it has a bed. */
  pools: PoolRot[];
  /** How fast rot runs at the water's temperature, 1 at 20 °C. */
  pace: number;
}

const POOL_LABEL: Record<OrganicResourceKey, string> = {
  food: 'Food',
  waste: 'Waste',
  mulm: 'Mulm',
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
    algae: addOrganics(...ALGAE_KINDS.map((kind) => ahead.algae[kind].shedding)),
  };

  const perHour = Object.values(inflow).reduce((sum, organics) => sum + organics.grams, 0);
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
export function grazedShare(ahead: HourAhead, pool: OrganicResourceKey): number {
  const eaten = ahead.grazed[pool];
  return eaten > 0 ? eaten / (eaten + ahead.rot[pool].met.grams) : 0;
}

function poolRot(ahead: HourAhead, pool: OrganicResourceKey): PoolRot {
  const { met, shares, oxygen } = ahead.rot[pool];
  return {
    key: pool,
    label: POOL_LABEL[pool],
    grams: met.grams,
    rots: rotShare(shares),
    settles: shares.settling,
    oxygen: getPpm(oxygen, ahead.water),
  };
}

export function wasteReadout(
  state: SimulationState,
  ahead: HourAhead
): WasteReadout {
  const r = state.resources;
  const { waste } = ahead.rot;
  const bed = state.equipment.substrate.type !== 'none';
  return {
    ...wasteInflow(ahead),
    standing: r.waste.grams,
    rotted: waste.rotted.grams,
    settled: waste.settled.grams,
    grazed: ahead.grazed.waste,
    lost: 1 - (1 - grazedShare(ahead, 'waste')) * (1 - rotShare(waste.shares) - waste.shares.settling),
    pools: ORGANIC_POOLS.filter((pool) => bed || pool !== 'mulm').map((pool) => poolRot(ahead, pool)),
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

  const { rotted, settled, grazed } = readout;
  const drains = grazed > 0 ? 'grazed, rotting and settling' : 'rotting and settling';
  return `Producing ${readout.perHour.toFixed(3)} g/h against ${(rotted + settled + grazed).toFixed(3)} g/h ${drains} — standing waste is ${drift} ${level.toFixed(3)} g.`;
}
