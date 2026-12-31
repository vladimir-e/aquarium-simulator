/**
 * The colony roster: animals kept by the crowd, each species one pooled stock.
 * A colony is a fish without the individual, so a species is written in the
 * terms a fish is, and in four of its own: the size its animals stand at, how
 * many of its young live, the surface it fills and what it eats.
 */

import { growthRate, hatchling, maxStructuralLength, size, type DebParams } from '../../systems/deb.js';
import { clearance, huntedRate, type Hunter } from '../../systems/predation.js';
import { HOURS_PER_DAY } from '../../core/clock.js';
import { sum } from '../../core/sum.js';
import { thermalPace, type ThermalPace } from '../../core/kinetics.js';
import type { OrganicPool } from '../../resources/index.js';
import { LIFESPAN_HAZARD } from '../amp.js';
import { bandMiddle, fromLethal, LETHAL_PAST_BAND, readAnimal, type AnimalReading, type AnimalTraits } from '../species.js';
import { Palaemonetes_varians } from '../amp/entries/Palaemonetes_varians.js';
import { Physella_acuta } from '../amp/entries/Physella_acuta.js';
import { Theodoxus_fluviatilis } from '../amp/entries/Theodoxus_fluviatilis.js';

export type ColonySpecies = 'pest_snail' | 'nerite' | 'cherry_shrimp' | 'amano_shrimp';

/** What a colony feeds on: every pool lying about the tank, what it can reach of the filter's debris, and the film. */
export type ColonyFood = OrganicPool | 'film';

