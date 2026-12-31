import { describe, expect, it } from 'vitest';
import { fishSize, grownLength, headCount, type FishSpecies } from '../../index.js';
import { PRESETS, openPreset } from '../../presets/index.js';
import { boxOf, inches } from './box.js';
import { drift } from './motion.js';
import { layScene } from './scene.js';

const IDS = PRESETS.map(({ id }) => id);

describe('layScene', () => {
  it.each(IDS)('lays %s out the same way every time', (id) => {
    expect(layScene(openPreset(id).state)).toEqual(layScene(openPreset(id).state));
  });

  it.each(IDS)('keeps all of %s inside the glass', (id) => {
    const { box, waterline, animals, plants, hardscape } = layScene(openPreset(id).state);
    for (const { x, y, z } of [...animals, ...plants, ...hardscape]) {
      expect(Math.abs(x)).toBeLessThanOrEqual(box.width / 2);
      expect(z).toBeGreaterThanOrEqual(0);
      expect(z).toBeLessThanOrEqual(box.depth);
      expect(y).toBeGreaterThanOrEqual(0);
      expect(y).toBeLessThanOrEqual(waterline);
    }
  });

  it('draws every fish at its own grown length', () => {
    const { state } = openPreset('community');
    const { animals } = layScene(state);
    for (const fish of state.fish) {
      const drawn = animals.find(({ id }) => id === fish.id)!;
      expect(drawn.length).toBeCloseTo(inches((fishSize(fish) / 100) * grownLength(fish.species)), 6);
    }
    const mean = (species: FishSpecies): number => {
      const lengths = animals.filter((animal) => animal.species === species).map(({ length }) => length);
      return lengths.reduce((sum, length) => sum + length, 0) / lengths.length;
    };
    expect(mean('angelfish') / mean('neon_tetra')).toBeGreaterThan(4);
  });

  it('draws a colony at its head count', () => {
    const { state } = openPreset('nano-shrimp');
    const shrimp = layScene(state).animals.filter(({ species }) => species === 'cherry_shrimp');
    expect(shrimp).toHaveLength(Math.round(headCount(state.colonies[0]!)));
  });

  it('keeps a school together', () => {
    const { animals, box } = layScene(openPreset('community').state);
    const across = animals.filter(({ species }) => species === 'neon_tetra').map(({ x }) => x);
    expect(Math.max(...across) - Math.min(...across)).toBeLessThan(box.width / 2);
  });

  it('lights the lamp by the tank’s own schedule', () => {
    const { state } = openPreset('community');
    const { startHour, duration } = state.equipment.light.schedule;
    const at = (hour: number): boolean => layScene({ ...state, tick: state.tick - (state.tick % 24) + hour }).lampLit;
    expect(at(startHour)).toBe(true);
    expect(at(startHour + duration)).toBe(false);
  });

  it('drops the waterline with the water', () => {
    const { state } = openPreset('community');
    const low = layScene({ ...state, resources: { ...state.resources, water: state.resources.water / 2 } });
    expect(low.waterline).toBeLessThan(layScene(state).waterline * 0.55);
  });
});

it('a tank’s glass holds its capacity', () => {
  for (const liters of [20, 75, 285, 680]) {
    const { width, height, depth } = boxOf(liters);
    expect((width * height * depth * 2.54 ** 3) / 1000).toBeCloseTo(liters, 6);
  }
});

it('every animal starts from its place', () => {
  const { animals, box } = layScene(openPreset('overcrowded').state);
  for (const animal of animals) for (const away of drift(animal, 0, box)) expect(away).toBeCloseTo(0, 9);
});
