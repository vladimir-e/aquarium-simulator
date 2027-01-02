import { describe, expect, it } from 'vitest';
import {
  HARDSCAPE_SURFACE,
  applyAction,
  fishSize,
  grownLength,
  headCount,
  type HardscapeType,
  type PlantSpecies,
  type SimulationState,
} from '../../index.js';
import { PRESETS, openPreset } from '../../presets/index.js';
import { HARDSCAPE } from '../draw/catalogue.js';
import { reached } from '../hands/index.js';
import { fishOf, hourFrom, tankOf } from '../testing.js';
import { boxOf, inches } from './box.js';
import { drift } from './motion.js';
import { lampLit, layScene } from './scene.js';

const IDS = PRESETS.map(({ id }) => id);

const planting = tankOf(
  { tankCapacity: 285 },
  ...(['java_fern', 'java_fern', 'anubias', 'amazon_sword', 'dwarf_hairgrass', 'monte_carlo'] satisfies PlantSpecies[]).flatMap((species) =>
    [0, 1].map(() => ({ type: 'addPlant' as const, species, initialSize: 40 }))
  )
);

const wooded = applyAction(planting, { type: 'placeHardscape', item: { id: 'wood', type: 'driftwood' } }).state;

const standing = (state: SimulationState): Map<string, readonly number[]> => new Map(layScene(state).plants.map(({ id, x, y, z }) => [id, [x, y, z]]));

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

  it.each(Object.keys(HARDSCAPE_SURFACE) as HardscapeType[])('keeps a tank full of %s inside the glass, end to end', (type) => {
    for (const tankCapacity of [19, 150, 681]) {
      const empty = tankOf({ tankCapacity });
      const slots = empty.tank.hardscapeSlots;
      const full = Array.from({ length: slots }).reduce<SimulationState>((state, _, i) => applyAction(state, { type: 'placeHardscape', item: { id: `piece-${i}`, type } }).state, empty);
      const { hardscape, box } = layScene(full);
      expect(hardscape).toHaveLength(slots);
      for (const { x, z, scale } of hardscape) {
        expect(Math.abs(x) + HARDSCAPE[type].reach * scale).toBeLessThanOrEqual(box.width / 2);
        expect(z).toBeLessThanOrEqual(box.depth);
      }
    }
  });

  it.each([['bare', planting], ['wooded', wooded]] as const)('leaves every other plant of a %s tank where it stood, whichever one goes', (_, state) => {
    const before = standing(state);
    for (const gone of state.plants) {
      const after = standing({ ...state, plants: state.plants.filter((plant) => plant !== gone) });
      before.forEach((place, id) => expect(after.get(id)).toEqual(id === gone.id ? undefined : place));
    }
  });

  it.each(Object.keys(HARDSCAPE_SURFACE) as HardscapeType[])('leaves every other piece of a tank full of %s where it stood, whichever is lifted', (type) => {
    const empty = tankOf({ tankCapacity: 285 });
    let full = empty;
    while (full.equipment.hardscape.items.length < full.tank.hardscapeSlots) full = reached(full, { hand: 'placeHardscape', settings: { piece: type } });
    const pieces = new Map(layScene(full).hardscape.map((piece) => [piece.id, piece]));
    expect(new Set([...pieces.values()].map(({ x, z }) => `${x.toFixed(2)} ${z.toFixed(2)}`)).size).toBe(pieces.size);
    for (const { id } of full.equipment.hardscape.items) {
      const lifted = applyAction(full, { type: 'liftHardscape', id }).state;
      expect(layScene(lifted).hardscape).toEqual([...pieces.values()].filter((piece) => piece.id !== id));
      const back = reached(lifted, { hand: 'placeHardscape', settings: { piece: type } });
      expect(layScene(back).hardscape).toHaveLength(pieces.size);
      for (const piece of layScene(lifted).hardscape) expect(layScene(back).hardscape).toContainEqual(piece);
    }
  });

  it('leaves every plant where it stood when one is added', () => {
    const before = standing(planting);
    const [first, ...rest] = planting.plants;
    for (const plants of [[{ ...first!, id: 'plant_zz' }, ...planting.plants], [...rest, first!, { ...first!, id: 'plant_zz' }]]) {
      const after = standing({ ...planting, plants });
      expect(after.size).toBe(before.size + 1);
      before.forEach((place, id) => expect(after.get(id)).toEqual(place));
    }
  });

  it('stands no two plants on one spot', () => {
    const places = [...standing(planting).values()].map(([x, , z]) => `${x!.toFixed(2)} ${z!.toFixed(2)}`);
    expect(new Set(places).size).toBe(places.length);
  });

  it('draws every fish at its own grown length', () => {
    const state = tankOf({}, { type: 'addFish', species: 'neon_tetra', size: 50 }, { type: 'addFish', species: 'angelfish', size: 90 });
    const { animals } = layScene(state);
    for (const fish of state.fish) {
      const drawn = animals.find(({ id }) => id === fish.id)!;
      expect(drawn.length).toBeCloseTo(inches((fishSize(fish) / 100) * grownLength(fish.species)), 6);
    }
  });

  it('draws a colony at its head count', () => {
    const state = tankOf({}, { type: 'addColony', species: 'cherry_shrimp', count: 23 });
    expect(layScene(state).animals).toHaveLength(Math.round(headCount(state.colonies[0]!)));
  });

  it('keeps a school together', () => {
    const { animals, box } = layScene(tankOf({}, ...fishOf(20, 'neon_tetra')));
    const across = animals.map(({ x }) => x);
    expect(Math.max(...across) - Math.min(...across)).toBeLessThan(box.width / 2);
  });

  it('drops the waterline with the water', () => {
    const state = tankOf({});
    const low = layScene({ ...state, resources: { ...state.resources, water: state.resources.water / 2 } });
    expect(low.waterline).toBeLessThan(layScene(state).waterline * 0.55);
  });

  it('has a device switched off that is known to be fitted, and none that is not', () => {
    const state = tankOf({ heater: { enabled: false } });
    expect(layScene(state).kit.devices.heater).toBeNull();
    expect(layScene(state, ['heater']).kit.devices.heater).toEqual({ running: false });
  });

  it.each([
    ['heats', { heater: { enabled: true, targetTemperature: 30 } }, 'heater', true],
    ['rests at its temperature', { heater: { enabled: true, targetTemperature: 10 } }, 'heater', false],
    ['injects', { co2Generator: { enabled: true, schedule: { startHour: 0, duration: 24 } } }, 'co2Generator', true],
    ['is out of its hours', { co2Generator: { enabled: true, schedule: { startHour: 2, duration: 1 } } }, 'co2Generator', false],
  ] as const)('has a device at work where the last hour tells that it %s', (_, kit, device, running) => {
    const state = tankOf(kit);
    const hour = hourFrom(state, { schedule: [] });
    expect(layScene(state, [], hour).kit.devices[device]).toEqual({ running });
    expect(layScene(state).kit.devices[device]).toEqual({ running: false });
    const off = applyAction(state, { type: 'setDevice', device, settings: { enabled: false } }).state;
    expect(layScene(off, [device], hour).kit.devices[device]).toEqual({ running: false });
  });
});

it('the lamp is lit by the tank’s own schedule', () => {
  const state = tankOf({ light: { enabled: true, schedule: { startHour: 9, duration: 8 } } });
  const at = (tick: number): boolean => lampLit({ ...state, tick });
  expect([8, 9, 16, 17].map(at)).toEqual([false, true, true, false]);
});

it('a tank’s glass holds its capacity', () => {
  for (const liters of [20, 75, 285, 680]) {
    const { width, height, depth } = boxOf(liters);
    expect((width * height * depth * 2.54 ** 3) / 1000).toBeCloseTo(liters, 6);
  }
});

it('every animal starts from its place', () => {
  const { animals, box } = layScene(tankOf({}, ...fishOf(5, 'neon_tetra'), ...fishOf(3, 'corydoras'), ...fishOf(2, 'angelfish'), ...fishOf(2, 'guppy')));
  for (const animal of animals) for (const away of drift(animal, 0, box)) expect(away).toBeCloseTo(0, 9);
});
