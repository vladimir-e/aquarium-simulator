/**
 * The water-quality edges the alerts fire at, and how far hardiness carries an
 * organism's own edge past one. An animal's edge sits past the table's, or past
 * its species' own where it stands less, by `toleranceFactor(hardiness)`; a
 * plant's nitrate edge moves out from `PLANT_NITRATE_EDGE` the same way. An alert
 * fires at the table's edge or the most sensitive animal's in the tank,
 * whichever comes first, so it leads them all.
 */

import type { Colony, Fish } from '../tank/state.js';
import { mapToxins, type ToxinVector } from '../tank/toxins.js';
import { eFoldsPast, toleranceFactor } from '../organism/vitality.js';
import { COLONY_SPECIES_DATA } from './colonies/species.js';
import { FISH_SPECIES_DATA, type AnimalTraits } from './species.js';
import type { FishSpecies } from '../tank/species.js';

/** Free (unionized) NH₃, ppm. */
export const FREE_AMMONIA_EDGE = 0.02;

/** Nitrite as NO₂⁻, ppm. */
export const NITRITE_EDGE = 0.5;

/** Nitrate as NO₃⁻, ppm. */
export const NITRATE_EDGE = 80;

/** Dissolved CO₂, mg/L: past it the blood turns acid and gives up its oxygen less freely. */
export const CO2_EDGE = 30;

/** Dissolved oxygen, mg/L — the alert fires below it. */
export const OXYGEN_EDGE = 4;

/** Dissolved oxygen at which the oxygen benefit is full, mg/L. */
export const OXYGEN_COMFORT = 6;

/** mg/L added to both sides of the oxygen log, keeping harm finite at zero. */
export const OXYGEN_LOG_OFFSET = 0.1;

/**
 * Hardiness clamped to [0.1, 0.95], so no offset makes an organism
 * invincible or instantly doomed.
 */
export function speciesHardiness(species: FishSpecies, offset = 0): number {
  return Math.max(0.1, Math.min(0.95, FISH_SPECIES_DATA[species].hardiness + offset));
}

export function fishHardiness(fish: Pick<Fish, 'species' | 'hardinessOffset'>): number {
  return speciesHardiness(fish.species, fish.hardinessOffset);
}

const TOXIN_EDGES: Readonly<ToxinVector> = {
  ammonia: FREE_AMMONIA_EDGE,
  nitrite: NITRITE_EDGE,
  nitrate: NITRATE_EDGE,
  co2: CO2_EDGE,
};

/** Where each toxin starts to harm an animal of this hardiness, `own` its species' edges in place of the table's. */
export function toxinEdges(hardiness: number, own: Partial<ToxinVector> = {}): ToxinVector {
  const tolerance = toleranceFactor(hardiness);
  return mapToxins((t) => (own[t] ?? TOXIN_EDGES[t]) * tolerance);
}

/** ppm at which each toxin alerts in this tank: the table's edge, or the most sensitive animal's here where that is lower. */
export function alertLines({
  fish,
  colonies,
}: {
  fish: readonly Pick<Fish, 'species' | 'hardinessOffset'>[];
  colonies: readonly Pick<Colony, 'species'>[];
}): ToxinVector {
  const edgesOf = (traits: AnimalTraits, hardiness: number): ToxinVector => toxinEdges(hardiness, traits.toxinEdges);
  const edges = [
    TOXIN_EDGES,
    ...fish.map((f) => edgesOf(FISH_SPECIES_DATA[f.species], fishHardiness(f))),
    ...colonies.map(({ species }) => edgesOf(COLONY_SPECIES_DATA[species], COLONY_SPECIES_DATA[species].hardiness)),
  ];
  return mapToxins((t) => Math.min(...edges.map((edge) => edge[t])));
}

/** mg/L of dissolved oxygen an animal of this hardiness is harmed under. */
export const oxygenEdge = (hardiness: number): number => OXYGEN_EDGE / toleranceFactor(hardiness);

export function toxinEFolds(levels: ToxinVector, hardiness: number, own?: Partial<ToxinVector>): ToxinVector {
  const edges = toxinEdges(hardiness, own);
  return mapToxins((t) => eFoldsPast(levels[t], edges[t]));
}
