/**
 * What the tank does to an animal's condition, one fish's or a colony's: each
 * hour its water, its hunger and its surroundings decomposed into the damage
 * and benefit rates every animal shares.
 *
 * Stressors:
 * - pH, GH, a wearing shell, water level, flow and starvation are scaled by
 *   `1 − hardiness`.
 * - Free NH3, nitrite, nitrate, CO2 and oxygen instead carry hardiness on the
 *   concentration axis: it moves where harm starts, not how steeply it grows.
 *   The toxins read the load the hour carries the animal to, oxygen the water
 *   of this moment.
 * - A shrimp builds each new shell from the water's calcium and magnesium, so
 *   water softer than its range harms it `softWaterSensitivity` times as hard.
 * - A shell is calcite, and wears by the log of how far under its species'
 *   edge the water's saturation with calcite stands: acid, soft and unbuffered
 *   water all lower it.
 * - Temperature is the injury cold and heat do of themselves, per °C past the
 *   edges its species' lethal temperatures set. Those are its species' own
 *   figures, hardiness and all, so only what sets an animal apart from its
 *   species scales the charge.
 * - Starvation is the hour's maintenance shortfall as a share of its upkeep,
 *   and the slower harm of temperature: past its band an animal's supply falls
 *   away from its cost, and the nearer it is to grown, the sooner it runs short.
 *
 * Benefit factors, every one earned on reserve density — an animal well fed
 * earns them in full:
 * - pH, full at the band centre and zero at its edges
 * - Oxygen, rising from `OXYGEN_EDGE` to full at `OXYGEN_COMFORT`
 * - Plant presence (saturating at `plantBenefitSaturationPoint`)
 */

import type { Plant, Resources } from '../state.js';
import { calciteSaturation, getPh } from '../core/carbonate.js';
import type { AnimalTraits } from '../livestock/species.js';
import { getDgh } from '../resources/index.js';
import { TOXIN_LABEL, TOXINS, type LivestockConfig, type ToxinVector } from '../config/livestock.js';
import { OXYGEN_COMFORT, OXYGEN_EDGE, OXYGEN_LOG_OFFSET, toxinEFolds } from '../livestock/tolerance.js';
import { toleranceFactor } from '../livestock/lethal.js';
import { getPlantPower } from './plant-power.js';
import { bandComfort, eFoldsPast, eFoldsUnder, hardened, outsideBand, type VitalityFactor } from './vitality.js';

/** One animal's hour, as the channels every animal shares read it. */
export interface AnimalExposure {
  traits: Omit<AnimalTraits, 'budget' | 'name'>;
  hardiness: number;
  /** What it carries of each toxin. */
  load: ToxinVector;
  /** Share of its upkeep the hour's budget left unpaid. */
  starvation: number;
  /** Its reserve density as the hour starts, 0–1. */
  wellFed: number;
}

export interface AnimalTank {
  resources: Resources;
  plants: Plant[];
  waterVolume: number;
  tankCapacity: number;
}

/**
 * Aggregate plant-presence contribution → saturated benefit (linear ramp).
 *
 * Plant power is each plant's rate units × `condition / 100`, summed (see
 * `getPlantPower`). The sum runs through `min(1, power / SAT)` so the
 * benefit tops out at `peak` regardless of overplanting — see
 * `plantBenefitSaturationPoint` in `LivestockConfig` for the calibration
 * choice. The blooms' allelopathy reads the same primitive through
 * `thrivingPlantDensity`, so the two consumers stay consistent.
 */
function plantBenefitAmount(plants: Plant[], config: LivestockConfig): number {
  const power = getPlantPower(plants);
  if (power <= 0) return 0;
  const saturation = Math.min(1, power / config.plantBenefitSaturationPoint);
  return config.plantBenefitPeak * saturation;
}

/** Calcite saturation added to both sides of the shell's log, keeping its wear finite in water that holds none. */
const SATURATION_LOG_OFFSET = 1e-4;

/**
 * What the water charges an animal of these traits and hardiness, in %/h:
 * the tolerance bands scaled by `1 − hardiness`, the toxins and oxygen with
 * hardiness moving their edge instead; `toxins`: the levels it is exposed to.
 */
