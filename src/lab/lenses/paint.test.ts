import { expect, it, vi } from 'vitest';
import type { Species } from '../draw/catalogue.js';
import { PICTURE, plateShot } from '../plate/shot.js';
import { camera, type Spot3 } from '../scene/camera.js';
import { layScene } from '../scene/scene.js';
import { fishOf, tankOf, testPen } from '../testing.js';
import { ringer } from './paint.js';

it('a species is ringed where it has swum to, one ring to each of a few', () => {
  const state = tankOf({}, ...fishOf(3, 'neon_tetra'), ...fishOf(1, 'angelfish'), { type: 'addPlant', species: 'java_fern', initialSize: 40 });
  const scene = layScene(state);
  const shot = plateShot(state.tank.capacity);
  const at = camera(scene.box, shot);
  const rings = (species: Species, swum: number): [number, number][] => {
    const ellipse = vi.fn();
    const pen = new Proxy(testPen().pen, { get: (own, name): unknown => (name === 'ellipse' ? ellipse : Reflect.get(own, name, own)) });
    const whereIs = (id: string): Spot3 | null => {
      const one = scene.animals.find((animal) => animal.id === id);
      return one ? [one.x + swum, one.y, one.z] : null;
    };
    ringer(species, scene, 1)({ bench: { pen, at, inch: shot.inch, scene, fine: true }, time: 0, whereIs });
    return ellipse.mock.calls.map(([x, y]) => [x, y] as [number, number]);
  };
  const [before, after] = [rings('neon_tetra', 0), rings('neon_tetra', 2)];
  expect(before).toHaveLength(3);
  after.forEach(([x], i) => expect(x).toBeGreaterThan(before[i]![0]));
  expect(before[0]![0]).toBeLessThan(PICTURE.width);
  expect(rings('java_fern', 0)).toHaveLength(1);
});
