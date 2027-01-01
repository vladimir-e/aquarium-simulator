/** Transfers of matter between stocks, and the one place they are applied. */

import { produce } from 'immer';
import type { SimulationState } from '../state.js';
import { holdStock } from '../resources/held.js';
import { isOrganicStock, stockHeld, STOCKS, type OrganicStock, type ScalarStock, type StockKey } from '../resources/index.js';
import type { Caused } from './causes.js';
import { addOrganics, type Organics } from './organics.js';
import { sum } from './sum.js';

export type EffectTier = 'immediate' | 'active' | 'passive';

interface EffectOn<R extends StockKey, D> {
  /** Processing tier determines when this effect is applied */
  tier: EffectTier;
  /** The stock it moves */
  resource: R;
  /** Change amount (positive = increase, negative = decrease) */
  delta: D;
}

type ScalarEffect = EffectOn<ScalarStock, number> & Caused;

type OrganicEffect = EffectOn<OrganicStock, Organics> & Caused;

/** A move of matter into or out of a stock, by what caused it. */
export type Effect = ScalarEffect | OrganicEffect;

export const isOrganicEffect = (effect: Effect): effect is OrganicEffect => isOrganicStock(effect.resource);

const isScalarEffect = (effect: Effect): effect is ScalarEffect => !isOrganicEffect(effect);

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function bounds(tank: SimulationState, resource: ScalarStock): { min: number; max: number } {
  const { min, max } = STOCKS[resource].bounds;
  return { min, max: max === 'capacity' ? tank.tank.capacity : max };
}

function byResource<R extends StockKey, D>(effects: readonly EffectOn<R, D>[]): Map<R, D[]> {
  const deltas = new Map<R, D[]>();
  for (const { resource, delta } of effects) {
    const held = deltas.get(resource);
    if (held) held.push(delta);
    else deltas.set(resource, [delta]);
  }
  return deltas;
}

/**
 * Applies a batch of effects, each resource's deltas netted across the batch
 * before its bounds hold it, so no effect's place in the batch decides what the
 * stock ends at. Returns a new state object (immutable).
 *
 * @param state - Current simulation state
 * @param effects - Effects to apply
 */
export function applyEffects(state: SimulationState, effects: readonly Effect[]): SimulationState {
  if (effects.length === 0) {
    return state;
  }

  return produce(state, (draft) => {
    for (const [pool, deltas] of byResource(effects.filter(isOrganicEffect))) {
      holdStock(draft, pool, addOrganics(stockHeld(draft, pool), ...deltas));
    }
    for (const [resource, deltas] of byResource(effects.filter(isScalarEffect))) {
      const { min, max } = bounds(draft, resource);
      holdStock(draft, resource, clamp(sum([stockHeld(draft, resource), ...deltas]), min, max));
    }
  });
}
