/**
 * Fish health — the damage axis of a fish whose body is its energy budget.
 *
 * Benefits raise health and damage lowers it; on top, the fish
 * repairs a share of its deficit at `healingRate`, paying `healingCost` hours
 * of upkeep a point from its reserve inside the budget step. Health above 100
 * is lost. A fish dies at 0, or of old age when its survival falls below the
 * threshold it drew.
 *
 * A fish is charged and benefits as every animal is (`animal-health.ts`), and
 * two harms are its own:
 * - Larger fish hunt it as they do a colony, as far as cover doesn't hide it.
 * - Age is the DEB hazard at `hazardSeverity`: intrinsic, no hardiness
 *   shields it.
 */

import type { Fish, Plant, Resources, SimulationState } from '../state.js';
import { FISH_SPECIES_DATA, type AnimalTraits } from '../livestock/species.js';
import type { LivestockConfig } from '../config/livestock.js';
import { shareOut, swallow, type Pace } from './digestion.js';
import { monodFactor } from '../core/kinetics.js';
import { sum } from '../core/sum.js';
import { calculateHardscapeTotalSurface } from '../equipment/hardscape.js';
import { leafSurface } from '../plants/canopy.js';
import { addOrganics, NO_ORGANICS, portion, type Organics } from '../core/organics.js';
import { pointsHealed, starvation, wellFed } from './reserve.js';
import { FISH_COMPOSITION, fishMass, fishOrganics, fishParams, fishSize } from './fish-body.js';
import type { FishHour } from './metabolism.js';
import { fishHardiness } from '../livestock/tolerance.js';
import { animalBenefits, animalStressors, type AnimalExposure, type AnimalTank } from './animal-health.js';
import { computeVitality, type VitalityFactor, type VitalityResult } from './vitality.js';

export interface HealthInput {
  fish: readonly Fish[];
  hours: readonly FishHour[];
  fed: readonly Fish[];
  resources: Resources;
  plants: Plant[];
  tankCapacity: number;
  /** cm² of `coverSurface` the fish hide in. */
  cover: number;
  config: LivestockConfig;
  carried: readonly number[];
}

export interface HealthResult {
  survivingFish: Fish[];
  deadFishNames: string[];
  /** Waste the dead leave: their bodies, their guts and the broods they carried, less what the survivors ate */
  deathWaste: Organics;
  /** Each fish's vitality this tick, in the order handed in, the dead included */
  vitalities: VitalityResult[];
  /** Each survivor's pace, in `survivingFish` order. */
  survivorPaces: Pace[];
}

interface FishFactorContext {
  /** The fish as the hour found it. */
  fish: Fish;
  hour: FishHour;
  tank: AnimalTank;
  config: LivestockConfig;
  hardiness: number;
  /** Grams by which the tank's larger fish outweigh it, summed. */
  predatorMass: number;
  /** Share of the fish like it that cover leaves in the open. */
  open: number;
}

/** How hard a fish hunts a prey, by their weights: the grams by which it outweighs it, none between equals. */
export function predatorWeight(predatorMass: number, preyMass: number): number {
  return Math.max(0, predatorMass - preyMass);
}

/** Each fish's predator mass, from every fish's weight: every other fish's predator weight on it, summed, in one sort. */
export function predatorMasses(masses: readonly number[]): number[] {
  const order = masses.map((_, i) => i).sort((a, b) => masses[a] - masses[b]);
  const summed = new Array<number>(masses.length);
  let heavier = 0;
  for (let k = order.length - 1; k >= 0; k--) {
    const mass = masses[order[k]];
    summed[order[k]] = Math.max(0, heavier - (order.length - 1 - k) * mass);
    heavier += mass;
  }
  return summed;
}

/** How exposed a fish of this size is to predators: whole at no size, falling smoothly to none grown. */
export function preyVulnerability(size: number, config: LivestockConfig): number {
  return Math.max(0, 1 - size / 100) ** config.preyVulnerabilityExponent;
}

