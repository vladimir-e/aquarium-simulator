import type { AlgaeKind, ColonySpecies, FishSpecies, HardscapeType, PlantSpecies } from '../../index.js';
import {
  amanoShrimp,
  angelfish,
  betta,
  bladderSnail,
  cherryShrimp,
  corydoras,
  guppy,
  neonTetra,
  nerite,
  type AnimalDraw,
} from './animals.js';
import { film, greenWater, type BloomDraw } from './blooms.js';
import { calciteRock, driftwood, neutralRock, plasticDecoration, type HardscapeDraw } from './hardscape.js';
import { amazonSword, anubias, dwarfHairgrass, javaFern, monteCarlo, type PlantDraw } from './plants.js';

/** What a reader calls some of them, and the role they are counted under in a crowded tank. */
interface Named {
  one: string;
  many: string;
  latin: string;
  role: Role;
}

export type Role =
  | 'tetras'
  | 'livebearers'
  | 'bettas'
  | 'angelfish'
  | 'corydoras'
  | 'snails'
  | 'shrimp'
  | 'on wood'
  | 'rosettes'
  | 'carpets';

/** Where in the water an animal lives. */
export type SwimLevel = 'school' | 'open' | 'surface' | 'bed' | 'glass';

export interface AnimalDrawing extends Named {
  draw: AnimalDraw;
  level: SwimLevel;
  /** How far the drawing reaches round its one-unit body: left, top, right, bottom. */
  frame: readonly [number, number, number, number];
}

export interface PlantDrawing extends Named {
  draw: PlantDraw;
  /** Inches the drawing stands and spreads at an `inch` of 1. */
  height: number;
  spread: number;
}

const FISH: Record<FishSpecies, AnimalDrawing> = {
  neon_tetra: {
    one: 'neon', many: 'neons', latin: 'Paracheirodon innesi', role: 'tetras',
    draw: neonTetra, level: 'school', frame: [-0.24, -0.32, 1.06, 0.28],
  },
  betta: {
    one: 'betta', many: 'bettas', latin: 'Betta splendens', role: 'bettas',
    draw: betta, level: 'surface', frame: [-0.78, -0.46, 1.04, 0.46],
  },
  guppy: {
    one: 'guppy', many: 'guppies', latin: 'Poecilia reticulata', role: 'livebearers',
    draw: guppy, level: 'surface', frame: [-0.78, -0.4, 1.04, 0.4],
  },
  corydoras: {
    one: 'corydoras', many: 'corydoras', latin: 'Corydoras', role: 'corydoras',
    draw: corydoras, level: 'bed', frame: [-0.3, -0.5, 1.1, 0.3],
  },
  angelfish: {
    one: 'angelfish', many: 'angelfish', latin: 'Pterophyllum scalare', role: 'angelfish',
    draw: angelfish, level: 'open', frame: [-0.36, -1.14, 1.06, 1.24],
  },
};

const COLONIES: Record<ColonySpecies, AnimalDrawing> = {
  pest_snail: {
    one: 'bladder snail', many: 'bladder snails', latin: 'Physella acuta', role: 'snails',
    draw: bladderSnail, level: 'glass', frame: [-0.05, -0.36, 1.05, 0.34],
  },
  nerite: {
    one: 'nerite', many: 'nerites', latin: 'Neritina natalensis', role: 'snails',
    draw: nerite, level: 'glass', frame: [-0.05, -0.4, 1.05, 0.34],
  },
  cherry_shrimp: {
    one: 'cherry shrimp', many: 'cherry shrimp', latin: 'Neocaridina davidi', role: 'shrimp',
    draw: cherryShrimp, level: 'bed', frame: [-0.2, -0.36, 1.44, 0.3],
  },
  amano_shrimp: {
    one: 'amano shrimp', many: 'amano shrimp', latin: 'Caridina multidentata', role: 'shrimp',
    draw: amanoShrimp, level: 'bed', frame: [-0.2, -0.36, 1.44, 0.3],
  },
};

export const ANIMALS: Record<FishSpecies | ColonySpecies, AnimalDrawing> = { ...FISH, ...COLONIES };

export const PLANTS: Record<PlantSpecies, PlantDrawing> = {
  java_fern: {
    one: 'java fern', many: 'java ferns', latin: 'Microsorum pteropus', role: 'on wood',
    draw: javaFern, height: 7.6, spread: 15,
  },
  anubias: {
    one: 'anubias', many: 'anubias', latin: 'Anubias barteri', role: 'on wood',
    draw: anubias, height: 6.6, spread: 14,
  },
  amazon_sword: {
    one: 'sword', many: 'swords', latin: 'Echinodorus grisebachii', role: 'rosettes',
    draw: amazonSword, height: 13.5, spread: 26,
  },
  dwarf_hairgrass: {
    one: 'hairgrass patch', many: 'hairgrass', latin: 'Eleocharis parvula', role: 'carpets',
    draw: dwarfHairgrass, height: 2, spread: 7,
  },
  monte_carlo: {
    one: 'monte carlo patch', many: 'monte carlo', latin: 'Micranthemum tweediei', role: 'carpets',
    draw: monteCarlo, height: 1.1, spread: 5.5,
  },
};

export const BLOOMS: Record<AlgaeKind, BloomDraw> = { greenWater, film };

export const HARDSCAPE: Record<HardscapeType, HardscapeDraw> = {
  neutral_rock: neutralRock,
  calcite_rock: calciteRock,
  driftwood,
  plastic_decoration: plasticDecoration,
};

export type AnimalSpecies = keyof typeof ANIMALS;
export type Species = AnimalSpecies | PlantSpecies;
export const isAnimal = (species: Species): species is AnimalSpecies => species in ANIMALS;
