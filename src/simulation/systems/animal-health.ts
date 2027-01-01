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
 * - Plant presence (saturating at `PLANT_BENEFIT_SATURATION_POINT`)
 */

import type { Plant, Resources } from '../state.js';
import { calciteSaturation, getPh } from '../core/carbonate.js';
import type { AnimalTraits } from '../livestock/species.js';
import { getDgh } from '../resources/index.js';
import { TOXIN_LABEL, TOXINS, type ToxinVector } from '../livestock/toxins.js';
import { OXYGEN_COMFORT, OXYGEN_EDGE, OXYGEN_LOG_OFFSET, oxygenEdge, toxinEFolds } from '../livestock/tolerance.js';
import { toleranceFactor, COLD_STRESS_SEVERITY, HEAT_STRESS_SEVERITY, TOXIN_STRESS_SEVERITY } from '../livestock/lethal.js';
import { getPlantPower } from './plant-power.js';
import type { RepairTerms } from './reserve.js';
import { bandComfort, eFoldsPast, eFoldsUnder, hardened, outsideBand, type VitalityFactor } from './vitality.js';

/** Damage, %/h before hardiness, per pH unit outside the range. */
// Hand-set. No figure reconciles the two things the channel is asked for:
// the cardinal tetra lives 96 h anywhere from pH 4.0 to 8.5, which would put
// this near 0.95, while the hobby's belief that alkaline water wears on
// neons over two months needs it far higher.
export const ANIMAL_PH_STRESS_SEVERITY = 3.0;

/** Damage, %/h before hardiness, per dGH outside the range. */
// Hardness out of range is a chronic harm, not an acute one: a guppy
// (factor 0.2) five degrees under its range pays 0.1 %/h, which settles it
// at 92 in a fed, oxygenated tank rather than taking it anywhere.
export const ANIMAL_GH_STRESS_SEVERITY = 0.1;

/** Damage, %/h before hardiness, per e-fold the water's calcite saturation stands under the edge a species' shell holds at. */
// Hand-set: tap at KH 1 and GH 2 stands an e-fold and a half under a bladder
// snail's edge and costs it 0.3 %/h, settling it near 75 in a tank that
// earns back 1.2 %/h of a deficit; it goes under as the KH does. Hard water
// costs it nothing.
export const SHELL_STRESS_SEVERITY = 0.7;

/** Damage, %/h, per e-fold of dissolved oxygen under the animal's own edge, both read `OXYGEN_LOG_OFFSET` higher. */
// Hand-set on the same rating, from the middle of the 1–2 mg/L critical
// oxygen tension of warm-water teleosts that `ANIMAL_OXYGEN_HALF_SATURATION` is read
// off. No tank is ever found holding it: the hour's solve lifts water pinned
// at 1.5 back to about 2.95 before the fish are charged, so the anchor is a
// rating, not a reading.
export const OXYGEN_STRESS_SEVERITY = 2.68; // LC50 ≈ 1.5 mg/L O₂

/** Damage, %/h before hardiness, per turnover (tank volumes an hour) above species tolerance. */
// 0.3 %/h per turnover above species tolerance. A 150 L on a canister
// plus a 240 GPH powerhead runs 14×, so a neon is 4 over and pays
// 0.61 %/h after hardiness, which against the 1.4 %/h its deficit earns
// settles it at 56 — worn and never still, but alive while the powerhead
// runs. The same powerhead alone in a 20 L is 45×, 5.3 %/h, past everything
// the tank gives back and dead inside a day.
export const FLOW_STRESS_SEVERITY = 0.3;

/** Water below this % of capacity harms an animal. */
export const WATER_LEVEL_STRESS_THRESHOLD = 50;

/** Damage, %/h before hardiness, per % of capacity the water stands below it. */
export const WATER_LEVEL_STRESS_SEVERITY = 0.2;

/** Damage, %/h before hardiness, at a maintenance left wholly unpaid. */
// A mid-hardiness fish whose upkeep goes wholly unpaid loses 0.25 %/h,
// seventeen days from full health.
export const ANIMAL_STARVATION_SEVERITY = 0.5;

/** pH at the centre of the species range, falling to 0 at its edges, %/h of the health deficit. */
// Benefit peaks (%/h of the health deficit), each scaled by reserve density.
// Sum at all-good in a bare tank, pH at its band centre: pH 0.4 + O2 0.3 =
// 0.7 %/h. With a saturating planting (see `PLANT_BENEFIT_SATURATION_POINT`):
// +0.2 → 0.9 %/h. With the repair its reserve pays for beside them, half a
// deficit mends in two to two and a half days.
export const ANIMAL_PH_BENEFIT_PEAK = 0.4;

/** Oxygen, rising on log scale from `OXYGEN_EDGE` to full at `OXYGEN_COMFORT`. */
export const OXYGEN_BENEFIT_PEAK = 0.3;

/** Plant-presence benefit at saturation. */
export const PLANT_BENEFIT_PEAK = 0.2;

