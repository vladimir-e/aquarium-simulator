/**
 * Where nitrifiers live — the open surfaces, the bed and the filter media: the
 * room each gives them, and the water it brings them.
 */

import type { Conditions } from '../conditions.js';
import type { SimulationState } from '../state.js';
import { CM3_PER_LITER, filmVelocity } from '../core/film.js';
import { calculateFloorArea } from '../core/geometry.js';
import { monodFactor } from '../core/kinetics.js';
import { filterFlow, getFilterSurface } from '../equipment/filter.js';
import { getSubstrateSurface } from '../equipment/substrate.js';
import type { Habitat } from '../resources/index.js';
import { BACTERIA_PER_CM2, COLONY_FILM, POREWATER_EXCHANGE } from './nitrifiers.js';

/**
 * Calculate maximum bacteria population based on surface area.
 */
export function calculateMaxBacteria(surface: number): number {
  return surface * BACTERIA_PER_CM2;
}

/** The room one habitat gives its nitrifiers, and the water it gives them. */
export interface Quarters {
  /** cm² */
  surface: number;
  /** Bacteria units each guild can hold on its surface. */
  ceiling: number;
  /** L/h of the tank's water it trades with. */
  flow: number;
}

/** The open surfaces are fed across their boundary layer, the bed through its porewater, the media by the filter's flow. */
export function colonyQuarters(
  state: Pick<SimulationState, 'resources' | 'equipment' | 'tank'>,
  { surface, flow }: Pick<Conditions, 'surface' | 'flow'>
): Record<Habitat, Quarters> {
  const { equipment, tank } = state;
  const { filter, substrate } = equipment;
  const { capacity } = tank;
  const turnover = flow / capacity;
  const grains = getSubstrateSurface(substrate.type, capacity);
  const media = getFilterSurface(filter.type);
  return {
    surface: {
      surface,
      ceiling: calculateMaxBacteria(surface),
      flow: (filmVelocity(turnover, COLONY_FILM) * surface) / CM3_PER_LITER,
    },
    bed: {
      surface: grains,
      ceiling: calculateMaxBacteria(grains),
      flow: substrate.type === 'none' ? 0 : (POREWATER_EXCHANGE * calculateFloorArea(capacity)) / CM3_PER_LITER,
    },
    media: {
      surface: media,
      ceiling: calculateMaxBacteria(media),
      flow: filterFlow(filter, capacity),
    },
  };
}

/**
 * The share of a guild's cells the water reaches: what its surface has room for.
 * Cells past that lie buried under the rest, every kind alike, where they neither
 * work nor breathe.
 */
export const accessibleShare = (guild: number, ceiling: number): number => (guild > ceiling ? ceiling / guild : 1);

/**
 * How hard the water shears a habitat's cells loose, 0 to 1: by what each cm²
 * of surface is delivered, half at what a brisk current brings to glass. On the
 * open surfaces that is the film's transfer velocity, which diffusion holds
 * above zero, so glass in still water goes on shedding a little.
 */
export function shear({ surface, flow }: Quarters): number {
  if (surface <= 0) return 0;
  const velocity = (flow * CM3_PER_LITER) / surface;
  return monodFactor(velocity, filmVelocity(COLONY_FILM.briskTurnover, COLONY_FILM));
}
