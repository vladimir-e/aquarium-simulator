import { describe, expect, it } from 'vitest';
import {
  ALGAE_KINDS,
  COLONY_SPECIES,
  FILTER_TYPES,
  FISH_SPECIES_DATA,
  HARDSCAPE_SURFACE,
  PLANT_SPECIES_DATA,
  type FishSpecies,
  type HardscapeType,
  type PlantSpecies,
} from '../../index.js';
import { openPreset } from '../../presets/index.js';
import { camera } from '../scene/camera.js';
import { FILTERS } from '../scene/devices.js';
import { layScene } from '../scene/scene.js';
import { plateShot } from '../plate/shot.js';
import type { Detail } from './animals.js';
import { ANIMALS, BLOOMS, HARDSCAPE, PLANTS, type AnimalSpecies } from './catalogue.js';
import type { Pen } from './pen.js';

/** A pen that counts the marks it makes and stops at a number no canvas would draw. */
function testPen(): { pen: Pen; marks: () => number } {
  let marks = 0;
  const gradient = { addColorStop: (): void => undefined };
  const pen = new Proxy({} as Record<string, unknown>, {
    get: (own, name: string): unknown =>
      own[name] ??
      ((...args: unknown[]): unknown => {
        for (const arg of args) if (typeof arg === 'number' && !Number.isFinite(arg)) throw new Error(`${name}(${args.join()})`);
        if (['fill', 'stroke', 'fillRect'].includes(name)) marks++;
        return name.startsWith('create') ? gradient : undefined;
      }),
  });
  return { pen: pen as unknown as Pen, marks: () => marks };
}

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
  HARDSCAPE[type](pen, 12, 4);
  expect(marks()).toBeGreaterThan(0);
});

it.each(FILTER_TYPES)('a %s filter has a drawing', (type) => {
  const scene = layScene(openPreset('community').state);
  const shot = plateShot(285);
  const { pen, marks } = testPen();
  FILTERS[type].draw({ pen, at: camera(scene.box, shot), inch: shot.inch, scene, fine: true }, true);
  expect(marks()).toBeGreaterThan(0);
});
