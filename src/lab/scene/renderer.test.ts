import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SimulationState } from '../../index.js';
import { PRESETS, openPreset } from '../../presets/index.js';
import { DEVICE_IDS } from '../hands/devices.js';
import { PICTURE, plateShot } from '../plate/shot.js';
import { fishOf, tankOf, testPen, type TestPen } from '../testing.js';
import type { Spot3 } from './camera.js';
import { TankRenderer, type View } from './renderer.js';
import { layScene, type Scene } from './scene.js';

let pens: Map<HTMLCanvasElement, TestPen>;

beforeEach(() => {
  pens = new Map();
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (this: HTMLCanvasElement) {
    if (!pens.has(this)) pens.set(this, testPen());
    return pens.get(this)!.pen as never;
  });
});
afterEach(() => vi.restoreAllMocks());

const viewOf = ({ tank }: SimulationState): View => ({ ...PICTURE, shot: plateShot(tank.capacity), footing: 'bench', ratio: 1 });

const TANK = tankOf(
  { light: { enabled: true } },
  ...fishOf(3, 'neon_tetra'),
  ...fishOf(1, 'angelfish'),
  ...fishOf(2, 'corydoras'),
  { type: 'addPlant', species: 'java_fern', initialSize: 40 },
  { type: 'addPlant', species: 'anubias', initialSize: 40 }
);
const SCENE = layScene(TANK);

function show(scene: Scene = SCENE): { renderer: TankRenderer; frame: () => TestPen['pictures']; painted: () => number } {
  const canvas = document.createElement('canvas');
  const renderer = new TankRenderer(canvas, scene, viewOf(TANK));
  const frame = (): TestPen['pictures'] => {
    const { pictures } = pens.get(canvas)!;
    pictures.length = 0;
    renderer.draw();
    return [...pictures];
  };
  return { renderer, frame, painted: () => pens.size };
}

const placesIn = (renderer: TankRenderer): Map<string, Spot3> => {
  const places = new Map<string, Spot3>();
  renderer.draw(({ whereIs }) => SCENE.animals.forEach(({ id }) => places.set(id, whereIs(id)!)));
  return places;
};

const moved = (scene: Scene): Scene => ({ ...scene, animals: scene.animals.map((animal) => (animal.level === 'bed' ? animal : { ...animal, x: animal.x / 2 + 1, y: animal.y * 0.8 })) });

describe('a tank that holds still', () => {
  it('goes dark, lights again and has its animals in their places, each at once', () => {
    const { renderer, frame } = show();
    renderer.setDark(false);
    renderer.settle();
    const layers = frame().length;
    const there = moved(SCENE);
    renderer.look(there);
    renderer.setDark(true);
    renderer.settle();
    const still = new TankRenderer(document.createElement('canvas'), there, viewOf(TANK));
    expect(placesIn(renderer)).toEqual(placesIn(still));
    const night = frame();
    renderer.setDark(false);
    renderer.settle();
    expect(frame()).toHaveLength(layers);
    renderer.setDark(true);
    renderer.settle();
    expect(frame().map(({ alpha }) => alpha)).toEqual(night.map(({ alpha }) => alpha));
    expect(night).not.toHaveLength(layers);
  });
});

describe('a tank in motion', () => {
  it('brings an animal to its new place over a second or two, from where it was', () => {
    const { renderer } = show();
    const { id } = SCENE.animals.find(({ level }) => level === 'school')!;
    const from = placesIn(renderer).get(id)!;
    renderer.look(moved(SCENE));
    expect(placesIn(renderer).get(id)![0]).toBeCloseTo(from[0], 6);
    for (let time = 0; time < 5; time += 0.03) renderer.step(time);
    const still = new TankRenderer(document.createElement('canvas'), moved(SCENE), viewOf(TANK));
    for (let time = 0; time < 5; time += 0.03) still.step(time);
    expect(placesIn(renderer).get(id)![0]).toBeCloseTo(placesIn(still).get(id)![0], 2);
  });
});

describe('what a tank keeps painted', () => {
  it('paints nothing while it is off the screen, whatever happens to it', () => {
    const { renderer, frame, painted } = show();
    expect(painted()).toBe(1);
    frame();
    renderer.release();
    const before = painted();
    renderer.look(layScene({ ...TANK, plants: TANK.plants.slice(1) }));
    expect(painted()).toBe(before);
    frame();
    expect(painted()).toBeGreaterThan(before);
  });

  it('gives back the picture of a plant that is gone or has grown out of it', () => {
    const { renderer, frame } = show();
    const pictured = (): HTMLCanvasElement[] => frame().map(({ image }) => image);
    const before = pictured();
    renderer.look({ ...SCENE, plants: SCENE.plants.slice(1).map((plant) => ({ ...plant, height: plant.height + 2 })) });
    const after = pictured();
    const dropped = before.filter((image) => !after.includes(image));
    expect(dropped).toHaveLength(SCENE.plants.length);
    for (const { width, height } of dropped) expect([width, height]).toEqual([0, 0]);
  });
});

it.each(PRESETS.map(({ id }) => id))('%s is drawn whole, by day and by night, fitted with everything', (id) => {
  const { state } = openPreset(id);
  for (const water of [state.resources.water, 0]) {
    for (const inch of [5, plateShot(state.tank.capacity).inch]) {
      const view = viewOf(state);
      const scene = layScene({ ...state, resources: { ...state.resources, water } }, DEVICE_IDS);
      const renderer = new TankRenderer(document.createElement('canvas'), scene, { ...view, shot: { ...view.shot, inch } });
      for (const dark of [false, true]) {
        renderer.setDark(dark);
        for (const time of [0, 1, 7]) {
          renderer.step(time);
          renderer.draw();
        }
      }
    }
  }
});
