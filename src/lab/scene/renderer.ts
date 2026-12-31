import { ANIMALS, PLANTS, type Species } from '../draw/catalogue.js';
import { TAU, disc, within, type Pen } from '../draw/pen.js';
import { camera, type Project, type Shot, type Spot3 } from './camera.js';
import { bubbling, canisterBody, heaterElement, type Bench } from './devices.js';
import { glass, ground, insideGlass, isNear, lampLight, lightBehind, nightfall, settled, shafts, type Footing, type Paint } from './layers.js';
import { drift } from './motion.js';
import { drawAnimal, surface } from './sprites.js';
import { bedHeight, type Animal, type Scene } from './scene.js';

export interface View {
  width: number;
  height: number;
  shot: Shot;
  footing: Footing;
  /** Device pixels to one of the picture's. */
  ratio: number;
}

/** A frame of the tank as it was just painted, for whatever is laid over it. */
export interface OverFrame {
  bench: Bench;
  time: number;
  /** Where an animal has swum to; null for one that is gone. */
  whereIs: (id: string) => Spot3 | null;
}

export type Over = (frame: OverFrame) => void;

/** How far a finger may land from an animal or a plant and still mean it, in pixels of the picture. */
export const REACH = 22;

/** How far a point is from an upright box; 0 within it. */
const fromBox = (x: number, y: number, [left, top, right, bottom]: readonly [number, number, number, number]): number => Math.hypot(Math.max(left - x, 0, x - right), Math.max(top - y, 0, y - bottom));

type LayerName = 'ground' | 'lightBehind' | 'back' | 'front' | 'glass' | 'lampLight' | 'shaftsA' | 'shaftsB' | 'night';

interface Layer {
  canvas: HTMLCanvasElement;
  of: string;
}

interface PlantSprite {
  canvas: HTMLCanvasElement;
  of: string;
  x: number;
  y: number;
  width: number;
  height: number;
  near: boolean;
  seed: number;
  sway: number;
}

interface Swimming extends Animal {
  /** Where it was seen before its place moved, fading to nothing. */
  lag: { x: number; y: number };
  face: number;
  lastX: number | null;
}

const forget = (canvas: HTMLCanvasElement): void => {
  canvas.width = canvas.height = 0;
};

const round = (value: number, step: number): number => Math.round(value / step) * step;

/** Seconds a fish takes to settle into a new place, and the dark to fall. */
const SETTLE = 0.9;
const DUSK = 0.7;

/**
 * Draws one tank on one canvas. What stands still is painted once onto layers
 * and painted again only when the part of the scene it shows has changed enough
 * to see; what lives is drawn every frame between them.
 */