export interface ColonySpeciesData extends AnimalTraits {
  /** Size of the colony's mean animal, % of its species' grown length: every animal in it is counted at this size. */
  meanSize: number;
  /** Share of the young it raises in a habitat with room that live, 0–1. */
  recruitment: number;
  /** Animals a cm² of its habitat holds, full. */
  habitatDensity: number;
  /** Share of those the fish reach that they catch: 1 for a shrimp, less behind a shell. */
  preyExposure: number;
  /** Grams of each food per cm² of habitat it would half-fill its gut at, were there no other. */
  diet: Record<ColonyFood, number>;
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
 * A bladder snail eats whatever lies about: leftover food and film first, then
 * the mulm, with the microbes that coat it, that keeps a rationed tank's
 * handful alive. No grazer by trade, it half-fills on half a full coat of film,
 * and on half a milligram of mulm a cm², the thickness a crowd of Physa grazes a
 * stream's coat of periphyton down to.
 *
 * A nerite is a grazer, and half-fills on a tenth of a coat. It lays the white
 * eggs every keeper scrapes at, and none hatches in fresh water: its
 * `recruitment` is 0. No tropical nerite is in the collection, so it is its
 * European relative rescaled to the keeper's figures.
 *
 * A cherry shrimp picks film and scraps all day, on a third of a coat, and
 * breeds as it goes. An amano works film harder, on a fifth, and its larvae
 * need brackish water, so its `recruitment` is 0 too. The collection holds
 * neither, nor any relative of theirs but the grass shrimp both are rescaled
 * from.
 *
 * Snails and shrimp take a body as readily as leftover food; a nerite leaves it.
 * The filter's debris is the mulm's own stuff, and every one of them takes it so.
 */
export const COLONY_SPECIES_DATA: Record<ColonySpecies, ColonySpeciesData> = {
  pest_snail: {
    name: 'Pest Snail',
    hardiness: 0.7,
    temperatureRange: [15, 30],
    // No figure could be opened. The cold is a bound set by hand: it winters
    // outdoors across the temperate world.
    thermalEdges: fromLethal({ cold: { lives: 4 }, heat: { held: 30 + LETHAL_PAST_BAND.heat } }),
    phRange: [6.5, 9],
    ghRange: [4, 30],
    maxTurnover: 20,
    shellEdge: 0.12,
    meanSize: 50,
    recruitment: 1,
    habitatDensity: 0.1,
    diet: { food: 4e-4, carrion: 4e-4, film: 1.5e-4, waste: 1e-2, mulm: 5e-4, debris: 5e-4 },
    preyExposure: 0.05,
    budget: { kind: 'entry', entry: Physella_acuta },
  },
  nerite: {
    name: 'Nerite',
    hardiness: 0.6,
    temperatureRange: [20, 28],
    // No figure for a freshwater nerite could be opened.
    thermalEdges: fromLethal({ cold: { held: 20 - LETHAL_PAST_BAND.cold }, heat: { held: 28 + LETHAL_PAST_BAND.heat } }),
    phRange: [6.8, 8.8],
    ghRange: [5, 30],
    maxTurnover: 30,
    shellEdge: 0.18,
    meanSize: 80,
    recruitment: 0,
    habitatDensity: 0.01,
    diet: { food: 4e-3, carrion: 4e-2, film: 3e-5, waste: 4e-2, mulm: 4e-2, debris: 4e-2 },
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
    // The cold is a bound, not a limit: its nearest kin in Korea winter in water
    // of 4 °C, by the US Fish and Wildlife Service's 2025 risk summary. The heat
    // is Caridina leucosticta's, 35.7–36 in the table Ravaux et al. gather (J.
    // Therm. Biol. 129:104121, 2025), which could not be opened again to check
    // that its animals were held 96 h; its own kind has been grown at 32 (Tropea et al., PLoS ONE
    // 10:e0119468, 2015).
    thermalEdges: fromLethal({ cold: { lives: 4 }, heat: { held: 35.9 } }),
    phRange: [6.5, 8],
    ghRange: [6, 15],
    maxTurnover: 15,
    meanSize: 45,
    recruitment: 1,
    habitatDensity: 0.02,
    diet: { food: 5e-5, carrion: 5e-5, film: 1e-4, waste: 5e-4, mulm: 5e-4, debris: 5e-4 },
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
    // Its own in the heat, 37.2–37.4 in the same table; the cold is the cherry's bound.
    thermalEdges: fromLethal({ cold: { lives: 4 }, heat: { held: 37.3 } }),
    phRange: [6.5, 8],
    ghRange: [6, 15],
    maxTurnover: 20,
    meanSize: 80,
    recruitment: 0,
    habitatDensity: 0.003,
    diet: { food: 5e-5, carrion: 5e-5, film: 6e-5, waste: 5e-4, mulm: 5e-4, debris: 5e-4 },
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

/** Physical length, cm, of one of its animals at `size` % of grown. */
export function animalLength(species: ColonySpecies, size: number): number {
  const p = colonyParams(species);
  return ((size / 100) * maxStructuralLength(p)) / p.delM;
}

/** A figure of the fish's hunting, on each of the two a colony is hunted as. */
export interface Hunted {
  /** An hour's, on its grown. */
  grown: number;
  /**
   * Summed over the hours a young one takes to stand among them, at a pace of 1
   * and on any oxygen: short of it the fish search slower and the young grow
   * slower, which cancel to first order.
   */
  young: number;
}

/** Steps of size a young animal's growth is summed over. */
const GROWTH_STEPS = 16;

const growthOf: Partial<Record<ColonySpecies, readonly { length: number; hours: number }[]>> = {};

/** The lengths, cm, a young animal grows through to its colony's mean size, fed without limit, and the hours it is each of them. */
const growthSteps = (species: ColonySpecies): readonly { length: number; hours: number }[] =>
  (growthOf[species] ??= ((): { length: number; hours: number }[] => {
    const p = colonyParams(species);
    const hatched = size(hatchling(p), p);
    const step = (COLONY_SPECIES_DATA[species].meanSize - hatched) / GROWTH_STEPS;
    return Array.from({ length: GROWTH_STEPS }, (_, i) => {
      const at = hatched + (i + 0.5) * step;
      return { length: animalLength(species, at), hours: step / (growthRate(p) * (100 - at)) };
    });
  })());

/** Litres one hunter clears of a colony's animals: its weight on the grown and on the young. */
export const colonyClearance = (species: ColonySpecies, hunter: Hunter): Hunted => ({
  grown: clearance(animalLength(species, COLONY_SPECIES_DATA[species].meanSize), hunter),
  young: sum(growthSteps(species).map(({ length, hours }) => hours * clearance(length, hunter))),
});

/** The rates a colony is taken at, its hunters clearing `cleared` between them and `open` the share of it out of its hiding places: e to minus the young's is the share of them that grow up. */
export function huntedColony(species: ColonySpecies, cleared: readonly Hunted[], open: number, waterVolume: number): Hunted {
  const prey = { catchable: COLONY_SPECIES_DATA[species].preyExposure, open };
  return {
    grown: huntedRate(prey, sum(cleared.map(({ grown }) => grown)), waterVolume),
    young: huntedRate(prey, sum(cleared.map(({ young }) => young)), waterVolume),
  };
}
