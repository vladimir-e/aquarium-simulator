/**
 * Plant vitality — runs each plant through the one vitality step.
 *
 * The channels a bloom has too — starvation, pH, nutrient deficiency
 * and the two income channels — are the flora law's (`flora.ts`),
 * read off the plant's budget as the hour found it and the hour it ran. Beside
 * them sit the ones only a plant has: the burn at its crown top while the
 * lamps are on, GH out of band, and nitrate on log dose past an edge its
 * hardiness carries out.
 */

import type { Plant, Resources } from '../state.js';
import type { PlantLight } from '../plants/canopy.js';
import { PLANT_SPECIES_DATA, getCo2HalfSaturation, plantTraits, type PlantSpecies } from '../plants/species.js';
import { toleranceFactor } from '../livestock/lethal.js';
import { getDgh, getPpm } from '../resources/index.js';
import type { FloraFluxes, FloraParams } from './flora-budget.js';
import { pointsHealed } from './reserve.js';
import { floraBenefits, floraStressors, floraVitalityInput, FLORA_REPAIR, type FloraVitalityInput } from './flora.js';
import {
  computeVitality,
  eFoldsPast,
  hardened,
  outsideBand,
  type VitalityFactor,
  type VitalityResult,
} from './vitality.js';

/** Damage, %/h before hardiness, per PAR unit above the species' tolerable upper bound. */
// 10 PAR over costs 0.15 %/h.
export const LIGHT_EXCESSIVE_SEVERITY = 0.015;

/** Damage, %/h before hardiness, per dGH outside the species' tolerable range. */
export const PLANT_GH_STRESS_SEVERITY = 0.1;

/** Damage, %/h, per e-fold of NO3 past the plant's nitrate edge. */
// Plants take nitrate far past where fish do: the edge sits at 100 ppm, so
// only a runaway doser reaches it, and each e-fold past it costs what one
// costs a fish.
export const PLANT_NITRATE_STRESS_SEVERITY = 1.0;

/** NO3 (ppm) where a plant of hardiness 0 starts taking harm; hardiness carries it out by `toleranceFactor`, as it does a fish's. */
export const PLANT_NITRATE_EDGE = 100;

export interface PlantVitalityContext {
  /** The plant as the hour found it. */
  plant: Plant;
  params: FloraParams;
  /** What its budget did over the hour. */
  fluxes: FloraFluxes;
  resources: Resources;
  waterVolume: number;
  /** The light at this plant's height, from the tick's one canopy pass. */
  light: PlantLight;
}

const vitalityInput = ({ plant, params, fluxes, resources }: PlantVitalityContext): FloraVitalityInput =>
  floraVitalityInput(plant.budget, params, fluxes, {
    traits: plantTraits(plant.species),
    resources,
    co2HalfSaturation: getCo2HalfSaturation(plant.species),
  });

/** Nitrate ppm a species takes harm past: the plant edge, carried out by its hardiness. */
export function plantNitrateEdge(species: PlantSpecies): number {
  return PLANT_NITRATE_EDGE * toleranceFactor(PLANT_SPECIES_DATA[species].hardiness);
}

/**
 * Build the stressor list for a plant, hardened: the flora channels, the burn at
 * its crown top and GH, and hardiness scales every one of them; nitrate's edge
 * it moves instead.
 */
export function buildPlantStressors(ctx: PlantVitalityContext, input = vitalityInput(ctx)): VitalityFactor[] {
  const { plant, resources, waterVolume, light } = ctx;
  const species = PLANT_SPECIES_DATA[plant.species];

  return [
    ...hardened(
      [
        ...floraStressors(input),
        {
          key: 'light',
          label: 'Light high',
          amount: LIGHT_EXCESSIVE_SEVERITY * Math.max(0, light.crownPar - species.tolerableLight[1]),
        },
        {
          key: 'gh',
          label: 'GH',
          amount: PLANT_GH_STRESS_SEVERITY * outsideBand(getDgh(resources.gh, waterVolume), species.tolerableGH),
        },
      ],
      species.hardiness
    ),
    {
      key: 'nitrate',
      label: 'Nitrate',
      amount:
        PLANT_NITRATE_STRESS_SEVERITY *
        eFoldsPast(getPpm(resources.nitrate, waterVolume), plantNitrateEdge(plant.species)),
    },
  ];
}

export function buildPlantBenefits(ctx: PlantVitalityContext, input = vitalityInput(ctx)): VitalityFactor[] {
  return floraBenefits(input);
}

/** A plant's condition over the hour its budget ran, its reserve paying for the repair. Stateless. */
export function computePlantVitality(ctx: PlantVitalityContext): VitalityResult {
  const input = vitalityInput(ctx);
  return computeVitality({
    stressors: buildPlantStressors(ctx, input),
    benefits: buildPlantBenefits(ctx, input),
    condition: ctx.plant.condition,
    healed: pointsHealed(ctx.fluxes.burned.healing, ctx.plant.budget, ctx.params, FLORA_REPAIR),
  });
}