export class TankRenderer {
  private readonly pen: Pen;
  private readonly layers = new Map<LayerName, Layer>();
  private readonly plants = new Map<string, PlantSprite>();
  private animals: Swimming[] = [];
  private time = 0;
  private dark: number | null = null;
  private isDark = false;
  /** Nothing is painted until a frame is drawn: before the first, and from a release to the next. */
  private isResting = true;
  private project: Project;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private scene: Scene,
    private view: View
  ) {
    this.pen = canvas.getContext('2d')!;
    this.project = camera(scene.box, view.shot);
    this.look(scene, view);
  }

  /** Shows another state of the tank, or the same one from elsewhere. */
  look(scene: Scene, view: View = this.view): void {
    if (view !== this.view) this.release();
    this.scene = scene;
    this.view = view;
    this.project = camera(scene.box, view.shot);
    const [width, height] = [Math.round(view.width * view.ratio), Math.round(view.height * view.ratio)];
    if (this.canvas.width !== width || this.canvas.height !== height) {
      this.canvas.width = width;
      this.canvas.height = height;
    }
    const before = new Map(this.animals.map((animal) => [animal.id, animal]));
    this.animals = scene.animals
      .map((animal): Swimming => {
        const was = before.get(animal.id);
        return {
          ...animal,
          lag: was ? { x: was.x + was.lag.x - animal.x, y: was.y + was.lag.y - animal.y } : { x: 0, y: 0 },
          face: was?.face ?? animal.facing,
          facing: was?.facing ?? animal.facing,
          lastX: was?.lastX ?? null,
        };
      })
      .sort((a, b) => b.z - a.z);
    if (!this.isResting) this.keepPlants();
  }

  /** The lamp out and the room dark. The first call sets it; the ones after fade there. */
  setDark(isDark: boolean): void {
    this.isDark = isDark;
    this.dark ??= isDark ? 1 : 0;
  }

  /** Gives back the memory of a tank nobody is looking at; the next frame paints it again. */
  release(): void {
    this.isResting = true;
    for (const { canvas } of [...this.layers.values(), ...this.plants.values()]) forget(canvas);
    this.layers.clear();
    this.plants.clear();
  }

  private bench(pen: Pen): Bench {
    const { inch } = this.view.shot;
    return { pen, at: this.project, inch, scene: this.scene, fine: inch >= 6 };
  }

  /** All that the painter of a layer reads off the scene, as finely as it shows. */
  private seenOf(name: LayerName): string {
    const { box, waterline, hardscape, plants, blooms, kit, mulm, bed } = this.scene;
    const level = round(waterline, 0.15).toFixed(2);
    const water = [level, round(blooms.greenWater, 1)];
    const ground = [box.width, box.height, box.depth, bed];
    const standing = (): unknown[] => [
      hardscape.map(({ type, x, y, z, seed, scale, flipped }) => [type, x, y, z, seed, scale, flipped]),
      plants.filter(({ form }) => form === 'carpet').map(({ species, x, z, seed, fullness }) => [species, x, z, seed, round(fullness, 0.1).toFixed(1)]),
    ];
    const seen: Record<LayerName, () => unknown[]> = {
      ground: () => [ground, water, kit.filter?.type],
      lightBehind: () => [ground, level],
      back: () => [ground, water, standing(), kit.filter?.type, Object.entries(kit.devices).flatMap(([device, fitted]) => (fitted ? [device] : []))],
      front: () => [ground, standing()],
      glass: () => [ground, water, round(blooms.film, blooms.film < 5 ? 0.5 : 2), round(mulm, 0.1), kit.filter, kit.lamp, kit.lid],
      lampLight: () => [ground, level],
      shaftsA: () => [ground, level],
      shaftsB: () => [ground, level],
      night: () => [ground, level],
    };
    return JSON.stringify(seen[name]());
  }

  private layer(name: LayerName, paint: Paint): HTMLCanvasElement {
    const of = this.seenOf(name);
    const kept = this.layers.get(name);
    if (kept?.of === of) return kept.canvas;
    const { width, height, ratio } = this.view;
    const { canvas, pen } = kept ? { canvas: kept.canvas, pen: kept.canvas.getContext('2d')! } : surface(width * ratio, height * ratio);
    pen.setTransform(1, 0, 0, 1, 0, 0);
    pen.clearRect(0, 0, canvas.width, canvas.height);
    within(pen, () => {
      pen.scale(ratio, ratio);
      pen.lineJoin = 'round';
      paint(this.bench(pen));
    });
    this.layers.set(name, { canvas, of });
    return canvas;
  }

  private keepPlants(): void {
    const { plants } = this.scene;
    const { ratio, shot } = this.view;
    const seen = new Set<string>();
    for (const plant of plants) {
      if (plant.form === 'carpet') continue;
      seen.add(plant.id);
      const [x, y, scale] = this.project(plant.x, plant.y, plant.z);
      const drawing = PLANTS[plant.species];
      const inch = (round(plant.height, 0.4) / drawing.height) * scale * shot.inch;
      const of = `${plant.species} ${plant.seed} ${inch.toFixed(2)} ${round(plant.fullness, 0.07).toFixed(2)}`;
      const was = this.plants.get(plant.id);
      const standing = { x, y, near: isNear(this.scene, plant) };
      if (was?.of === of) {
        Object.assign(was, standing);
        continue;
      }
      const [width, height] = [drawing.spread * inch * 1.1, drawing.height * inch * 1.2 + 6];
      if (was) forget(was.canvas);
      const { canvas, pen } = surface(width * ratio, height * ratio);
      pen.scale(ratio, ratio);
      pen.translate(width / 2, height - 4);
      drawing.draw(pen, inch, plant.seed, plant.fullness);
      this.plants.set(plant.id, { ...standing, canvas, of, width, height, seed: plant.seed, sway: drawing.sway });
    }
    for (const [id, { canvas }] of this.plants) {
      if (seen.has(id)) continue;
      forget(canvas);
      this.plants.delete(id);
    }
  }

  /** Moves the tank on to `time`, in seconds. */
  step(time: number): void {
    const passed = Math.max(0, Math.min(0.2, time - this.time));
    this.time = time;
    const goal = this.isDark ? 1 : 0;
    const dark = this.dark ?? goal;
    this.dark = dark + Math.sign(goal - dark) * Math.min(Math.abs(goal - dark), passed / DUSK);
    const { box } = this.scene;
    const settle = Math.exp((-passed * 3) / SETTLE);
    for (const animal of this.animals) {
      animal.lag.x *= settle;
      animal.lag.y *= settle;
      const x = animal.x + animal.lag.x + drift(animal, time, box)[0];
      if (animal.lastX !== null && Math.abs(x - animal.lastX) > 0.0015) animal.facing = x > animal.lastX ? 1 : -1;
      animal.face += (animal.facing - animal.face) * Math.min(1, passed * 2.8);
      animal.lastX = x;
    }
  }

  /** Puts out or lights the lamp, and puts every animal in its place, at once: for a tank that holds still, where no time passes to do it in. */
  settle(): void {
    this.dark = this.isDark ? 1 : 0;
    for (const animal of this.animals) animal.lag = { x: 0, y: 0 };
  }

  /** The species a finger at this place on the picture means: the nearest body within reach, one in front before one behind, and an animal before the leaves it swims among. */
  whoIsAt(x: number, y: number): Species | null {
    const { inch } = this.view.shot;
    const animals = this.animals.map((animal) => {
      const [px, py, scale] = this.project(...this.whereabouts(animal));
      const [, top, , bottom] = ANIMALS[animal.species].frame;
      const length = animal.length * inch * scale;
      const tall = Math.min(0.3, (bottom - top) / 2) * length;
      return { species: animal.species as Species, z: animal.z, away: fromBox(x, y, [px - length / 2, py - tall, px + length / 2, py + tall]) };
    });
    const plants = this.scene.plants.map((plant) => {
      const [px, py, scale] = this.project(plant.x, plant.y, plant.z);
      const { height, spread } = PLANTS[plant.species];
      const tall = plant.height * inch * scale;
      const half = (tall / height) * spread * 0.36;
      return { species: plant.species as Species, z: plant.z, away: fromBox(x, y, [px - half, py - tall * 0.9, px + half, py]) };
    });
    const nearest = (all: typeof animals): (typeof animals)[number] | null => all.reduce<(typeof animals)[number] | null>((a, b) => (b.away <= REACH && (!a || b.away < a.away || (b.away === a.away && b.z < a.z)) ? b : a), null);
    const [animal, plant] = [nearest(animals), nearest(plants)];
    if (!animal || !plant) return (animal ?? plant)?.species ?? null;
    return (animal.away <= plant.away + REACH / 3 ? animal : plant).species;
  }

  private whereIs(id: string): Spot3 | null {
    const animal = this.animals.find((one) => one.id === id);
    return animal ? this.whereabouts(animal) : null;
  }

  private whereabouts(animal: Swimming): Spot3 {
    const { scene, time } = this;
    const { box, waterline } = scene;
    const { lag, length, level, z } = animal;
    const [dx, dy] = drift(animal, time, box);
    const room = Math.max(0, box.width / 2 - length * 0.75);
    const x = Math.max(-room, Math.min(room, animal.x + lag.x + dx));
    return [x, level === 'bed' ? bedHeight(scene, x, z) + length * 0.16 : Math.min(waterline, animal.y + lag.y + dy), z];
  }

  /** Paints the frame, and lets `over` paint on top of it by the same camera. */
  draw(over?: Over): void {
    if (this.isResting) {
      this.isResting = false;
      this.keepPlants();
    }
    const { pen, scene, time } = this;
    const { width, height, ratio, footing, shot } = this.view;
    const dark = this.dark ?? 0;
    const lit = scene.kit.lamp ? 1 - dark : 0;
    const blit = (name: LayerName, paint: Paint, alpha = 1): void => {
      if (alpha <= 0) return;
      pen.globalAlpha = alpha;
      pen.drawImage(this.layer(name, paint), 0, 0, width, height);
      pen.globalAlpha = 1;
    };
    const bench = this.bench(pen);

    pen.setTransform(ratio, 0, 0, ratio, 0, 0);
    pen.clearRect(0, 0, width, height);
    blit('ground', ground(footing));
    blit('lightBehind', lightBehind(footing), lit);
    blit('back', settled(false));
    if (scene.kit.devices.heater) heaterElement(bench, scene.kit.devices.heater.running);
    this.drawPlants(false);
    this.drawAnimals(false);
    blit('front', settled(true));
    this.drawPlants(true);
    this.drawAnimals(true);
    this.drawBubbles();
    const swell = 0.5 + 0.5 * Math.sin(time * 0.35);
    if (shot.inch >= 6) {
      blit('shaftsA', shafts(0), lit * (0.35 + 0.65 * swell));
      blit('shaftsB', shafts(1), lit * (1 - 0.65 * swell));
    }
    blit('glass', glass);
    blit('night', nightfall, dark);
    blit('lampLight', lampLight, lit);
    if (dark > 0 && scene.kit.filter?.type === 'canister') this.dimCanister(bench, dark);
    over?.({ bench, time, whereIs: (id) => this.whereIs(id) });
  }

  private drawPlants(near: boolean): void {
    const { pen, time } = this;
    within(pen, () => {
      insideGlass(this.bench(pen));
      for (const plant of this.plants.values()) {
        if (plant.near !== near) continue;
        const lean = Math.sin(time * 0.7 + plant.seed) * plant.sway;
        within(pen, () => {
          pen.translate(plant.x, plant.y);
          pen.transform(1, 0, -lean, 1, 0, 0);
          pen.drawImage(plant.canvas, -plant.width / 2, 4 - plant.height, plant.width, plant.height);
        });
      }
    });
  }

  private drawAnimals(near: boolean): void {
    const { scene, time } = this;
    for (const animal of this.animals) {
      if (isNear(scene, animal) !== near) continue;
      const [px, py, scale] = this.project(...this.whereabouts(animal));
      const { face } = animal;
      drawAnimal(
        this.pen,
        animal.species,
        {
          x: px,
          y: py,
          length: animal.length * this.view.shot.inch * scale,
          facing: Math.abs(face) < 0.12 ? (face < 0 ? -0.12 : 0.12) : face,
          phase: (animal.seed % 628) / 100 + time * (6 + (animal.seed % 24) / 10),
          alpha: 1 - (animal.z / scene.box.depth) * 0.16,
        },
        this.view.ratio
      );
    }
  }

  private drawBubbles(): void {
    const { scene, pen, time, project } = this;
    const { inch } = this.view.shot;
    for (const { from, count } of bubbling(scene)) {
      for (let i = 0; i < count; i++) {
        const along = (time * 0.32 + i / count + i * 0.13) % 1;
        const rise = scene.waterline - from[1];
        const [x, y] = project(from[0] + Math.sin(along * 9 + i) * 0.35, from[1] + along * rise, from[2]);
        disc(pen, x, y, ((1 + (i % 3) * 0.5) * inch) / 11, 'rgba(255,255,255,.55)');
        pen.strokeStyle = 'rgba(120,180,196,.8)';
        pen.lineWidth = 0.6;
        pen.stroke();
      }
    }
  }

  private dimCanister(bench: Bench, dark: number): void {
    const { cx, base, top, radius } = canisterBody(bench);
    const { pen } = this;
    pen.fillStyle = `rgba(18,34,56,${0.46 * dark})`;
    pen.beginPath();
    pen.ellipse(cx, top, radius, radius * 0.2, 0, Math.PI, TAU);
    pen.lineTo(cx + radius, base - radius * 0.1);
    pen.ellipse(cx, base - radius * 0.1, radius, radius * 0.2, 0, 0, Math.PI);
    pen.closePath();
    pen.fill();
  }
}
