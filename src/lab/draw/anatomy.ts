import { ANGEL, BLADDER, CORY, FANTAIL, TETRA } from './animals.js';
import { ANIMALS, type AnimalSpecies } from './catalogue.js';
import { clearing } from './clearing.js';
import { TAU, disc, outline, radial, scatter, spline, within, type Pen, type Point } from './pen.js';

/** Where in an animal a harm is done. */
export type Organ = 'gills' | 'skin' | 'body' | 'reserve' | 'tail';

/** What the engine holds of an animal, each from 0 to 1, and where it is being harmed. */
export interface Levels {
  gut: number;
  reserve: number;
  /** What it has taken up at the gills, of what harms it. */
  load: number;
  /** How far built its next brood is; null for one that builds none. */
  brood: number | null;
  stain: Organ | null;
}

const BONE = 'rgba(58,110,138,.72)';
const STAIN = '#c01e5c';
const TAKEN = '#0b76a3';

/** Where an animal's insides lie, on the one-unit body it is drawn on. */
interface Anatomy {
  /** The gut from the mouth on, and how wide it is. */
  gut: readonly Point[];
  bore: number;
  /** A place among the reserve for two numbers from 0 to 1. */
  store: (u: number, v: number) => Point;
  grain: number;
  /** Where its eggs ripen: the place of one, by how many are before it. */
  eggs?: (i: number) => Point;
  gills: { x: number; y: number; tall: number };
  /** Its outside, traced: a fish's skin, a snail's shell. */
  skin: (pen: Pen) => void;
  bones?: (pen: Pen) => void;
}

const EGGS = 27;

/** How high one side of an outline, drawn from the snout to the tail, stands at `x`. */
function heightAt(side: readonly Point[], x: number): number {
  const next = Math.max(1, side.findIndex(([at]) => at <= x));
  const [a, b] = [side[next - 1]!, side[next]!];
  return a[1] + ((b[1] - a[1]) * (a[0] - x)) / (a[0] - b[0] || 1);
}

const GUT: readonly Point[] = [[0, 0.5], [-0.07, 0.54], [-0.125, 0.6], [-0.19, 0.62], [-0.26, 0.58], [-0.305, 0.66], [-0.26, 0.75], [-0.205, 0.77], [-0.23, 0.86], [-0.32, 0.88], [-0.395, 0.9]];

/** One plan for every fish, laid into its own outline from the gill back. */
function fishOf(body: readonly Point[], gill: number): Anatomy {
  const tail = body.findIndex(([x], i) => i > 0 && x === 0);
  const [back, belly] = [body.slice(0, tail + 1), [body[0]!, ...body.slice(tail + 1).reverse()]];
  const top = (x: number): number => heightAt(back, x);
  const foot = (x: number): number => heightAt(belly, x);
  const spine = (x: number): number => top(x) + (foot(x) - top(x)) * 0.36;
  const inside = (x: number, v: number): Point => [x, spine(x) + (foot(x) - spine(x)) * v];
  const depth = foot(0.55) - top(0.55);
  const stout = Math.min(1.7, Math.max(1, depth / 0.27));
  return {
    gut: GUT.map(([along, v]) => inside(gill + along, v)),
    bore: 0.024 * stout,
    store: (u, v) => inside(gill - 0.05 - u * 0.37, 0.74 + v * 0.2),
    grain: 0.0075 * stout,
    eggs: (i) => inside(0.46 - (i % 9) * 0.0145 * stout + (Math.floor(i / 9) % 2) * 0.007, 0.26 + Math.floor(i / 9) * 0.085),
    gills: { x: gill + 0.03, y: (spine(gill) + foot(gill)) / 2 - depth * 0.05, tall: (foot(gill) - spine(gill)) * 0.62 },
    skin: (pen) => outline(pen, body),
    bones: (pen): void => {
      pen.strokeStyle = BONE;
      pen.lineCap = 'round';
      const joints = 34;
      for (let i = 0; i < joints; i++) {
        const u = i / (joints - 1);
        const x = gill * (1 - u) + 0.01;
        const y = spine(x);
        const [up, down] = [(y - top(x)) * 0.72, (foot(x) - y) * 0.72];
        pen.lineWidth = 0.0034 * stout ** 0.5;
        pen.beginPath();
        pen.moveTo(x, y);
        pen.lineTo(x - 0.03, y - up * (u < 0.08 ? 0.6 : 1));
        if (u > 0.5) {
          pen.moveTo(x, y);
          pen.lineTo(x - 0.026, y + down);
        } else if (i > 2) {
          pen.moveTo(x, y);
          pen.quadraticCurveTo(x - 0.012, y + down * 0.6, x - 0.05, y + down * 1.05);
        }
        pen.stroke();
      }
      pen.lineWidth = 0.011 * stout ** 0.5;
      pen.setLineDash([0.009, 0.011]);
      pen.lineCap = 'butt';
      pen.beginPath();
      for (let x = gill; x >= 0; x -= 0.05) pen.lineTo(x, spine(x));
      pen.stroke();
      pen.setLineDash([]);
      for (const [x, wide] of [[gill - 0.19, 0.06], [gill - 0.3, 0.055]] as const) {
        const [, y] = inside(x, 0.2);
        const tall = Math.min(0.06, depth * 0.12);
        pen.fillStyle = radial(pen, [x + 0.012, y - 0.012], wide, [[0, 'rgba(255,255,255,.98)'], [0.6, 'rgba(222,236,242,.95)'], [1, 'rgba(150,186,202,.9)']]);
        pen.beginPath();
        pen.ellipse(x, y, wide, tall, 0.04, 0, TAU);
        pen.fill();
        pen.lineWidth = 0.002;
        pen.stroke();
      }
    },
  };
}

