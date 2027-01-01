/**
 * Fish health — the damage axis of a fish whose body is its energy budget.
 *
 * Benefits raise health and damage lowers it; on top, the fish
 * repairs a share of its deficit at `ANIMAL_REPAIR`'s rate, paying its cost in hours
 * of upkeep a point from its reserve inside the budget step. Health above 100
 * is lost.
 *
 * A fish is charged and benefits as every animal is (`animal-health.ts`), and
 * one harm is its own: age, the DEB hazard at `HAZARD_SEVERITY`, which no
 * hardiness shields.
 */

import type { Fish } from '../state.js';
import { FISH_SPECIES_DATA } from '../livestock/species.js';
import { fishHardiness } from '../livestock/tolerance.js';
import { animalBenefits, animalStressors, ANIMAL_REPAIR, type AnimalExposure, type AnimalTank } from './animal-health.js';
import { fishParams } from './fish-body.js';
import type { FishHour } from './metabolism.js';
import { pointsHealed, starvation, wellFed } from './reserve.js';
import { computeVitality, type VitalityResult } from './vitality.js';

/** Damage, %/h, per unit of DEB hazard (per hour): what age does to health. */
// Hazard at the species lifespan runs 2–9 × 10⁻⁵ /h, so 0.1–0.5 %/h there.
export const HAZARD_SEVERITY = 5000;

/** What an animal reads of a fish: as the hour found it, and as the hour its budget ran left it. */
const exposure = (fish: Fish, hour: FishHour): AnimalExposure => ({
  traits: FISH_SPECIES_DATA[fish.species],
  hardiness: fishHardiness(fish),
  load: hour.fish.load,
  starvation: starvation(hour),
  wellFed: wellFed(fish.budget, fishParams(fish)),
});

/** A fish's health over the hour its budget ran, without applying it: `fish` as the hour found it, in the water it breathed. */
export function computeFishVitality(fish: Fish, hour: FishHour, tank: AnimalTank): VitalityResult {
  const exposed = exposure(fish, hour);
  return computeVitality({
    stressors: [...animalStressors(exposed, tank), { key: 'age', label: 'Age', amount: HAZARD_SEVERITY * fish.budget.hazard }],
    benefits: animalBenefits(exposed, tank),
    condition: fish.health,
    healed: pointsHealed(hour.fluxes.burned.healing, fish.budget, fishParams(fish), ANIMAL_REPAIR),
  });
}
