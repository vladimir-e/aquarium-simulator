/**
 * Water harm, unmet upkeep and predation are competing first-order losses on
 * one stock of eggs, which dies by whole eggs.
 */

import type { Clutch, Fish, Resources } from '../state.js';
import type { FishSpecies } from '../livestock/species.js';
import { FISH_SPECIES_DATA, incubation, speciesPace } from '../livestock/species.js';
import type { LivestockConfig, ToxinVector } from '../config/livestock.js';
import { hourlyDraw } from '../core/kinetics.js';
import { draw, type RngState } from '../core/rng.js';
import { sum } from '../core/sum.js';
import { waterStressors } from './animal-health.js';
import { eggMass, eggOrganics } from './fish-body.js';

/** Every laid clutch, and each brood whose mother is among `fish`. */
export function clutchesWithMothers<C extends Pick<Clutch, 'motherId'>>(
  clutches: readonly C[],
  fish: readonly Pick<Fish, 'id'>[]
): C[] {
  const mothers = new Set(fish.map((f) => f.id));
  return clutches.filter((clutch) => clutch.motherId === undefined || mothers.has(clutch.motherId));
}

/** Grams a clutch's eggs weigh. */
export function clutchMass(clutch: Pick<Clutch, 'species' | 'eggs'>): number {
  return clutch.eggs * eggMass(clutch.species);
}

/** Grams of organic matter a clutch's eggs hold. */
export function clutchOrganics(clutch: Pick<Clutch, 'species' | 'eggs' | 'development'>): number {
  return clutch.eggs * eggOrganics(clutch.species, clutch.development);
}

/**
 * Share of a clutch the water kills an hour, as a first-order rate: the water
 * harm of a fish of this hardiness, `eggSensitivity` times as hard on laid
 * eggs, and as hard as on its mother on a brood she carries; `toxins`: the
 * levels it is exposed to.
 */
export function eggHarmRate(
  clutch: Pick<Clutch, 'species' | 'motherId'>,
  hardiness: number,
  toxins: ToxinVector,
  resources: Resources,
  waterVolume: number,
  config: LivestockConfig
): number {
  const stressors = waterStressors(FISH_SPECIES_DATA[clutch.species], hardiness, toxins, resources, waterVolume, config);
  const damage = sum(stressors.map((f) => f.amount));
  const sensitivity = clutch.motherId === undefined ? config.eggSensitivity : 1;
  return (sensitivity * damage) / 100;
}

/**
 * Share of a laid clutch the tank's fish eat an hour, as a first-order rate,
 * `predatorMass` the grams by which they outweigh an egg; a carried brood is
 * out of their reach.
 */
export function eggPredationRate(
  clutch: Pick<Clutch, 'species' | 'motherId'>,
  predatorMass: number,
  waterVolume: number,
  config: LivestockConfig
): number {
  if (clutch.motherId !== undefined || waterVolume <= 0) return 0;
  const { clutchExposure } = FISH_SPECIES_DATA[clutch.species].breeding;
  return (config.eggPredationRate * clutchExposure * predatorMass) / waterVolume;
}

/** Development a clutch gains an hour in water this warm: its species' incubation at the supply pace and ω, the oxygen's. */
export function developmentRate(species: FishSpecies, temperature: number, omega = 1): number {
  return (omega * speciesPace(species, temperature).supply) / incubation(species);
}

/**
 * Share of a clutch lost an hour, as a first-order rate, to the upkeep its
 * embryos owe at τ and cannot meet at the supply pace and ω, laid or carried.
 */
export function embryoShortfallRate(species: FishSpecies, temperature: number, omega = 1): number {
  const { tau, supply } = speciesPace(species, temperature);
  return (tau - omega * supply) / incubation(species);
}

/** A clutch an hour of development on, every egg in it, and the grams its embryos burned getting there. */
export function developClutch(clutch: Clutch, temperature: number, omega: number): { clutch: Clutch; burned: number } {
  const developed = {
    ...clutch,
    development: clutch.development + developmentRate(clutch.species, temperature, omega),
  };
  return { clutch: developed, burned: clutchOrganics(clutch) - clutchOrganics(developed) };
}

export interface ClutchLosses {
  /** Eggs left. */
  eggs: number;
  /** Eggs the fish ate: their rate's share of the whole eggs lost. */
  eaten: number;
  /** The rest of them, killed by the water's harm or its temperature. */
  spoiled: number;
}

/**
 * What an hour takes of a clutch's eggs: `spoilage`, the rate of water harm
 * and unmet upkeep together, competes with predation for them. The eggs lost
 * are the rates' expected loss rounded to a whole count by one draw, up as
 * often as its fraction, so the mean loss is the expected one.
 */
export function thinClutch(eggs: number, spoilage: number, predation: number, rng: RngState): ClutchLosses {
  const rate = spoilage + predation;
  const lost = Math.floor(eggs * hourlyDraw(rate) + draw(rng));
  const eaten = rate > 0 ? (lost * predation) / rate : 0;
  return { eggs: eggs - lost, eaten, spoiled: lost - eaten };
}