/** cm² the small hide in: the hardscape and the leaves. */
export const coverSurface = ({ equipment, plants }: Pick<SimulationState, 'equipment' | 'plants'>): number =>
  calculateHardscapeTotalSurface(equipment.hardscape.items) + leafSurface(plants);

/**
 * Share of a prey population in the open, where cover hides `spots` of them:
 * a few are nearly all hidden, and the more there are the fewer find a place.
 */
export const openShare = (prey: number, spots: number): number => monodFactor(prey, spots);

/**
 * Each fish's `openShare` of its tank's `cover`. A place that hides a newborn
 * hides the less of a fish the less vulnerable it still is, and a fish shares
 * the places with every other as far as that one is still prey: so a brood
 * hides by the head, and a grown fish stands in the open.
 */
export function openFish(fish: readonly Fish[], cover: number, config: LivestockConfig): number[] {
  const vulnerable = fish.map((f) => preyVulnerability(fishSize(f), config));
  const prey = sum(vulnerable);
  return vulnerable.map((share) => openShare(prey, config.fryHiding * cover * share ** 2));
}

/** What the tank's hunters find of an animal, a fish or one of a colony. */
export interface Prey {
  traits: Pick<AnimalTraits, 'preyExposure'>;
  hardiness: number;
  /** % of its species' grown length. */
  size: number;
  /** Share of its population in the open. */
  open: number;
}

/** Damage an hour its predator mass per litre does an animal. */
export function predationStress(
  { traits, hardiness, size, open }: Prey,
  predatorMass: number,
  waterVolume: number,
  config: LivestockConfig
): number {
  if (waterVolume <= 0) return 0;
  const reached = (traits.preyExposure ?? 1) * open * preyVulnerability(size, config);
  return ((config.predationRate * predatorMass) / waterVolume) * reached * (1 - hardiness);
}

/** Bodies to eat, and each hunter's weight on them. */
export interface Carcass {
  bodies: Organics;
  weights: readonly number[];
}

/**
 * All the hour's prey its hunters eat, each body shared by their weights on it
 * and each hunter fed as far as its gut has room, evenly off everything it was
 * offered: the hunters fed, and what they leave.
 */
export function devour(
  hunters: readonly Fish[],
  paces: readonly Pace[],
  prey: readonly Carcass[]
): { hunters: Fish[]; left: Organics } {
  const offers = prey.map(({ bodies, weights }) => shareOut(weights, bodies.grams).taken);
  const offered = hunters.map((_, i) => sum(offers.map((offer) => offer[i])));
  const room = swallow(hunters, paces, offered).taken.map((taken, i) => (offered[i] > 0 ? taken / offered[i] : 0));
  const eaten = offers.map((offer) => offer.map((grams, i) => room[i] * grams));
  return {
    hunters: hunters.map((hunter, i) => ({
      ...hunter,
      gut: addOrganics(hunter.gut, ...prey.map(({ bodies }, k) => portion(bodies, eaten[k][i]))),
    })),
    left: addOrganics(NO_ORGANICS, ...prey.map(({ bodies }, k) => portion(bodies, Math.max(0, bodies.grams - sum(eaten[k]))))),
  };
}

