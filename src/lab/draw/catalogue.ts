import type { AlgaeKind, ColonySpecies, FishSpecies, HardscapeType, PlantSpecies } from '../../index.js';
import {
  ANGEL,
  BLADDER,
  CORY,
  FANTAIL,
  NERITE,
  SHRIMP,
  TETRA,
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
import type { Point } from './pen.js';
import { amazonSword, anubias, dwarfHairgrass, javaFern, monteCarlo, type PlantDraw } from './plants.js';

/** `role` is what they are counted under in a crowded tank. */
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

export type SwimLevel = 'school' | 'open' | 'surface' | 'bed' | 'glass';

export interface AnimalDrawing extends Named {
  draw: AnimalDraw;
  level: SwimLevel;
  /** How far the drawing reaches round its one-unit body: left, top, right, bottom. */
  frame: readonly [number, number, number, number];
  /** The outline of its body, fins and legs left off. */
  body: readonly Point[];
  /** Whether its body bends as it moves. A snail's and a shrimp's do not. */
  bends: boolean;
}

/** Where a plant is set: up on the wood, at its foot, along the back, or as a carpet over the open bed. */
export type Stand = 'on wood' | 'by wood' | 'back' | 'carpet';

export interface PlantDrawing extends Named {
  draw: PlantDraw;
  /** Inches the drawing stands and spreads at an `inch` of 1. */
  height: number;
  spread: number;
  stand: Stand;
  /** How far it leans in the current, of its height. */
  sway: number;
}

export interface HardscapeDrawing {
  draw: HardscapeDraw;
  /** Inches it reaches either side of its middle. */
  reach: number;
}

const FISH: Record<FishSpecies, AnimalDrawing> = {
  neon_tetra: {
    one: 'neon tetra', many: 'neon tetras', latin: 'Paracheirodon innesi', role: 'tetras',
    draw: neonTetra, body: TETRA, level: 'school', frame: [-0.24, -0.32, 1.06, 0.28], bends: true,
  },
  betta: {
    one: 'betta', many: 'bettas', latin: 'Betta splendens', role: 'bettas',
    draw: betta, body: FANTAIL, level: 'surface', frame: [-0.78, -0.46, 1.04, 0.46], bends: true,
  },
  guppy: {
    one: 'guppy', many: 'guppies', latin: 'Poecilia reticulata', role: 'livebearers',
    draw: guppy, body: FANTAIL, level: 'surface', frame: [-0.78, -0.4, 1.04, 0.4], bends: true,
  },
  corydoras: {
    one: 'corydoras', many: 'corydoras', latin: 'Corydoras paleatus', role: 'corydoras',
    draw: corydoras, body: CORY, level: 'bed', frame: [-0.3, -0.5, 1.1, 0.3], bends: true,
  },
  angelfish: {
    one: 'angelfish', many: 'angelfish', latin: 'Pterophyllum scalare', role: 'angelfish',
    draw: angelfish, body: ANGEL, level: 'open', frame: [-0.36, -1.14, 1.06, 1.24], bends: true,
  },
};

const COLONIES: Record<ColonySpecies, AnimalDrawing> = {
  pest_snail: {
    one: 'bladder snail', many: 'bladder snails', latin: 'Physella acuta', role: 'snails',
    draw: bladderSnail, body: BLADDER, level: 'glass', frame: [-0.05, -0.36, 1.05, 0.34], bends: false,
  },
  nerite: {
    one: 'nerite', many: 'nerites', latin: 'Neritina natalensis', role: 'snails',
    draw: nerite, body: NERITE, level: 'glass', frame: [-0.05, -0.4, 1.05, 0.34], bends: false,
  },
  cherry_shrimp: {
    one: 'cherry shrimp', many: 'cherry shrimp', latin: 'Neocaridina davidi', role: 'shrimp',
    draw: cherryShrimp, body: SHRIMP, level: 'bed', frame: [-0.2, -0.36, 1.44, 0.3], bends: false,
  },
  amano_shrimp: {
    one: 'amano shrimp', many: 'amano shrimp', latin: 'Caridina multidentata', role: 'shrimp',
    draw: amanoShrimp, body: SHRIMP, level: 'bed', frame: [-0.2, -0.36, 1.44, 0.3], bends: false,
  },
};

export const ANIMALS: Record<FishSpecies | ColonySpecies, AnimalDrawing> = { ...FISH, ...COLONIES };

export const PLANTS: Record<PlantSpecies, PlantDrawing> = {
  java_fern: {
    one: 'java fern', many: 'java ferns', latin: 'Microsorum pteropus', role: 'on wood',
    draw: javaFern, height: 7.6, spread: 15, stand: 'on wood', sway: 0.03,
  },
  anubias: {
    one: 'anubias', many: 'anubias', latin: 'Anubias barteri', role: 'on wood',
    draw: anubias, height: 6.6, spread: 14, stand: 'by wood', sway: 0.012,
  },
  amazon_sword: {
    one: 'amazon sword', many: 'amazon swords', latin: 'Echinodorus grisebachii', role: 'rosettes',
    draw: amazonSword, height: 13.5, spread: 26, stand: 'back', sway: 0.03,
  },
  dwarf_hairgrass: {
    one: 'hairgrass patch', many: 'hairgrass', latin: 'Eleocharis parvula', role: 'carpets',
    draw: dwarfHairgrass, height: 2, spread: 7, stand: 'carpet', sway: 0,
  },
  monte_carlo: {
    one: 'monte carlo patch', many: 'monte carlo', latin: 'Micranthemum tweediei', role: 'carpets',
    draw: monteCarlo, height: 1.1, spread: 5.5, stand: 'carpet', sway: 0,
  },
};

export const BLOOMS: Record<AlgaeKind, BloomDraw> = { greenWater, film };

export const HARDSCAPE: Record<HardscapeType, HardscapeDrawing> = {
  neutral_rock: { draw: neutralRock, reach: 3.7 },
  calcite_rock: { draw: calciteRock, reach: 3.7 },
  driftwood: { draw: driftwood, reach: 7.6 },
  plastic_decoration: { draw: plasticDecoration, reach: 2.8 },
};

export type AnimalSpecies = keyof typeof ANIMALS;
export type Species = AnimalSpecies | PlantSpecies;
export const isAnimal = (species: Species): species is AnimalSpecies => species in ANIMALS;
export const drawingOf = (species: Species): AnimalDrawing | PlantDrawing => (isAnimal(species) ? ANIMALS[species] : PLANTS[species]);

/** How wide a species' drawing is for its height. */
export function proportion(species: Species): number {
  if (!isAnimal(species)) return PLANTS[species].spread / PLANTS[species].height;
  const [left, top, right, bottom] = ANIMALS[species].frame;
  return (right - left) / (bottom - top);
}
