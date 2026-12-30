/**
 * A colony's hour of budget: its mean animal run through the fish's kernel and
 * counted once a head. An animal held at one size has nowhere to grow, so what
 * a fish would grow by and what it would set aside for eggs both go to the
 * young it raises: with room in the habitat they join the colony as new
 * structure, less those the fish take on the way, and those that find none, or
 * never hatch, are waste.
 */

import type { Colony } from '../../state.js';
import type { LivestockConfig } from '../../config/livestock.js';
import { portion, scaleOrganics, type Organics } from '../../core/organics.js';
import { hatchling, organics, type DebFluxes } from '../../systems/deb.js';
import { roomPast, type Pace } from '../../systems/digestion.js';
import { FISH_COMPOSITION } from '../../systems/fish-body.js';
import { growthTaper } from '../../systems/flora.js';
import { budgetHour } from '../../systems/metabolism.js';
import { repairAsked, structureOrganics, totalBurned } from '../../systems/reserve.js';
import { headCount, meanAnimal } from './body.js';
import { COLONY_SPECIES_DATA, colonyParams, youngExposure } from './species.js';

export interface ColonyBudgetHour {
  /** The colony as its budget leaves it, before it eats and before its condition moves. */
  colony: Colony;
  pace: Pace;
  /** What the budget of its mean animal did. */
  fluxes: DebFluxes;
  /** Grams the whole colony's guts have room for. */
  room: number;
  feces: Organics;
  excreted: Organics;
  /** Grams of organics burned. */
  burned: number;
  /** Eggs and young that came to nothing. */
  lost: Organics;
  /** Young the fish took. */
  taken: Organics;
}

/** What a colony raises its young into. */
export interface Nursery {
  /** How full its habitat stands, 0–100. */
  fill: number;
  /** The rate an hour the fish take its animals at, had they no size at all. */
  hunting: number;
}

/** An hour of a colony's budget, its young raised into this nursery. */
export function liveColonyHour(
  colony: Colony,
  pace: Pace,
  { fill, hunting }: Nursery,
  config: LivestockConfig
): ColonyBudgetHour {
  const { species, gut, condition } = colony;
  const p = colonyParams(species);
  const heads = headCount(colony);
  const animal = meanAnimal(colony);
  const healing = repairAsked(animal, p, condition, pace.supply, config);
  const hour = budgetHour(scaleOrganics(gut, heads > 0 ? 1 / heads : 0), animal, p, pace, healing, config);
  const { budget, fluxes } = hour;

  const raised = COLONY_SPECIES_DATA[species].recruitment * growthTaper(fill);
  const joined = raised * Math.exp((-hunting * youngExposure(species, config)) / pace.tau);
  const young = hatchling(p);
  const hatched = (joined * budget.broodBuffer) / p.E0;
  const spawned = heads * (fluxes.toStructure + budget.broodBuffer);

  return {
    colony: {
      ...colony,
      budget: {
        structure:
          heads *
          (budget.structure - ((1 - joined) * fluxes.toStructure) / structureOrganics(p) + hatched * young.structure),
        reserve: heads * (budget.reserve + hatched * young.reserve),
      },
      gut: scaleOrganics(hour.gut, heads),
    },
    pace,
    fluxes,
    room: heads * roomPast(hour.gut.grams, animal, p, pace),
    feces: scaleOrganics(hour.feces, heads),
    excreted: scaleOrganics(hour.excreted, heads),
    burned: heads * (totalBurned(fluxes) + hatched * (p.E0 - organics(young, p))),
    lost: portion(FISH_COMPOSITION, (1 - raised) * spawned),
    taken: portion(FISH_COMPOSITION, (raised - joined) * spawned),
  };
}
