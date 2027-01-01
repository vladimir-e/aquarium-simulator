/**
 * Effect system for resource modifications.
 *
 * Effects modify resources during tick processing. Bounds are fetched from
 * ResourceRegistry for consistency. Water has dynamic bounds (0 to tank.capacity).
 */

import { produce } from 'immer';
import type { SimulationState } from '../state.js';
import {
  BED_NUTRIENTS,
  isBedNutrient,
  isOrganicPool,
  ResourceRegistry,
  type OrganicResourceKey,
  type ResourceKey,
  type ScalarResourceKey,
} from '../resources/index.js';
import type { Caused } from './causes.js';
import { addOrganics, type Organics } from './organics.js';
import { sum } from './sum.js';

// Re-export ResourceKey for convenience
export type { ResourceKey };

export type EffectTier = 'immediate' | 'active' | 'passive';

interface EffectOn<R extends ResourceKey, D> {
  /** Processing tier determines when this effect is applied */
  tier: EffectTier;
  /** Which resource to modify */
  resource: R;
  /** Change amount (positive = increase, negative = decrease) */
  delta: D;
}

type ScalarEffect = EffectOn<ScalarResourceKey, number> & Caused;

type OrganicEffect = EffectOn<OrganicResourceKey, Organics> & Caused;

/** A move of matter into or out of a stock, by what caused it. */
export type Effect = ScalarEffect | OrganicEffect;

export const isOrganicEffect = (effect: Effect): effect is OrganicEffect => isOrganicPool(effect.resource);

const isScalarEffect = (effect: Effect): effect is ScalarEffect => !isOrganicEffect(effect);

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function bounds(tank: SimulationState, resource: ScalarResourceKey): { min: number; max: number } {
  const { min, max } = ResourceRegistry[resource].bounds;
  return { min, max: resource === 'water' ? tank.tank.capacity : max };
}

function byResource<R extends ResourceKey, D>(effects: readonly EffectOn<R, D>[]): Map<R, D[]> {
  const deltas = new Map<R, D[]>();
  for (const { resource, delta } of effects) {
    const held = deltas.get(resource);
    if (held) held.push(delta);
    else deltas.set(resource, [delta]);
  }
  return deltas;
}

/** Organic matter where the tank holds it: food, waste and bodies in the water, mulm in the bed, debris and what rots of it in the filter. */
export function organicPool(
  tank: Pick<SimulationState, 'resources' | 'equipment'>,
  pool: OrganicResourceKey
): Organics {
  if (pool === 'mulm') return tank.equipment.substrate.organicReserve;
  if (pool === 'debris' || pool === 'septic') return tank.equipment.filter[pool];
  return tank.resources[pool];
}

function addToPool(draft: SimulationState, pool: OrganicResourceKey, deltas: readonly Organics[]): void {
  const added = addOrganics(organicPool(draft, pool), ...deltas);
  if (pool === 'mulm') draft.equipment.substrate.organicReserve = added;
  else if (pool === 'debris' || pool === 'septic') draft.equipment.filter[pool] = added;
  else draft.resources[pool] = added;
}

/** How much of a stock the tank holds, where it holds it: what is the bed's in the bed, all else with the water. */
export function stockHeld({ resources, equipment }: Pick<SimulationState, 'resources' | 'equipment'>, stock: ScalarResourceKey): number {
  const { substrate } = equipment;
  if (stock === 'khReserve') return substrate.khReserve;
  return isBedNutrient(stock) ? substrate.nutrients[BED_NUTRIENTS[stock]] : resources[stock];
}

function holdStock({ resources, equipment }: SimulationState, stock: ScalarResourceKey, held: number): void {
  const { substrate } = equipment;
  if (stock === 'khReserve') substrate.khReserve = held;
  else if (isBedNutrient(stock)) substrate.nutrients[BED_NUTRIENTS[stock]] = held;
  else resources[stock] = held;
}

/**
 * Applies a batch of effects, each resource's deltas netted across the batch
 * before its bounds hold it, so no effect's place in the batch decides what the
 * stock ends at. Returns a new state object (immutable).
 *
 * @param state - Current simulation state
 * @param effects - Effects to apply
 */
export function applyEffects(state: SimulationState, effects: Effect[]): SimulationState {
  if (effects.length === 0) {
    return state;
  }

  return produce(state, (draft) => {
    for (const [pool, deltas] of byResource(effects.filter(isOrganicEffect))) {
      addToPool(draft, pool, deltas);
    }
    for (const [resource, deltas] of byResource(effects.filter(isScalarEffect))) {
      const { min, max } = bounds(draft, resource);
      holdStock(draft, resource, clamp(sum([stockHeld(draft, resource), ...deltas]), min, max));
    }
  });
}
