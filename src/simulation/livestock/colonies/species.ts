/**
 * The colony roster: animals kept by the crowd, each species one pooled stock.
 * A colony is a fish without the individual, so a species is written in the
 * terms a fish is, and in three of its own: the size its animals stand at, the
 * surface it fills, and what it eats.
 */

import type { DebParams } from '../../systems/deb.js';
import { thermalPace, type ThermalPace } from '../../core/kinetics.js';
import { ORGANIC_POOLS, type OrganicResourceKey } from '../../resources/index.js';
import { readAnimal, type AnimalReading, type AnimalTraits } from '../species.js';
import { Physella_acuta } from '../amp/entries/Physella_acuta.js';
import { Theodoxus_fluviatilis } from '../amp/entries/Theodoxus_fluviatilis.js';

export type ColonySpecies = 'pest_snail' | 'nerite';

/** What a colony feeds on: every organic pool, and the film. */
export type ColonyFood = OrganicResourceKey | 'film';

export const COLONY_FOODS: readonly ColonyFood[] = [...ORGANIC_POOLS, 'film'];

export interface ColonySpeciesData extends AnimalTraits {
  /** Size of the colony's mean animal, % of its species' grown length: every animal in it is counted at this size. */
  meanSize: number;
  /** Share of the young it raises in a habitat with room that live, 0–1. */
  recruitment: number;
  /** Animals a cm² of its habitat holds, full. */
  habitatDensity: number;
  /** Grams of each food per cm² of habitat it would half-fill its gut at, were there no other. */
  diet: Record<ColonyFood, number>;
}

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
    budget: {
      kind: 'proxy',
      base: Theodoxus_fluviatilis,
      figures: { adultLengthCm: 2.5, adultMassGrams: 2, maturityAgeDays: 270, lifespanDays: 1095 },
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
