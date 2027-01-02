/**
 * The flora's condition — a plant and a bloom through the one vitality step.
 *
 * The channels both have — starvation, pH, nutrient deficiency and the two
 * income channels — are read off the budget as the hour found it and the hour
 * it ran. Only a plant has the harms beside them: the burn at its crown top
 * while the lamps are on, GH out of band, and nitrate on log dose past an edge
 * its hardiness carries out.
 */

import type { AlgaeState, Plant, Resources } from '../state.js';
import type { AlgaeTraits } from '../algae/traits.js';
import { getPh, inorganicCarbon, usableCarbon, type InorganicCarbon } from '../core/carbonate.js';
import { monodFactor } from '../core/kinetics.js';
import { toleranceFactor } from '../livestock/lethal.js';
import type { PlantLight } from '../plants/canopy.js';
import { getCo2HalfSaturation, PLANT_SPECIES_DATA, plantTraits, type PlantSpecies } from '../plants/species.js';
import { getDgh, getDkh, getPpm } from '../resources/index.js';
import { FLORA_REPAIR, type FloraTraits } from './flora.js';
import { droopFactor, fullDroopFactor, type FloraFluxes, type FloraParams } from './flora-budget.js';
import { pointsHealed, starvation, wellFed } from './reserve.js';
import {
  bandComfort,
  computeVitality,
  eFoldsPast,
  hardened,
  outsideBand,
  shortfall,
  type VitalityFactor,
  type VitalityResult,
} from './vitality.js';

/** Damage, %/h before hardiness, with the hour's whole upkeep unpaid, in proportion to the share unpaid. */
// A flora whose upkeep goes wholly unpaid loses 0.5 %/h before hardiness,
// what a fish does: a plant that has burned its reserve in the dark melts
// over a week or two.
export const FLORA_STARVATION_SEVERITY = 0.5;

/** Damage, %/h before hardiness, per pH unit outside the species' tolerable range. */
export const FLORA_PH_STRESS_SEVERITY = 3.0;

/** Damage, %/h before hardiness, at a Droop limit of 0, falling linearly to nothing at the Droop edge. */
export const NUTRIENT_DEFICIENCY_SEVERITY = 0.3;

/** Share of its full stores' Droop limit under which a flora takes deficiency harm. */
// A plant's full stores reach a Droop limit of 33/45 on nitrogen, the least
// of the four. Harm starts at 0.41 of that, a limit of 0.3007, where its
// nitrogen store has fallen to about a sixth of full — a quota near the
// critical 1.3 % of Gerloff & Krombholz 1966.
export const DROOP_EDGE = 0.41;

// The benefit peaks, %/h, each at the best its factor gets, earned on reserve
// density times the stores' share of the Droop limit full stores reach: good
// water is worth nothing to a flora that has burned its reserve or run its
// stores dry. Sum at a full reserve, full stores and band centre: 0.25 %/h.

/** CO2, earned in proportion to the species' carbon Monod, %/h. */
export const CO2_BENEFIT_PEAK = 0.125;

/** pH at the centre of the tolerable band, falling to 0 at its edges, %/h. */
export const FLORA_PH_BENEFIT_PEAK = 0.125;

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

/** Water the flora are judged in, with what all of them read of it worked out once. */
export interface FloraWater {
  resources: Resources;
  ph: number;
  carbon: InorganicCarbon;
}

export const floraWater = (resources: Resources): FloraWater => ({
  resources,
  ph: getPh(resources),
  carbon: inorganicCarbon(resources.co2, getDkh(resources.kh, resources.water)),
});

/** One of the flora's hour, as the channels a plant and a bloom share read it. */
export interface FloraExposure extends Pick<FloraWater, 'ph' | 'carbon'> {
  traits: FloraTraits;
  /** Its reserve density as the hour starts, 0–1. */
  wellFed: number;
  /** Its stores' Droop limit as the hour starts, 0–1. */
  droop: number;
  /** The Droop limit its full stores reach, 0–1. */
  fullDroop: number;
  /** Share of its upkeep the hour's budget left unpaid. */
  starvation: number;
  /** Free CO₂ (mg/L) it fixes at half rate on. */
  co2HalfSaturation: number;
}

/** What a plant and a bloom are both harmed by. */
export type FloraHarm = 'starvation' | 'ph' | 'nutrients';

/** What a plant is harmed by. */
export type PlantHarm = FloraHarm | 'light' | 'gh' | 'nitrate';