/** What only a fish is charged beside what every animal is: its hunters and its age. */
function buildStressors(ctx: FishFactorContext): VitalityFactor[] {
  const { fish, config, hardiness, open } = ctx;
  const prey = { traits: FISH_SPECIES_DATA[fish.species], hardiness, size: fishSize(fish), open };
  const hunted = predationStress(prey, ctx.predatorMass, ctx.tank.waterVolume, config);
  return [
    ...animalStressors(exposure(ctx), ctx.tank, config),
    { key: 'hunted', label: 'Hunted', amount: hunted },
    { key: 'age', label: 'Age', amount: config.hazardSeverity * fish.budget.hazard },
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
 * on the hour that tick settles, with the fish as the hour found it, the hour
 * its budget ran, its predator mass and the share of its kind in the open.
 */
export function computeFishVitality(
  fish: Fish,
  hour: FishHour,
  resources: Resources,
  plants: Plant[],
  waterVolume: number,
  tankCapacity: number,
  config: LivestockConfig,
  predatorMass: number,
  open = 1
): VitalityResult {
  const ctx: FishFactorContext = {
    fish,
    hour,
    tank: { resources, plants, waterVolume, tankCapacity },
    config,
    hardiness: fishHardiness(fish),
    predatorMass,
    open,
  };
  return computeVitality({
    stressors: buildStressors(ctx),
    benefits: animalBenefits(exposure(ctx), ctx.tank, config),
    condition: fish.health,
    healed: pointsHealed(hour.fluxes.burned.healing, fish.budget, fishParams(fish), config),
  });
}

/** Share of a fish's damage this hour that one stressor did. */
function damageShare(vitality: VitalityResult, key: string): number {
  const { damageRate, stressors } = vitality.breakdown;
  const amount = stressors.find((factor) => factor.key === key)?.amount ?? 0;
  return damageRate > 0 ? amount / damageRate : 0;
}

/**
 * One hour of health for every fish its budget ran for: `fish` as the hour
 * found them, `hours` their budgets' hours and `fed` them fed after. A fish
 * dies when its health reaches 0 or its survival falls below its draw. What it
 * leaves — its body and the brood it carried, and its gut —
 * its predators eat in the share of its damage they did, by their weight on
 * it and as far as their guts have room; the rest is waste. `carried` is the
 * grams of brood each carries.
 */
export function processHealth({
  fish,
  hours,
  fed,
  resources,
  plants,
  tankCapacity,
  cover,
  config,
  carried,
}: HealthInput): HealthResult {
  const deadFishNames: string[] = [];
  const kills: Carcass[] = [];
  let deathWaste: Organics = NO_ORGANICS;
  const waterVolume = resources.water;
  const masses = fish.map(fishMass);
  const predatorMass = predatorMasses(masses);
  const open = openFish(fish, cover, config);
  const vitalities = fish.map((f, i) =>
    computeFishVitality(f, hours[i], resources, plants, waterVolume, tankCapacity, config, predatorMass[i], open[i])
  );
  const oldAge = fed.map((f) => f.survival < f.survivalDraw);
  const dies = vitalities.map((vitality, i) => vitality.newCondition <= 0 || oldAge[i]);

  const living = fed.map((_, i) => i).filter((i) => !dies[i]);
  const survivors = living.map((i) => ({ ...fed[i], health: vitalities[i].newCondition }));
  const survivorPaces: Pace[] = living.map((i) => hours[i].pace);

  fed.forEach((f, i) => {
    if (!dies[i]) return;
    const remains = addOrganics(portion(FISH_COMPOSITION, fishOrganics(f) + carried[i]), f.gut);
    const weights = living.map((j) => predatorWeight(masses[j], masses[i]));
    const surviving = predatorMass[i] > 0 ? Math.min(1, sum(weights) / predatorMass[i]) : 0;
    const share = damageShare(vitalities[i], 'hunted') * surviving;

    kills.push({ bodies: portion(remains, share * remains.grams), weights });
    deathWaste = addOrganics(deathWaste, portion(remains, (1 - share) * remains.grams));

    const cause =
      oldAge[i] || damageShare(vitalities[i], 'age') > 0.5
        ? ' (old age)'
        : damageShare(vitalities[i], 'starvation') > 0.5
          ? ' (starved)'
          : share > 0.5
            ? ' (eaten)'
            : '';
    deadFishNames.push(`${FISH_SPECIES_DATA[f.species].name}${cause}`);
  });

  const { hunters, left } = devour(survivors, survivorPaces, kills);
  return { survivingFish: hunters, deadFishNames, deathWaste: addOrganics(deathWaste, left), vitalities, survivorPaces };
}
