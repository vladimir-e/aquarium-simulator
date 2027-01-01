// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SimulationState } from '../../index.js';
import { PRESETS, openPreset } from '../../presets/index.js';
import { ANIMALS } from '../draw/catalogue.js';
import { awayFrom } from '../draw/pen.js';
import { DEVICE_IDS } from '../hands/devices.js';
import { PICTURE, plateShot } from '../plate/shot.js';
import { fishOf, tankOf, testPen, type TestPen } from '../testing.js';
import { camera, type Spot3 } from './camera.js';
import { REACH, TankRenderer, type View } from './renderer.js';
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

  type Swimmer = Scene['animals'][number];
  const [neon, angel] = (['neon_tetra', 'angelfish'] as const).map((species) => SCENE.animals.find((one) => one.species === species)!) as [Swimmer, Swimmer];
  const fern = { ...SCENE.plants.find(({ species }) => species === 'java_fern')!, x: 0 };
  const [NEAR, FAR] = [SCENE.box.depth * 0.2, SCENE.box.depth * 0.7];
  const level = SCENE.waterline / 2;
  const swimming = (one: Swimmer, z: number, x = 0): Swimmer => ({ ...one, id: `${one.species}-${x}-${z}`, x, y: level, z });

  /** A tank of these alone, and where on the picture the middle of each animal is. */
  function kept(animals: Swimmer[], plants: Planted[] = []): { renderer: TankRenderer; at: (one: Swimmer) => readonly [number, number] } {
    const { renderer } = show({ ...SCENE, animals, plants });
    let spots = new Map<string, Spot3>();
    renderer.draw(({ whereIs }) => void (spots = new Map(animals.map(({ id }) => [id, whereIs(id)!]))));
    return { renderer, at: ({ id }) => project(...spots.get(id)!).slice(0, 2) as [number, number] };
  }

  it('means the one in front of two it lands on, however small', () => {
    for (const [front, back] of [[neon, angel], [angel, neon]] as const) {
      const [near, far] = [swimming(front, NEAR), swimming(back, FAR)];
      const { renderer, at } = kept([far, near]);
      expect(renderer.whoIsAt(...at(near))).toBe(front.species);
    }
  });

  it('means a small one seen past the edge of a large one’s body in front of it', () => {
    const large = swimming(angel, NEAR);
    const { renderer, at } = kept([large]);
    const [x, y] = at(large);
    const scale = project(0, level, NEAR)[2] * viewOf(TANK).shot.inch;
    const corner = [x + angel.length * scale * 0.42 * angel.facing, y + angel.length * scale * 0.28] as const;
    expect(renderer.whoIsAt(...corner)).toBe('angelfish');
    const [dx, dy, far] = project(0, level, FAR);
    const small = swimming({ ...neon, y: level }, FAR, (corner[0] - dx) / (far * viewOf(TANK).shot.inch));
    const beside = kept([large, { ...small, y: level - (corner[1] - dy) / (far * viewOf(TANK).shot.inch) }]);
    expect(beside.renderer.whoIsAt(...beside.at({ ...small }))).toBe('neon_tetra');
  });

  it('means a fish before the plant it swims by, a little nearer or not, and the plant where it is clearly the nearer', () => {
    const fish = swimming(neon, NEAR);
    const { renderer, at } = kept([fish], [{ ...fern, z: FAR, y: level - fern.height / 2 }]);
    const [x, y] = at(fish);
    expect(renderer.whoIsAt(x, y)).toBe('neon_tetra');
    const half = (neon.length * project(0, level, NEAR)[2] * viewOf(TANK).shot.inch) / 2;
    expect(renderer.whoIsAt(x, y - half * 0.3 - REACH / 4)).toBe('neon_tetra');
    expect(renderer.whoIsAt(x, y - half * 0.3 - REACH * 0.8)).toBe('java_fern');
  });

  it('means every animal of a crowd by the middle of its body, but for those another swims in front of there', () => {
    const { state } = openPreset('overcrowded');
    const scene = layScene(state);
    const view = viewOf(state);
    const at = camera(scene.box, view.shot);
    const renderer = new TankRenderer(document.createElement('canvas'), scene, view);
    const spots = new Map<string, Spot3>();
    renderer.draw(({ whereIs }) => scene.animals.forEach(({ id }) => spots.set(id, whereIs(id)!)));
    for (const { id, species, z } of scene.animals) {
      const [x, y] = at(...spots.get(id)!);
      const picked = renderer.whoIsAt(x, y);
      if (picked === species) continue;
      const covers = scene.animals.some((other) => {
        const [ox, oy, scale] = at(...spots.get(other.id)!);
        const [across, up] = [(x - ox) / (other.length * view.shot.inch * scale), (y - oy) / (other.length * view.shot.inch * scale)];
        return other.species === picked && other.z < z && awayFrom([other.facing * across + 0.5, up], ANIMALS[other.species].body) === 0;
      });
      expect([id, picked, covers]).toEqual([id, picked, true]);
    }
  });

  it('means nobody past its reach, and a plant within it', () => {
    expect(show().renderer.whoIsAt(2, 2)).toBeNull();
    const [lone] = SCENE.plants;
    const only = show({ ...SCENE, animals: [], plants: [lone!] });
    const [px, py] = project(lone!.x, lone!.y, lone!.z);
    expect(only.renderer.whoIsAt(px, py + REACH - 1)).toBe(lone!.species);
    expect(only.renderer.whoIsAt(px, py + REACH + 1)).toBeNull();
  });
});