export function waterStressors(
  {
    phRange,
    ghRange,
    shellEdge,
    toxinEdges,
    softWaterSensitivity = 1,
  }: Pick<AnimalTraits, 'phRange' | 'ghRange' | 'shellEdge' | 'toxinEdges' | 'softWaterSensitivity'>,
  hardiness: number,
  toxins: ToxinVector,
  resources: Resources,
  waterVolume: number,
  config: LivestockConfig
): VitalityFactor[] {
  const tolerance = toleranceFactor(hardiness);

  const phStress = config.phStressSeverity * outsideBand(getPh(resources), phRange);
  const dgh = getDgh(resources.gh, waterVolume);
  const ghStress = config.ghStressSeverity * outsideBand(dgh, ghRange) * (dgh < ghRange[0] ? softWaterSensitivity : 1);
  const shell =
    shellEdge === undefined
      ? []
      : [
          {
            key: 'shell',
            label: 'Shell wear',
            amount:
              resources.water > 0
                ? config.shellStressSeverity * eFoldsUnder(calciteSaturation(resources), shellEdge, SATURATION_LOG_OFFSET)
                : 0,
          },
        ];

  const folds = toxinEFolds(toxins, hardiness, toxinEdges);
  const oxygenStress =
    config.oxygenStressSeverity * eFoldsUnder(resources.oxygen, OXYGEN_EDGE / tolerance, OXYGEN_LOG_OFFSET);

  return [
    ...hardened(
      [{ key: 'ph', label: 'pH', amount: phStress }, { key: 'gh', label: 'GH', amount: ghStress }, ...shell],
      hardiness
    ),
    ...TOXINS.map((t) => ({ key: t, label: TOXIN_LABEL[t], amount: config[`${t}StressSeverity`] * folds[t] })),
    { key: 'oxygen', label: 'Oxygen', amount: oxygenStress },
  ];
}

/**
 * Everything an animal is charged for its water, its hunger and its tank.
 * Inactive stressors are emitted with `amount: 0` so the breakdown shape
 * stays stable for whatever looks one up by name.
 */
export function animalStressors(
  { traits, hardiness, load, starvation }: AnimalExposure,
  { resources, waterVolume, tankCapacity }: AnimalTank,
  config: LivestockConfig
): VitalityFactor[] {
  // Water level stress (below the configured threshold of capacity)
  let waterLevelStress = 0;
  const waterPercent = tankCapacity > 0 ? (waterVolume / tankCapacity) * 100 : 100;
  if (waterPercent < config.waterLevelStressThreshold) {
    waterLevelStress = config.waterLevelStressSeverity * (config.waterLevelStressThreshold - waterPercent);
  }

  // A drained tank has no circulation to feel — the water-level
  // stressor owns that one.
  let flowStress = 0;
  const turnover = waterVolume > 0 ? resources.flow / waterVolume : 0;
  if (turnover > traits.maxTurnover) {
    flowStress = config.flowStressSeverity * (turnover - traits.maxTurnover);
  }

  const [cold, heat] = traits.thermalEdges;
  const { temperature } = resources;
  const thermalStress =
    config.coldStressSeverity * Math.max(0, cold - temperature) + config.heatStressSeverity * Math.max(0, temperature - heat);

  return [
    ...waterStressors(traits, hardiness, load, resources, waterVolume, config),
    {
      key: 'temperature',
      label: 'Temperature',
      amount: thermalStress * toleranceFactor(traits.hardiness - hardiness),
    },
    ...hardened(
      [
        { key: 'starvation', label: 'Starvation', amount: config.starvationSeverity * starvation },
        { key: 'waterLevel', label: 'Water level', amount: waterLevelStress },
        { key: 'flow', label: 'Flow', amount: flowStress },
      ],
      hardiness
    ),
  ];
}

/**
 * The benefits every animal has, each earned on its reserve density. All
 * three are emitted every tick, even at zero.
 */
export function animalBenefits(
  { traits, wellFed }: AnimalExposure,
  { resources, plants }: AnimalTank,
  config: LivestockConfig
): VitalityFactor[] {
  return [
    {
      key: 'ph',
      label: 'pH',
      amount: wellFed * config.phBenefitPeak * bandComfort(getPh(resources), traits.phRange),
    },
    {
      key: 'oxygen',
      label: 'Oxygen',
      amount:
        wellFed *
        config.oxygenBenefitPeak *
        Math.min(1, eFoldsPast(resources.oxygen, OXYGEN_EDGE) / Math.log(OXYGEN_COMFORT / OXYGEN_EDGE)),
    },
    {
      key: 'plants',
      label: 'Plants',
      amount: wellFed * plantBenefitAmount(plants, config),
    },
  ];
}
