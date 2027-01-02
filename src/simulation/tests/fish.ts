import type { Fish, SimulationState } from '../tank/state.js';
import { stockedBody } from '../livestock/create-fish.js';
import { debParams } from '../livestock/species.js';
import { ZERO_TOXINS, type ToxinVector } from '../tank/toxins.js';
import { liveFishHour, openFishHour, type FishHour } from '../livestock/metabolism.js';
import type { Pace } from '../livestock/digestion.js';
import { NO_STRESS } from '../organism/reserve.js';
import { waterToxins } from '../livestock/toxicokinetics.js';
import { NO_ORGANICS } from '../base/organics.js';

/**
 * A fish record as a test names it: a neon male from the shop at 80 % of grown length, fasting at full health and never
 * dying of old age, unloaded, unless it says otherwise; `size` raises it to that % of grown length.
 */
export function fishRecord({ size = 80, ...fields }: Partial<Fish> & { size?: number } = {}): Fish {
  const species = fields.species ?? 'neon_tetra';
  return {
    id: 'fish_1',
    species,
    health: 100,
    gut: NO_ORGANICS,
    sex: 'male',
    hardinessOffset: 0,
    survivalDraw: 0,
    load: ZERO_TOXINS,
    ...stockedBody(species, size),
    ...fields,
  };
}

/** The fish with a brood buffer holding `eggs` of its species' eggs. */
export function holdingEggs<F extends Pick<Fish, 'species' | 'budget'>>(fish: F, eggs: number): F {
  return { ...fish, budget: { ...fish.budget, broodBuffer: eggs * debParams(fish.species).E0 } };
}

/** The tank with every fish carrying `load`. */
export function carrying<S extends Pick<SimulationState, 'fish'>>(state: S, load: ToxinVector): S {
  return { ...state, fish: state.fish.map((fish) => ({ ...fish, load })) };
}

/** The tank with every fish's load at the water's levels, as a fish long in that water carries it. */
export function saturated<S extends Pick<SimulationState, 'resources' | 'fish'>>(state: S): S {
  return carrying(state, waterToxins(state.resources));
}

/** The tank with `ammoniaPpm` of total ammonia in its water, every fish saturated to it. */
export function poisoned<S extends Pick<SimulationState, 'resources' | 'fish'>>(state: S, ammoniaPpm: number): S {
  return saturated({ ...state, resources: { ...state.resources, ammonia: ammoniaPpm * state.resources.water } });
}

/** The pace of an animal at its reference temperature, on all the oxygen it can use and under no stress. */
export const REFERENCE: Pace = { tau: 1, supply: 1, omega: 1, stress: NO_STRESS };

/** A fish's hour of budget at this pace, `healing` the grams of repair it asks of its reserve. */
export const liveHour = (fish: Fish, { omega, ...pace }: Pace, healing: number): FishHour => liveFishHour(openFishHour(fish, pace, healing), omega);