const SHRIMP: Anatomy = {
  gut: [[0.93, 0.01], [0.86, -0.05], [0.76, -0.075], [0.62, -0.08], [0.46, -0.075], [0.32, -0.045], [0.2, 0.005], [0.1, 0.07], [0.02, 0.125]],
  bore: 0.03,
  store: (u, v) => [0.7 + u * 0.17, -0.055 + v * 0.07 + Math.abs(u - 0.5) * 0.02],
  grain: 0.011,
  gills: { x: 0.8, y: 0.055, tall: 0.07 },
  skin: (pen) => {
    pen.beginPath();
    spline(pen, [[1.06, -0.05], [0.92, -0.1], [0.76, -0.14], [0.6, -0.13], [0.42, -0.125], [0.26, -0.09], [0.12, -0.03], [0.02, 0.05], [-0.06, 0.1]]);
  },
};

const coil = (cx: number, cy: number, r: number, turns: number): Point[] =>
  Array.from({ length: 15 }, (_, i) => {
    const along = i / 14;
    const angle = 0.6 - along * turns * TAU;
    return [cx + Math.cos(angle) * r * (1 - along * 0.8), cy + Math.sin(angle) * r * (1 - along * 0.8)];
  });

const NERITE: Anatomy = {
  gut: [[0.93, 0.24], [0.84, 0.19], ...coil(0.5, 0.02, 0.25, 1.1)],
  bore: 0.036,
  store: (u, v) => [0.48 + Math.cos(u * TAU) * 0.1 * Math.sqrt(v), -0.04 + Math.sin(u * TAU) * 0.1 * Math.sqrt(v)],
  grain: 0.014,
  gills: { x: 0.72, y: 0.09, tall: 0.09 },
  skin: (pen) => {
    pen.beginPath();
    pen.arc(0.48, -0.02, 0.3, 0, TAU);
  },
};

const PEST_SNAIL: Anatomy = {
  gut: [[0.93, 0.24], [0.84, 0.14], ...coil(0.58, 0, 0.15, 1), [0.42, 0], [0.32, 0]],
  bore: 0.034,
  store: (u, v) => [0.12 + u * 0.3, 0.005 + (v - 0.5) * 0.2 * (0.35 + u)],
  grain: 0.013,
  gills: { x: 0.79, y: 0.04, tall: 0.08 },
  skin: (pen) => outline(pen, BLADDER),
};

const ANATOMY: Record<AnimalSpecies, Anatomy> = {
  neon_tetra: fishOf(TETRA, 0.79),
  betta: fishOf(FANTAIL, 0.77),
  guppy: fishOf(FANTAIL, 0.77),
  corydoras: fishOf(CORY, 0.77),
  angelfish: fishOf(ANGEL, 0.75),
  pest_snail: PEST_SNAIL,
  nerite: NERITE,
  cherry_shrimp: SHRIMP,
  amano_shrimp: SHRIMP,
};

function lengthOf(points: readonly Point[]): number {
  return points.slice(1).reduce((sum, [x, y], i) => sum + Math.hypot(x - points[i]![0], y - points[i]![1]), 0);
}

/** A stain spreading from a place, on what is drawn already and nothing round it. */
function bleed(pen: Pen, [x, y]: Point, r: number): void {
  within(pen, () => {
    pen.globalCompositeOperation = 'source-atop';
    disc(pen, x, y, r, radial(pen, [x, y], r, [[0, 'rgba(192,30,92,.55)'], [1, 'rgba(192,30,92,0)']]));
  });
}

