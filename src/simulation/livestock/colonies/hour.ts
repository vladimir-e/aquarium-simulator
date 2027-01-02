/**
 * A colony's hour of budget: its mean animal run through the fish's kernel and
 * counted once a head. An animal held at one size has nowhere to grow, so what
 * a fish would grow by and what it would set aside for eggs both go to the
 * young it raises: with room in the habitat they join the colony as new
 * structure, less those the fish take on the way, and those that find none, or
 * never hatch, are waste.
 */

import type { Conditions } from '../../tank/conditions.js';
import type { Colony, DebState, SimulationState } from '../../state.js';
import { ANIMAL_REPAIR } from '../../systems/animal-health.js';
import { NO_ORGANICS, portion, scaleOrganics, type Organics } from '../../core/organics.js';
import { hatchling, organics, type DebFluxes } from '../../systems/deb.js';
import { roomPast, type OpenPace, type Pace } from '../../systems/digestion.js';
import { FISH_COMPOSITION } from '../../systems/fish-body.js';
import { growthTaper } from '../../systems/flora.js';
import { animalOxygenPace, liveBudget, loadStress, openBudget, type OpenBudget } from '../../systems/metabolism.js';
import { repairAsked, structureOrganics, totalBurned } from '../../systems/reserve.js';
import { headCount, meanAnimal } from './body.js';
import { COLONY_SPECIES_DATA, colonyParams, colonyThermalPace, type Hunted } from './species.js';

/** The pace a colony runs at in water this warm, before its oxygen. */
export function colonyPace({ species, load }: Pick<Colony, 'species' | 'load'>, temperature: number): OpenPace {
  const { hardiness, toxinEdges } = COLONY_SPECIES_DATA[species];
  return { ...colonyThermalPace(species, temperature), stress: loadStress(load, hardiness, toxinEdges) };
}

/** What a whole colony's guts hold full in this tank, in grams of fish: a fish's gut on its mean animal's budget, once a head. */
export function colonyGutCapacity(
  colony: Colony,
  { resources }: Pick<SimulationState, 'resources'>,
  { saturation }: Pick<Conditions, 'saturation'>
): number {
  const pace = { ...colonyPace(colony, resources.temperature), omega: animalOxygenPace(resources.oxygen, saturation.oxygen) };
  return headCount(colony) * roomPast(NO_ORGANICS, meanAnimal(colony), colonyParams(colony.species), pace);
}

export interface ColonyBudgetHour {
  /** The colony as its budget leaves it, before it eats and before its condition moves. */
  colony: Colony;
  pace: Pace;
  /** What the budget of its mean animal did. */
  fluxes: DebFluxes;
  /** What the whole colony's guts have room for, in grams of fish. */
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
  hunted: Hunted;
}

/** A colony's hour of budget, up to the ω it runs on. */
export interface OpenColonyHour {
  colony: Colony;
  heads: number;
  /** Its mean animal's. */
  budget: OpenBudget;
  /** Share of what it spends on young that is raised, and that joins it past the fish. */
  raised: number;
  joined: number;
  /** What one is as it joins. */
  young: DebState;
}

/** An hour of a colony's budget, its young to be raised into this nursery. */
export function openColonyHour(colony: Colony, pace: OpenPace, { fill, hunted }: Nursery): OpenColonyHour {
  const { species, gut, condition } = colony;
  const p = colonyParams(species);
  const heads = headCount(colony);
  const animal = meanAnimal(colony);
  const healing = repairAsked(animal, p, condition, pace.supply, ANIMAL_REPAIR);
  const raised = COLONY_SPECIES_DATA[species].recruitment * growthTaper(fill);
  return {
    colony,
    heads,
    budget: openBudget(scaleOrganics(gut, heads > 0 ? 1 / heads : 0), animal, p, pace, healing),
    raised,
    joined: raised * Math.exp(-hunted.young / pace.tau),
    young: hatchling(p),
  };
}

/** An opened colony's hour on this ω. */
export function liveColonyHour({ colony, heads, budget: opened, raised, joined, young }: OpenColonyHour, omega: number): ColonyBudgetHour {
  const { p, budget: animal } = opened;
  const pace = { ...opened.pace, omega };
  const hour = liveBudget(opened, omega);
  const { budget, fluxes } = hour;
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
    room: heads * roomPast(hour.gut, animal, p, pace),
    feces: scaleOrganics(hour.feces, heads),
    excreted: scaleOrganics(hour.excreted, heads),
    burned: heads * (totalBurned(fluxes) + hatched * (p.E0 - organics(young, p))),
    lost: portion(FISH_COMPOSITION, (1 - raised) * spawned),
    taken: portion(FISH_COMPOSITION, (raised - joined) * spawned),
  };
}
