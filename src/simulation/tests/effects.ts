import { expect } from 'vitest';
import { applyEffects, type Effect } from '../tank/effects.js';
import type { SimulationState } from '../tank/state.js';

/** The change an effect makes, an organic pool's in grams. */
export function deltaOf(effect: Effect): number {
  return typeof effect.delta === 'number' ? effect.delta : effect.delta.grams;
}

/** The tank these effects leave, every one of them landed in full. */
export function movedBy(state: SimulationState, effects: readonly Effect[]): SimulationState {
  const { state: after, faults } = applyEffects(state, effects);
  expect(faults).toEqual([]);
  return after;
}
