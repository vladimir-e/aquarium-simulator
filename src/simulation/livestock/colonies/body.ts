/**
 * What a colony's pooled budget reads as. Its animals all stand at their
 * species' mean size, so its structure over one animal's is its head count,
 * and an even share of everything it holds is its mean animal: a fish's budget
 * the kernel can run.
 */

import type { Conditions } from '../../tank/conditions.js';
import type { Colony, DebState, SimulationState } from '../../state.js';
import { addOrganics, NO_ORGANICS, portion, scaleOrganics, type Organics } from '../../core/organics.js';
import { drawWhole, type RngState } from '../../core/rng.js';
import { ZERO_TOXINS, mapToxins } from '../toxins.js';
import { leafSurface } from '../../plants/canopy.js';
import { maxStructuralLength, organics, wetMass } from '../../systems/deb.js';
import { FISH_COMPOSITION } from '../../systems/fish-body.js';
import { maxReserveDensity } from '../../systems/reserve.js';
import { COLONY_SPECIES_DATA, colonyParams } from './species.js';
import type { ColonySpecies } from '../../tank/species.js';

type Body = Pick<Colony, 'species' | 'budget'>;

/** Structural length, cm, of a colony's mean animal. */
export const meanLength = (species: ColonySpecies): number =>
  (COLONY_SPECIES_DATA[species].meanSize / 100) * maxStructuralLength(colonyParams(species));

/** How many animals a colony is, its young counted in as they grow: a readout of its structure, never a stock. */
export const headCount = ({ species, budget }: Body): number => budget.structure / meanLength(species) ** 3;

/** A colony's mean animal: grown past puberty, and unworn, since a colony keeps no ages. */
export function meanAnimal(colony: Body): DebState {
  const heads = headCount(colony);
  return {
    structure: meanLength(colony.species) ** 3,
    reserve: heads > 0 ? colony.budget.reserve / heads : 0,
    maturity: colonyParams(colony.species).EHp,
    broodBuffer: 0,
    wearLoad: 0,
    hazard: 0,
  };
}

/** Grams its mean animal weighs, its shell left out. */
export const meanMass = (colony: Body): number => wetMass(meanAnimal(colony), colonyParams(colony.species));

/** Grams a colony weighs, shells left out. */
export const colonyMass = (colony: Body): number => headCount(colony) * meanMass(colony);

/** Everything a colony holds as organic matter: its bodies and what is in their guts. */
export const colonyOrganics = (colony: Body & Pick<Colony, 'gut'>): Organics =>
  addOrganics(
    portion(FISH_COMPOSITION, headCount(colony) * organics(meanAnimal(colony), colonyParams(colony.species))),
    colony.gut
  );

/** A share of a colony, everything it holds pro rata. */
export const scaleColony = (colony: Colony, share: number): Colony => ({
  ...colony,
  budget: { structure: colony.budget.structure * share, reserve: colony.budget.reserve * share },
  gut: scaleOrganics(colony.gut, share),
});

/**
 * Share of a colony an hour that costs it `share` of itself on average takes:
 * its animals die whole, so it stands as the nearest whole number of even ones
 * and loses some count of them, the last of it as likely as `share`.
 */
export function wholeLoss(heads: number, share: number, rng: RngState): number {
  const animals = Math.max(1, Math.round(heads));
  return drawWhole(animals * share, rng) / animals;
}

/** `heads` animals from the shop: fed, unhurt, unloaded and their guts empty. */
export function stockColony(species: ColonySpecies, heads: number): Colony {
  const structure = heads * meanLength(species) ** 3;
  return {
    species,
    budget: { structure, reserve: maxReserveDensity(colonyParams(species)) * structure },
    gut: NO_ORGANICS,
    condition: 100,
    load: ZERO_TOXINS,
  };
}

/** Two stocks of one species as one colony: what they hold summed, their condition and loads the mean over their animals. */
export function joinColonies(a: Colony, b: Colony): Colony {
  const structure = a.budget.structure + b.budget.structure;
  const share = structure > 0 ? b.budget.structure / structure : 0;
  const mean = (of: number, and: number): number => of + share * (and - of);
  return {
    species: a.species,
    budget: { structure, reserve: a.budget.reserve + b.budget.reserve },
    gut: addOrganics(a.gut, b.gut),
    condition: mean(a.condition, b.condition),
    load: mapToxins((t) => mean(a.load[t], b.load[t])),
  };
}

/** cm² a colony lives on: the glass, the hardscape, the floor or the bed's top, and the plants' leaves. */
export const colonyHabitat = ({ surface }: Pick<Conditions, 'surface'>, plants: SimulationState['plants']): number =>
  surface + leafSurface(plants);

/** How full of its species a habitat of this many cm² stands, 0–100 and past it where more were stocked. */
export const habitatFill = (colony: Body, habitat: number): number =>
  habitat > 0 ? (100 * headCount(colony)) / (COLONY_SPECIES_DATA[colony.species].habitatDensity * habitat) : 100;
