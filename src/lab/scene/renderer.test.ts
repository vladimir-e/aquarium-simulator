import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SimulationState } from '../../index.js';
import { PRESETS, openPreset } from '../../presets/index.js';
import { DEVICE_IDS } from '../hands/devices.js';
import { PICTURE, plateShot } from '../plate/shot.js';
import { fishOf, tankOf, testPen, type TestPen } from '../testing.js';
import type { Spot3 } from './camera.js';
import { REACH, TankRenderer, type View } from './renderer.js';
import { ringer } from '../lenses/paint.js';
import { camera } from './camera.js';
import { layScene, type Fitted, type Piece, type Planted, type Scene } from './scene.js';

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

describe('a layer kept painted', () => {
  const planted = tankOf(
    { light: { enabled: true }, substrate: { type: 'sand' } },
    { type: 'addPlant', species: 'dwarf_hairgrass', initialSize: 40 },
    { type: 'addPlant', species: 'java_fern', initialSize: 40 }
  );
  const laid = layScene(planted, DEVICE_IDS);
  const [near, far] = [laid.box.depth * 0.2, laid.box.depth * 0.8];
  const piece = (z: number, own: Partial<Piece> = {}): Piece => ({ id: 'piece-0', type: 'driftwood', x: 0, y: 1, z, seed: 4, scale: 1, flipped: false, ...own });
  const still: Scene = { ...laid, hardscape: [piece(near), piece(far, { id: 'piece-1' })], blooms: { ...laid.blooms, film: 10, greenWater: 10 }, mulm: 0.3 };
  const { kit } = still;
  const LAYERS = ['ground', 'lightBehind', 'back', 'fern', 'front', 'shaftsA', 'shaftsB', 'glass', 'lampLight'] as const;
  type Painted = (typeof LAYERS)[number];
  const ALL = LAYERS.filter((name) => name !== 'fern');

  function repaintedFor(change: Partial<Scene>): Painted[] {
    const view = viewOf(planted);
    const canvas = document.createElement('canvas');
    const renderer = new TankRenderer(canvas, still, { ...view, shot: { ...view.shot, inch: 8 } });
    renderer.draw();
    const { pictures } = pens.get(canvas)!;
    expect(pictures).toHaveLength(LAYERS.length);
    const marks = (): Map<HTMLCanvasElement, number> => new Map([...pens].map(([each, pen]) => [each, pen.marks()]));
    const before = marks();
    pictures.length = 0;
    renderer.look({ ...still, ...change });
    renderer.draw();
    const after = marks();
    return LAYERS.filter((_, i) => {
      const { image } = pictures[i]!;
      return after.get(image) !== before.get(image);
    });
  }

  const pieces = (own: Partial<Piece>): Partial<Scene> => ({ hardscape: still.hardscape.map((one) => ({ ...one, ...own })) });
  const plants = (form: 'carpet' | 'other', own: Partial<Planted>): Partial<Scene> => ({ plants: still.plants.map((plant) => ((plant.form === 'carpet') === (form === 'carpet') ? { ...plant, ...own } : plant)) });
  const fitted = (own: Partial<Scene['kit']>): Partial<Scene> => ({ kit: { ...kit, ...own } });

  it.each<[string, Partial<Scene>, readonly Painted[]]>([
    ['nothing', {}, []],
    ['the size of the tank', { box: { ...still.box, width: still.box.width + 2 } }, LAYERS],
    ['another bed', { bed: 'gravel' }, ALL],
    ['no bed', { bed: null }, ALL],
    ['the waterline', { waterline: still.waterline - 1 }, ALL.filter((name) => name !== 'front')],
    ['stone under the id of wood', pieces({ type: 'neutral_rock' }), ['back', 'front']],
    ['one stone for another', { hardscape: [still.hardscape[0]!, { ...still.hardscape[1]!, type: 'calcite_rock' }] }, ['back', 'front']],
    ['where a piece stands', pieces({ x: 3 }), ['back', 'front']],
    ['which way a piece faces', pieces({ flipped: true }), ['back', 'front']],
    ['the size of a piece', pieces({ scale: 0.5 }), ['back', 'front']],
    ['a carpet under the id of another', plants('carpet', { species: 'monte_carlo' }), ['back', 'front']],
    ['how full a carpet is', plants('carpet', { fullness: 1 }), ['back', 'front']],
    ['a plant under the id of another', plants('other', { species: 'anubias' }), ['fern']],
    ['the shape of a plant', plants('other', { seed: 500 }), ['fern']],
    ['how full a plant is', plants('other', { fullness: 1 }), ['fern']],
    ['green water', { blooms: { ...still.blooms, greenWater: 40 } }, ['ground', 'back', 'glass']],
    ['film', { blooms: { ...still.blooms, film: 40 } }, ['glass']],
    ['mulm', { mulm: 0.9 }, ['glass']],
    ['a canister', fitted({ filter: { type: 'canister', running: true } }), ['ground', 'back', 'glass']],
    ['no filter', fitted({ filter: null }), ['ground', 'back', 'glass']],
    ['a filter switched', fitted({ filter: { ...kit.filter!, running: !kit.filter!.running } }), ['glass']],
    ['no lid', fitted({ lid: !kit.lid }), ['glass']],
    ...(Object.keys(kit.devices) as Fitted[]).map((device): [string, Partial<Scene>, Painted[]] => [`no ${device}`, fitted({ devices: { ...kit.devices, [device]: null } }), ['back']]),
  ])('is painted again for %s, where it shows', (_, change, layers) => {
    expect(repaintedFor(change)).toEqual(layers);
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

describe('a finger on the tank', () => {
  const project = camera(SCENE.box, viewOf(TANK).shot);

  it('means whom it lands on, or the nearest within reach, and nobody past it', () => {
    const { renderer } = show();
    for (const { id, species } of SCENE.animals) {
      const [x, y] = project(...placesIn(renderer).get(id)!);
      const picked = renderer.whoIsAt(x, y);
      const over = SCENE.animals.filter((other) => Math.hypot(project(...placesIn(renderer).get(other.id)!)[0] - x, project(...placesIn(renderer).get(other.id)!)[1] - y) < 90).map((other) => other.species);
      expect([species, ...over]).toContain(picked);
    }
    expect(renderer.whoIsAt(2, 2)).toBeNull();
  });

  it('means a plant where no animal is by', () => {
    const { renderer } = show({ ...SCENE, animals: [] });
    for (const { x, y, z, height, species } of SCENE.plants) {
      const [px, py] = project(x, y + height * 0.3, z);
      expect(SCENE.plants.map((plant) => plant.species)).toContain(renderer.whoIsAt(px, py));
      expect(species).toBeDefined();
    }
    const [lone] = SCENE.plants;
    const only = show({ ...SCENE, animals: [], plants: [lone!] });
    const [px, py] = project(lone!.x, lone!.y, lone!.z);
    expect(only.renderer.whoIsAt(px, py + REACH - 1)).toBe(lone!.species);
    expect(only.renderer.whoIsAt(px, py + REACH + 1)).toBeNull();
  });
});

it('a species is ringed where it has swum to, one ring to each of a few', () => {
  const { renderer } = show();
  const rings = (species: Parameters<typeof ringer>[0]): [number, number][] => {
    const at: [number, number][] = [];
    renderer.draw((frame) => {
      const ellipse = vi.fn((x: number, y: number) => void at.push([x, y]));
      const pen = new Proxy(frame.bench.pen, { get: (own, name): unknown => (name === 'ellipse' ? ellipse : Reflect.get(own, name, own)) });
      ringer(species, SCENE, 1)({ ...frame, bench: { ...frame.bench, pen } });
    });
    return at;
  };
  const before = rings('neon_tetra');
  expect(before).toHaveLength(3);
  renderer.step(0);
  for (let t = 0; t < 12; t += 0.2) renderer.step(t);
  expect(rings('neon_tetra')).not.toEqual(before);
  expect(rings('java_fern')).toHaveLength(1);
});
