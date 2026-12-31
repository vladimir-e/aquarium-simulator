import { describe, expect, it } from 'vitest';
import {
  ALGAE_KINDS,
  COLONY_SPECIES,
  FISH_SPECIES_DATA,
  HARDSCAPE_SURFACE,
  PLANT_SPECIES_DATA,
  type FishSpecies,
  type HardscapeType,
  type PlantSpecies,
} from '../../index.js';
import { testPen } from '../testing.js';
import type { Detail } from './animals.js';
import { ANIMALS, BLOOMS, HARDSCAPE, PLANTS, type AnimalSpecies } from './catalogue.js';

const animals = [...(Object.keys(FISH_SPECIES_DATA) as FishSpecies[]), ...COLONY_SPECIES] satisfies AnimalSpecies[];

describe('every species the engine defines has a drawing', () => {
  it.each(animals)('%s', (species) => {
    expect(ANIMALS).toHaveProperty(species);
    for (const detail of ['whole', 'far', 'speck'] satisfies Detail[]) {
      const { pen, marks } = testPen();
      ANIMALS[species].draw(pen, detail);
      expect(marks()).toBeGreaterThan(0);
    }
  });

  it.each(Object.keys(PLANT_SPECIES_DATA) as PlantSpecies[])('%s', (species) => {
    expect(PLANTS).toHaveProperty(species);
    for (const fullness of [0.01, 1]) {
      const { pen, marks } = testPen();
      PLANTS[species].draw(pen, 10, 3, fullness);
      expect(marks()).toBeGreaterThan(0);
    }
  });

  it.each(ALGAE_KINDS)('%s', (kind) => {
    expect(BLOOMS).toHaveProperty(kind);
    const { pen, marks } = testPen();
    BLOOMS[kind](pen, { x: 0, y: 0, width: 400, height: 200, inch: 12 }, 40, 1);
    expect(marks()).toBeGreaterThan(0);
  });
});

it.each(Object.keys(HARDSCAPE_SURFACE) as HardscapeType[])('a %s has a drawing', (type) => {
  const { pen, marks } = testPen();
  HARDSCAPE[type].draw(pen, 12, 4);
  expect(marks()).toBeGreaterThan(0);
});