function drawGut(pen: Pen, { gut, bore }: Anatomy, full: number): void {
  const tube = (color: string, width: number): void => {
    pen.beginPath();
    spline(pen, gut);
    pen.strokeStyle = color;
    pen.lineWidth = width;
    pen.stroke();
  };
  pen.lineCap = 'round';
  tube('rgba(120,90,40,.55)', bore * 1.2);
  tube('rgba(250,240,218,.96)', bore);
  if (full <= 0) return;
  pen.setLineDash([lengthOf(gut) * 1.04 * Math.min(1, full), 9]);
  tube('#c28f33', bore * 0.68);
  pen.setLineDash([]);
}

const GRAINS = 48;

function drawReserve(pen: Pen, { store, grain }: Anatomy, full: number, isStained: boolean): void {
  if (isStained) bleed(pen, store(0.5, 0.5), 0.26);
  scatter(GRAINS, 3, (next, i) => {
    const [x, y] = store(next(), next());
    const r = grain * (0.7 + next() * 0.7);
    if (i < GRAINS * full) disc(pen, x, y, r, radial(pen, [x, y], r, [[0, '#fff0b8'], [1, 'rgba(224,166,54,.95)']]));
    pen.beginPath();
    pen.arc(x, y, r, 0, TAU);
    pen.strokeStyle = isStained ? STAIN : 'rgba(176,120,30,.6)';
    pen.lineWidth = grain * 0.2;
    pen.stroke();
  });
}

function drawEggs(pen: Pen, eggs: (i: number) => Point, r: number, built: number): void {
  for (let i = 0; i < EGGS; i++) {
    const [x, y] = eggs(i);
    disc(pen, x, y, r, i < EGGS * built ? '#d98a4e' : 'rgba(255,255,255,.75)');
    pen.strokeStyle = 'rgba(160,96,50,.8)';
    pen.lineWidth = r * 0.28;
    pen.stroke();
  }
}

/** Four arches with their filaments, blue from the foot up as far as what they have let in stands to harm. */
function drawGills(pen: Pen, { gills: { x, y, tall } }: Anatomy, load: number, isStained: boolean): void {
  if (isStained) bleed(pen, [x - 0.03, y], tall * 1.6);
  const filaments = 13;
  const wide = tall * 0.15;
  pen.lineCap = 'round';
  for (let arch = 0; arch < 4; arch++) {
    const from = x - arch * wide;
    pen.strokeStyle = isStained ? STAIN : BONE;
    pen.lineWidth = tall * 0.055;
    pen.beginPath();
    pen.moveTo(from, y - tall / 2);
    pen.quadraticCurveTo(from - tall * 0.24, y, from + tall * 0.03, y + tall / 2);
    pen.stroke();
    pen.lineWidth = tall * 0.022;
    for (let i = 0; i < filaments; i++) {
      const down = i / (filaments - 1);
      const at = from - tall * 0.12 * 4 * down * (1 - down);
      pen.strokeStyle = isStained ? STAIN : 1 - down < load ? TAKEN : BONE;
      pen.beginPath();
      pen.moveTo(at, y + (down - 0.5) * tall);
      pen.lineTo(at - wide * 0.8, y + (down - 0.48) * tall);
      pen.stroke();
    }
  }
}

/** Dyes what is drawn already, from one side of the body to the other, and nothing round it. */
function dye(pen: Pen, [from, to]: readonly [number, number], strength: number): void {
  within(pen, () => {
    pen.globalCompositeOperation = 'source-atop';
    pen.fillStyle = `rgba(192,30,92,${strength})`;
    pen.fillRect(from, -2, to - from, 4);
  });
}

/** An animal cleared to glass, facing right on its one-unit body, with what the engine holds of it drawn inside at its level and the part being harmed stained. */
export function drawCleared(pen: Pen, species: AnimalSpecies, { gut, reserve, load, brood, stain }: Levels): void {
  const own = ANATOMY[species];
  ANIMALS[species].draw(clearing(pen), 'whole');
  if (stain === 'body') dye(pen, [-2, 3], 0.36);
  if (stain === 'tail') dye(pen, [-2, 0.02], 0.55);
  own.bones?.(pen);
  drawGut(pen, own, gut);
  drawReserve(pen, own, reserve, stain === 'reserve');
  if (brood !== null && own.eggs) drawEggs(pen, own.eggs, own.grain * 0.8, brood);
  drawGills(pen, own, load, stain === 'gills');
  within(pen, () => {
    own.skin(pen);
    pen.lineJoin = 'round';
    if (stain === 'skin') {
      pen.strokeStyle = 'rgba(192,30,92,.3)';
      pen.lineWidth = 0.034;
      pen.stroke();
    }
    pen.strokeStyle = stain === 'skin' ? STAIN : 'rgba(58,110,138,.75)';
    pen.lineWidth = stain === 'skin' ? 0.01 : 0.006;
    pen.stroke();
  });
}