/**
 * Plant power (`getPlantPower`: rate units × condition/100, summed) at which
 * the benefit hits its peak. Three full thriving fern clumps saturate it, and a
 * sword alone comes close; beyond that adding more plants doesn't keep boosting
 * an animal's vitality.
 */
export const PLANT_BENEFIT_SATURATION_POINT = 3.0;

/** An animal's repair, paid from reserve: the first-order rate, per hour at 20 °C, its deficit closes at, and the hours of somatic maintenance a point costs. */
// A fish closes half a percent of its deficit an hour at 20 °C: beside the
// 0.7–0.9 %/h its surroundings earn on the same deficit, a clean fed tank
// mends it at about 1.2 %/h of what is open. A full 100-point repair costs it
// two days of upkeep.
export const ANIMAL_REPAIR: RepairTerms = { healingRate: 0.005, healingCost: 0.5 };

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
 * `PLANT_BENEFIT_SATURATION_POINT` for the calibration choice. The blooms' allelopathy reads the same primitive through
 * `thrivingPlantDensity`, so the two consumers stay consistent.
 */
function plantBenefitAmount(plants: Plant[]): number {
  const power = getPlantPower(plants);
  if (power <= 0) return 0;
  const saturation = Math.min(1, power / PLANT_BENEFIT_SATURATION_POINT);
  return PLANT_BENEFIT_PEAK * saturation;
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
  waterVolume: number
): VitalityFactor[] {
  const phStress = ANIMAL_PH_STRESS_SEVERITY * outsideBand(getPh(resources), phRange);
  const dgh = getDgh(resources.gh, waterVolume);
  const ghStress = ANIMAL_GH_STRESS_SEVERITY * outsideBand(dgh, ghRange) * (dgh < ghRange[0] ? softWaterSensitivity : 1);
  const shell =
    shellEdge === undefined
      ? []
      : [
          {
            key: 'shell',
            label: 'Shell wear',
            amount:
              resources.water > 0
                ? SHELL_STRESS_SEVERITY * eFoldsUnder(calciteSaturation(resources), shellEdge, SATURATION_LOG_OFFSET)
                : 0,
          },
        ];

  const folds = toxinEFolds(toxins, hardiness, toxinEdges);
  const oxygenStress =
    OXYGEN_STRESS_SEVERITY * eFoldsUnder(resources.oxygen, oxygenEdge(hardiness), OXYGEN_LOG_OFFSET);

  return [
    ...hardened(
      [{ key: 'ph', label: 'pH', amount: phStress }, { key: 'gh', label: 'GH', amount: ghStress }, ...shell],
      hardiness
    ),
    ...TOXINS.map((t) => ({ key: t, label: TOXIN_LABEL[t], amount: TOXIN_STRESS_SEVERITY[t] * folds[t] })),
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
  { resources, waterVolume, tankCapacity }: AnimalTank
): VitalityFactor[] {
  // Water level stress (below the threshold of capacity)
  let waterLevelStress = 0;
  const waterPercent = tankCapacity > 0 ? (waterVolume / tankCapacity) * 100 : 100;
  if (waterPercent < WATER_LEVEL_STRESS_THRESHOLD) {
    waterLevelStress = WATER_LEVEL_STRESS_SEVERITY * (WATER_LEVEL_STRESS_THRESHOLD - waterPercent);
  }

  // A drained tank has no circulation to feel — the water-level
  // stressor owns that one.
  let flowStress = 0;
  const turnover = waterVolume > 0 ? resources.flow / waterVolume : 0;
  if (turnover > traits.maxTurnover) {
    flowStress = FLOW_STRESS_SEVERITY * (turnover - traits.maxTurnover);
  }

  const [cold, heat] = traits.thermalEdges;
  const { temperature } = resources;
  const thermalStress =
    COLD_STRESS_SEVERITY * Math.max(0, cold - temperature) + HEAT_STRESS_SEVERITY * Math.max(0, temperature - heat);

  return [
    ...waterStressors(traits, hardiness, load, resources, waterVolume),
    {
      key: 'temperature',
      label: 'Temperature',
      amount: thermalStress * toleranceFactor(traits.hardiness - hardiness),
    },
    ...hardened(
      [
        { key: 'starvation', label: 'Starvation', amount: ANIMAL_STARVATION_SEVERITY * starvation },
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
  { resources, plants }: AnimalTank
): VitalityFactor[] {
  return [
    {
      key: 'ph',
      label: 'pH',
      amount: wellFed * ANIMAL_PH_BENEFIT_PEAK * bandComfort(getPh(resources), traits.phRange),
    },
    {
      key: 'oxygen',
      label: 'Oxygen',
      amount:
        wellFed *
        OXYGEN_BENEFIT_PEAK *
        Math.min(1, eFoldsPast(resources.oxygen, OXYGEN_EDGE) / Math.log(OXYGEN_COMFORT / OXYGEN_EDGE)),
    },
    {
      key: 'plants',
      label: 'Plants',
      amount: wellFed * plantBenefitAmount(plants),
    },
  ];
}
