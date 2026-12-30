/**
 * The colony roster: animals kept by the crowd, each species one pooled stock.
 * A colony is a fish without the individual, so a species is written in the
 * terms a fish is, and in four of its own: the size its animals stand at, the
 * surface it fills, what it eats, and how exposed it is to the fish.
 */

import type { LivestockConfig } from '../../config/livestock.js';
import { growthRate, hatchling, size, type DebParams } from '../../systems/deb.js';
import { preyVulnerability } from '../../systems/fish-health.js';
import { HOURS_PER_DAY } from '../../core/clock.js';
import { thermalPace, type ThermalPace } from '../../core/kinetics.js';
import type { OrganicResourceKey } from '../../resources/index.js';
import { LIFESPAN_HAZARD } from '../amp.js';
import { bandMiddle, readAnimal, type AnimalReading, type AnimalTraits } from '../species.js';
import { Palaemonetes_varians } from '../amp/entries/Palaemonetes_varians.js';
import { Physella_acuta } from '../amp/entries/Physella_acuta.js';
import { Theodoxus_fluviatilis } from '../amp/entries/Theodoxus_fluviatilis.js';

export type ColonySpecies = 'pest_snail' | 'nerite' | 'cherry_shrimp' | 'amano_shrimp';

/** What a colony feeds on: every organic pool, and the film. */
export type ColonyFood = OrganicResourceKey | 'film';

export interface ColonySpeciesData extends AnimalTraits {
  /** Size of the colony's mean animal, % of its species' grown length: every animal in it is counted at this size. */
  meanSize: number;
  /** Share of the young it raises in a habitat with room that live, 0–1. */
  recruitment: number;
  /** Animals a cm² of its habitat holds, full. */
  habitatDensity: number;
  /** Grams of each food per cm² of habitat it would half-fill its gut at, were there no other. */
  diet: Record<ColonyFood, number>;
  /** Share of the tank's hunting that reaches one of them in the open: 1 bare, less behind a shell. */
  preyExposure: number;
}

/** Set by hand from what keepers hold shrimp under: a tank fish live in without a mark can be one shrimp die in. */
const SHRIMP = {
  toxinEdges: { ammonia: 0.008, nitrite: 0.15, nitrate: 30 },
  softWaterSensitivity: 5,
  preyExposure: 1,
} satisfies Partial<ColonySpeciesData>;

/**
 * Budgets are Add-my-Pet's; everything else is set by hand.
 *
 * A bladder snail eats whatever lies about: leftover food first, then film,
 * then the mulm and droppings that keep a rationed tank's handful alive.
 *
 * A nerite is a grazer and finds film thinner than a bladder snail does. It
 * lays the white eggs every keeper scrapes at, and none hatches in fresh
 * water: its `recruitment` is 0. No tropical nerite is in the collection, so
 * it is its European relative rescaled to the keeper's figures.
 *
 * A cherry shrimp picks film and scraps all day and breeds as it goes. An
 * amano works film harder, and its larvae need brackish water, so its
 * `recruitment` is 0 too. The collection holds neither, nor any relative of
 * theirs but the grass shrimp both are rescaled from.
 */
export const COLONY_SPECIES_DATA: Record<ColonySpecies, ColonySpeciesData> = {
  pest_snail: {
    name: 'Pest Snail',
    hardiness: 0.7,
    temperatureRange: [15, 30],
    phRange: [6.5, 9],
    ghRange: [4, 30],
    maxTurnover: 20,
    shellEdge: 0.2,
    meanSize: 50,
    recruitment: 1,
    habitatDensity: 0.1,
    diet: { food: 4e-4, film: 5e-4, waste: 1e-2, mulm: 2e-2 },
    preyExposure: 0.05,
    budget: { kind: 'entry', entry: Physella_acuta },
  },
  nerite: {
    name: 'Nerite',
    hardiness: 0.6,
    temperatureRange: [20, 28],
    phRange: [6.8, 8.8],
    ghRange: [5, 30],
    maxTurnover: 30,
    shellEdge: 0.3,
    meanSize: 80,
    recruitment: 0,
    habitatDensity: 0.01,
    diet: { food: 4e-3, film: 1e-4, waste: 4e-2, mulm: 4e-2 },
    preyExposure: 0.02,
    budget: {
      kind: 'proxy',
      base: Theodoxus_fluviatilis,
      figures: { adultLengthCm: 2.5, adultMassGrams: 2, maturityAgeDays: 270, lifespanDays: 1095 },
    },
  },
  cherry_shrimp: {
    ...SHRIMP,
    name: 'Cherry Shrimp',
    hardiness: 0.5,
    temperatureRange: [18, 28],
    phRange: [6.5, 8],
    ghRange: [6, 15],
    maxTurnover: 15,
    meanSize: 45,
    recruitment: 1,
    habitatDensity: 0.02,
    diet: { food: 5e-5, film: 2e-4, waste: 5e-4, mulm: 5e-4 },
    budget: {
      kind: 'proxy',
      base: Palaemonetes_varians,
      figures: { adultLengthCm: 2.5, adultMassGrams: 0.13, maturityAgeDays: 75, lifespanDays: 550 },
    },
  },
  amano_shrimp: {
    ...SHRIMP,
    name: 'Amano Shrimp',
    hardiness: 0.6,
    temperatureRange: [18, 26],
    phRange: [6.5, 8],
    ghRange: [6, 15],
    maxTurnover: 20,
    meanSize: 80,
    recruitment: 0,
    habitatDensity: 0.003,
    diet: { food: 5e-5, film: 1e-4, waste: 5e-4, mulm: 5e-4 },
    budget: {
      kind: 'proxy',
      base: Palaemonetes_varians,
      figures: { adultLengthCm: 5, adultMassGrams: 1, maturityAgeDays: 150, lifespanDays: 1095 },
    },
  },
};

export const COLONY_SPECIES = Object.keys(COLONY_SPECIES_DATA) as readonly ColonySpecies[];

export const isColonySpecies = (key: string): key is ColonySpecies => (COLONY_SPECIES as readonly string[]).includes(key);

const readings: Partial<Record<ColonySpecies, AnimalReading>> = {};

const readingOf = (species: ColonySpecies): AnimalReading => (readings[species] ??= readAnimal(COLONY_SPECIES_DATA[species]));

export const colonyParams = (species: ColonySpecies): Readonly<DebParams> => readingOf(species).deb;

export const colonyThermalPace = (species: ColonySpecies, temperatureC: number): ThermalPace =>
  thermalPace(temperatureC, readingOf(species).thermal);

/**
 * The rate an hour a colony dies of old age at, at the pace τ. Animals of every
 * age lose their old steadily: here at the one rate that by the species'
 * lifespan has taken the share of them wear takes of a cohort of fish.
 */
export function ageingRate(species: ColonySpecies, tau: number): number {
  const midRange = colonyThermalPace(species, bandMiddle(COLONY_SPECIES_DATA[species])).tau;
  return (LIFESPAN_HAZARD * tau) / (HOURS_PER_DAY * readingOf(species).female.lifespanDays * midRange);
}

/**
 * What the fish find of a young animal before it stands at the colony's mean
 * size, in hours at no size at all and a pace of 1: its vulnerability summed
 * over the growth between, fed without limit.
 */
export function youngExposure(species: ColonySpecies, config: LivestockConfig): number {
  const p = colonyParams(species);
  const outgrown =
    preyVulnerability(size(hatchling(p), p), config) - preyVulnerability(COLONY_SPECIES_DATA[species].meanSize, config);
  return outgrown / (config.preyVulnerabilityExponent * growthRate(p));
}
