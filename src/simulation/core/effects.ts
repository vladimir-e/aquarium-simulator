/** Transfers of matter between stocks, and the one place they are applied. */

import { produce } from 'immer';
import type { SimulationState } from '../state.js';
import { holdStock } from '../resources/held.js';
import { isOrganicStock, stockHeld, type OrganicStock, type ScalarStock, type StockKey } from '../resources/index.js';
import type { Caused } from './causes.js';
import { isNoFlow, sumOrganics, type Organics } from './organics.js';
import { sum } from './sum.js';

interface EffectOn<R extends StockKey, D> {
  /** The stock it moves */
  resource: R;
  /** Change amount (positive = increase, negative = decrease) */
  delta: D;
}

type ScalarEffect = EffectOn<ScalarStock, number> & Caused;

type OrganicEffect = EffectOn<OrganicStock, Organics> & Caused;

/** A move of matter into or out of a stock, by what caused it. */
export type Effect = ScalarEffect | OrganicEffect;

/** A scalar stock moved by this much, where that is anything. */
export const moved = (resource: ScalarStock, delta: number, by: Caused): Effect[] => (delta === 0 ? [] : [{ resource, delta, ...by }]);

/** An organic stock moved by this much, where that is anything. */
export const movedOrganics = (resource: OrganicStock, delta: Organics, by: Caused): Effect[] => (isNoFlow(delta) ? [] : [{ resource, delta, ...by }]);

const isOrganicEffect = (effect: Effect): effect is OrganicEffect => isOrganicStock(effect.resource);

const isScalarEffect = (effect: Effect): effect is ScalarEffect => !isOrganicEffect(effect);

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
      holdStock(draft, pool, sumOrganics(stockHeld(draft, pool), ...deltas));
    }
    for (const [resource, deltas] of byResource(effects.filter(isScalarEffect))) {
      holdStock(draft, resource, sum([stockHeld(draft, resource), ...deltas]));
    }
  });
}