/** The harms both have, unhardened. */
export function floraStressors(exposure: FloraExposure): VitalityFactor<FloraHarm>[] {
  const { traits, ph, droop, fullDroop, starvation } = exposure;
  return [
    { key: 'starvation', label: 'Starvation', amount: FLORA_STARVATION_SEVERITY * starvation },
    {
      key: 'ph',
      label: 'pH',
      amount: FLORA_PH_STRESS_SEVERITY * outsideBand(ph, traits.tolerablePH),
    },
    {
      key: 'nutrients',
      label: 'Nutrient deficiency',
      amount: NUTRIENT_DEFICIENCY_SEVERITY * shortfall(droop, DROOP_EDGE * fullDroop),
    },
  ];
}

/** Income, every channel earned on its reserve density and its stores' share of the Droop limit full stores reach. */
export function floraBenefits(exposure: FloraExposure): VitalityFactor[] {
  const { traits, ph, carbon, wellFed, droop, fullDroop, co2HalfSaturation } = exposure;
  const earning = (wellFed * droop) / fullDroop;
  return [
    {
      key: 'co2',
      label: 'CO₂',
      amount:
        earning *
        CO2_BENEFIT_PEAK *
        monodFactor(usableCarbon(carbon, traits.bicarbonateAffinity), co2HalfSaturation),
    },
    {
      key: 'ph',
      label: 'pH',
      amount: earning * FLORA_PH_BENEFIT_PEAK * bandComfort(ph, traits.tolerablePH),
    },
  ];
}

/** The hour one of them ran, and the water it ran it in. */
export interface FloraHour extends FloraWater {
  params: FloraParams;
  /** What its budget did over the hour. */
  fluxes: FloraFluxes;
}

/** The condition of one of the flora over its hour, its reserve paying for the repair: `found` as the hour found it, `ownHarms` what only its kind is charged, hardened. */
function computeFloraVitality<OwnHarm extends string = never>(
  { budget, condition }: Pick<Plant | AlgaeState, 'budget' | 'condition'>,
  { params, fluxes, ph, carbon }: FloraHour,
  traits: FloraTraits & Pick<AlgaeTraits, 'hardiness' | 'co2HalfSaturation'>,
  ownHarms: readonly VitalityFactor<OwnHarm>[] = []
): VitalityResult<FloraHarm | OwnHarm> {
  const exposure: FloraExposure = {
    traits,
    ph,
    carbon,
    co2HalfSaturation: traits.co2HalfSaturation,
    wellFed: wellFed(budget, params),
    droop: droopFactor(budget, params),
    fullDroop: fullDroopFactor(params),
    starvation: starvation({ fluxes }),
  };
  return computeVitality<FloraHarm | OwnHarm>({
    stressors: [...hardened(floraStressors(exposure), traits.hardiness), ...ownHarms],
    benefits: floraBenefits(exposure),
    condition,
    healed: pointsHealed(fluxes.burned.healing, budget, params, FLORA_REPAIR),
  });
}

/** Nitrate ppm a species takes harm past: the plant edge, carried out by its hardiness. */
export function plantNitrateEdge(species: PlantSpecies): number {
  return PLANT_NITRATE_EDGE * toleranceFactor(PLANT_SPECIES_DATA[species].hardiness);
}

/** The harms only a plant has: hardiness scales the burn at its crown top and GH, and moves nitrate's edge. */
function plantHarms(species: PlantSpecies, { crownPar }: Pick<PlantLight, 'crownPar'>, { gh, nitrate, water }: Resources): VitalityFactor<Exclude<PlantHarm, FloraHarm>>[] {
  const { tolerableLight, tolerableGH, hardiness } = PLANT_SPECIES_DATA[species];
  return [
    ...hardened(
      [
        { key: 'light', label: 'Light high', amount: LIGHT_EXCESSIVE_SEVERITY * Math.max(0, crownPar - tolerableLight[1]) },
        { key: 'gh', label: 'GH', amount: PLANT_GH_STRESS_SEVERITY * outsideBand(getDgh(gh, water), tolerableGH) },
      ],
      hardiness
    ),
    {
      key: 'nitrate',
      label: 'Nitrate',
      amount: PLANT_NITRATE_STRESS_SEVERITY * eFoldsPast(getPpm(nitrate, water), plantNitrateEdge(species)),
    },
  ];
}

/** A plant's condition over the hour its budget ran, in the `light` at its height. */
export function computePlantVitality(plant: Plant, hour: FloraHour, light: Pick<PlantLight, 'crownPar'>): VitalityResult<PlantHarm> {
  const { species } = plant;
  const traits = {
    ...plantTraits(species),
    hardiness: PLANT_SPECIES_DATA[species].hardiness,
    co2HalfSaturation: getCo2HalfSaturation(species),
  };
  return computeFloraVitality(plant, hour, traits, plantHarms(species, light, hour.resources));
}

/** A bloom's condition over the hour its budget ran. */
export const computeBloomVitality = (bloom: AlgaeState, hour: FloraHour, traits: AlgaeTraits): VitalityResult<FloraHarm> =>
  computeFloraVitality(bloom, hour, traits);
