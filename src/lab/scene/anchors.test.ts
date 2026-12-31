import { describe, expect, it } from 'vitest';
import { FILTER_TYPES } from '../../index.js';
import { fishOf, tankOf } from '../testing.js';
import { anchors } from './anchors.js';
import { FILTERS } from './devices.js';
import { layScene } from './scene.js';

describe('anchors', () => {
  it('hangs the media of each filter where it stands', () => {
    for (const type of FILTER_TYPES) {
      const scene = layScene(tankOf({ filter: { enabled: true, type } }));
      const [x, y] = anchors(scene).filter!;
      expect(x > scene.box.width / 2).toBe(FILTERS[type].stands === 'beside');
      expect(y).toBeGreaterThan(0);
    }
  });

  it('has none for a device the tank does not have', () => {
    const off = { enabled: false };
    expect(anchors(layScene(tankOf({ filter: off, heater: off, light: off })))).toMatchObject({ filter: null, heater: null, lamp: null });
  });

  it('has every animal and plant by its id', () => {
    const state = tankOf({}, ...fishOf(3, 'neon_tetra'), { type: 'addPlant', species: 'anubias', initialSize: 40 });
    const { animals, plants } = anchors(layScene(state));
    expect([...animals.keys()]).toEqual(state.fish.map(({ id }) => id));
    expect([...plants.keys()]).toEqual(state.plants.map(({ id }) => id));
  });

  it('keeps the bed, the surface and the glass in order, front to back and floor to brim', () => {
    const scene = layScene(tankOf({}));
    const { bed, surface, glass, lamp } = anchors({ ...scene, kit: { ...scene.kit, lamp: true } });
    expect(bed[1]).toBeLessThan(surface[1]);
    expect(surface[1]).toBe(scene.waterline);
    expect(glass[2]).toBe(0);
    expect(lamp![1]).toBeGreaterThan(scene.box.height);
  });
});
