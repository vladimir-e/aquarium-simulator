/**
 * What the blooms take from the light, by Beer–Lambert on their tissue at
 * `ALGAE_ABSORPTION`; a kind's habitat decides how the light crosses it.
 * Suspended in the column it is spread over the depth, so its grams a cm³ join
 * the water's extinction. On the lit surfaces it is a coat, and the share of a
 * surface it covers passes `e^(−D)` of the light, D the optical depth of a full
 * coat's grams a cm². A leaf is a lit surface, coated at the kind's coverage.
 */

import type { SimulationState } from '../state.js';
import { CM3_PER_LITER } from '../core/film.js';
import { ALGAE, ALGAE_KINDS, type AlgaeHabitat } from './traits.js';
import type { AlgaeKind } from '../tank/species.js';
import { mapKinds } from './blooms.js';
import { bloomCoverage } from './habitat.js';

/** Beer–Lambert attenuation of the water column, per cm of depth: clear freshwater in the 400–700 nm band loses roughly 1 %/cm. */
export const WATER_ATTENUATION_PER_CM = 0.010;

/** Light a gram of a bloom's tissue takes, suspended or coating a surface alike: its absorption cross-section, cm²/g. */
// Chlorella vulgaris takes 6×10⁻⁵ m² a mm³ of cell, which holds 11.5 µmol of
// carbon with its reserve spent (Ji et al. 2017, J. Exp. Bot. 68:3815): 1,700 cm²
// a gram of structure, and 700 at the most carbon a cell holds. A full column adds
// 0.05 /cm, and a full coat passes 28 %.
export const ALGAE_ABSORPTION = 1700;

/** What the blooms' light loss is read off: their tissue and the habitats it spreads over. */
export type BloomTank = Pick<SimulationState, 'tank' | 'equipment' | 'algae'>;

export interface BloomLightLoss {
  /** What it adds to the water's extinction, per cm. */
  extinction: number;
  /** The share of a lit surface's light its coat takes, 0–1. */
  coat: number;
}

/** What a habitat's bloom takes at this fill, 0–1, `absorbed` the light-blocking cm² a full unit of the habitat holds. */
const LOSS: Record<AlgaeHabitat, (fill: number, absorbed: number) => BloomLightLoss> = {
  column: (fill, absorbed) => ({ extinction: (fill * absorbed) / CM3_PER_LITER, coat: 0 }),
  surfaces: (fill, absorbed) => ({ extinction: 0, coat: fill * -Math.expm1(-absorbed) }),
};

/** What the tank's water and its blooms take from the light, as they stand. */
export interface LightLoss {
  /** The water's extinction, per cm: its own, and what the blooms suspended in it add. */
  extinction: number;
  /** The share of a leaf's light the blooms coating it let through. */
  leafPass: number;
  blooms: Record<AlgaeKind, BloomLightLoss>;
}

export function lightLoss(tank: BloomTank): LightLoss {
  const loss = mapKinds((kind) => {
    const { habitat, tissueDensity } = ALGAE[kind];
    return LOSS[habitat](bloomCoverage(tank, kind) / 100, tissueDensity * ALGAE_ABSORPTION);
  });
  return {
    extinction: ALGAE_KINDS.reduce((k, kind) => k + loss[kind].extinction, WATER_ATTENUATION_PER_CM),
    leafPass: ALGAE_KINDS.reduce((passed, kind) => passed * (1 - loss[kind].coat), 1),
    blooms: loss,
  };
}

export function waterExtinction(tank: BloomTank): number {
  return lightLoss(tank).extinction;
}

/** The share of the light a bloom lets through the column to `depthCm` under the surface. */
export function columnPass(loss: BloomLightLoss, depthCm: number): number {
  return Math.exp(-loss.extinction * depthCm);
}

/** The share of the light a bloom lets through to a leaf `depthCm` under the surface: down the column, then its coat. */
export function bloomPass(loss: BloomLightLoss, depthCm: number): number {
  return columnPass(loss, depthCm) * (1 - loss.coat);
}
