/**
 * The tank's blooms as a set: one of each kind, read by name.
 */

import type { AlgaeState, Blooms } from '../../tank/state.js';
import { ALGAE_KINDS } from './traits.js';
import type { AlgaeKind } from '../../tank/species.js';
import { ZERO_NUTRIENTS } from '../../base/nutrients.js';

const emptyBloom = (): AlgaeState => ({
  budget: { structure: 0, reserve: 0, offshootBuffer: 0, stores: { ...ZERO_NUTRIENTS } },
  condition: 100,
});

/** A bloom with nothing standing: what a clean tank holds of every kind. */
export const EMPTY_BLOOM: Readonly<AlgaeState> = emptyBloom();

export function emptyBlooms(): Blooms {
  return mapKinds(emptyBloom);
}

/** A record over the kinds, each entry built from its kind and its place in `ALGAE_KINDS`. */
export function mapKinds<T>(fn: (kind: AlgaeKind, index: number) => T): Record<AlgaeKind, T> {
  return Object.fromEntries(ALGAE_KINDS.map((kind, index) => [kind, fn(kind, index)])) as Record<AlgaeKind, T>;
}
