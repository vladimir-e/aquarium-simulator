import { describe, expect, it } from 'vitest';
import { FILTER_TYPES, type SimulationState } from '../../index.js';
import { DEVICE_IDS } from '../hands/devices.js';
import { plateShot } from '../plate/shot.js';
import { tankOf, testPen } from '../testing.js';
import { camera } from './camera.js';
import { FILTERS, FITTED, bubbling, drawKitInside, type Bench } from './devices.js';
import { layScene, type Fitted, type Scene } from './scene.js';

const TANKS = [20, 150, 680].map((tankCapacity) => tankOf({ tankCapacity }));

const benchOf = (scene: Scene, tank: SimulationState, pen: Bench['pen']): Bench => {
  const shot = plateShot(tank.tank.capacity);
  return { pen, at: camera(scene.box, shot), inch: shot.inch, scene, fine: true };
};

describe('every device the engine fits has a drawing', () => {
  it.each(FILTER_TYPES)('a %s filter, running or not', (type) => {
    for (const tank of TANKS) {
      for (const running of [true, false]) {
        const { pen, marks } = testPen();
        FILTERS[type].draw(benchOf(layScene(tank), tank, pen), running);
        expect(marks()).toBeGreaterThan(0);
      }
    }
  });

  it.each(Object.keys(FITTED) as Fitted[])('%s, on any tank that has it', (device) => {
    for (const tank of TANKS) {
      const [without, withIt] = [[], [device]].map((fitted) => {
        const { pen, marks } = testPen();
        const scene = layScene({ ...tank, equipment: { ...tank.equipment, [device]: { ...tank.equipment[device], enabled: false } } }, fitted);
        drawKitInside(benchOf(scene, tank, pen));
        return marks();
      });
      expect(withIt!).toBeGreaterThan(without!);
    }
  });
});

it('draws no bubbles from a device that is off', () => {
  const [tank] = TANKS;
  const { equipment } = tank!;
  const off = { ...equipment, filter: { ...equipment.filter, enabled: false }, airPump: { enabled: false }, co2Generator: { ...equipment.co2Generator, enabled: false } };
  expect(bubbling(layScene({ ...tank!, equipment: off }, DEVICE_IDS))).toEqual([]);
  expect(bubbling(layScene({ ...tank!, equipment: { ...off, airPump: { enabled: true } } }))).toHaveLength(1);
});
