/**
 * Fish health — the damage axis of a fish whose body is its energy budget.
 *
 * Benefits raise health and damage lowers it; on top, the fish
 * repairs a share of its deficit at `ANIMAL_REPAIR`'s rate, paying its cost in hours
 * of upkeep a point from its reserve inside the budget step. Health above 100
 * is lost. A fish dies at 0, or of old age when its survival falls below the
 * threshold it drew.
 *
 * A fish is charged and benefits as every animal is (`animal-health.ts`), and
 * one harm is its own: age, the DEB hazard at `HAZARD_SEVERITY`, which no
 * hardiness shields. The hazard also wears its survival, and so do the larger
 * fish that hunt it (`predation.ts`): two rates on one stock, and it dies when
 * that falls below its draw.
 */

import type { Fish, Plant, Resources } from '../state.js';
import { FISH_SPECIES_DATA } from '../livestock/species.js';
import { sum } from '../core/sum.js';
import { addOrganics, NO_ORGANICS, portion, type Organics } from '../core/organics.js';
import { pointsHealed, starvation, wellFed } from './reserve.js';
import { FISH_COMPOSITION, fishLength, fishOrganics, fishParams, fishSize } from './fish-body.js';
import { clearance, clearances, huntedRate, hunterOf, openFish, preyVulnerability, type Carcass } from './predation.js';
import type { FishHour } from './metabolism.js';
import { fishHardiness } from '../livestock/tolerance.js';
import { animalBenefits, animalStressors, ANIMAL_REPAIR, type AnimalExposure, type AnimalTank } from './animal-health.js';
import { computeVitality, type VitalityFactor, type VitalityResult } from './vitality.js';

/** Damage, %/h, per unit of DEB hazard (per hour): what age does to health. */
// Hazard at the species lifespan runs 2–9 × 10⁻⁵ /h, so 0.1–0.5 %/h there.
export const HAZARD_SEVERITY = 5000;

/** One fish its budget has run for. */
export interface HealthSubject {
  /** As the hour found it. */
  found: Fish;
  hour: FishHour;
  /** As its budget and its meals leave it. */
  fed: Fish;
  /** Grams of brood it carries. */
  carried: number;
}

export interface HealthInput {
  fish: readonly HealthSubject[];
  resources: Resources;
  /** L/h moving through the tank. */
  flow: number;
  plants: Plant[];
  tankCapacity: number;
  /** cm² of `coverSurface` the fish hide in. */
  cover: number;
}

export interface HealthResult {
  survivingFish: Fish[];
  deadFishNames: string[];
  /** What the survivors killed: bodies, guts and broods, weighted in `survivingFish` order. */
  kills: Carcass[];
  /** What of the bodies, guts and broods of the dead no survivor killed */
  remains: Organics;
  /** Each fish's vitality this tick, in the order handed in, the dead included */
  vitalities: VitalityResult[];
  /** The rate an hour the larger fish take each at, in the same order. */
  hunted: number[];
  /** Where each survivor stands in the order handed in, in `survivingFish` order. */
  living: number[];
}

interface FishFactorContext {
  /** The fish as the hour found it. */
  fish: Fish;
  hour: FishHour;
  tank: AnimalTank;
  hardiness: number;
}

/** What only a fish is charged beside what every animal is: its age. */
function buildStressors(ctx: FishFactorContext): VitalityFactor[] {
  const { fish } = ctx;
  return [
    ...animalStressors(exposure(ctx), ctx.tank),
    { key: 'age', label: 'Age', amount: HAZARD_SEVERITY * fish.budget.hazard },
  ];
}

const exposure = ({ fish, hour, hardiness }: FishFactorContext): AnimalExposure => ({
  traits: FISH_SPECIES_DATA[fish.species],
  hardiness,
  load: hour.fish.load,
  starvation: starvation(hour),
  wellFed: wellFed(fish.budget, fishParams(fish)),
});

/**
 * A fish's health over the hour its budget ran, without applying it —
 * `processHealth` applies it. A caller wanting the next tick's numbers reads it
 * on the hour that tick settles, with the fish as the hour found it and the hour
 * its budget ran.
 */
export function computeFishVitality(
  fish: Fish,
  hour: FishHour,
  resources: Resources,
  flow: number,
  plants: Plant[],
  waterVolume: number,
  tankCapacity: number
): VitalityResult {
  const ctx: FishFactorContext = {
    fish,
    hour,
    tank: { resources, flow, plants, waterVolume, tankCapacity },
    hardiness: fishHardiness(fish),
  };
  return computeVitality({
    stressors: buildStressors(ctx),
    benefits: animalBenefits(exposure(ctx), ctx.tank),
    condition: fish.health,
    healed: pointsHealed(hour.fluxes.burned.healing, fish.budget, fishParams(fish), ANIMAL_REPAIR),
  });
}

/** Share of a fish's damage this hour that one stressor did. */
function damageShare(vitality: VitalityResult, key: string): number {
  const { damageRate, stressors } = vitality.breakdown;
  const amount = stressors.find((factor) => factor.key === key)?.amount ?? 0;
  return damageRate > 0 ? amount / damageRate : 0;
}

/**
 * One hour of health for every fish its budget ran for. A fish dies when its health reaches 0 or its survival falls below its draw, worn by
 * age and by its hunters. What the second leaves — its body and the brood it
 * carried, and its gut — is its surviving hunters' kill in the share of the
 * hour's wear they did, theirs to `devour`; the rest is left lying.
 */
export function processHealth({
  fish: subjects,
  resources,
  flow,
  plants,
  tankCapacity,
  cover,
}: HealthInput): HealthResult {
  const deadFishNames: string[] = [];
  const kills: Carcass[] = [];
  let left: Organics = NO_ORGANICS;
  const waterVolume = resources.water;
  const fish = subjects.map(({ found }) => found);
  const lengths = fish.map(fishLength);
  const hunters = subjects.map(({ found, hour }) => hunterOf(found, hour.pace));
  const cleared = clearances(lengths, hunters);
  const open = openFish(fish, cover);
  const hunted = fish.map((f, i) =>
    huntedRate({ catchable: preyVulnerability(fishSize(f)), open: open[i] }, cleared[i], waterVolume)
  );
  const vitalities = subjects.map(({ found, hour }) =>
    computeFishVitality(found, hour, resources, flow, plants, waterVolume, tankCapacity)
  );
  const survival = subjects.map(({ fed }, i) => fed.survival * Math.exp(-hunted[i]));
  const worn = subjects.map(({ fed }, i) => survival[i] < fed.survivalDraw);
  const dies = vitalities.map((vitality, i) => vitality.newCondition <= 0 || worn[i]);

  const living = subjects.map((_, i) => i).filter((i) => !dies[i]);
  const survivors = living.map((i) => ({ ...subjects[i].fed, health: vitalities[i].newCondition, survival: survival[i] }));

  subjects.forEach(({ found, fed, carried }, i) => {
    if (!dies[i]) return;
    const remains = addOrganics(portion(FISH_COMPOSITION, fishOrganics(fed) + carried), fed.gut);
    const weights = living.map((j) => clearance(lengths[i], hunters[j]));
    const surviving = cleared[i] > 0 ? Math.min(1, sum(weights) / cleared[i]) : 0;
    const caught = worn[i] && hunted[i] > 0 ? hunted[i] / (hunted[i] + found.budget.hazard) : 0;
    const share = caught * surviving;

    kills.push({ bodies: portion(remains, share * remains.grams), weights });
    left = addOrganics(left, portion(remains, (1 - share) * remains.grams));

    const cause =
      caught > 0.5
        ? ' (eaten)'
        : worn[i] || damageShare(vitalities[i], 'age') > 0.5
          ? ' (old age)'
          : damageShare(vitalities[i], 'starvation') > 0.5
            ? ' (starved)'
            : '';
    deadFishNames.push(`${FISH_SPECIES_DATA[fed.species].name}${cause}`);
  });

  return { survivingFish: survivors, deadFishNames, kills, remains: left, vitalities, hunted, living };
}
