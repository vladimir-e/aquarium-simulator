import {
  ANGEL,
  ANGEL_BARS,
  ANGEL_FEELERS,
  ANGEL_FINS,
  BLADDER,
  CORY,
  CORY_BARBELS,
  CORY_FINS,
  FANTAIL,
  FANTAIL_FINS,
  NEON_BLUE,
  NEON_RED,
  SNAIL_FOOT,
  TETRA,
  TETRA_FINS,
  curve,
  eye,
  fin,

  type FinShape,
} from './animals.js';
import type { AnimalSpecies } from './catalogue.js';
import { TAU, disc, linear, outline, polyline, radial, scatter, spline, within, type Pen, type Point } from './pen.js';

/** Where in an animal a harm is done. */
export type Organ = 'gills' | 'skin' | 'body' | 'reserve' | 'tail';

/** What of an animal can be pointed at. */
export type Part = Organ | 'gut' | 'brood';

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

const bone = (alpha: number): string => `rgba(58,110,138,${alpha})`;
const stained = (alpha: number): string => `rgba(192,30,92,${alpha})`;
const BONE = bone(0.72);
const STAIN = '#c01e5c';
const TAKEN = '#0b76a3';
const MEMBRANE = 'rgba(178,208,222,.4)';
const RAY = bone(0.52);

type Trace = (pen: Pen) => void;

/** An animal as it lies cleared, on the one-unit body it is drawn on. */
interface Anatomy {
  /** Its outside, traced: a fish's skin, a snail's shell. */
  skin: Trace;
  /** The top and the foot of that. */
  tall: readonly [top: number, foot: number];
  /** What stands behind the glass of its body, and what lies over it. */
  behind: Trace;
  over: Trace;
  /** What clearing leaves of its living colours, drawn within the skin. */
  livery?: Trace;
  bones?: Trace;
  /** The gut from the mouth on, and how wide it is. */
  gut: readonly Point[];
  bore: number;
  /** A place among the reserve for two numbers from 0 to 1. */
  store: (u: number, v: number) => Point;
  grain: number;
  /** Where its eggs ripen: the place of one, by how many are before it. */
  eggs?: (i: number) => Point;
  gills: { x: number; y: number; tall: number };
  spots: Record<Part, Point>;
}

const EGGS = 27;

/** How high one side of an outline, drawn from the snout to the tail, stands at `x`. */
function heightAt(side: readonly Point[], x: number): number {
  const next = Math.max(1, side.findIndex(([at]) => at <= x));
  const [a, b] = [side[next - 1]!, side[next]!];
  return a[1] + ((b[1] - a[1]) * (a[0] - x)) / (a[0] - b[0] || 1);
}

const GUT: readonly Point[] = [[0, 0.5], [-0.07, 0.54], [-0.125, 0.6], [-0.19, 0.62], [-0.26, 0.58], [-0.305, 0.66], [-0.26, 0.75], [-0.205, 0.77], [-0.23, 0.86], [-0.32, 0.88], [-0.395, 0.9]];

/** The bones of a head, as shares of the way from the gill to the snout and from the back to the belly. */
const SKULL: readonly (readonly Point[])[] = [
  [[0.93, 0.42], [0.67, 0.24], [0.3, 0.17], [0, 0.17]],
  [[0.9, 0.62], [0.67, 0.72], [0.4, 0.82], [0.14, 0.93]],
  [[0.24, 0.24], [0.21, 0.52], [0.3, 0.8]],
  [[0, 0.14], [-0.17, 0.46], [-0.11, 0.8], [0.1, 0.94]],
];

interface FishPlan {
  body: readonly Point[];
  gill: number;
  eye: readonly [x: number, y: number, r: number];
  fins: readonly (readonly [shape: FinShape, rays: number])[];
  over: readonly [shape: FinShape, rays: number];
  livery: Trace;
  behind?: Trace;
}

const JOINTS = 36;

/** One plan for every fish, laid into its own outline from the gill back. */
function fishOf({ body, gill, eye: [eyeX, eyeY, eyeR], fins, over, livery, behind }: FishPlan): Anatomy {
  const tail = body.findIndex(([x], i) => i > 0 && x === 0);
  const [back, belly] = [body.slice(0, tail + 1), [body[0]!, ...body.slice(tail + 1).reverse()]];
  const top = (x: number): number => heightAt(back, x);
  const foot = (x: number): number => heightAt(belly, x);
  const spine = (x: number): number => top(x) + (foot(x) - top(x)) * 0.36;
  const under = (x: number, v: number): Point => [x, spine(x) + (foot(x) - spine(x)) * v];
  const depth = foot(0.55) - top(0.55);
  const stout = Math.min(1.7, Math.max(1, depth / 0.27));
  const inHead = ([along, down]: Point): Point => {
    const x = gill + along * (1 - gill);
    return [x, top(x) + (foot(x) - top(x)) * down];
  };
  const store: Anatomy['store'] = (u, v) => under(gill - 0.05 - u * 0.36, 0.76 + v * 0.2 - Math.abs(u - 0.45) * 0.12);
  const eggs = (i: number): Point => under(0.46 - (i % 9) * 0.0145 * stout + (Math.floor(i / 9) % 2) * 0.007, 0.26 + Math.floor(i / 9) * 0.085);
  const gills = { x: gill + 0.03, y: (spine(gill) + foot(gill)) / 2 - depth * 0.05, tall: (foot(gill) - spine(gill)) * 0.62 };
  const gut = GUT.map(([along, v]) => under(gill + along, v));
  return {
    skin: (pen) => outline(pen, body),
    tall: [Math.min(...body.map(([, y]) => y)), Math.max(...body.map(([, y]) => y))],
    behind: (pen): void => {
      behind?.(pen);
      for (const [shape, rays] of fins) fin(pen, shape, MEMBRANE, rays > 0 ? RAY : undefined, rays, 0.003);
    },
    over: (pen): void => {
      fin(pen, over[0], 'rgba(205,226,236,.55)', RAY, over[1], 0.0026);
      eye(pen, eyeX, eyeY, eyeR, '#d5eef6');
    },
    livery,
    gut,
    bore: 0.024 * stout,
    store,
    grain: 0.0078 * stout,
    eggs,
    gills,
    spots: {
      gills: [gills.x - gills.tall * 0.3, gills.y],
      skin: [0.22, top(0.22)],
      body: [0.3, spine(0.3)],
      reserve: store(0.68, 0.45),
      tail: [-0.1, 0],
      gut: gut[2]!,
      brood: eggs(13),
    },
    bones: (pen): void => {
      pen.strokeStyle = BONE;
      pen.lineCap = 'round';
      const thin = 0.0032 * stout ** 0.5;
      for (let i = 0; i < JOINTS; i++) {
        const u = i / (JOINTS - 1);
        const x = gill * (1 - u) + 0.006;
        const y = spine(x);
        const [up, down] = [(y - top(x)) * 0.72, (foot(x) - y) * 0.72];
        pen.lineWidth = thin;
        pen.beginPath();
        pen.moveTo(x, y);
        pen.lineTo(x - 0.034, y - up * (u < 0.1 ? 0.62 : 1));
        if (u > 0.46) {
          pen.moveTo(x, y);
          pen.lineTo(x - 0.03, y + down);
        } else if (i > 2) {
          pen.moveTo(x, y);
          pen.quadraticCurveTo(x - 0.01, y + down * 0.62, x - 0.052, y + down * (1.18 - Math.abs(u - 0.2)));
        }
        pen.stroke();
        const [wide, tall] = [0.0088 * (1 - u * 0.4), 0.0082 * stout ** 0.6 * (1 - u * 0.45)];
        pen.fillStyle = bone(0.92);
        pen.beginPath();
        for (const [dx, dy] of [[-wide, -tall], [wide, -tall], [wide * 0.5, 0], [wide, tall], [-wide, tall], [-wide * 0.5, 0]] as const) pen.lineTo(x + dx, y + dy);
        pen.fill();
      }
      pen.lineWidth = thin * 1.15;
      for (const line of SKULL) {
        pen.beginPath();
        spline(pen, line.map(inHead));
        pen.stroke();
      }
      for (const [x, wide] of [[gill - 0.19, 0.062], [gill - 0.305, 0.062]] as const) {
        const [, y] = under(x, 0.2);
        const tall = Math.min(0.06, depth * 0.122);
        pen.fillStyle = radial(pen, [x + 0.012, y - 0.012], wide, [[0, 'rgba(255,255,255,.98)'], [0.6, 'rgba(222,236,242,.95)'], [1, 'rgba(150,186,202,.9)']]);
        pen.beginPath();
        pen.ellipse(x, y, wide, tall, 0.04, 0, TAU);
        pen.fill();
        pen.strokeStyle = bone(0.5);
        pen.lineWidth = 0.002;
        pen.stroke();
      }
    },
  };
}

/** A colour left in the glass over one of the shapes it had. */
function ghost(pen: Pen, shape: readonly Point[], fill: string | CanvasGradient, alpha: number): void {
  within(pen, () => {
    pen.globalAlpha = alpha;
    pen.fillStyle = fill;
    outline(pen, shape);
    pen.fill();
  });
}

/** A fantail's colour as it lies in its long fins, strongest at the root. */
function tinted(pen: Pen, shapes: readonly FinShape[], [root, middle, edge]: readonly [string, string, string]): void {
  within(pen, () => {
    pen.globalAlpha = 0.3;
    for (const shape of shapes) fin(pen, shape, linear(pen, [0.05, 0], [-0.7, 0], [[0, root], [0.4, middle], [0.82, middle], [1, edge]]));
  });
}

const blots = (pen: Pen, marks: readonly (readonly [x: number, y: number, wide: number, high: number, colour: string])[]): void => {
  for (const [x, y, wide, high, colour] of marks) {
    pen.fillStyle = colour;
    pen.beginPath();
    pen.ellipse(x, y, wide, high, 0, 0, TAU);
    pen.fill();
  }
};

const FANTAIL_EYE = [0.9, -0.022, 0.043] as const;

const NEON = fishOf({
  body: TETRA,
  gill: 0.79,
  eye: [0.905, -0.018, 0.043],
  fins: [[TETRA_FINS.tail, 20], [TETRA_FINS.dorsal, 10], [TETRA_FINS.adipose, 0], [TETRA_FINS.anal, 18], [TETRA_FINS.pelvic, 7]],
  over: [TETRA_FINS.pectoral, 6],
  livery: (pen): void => {
    ghost(pen, NEON_BLUE, linear(pen, [0.9, 0], [0.1, 0], [[0, '#37d9f5'], [0.4, '#12b7ee'], [1, '#2a86ea']]), 0.42);
    ghost(pen, NEON_RED, '#e3342f', 0.13);
  },
});

const GUPPY = fishOf({
  body: FANTAIL,
  gill: 0.77,
  eye: FANTAIL_EYE,
  behind: (pen): void => {
    tinted(pen, [FANTAIL_FINS.tail, FANTAIL_FINS.dorsal], ['#f2542b', '#ff8a1f', '#2f63d8']);
    scatter(20, 5, (next) => {
      const x = -0.2 - next() * 0.42;
      blots(pen, [[x, (next() - 0.5) * (0.2 - x * 0.62), 0.018, 0.011, bone(0.24)]]);
    });
  },
  fins: [[FANTAIL_FINS.tail, 28], [FANTAIL_FINS.dorsal, 10], [FANTAIL_FINS.anal, 5]],
  over: [FANTAIL_FINS.pectoral, 5],
  livery: (pen) => blots(pen, [[0.36, -0.01, 0.09, 0.05, 'rgba(232,73,44,.13)'], [0.15, 0.02, 0.09, 0.045, 'rgba(47,99,216,.15)'], [0.56, -0.04, 0.04, 0.026, 'rgba(27,34,48,.16)']]),
});

const BETTA = fishOf({
  body: FANTAIL,
  gill: 0.77,
  eye: FANTAIL_EYE,
  behind: (pen) => tinted(pen, [FANTAIL_FINS.tail, FANTAIL_FINS.longDorsal, FANTAIL_FINS.longAnal], ['#8a2fb0', '#3b49c9', '#1f9fd0']),
  fins: [[FANTAIL_FINS.tail, 28], [FANTAIL_FINS.longDorsal, 14], [FANTAIL_FINS.longAnal, 18]],
  over: [FANTAIL_FINS.pectoral, 5],
  livery: (pen) => ghost(pen, FANTAIL, '#4c56b8', 0.12),
});

const CORYDORAS = fishOf({
  body: CORY,
  gill: 0.77,
  eye: [0.865, -0.075, 0.036],
  behind: (pen): void => {
    pen.lineCap = 'round';
    pen.strokeStyle = bone(0.45);
    pen.lineWidth = 0.011;
    for (const barbel of CORY_BARBELS) curve(pen, ...barbel);
  },
  fins: [[CORY_FINS.tail, 16], [CORY_FINS.dorsal, 9], [CORY_FINS.adipose, 0], [CORY_FINS.anal, 6]],
  over: [CORY_FINS.pectoral, 7],
  livery: (pen) => scatter(40, 9, (next) => blots(pen, [[next() * 0.8, -0.2 + next() * 0.2, 0.014 + next() * 0.014, 0.012, 'rgba(70,66,44,.13)']])),
});

const ANGELFISH = fishOf({
  body: ANGEL,
  gill: 0.75,
  eye: [0.875, -0.035, 0.048],
  behind: (pen): void => {
    pen.lineCap = 'round';
    pen.strokeStyle = MEMBRANE;
    pen.lineWidth = 0.02;
    for (const feeler of ANGEL_FEELERS) curve(pen, ...feeler);
    pen.strokeStyle = bone(0.6);
    pen.lineWidth = 0.005;
    for (const feeler of ANGEL_FEELERS) curve(pen, ...feeler);
  },
  fins: [[ANGEL_FINS.dorsal, 22], [ANGEL_FINS.anal, 22], [ANGEL_FINS.tail, 16]],
  over: [ANGEL_FINS.pectoral, 7],
  livery: (pen): void => {
    pen.fillStyle = radial(pen, [0.72, -0.3], 0.4, [[0, 'rgba(214,176,92,.22)'], [1, 'rgba(214,176,92,0)']]);
    pen.fillRect(0, -0.6, 1.1, 1);
  },
});

/** The bars run on into the fins, past the skin that holds the rest of its colours. */
const BARRED: Anatomy = {
  ...ANGELFISH,
  behind: (pen): void => {
    ANGELFISH.behind(pen);
    for (const bar of ANGEL_BARS) ghost(pen, bar, '#2c4a5c', 0.26);
  },
};

/** The back of a shrimp from behind its shield to its tail, and the edge of each segment under it. */
const RINGS: readonly (readonly [top: Point, foot: Point])[] = [
  [[0.6, -0.135], [0.63, 0.085]],
  [[0.485, -0.135], [0.52, 0.108]],
  [[0.37, -0.117], [0.405, 0.12]],
  [[0.262, -0.08], [0.295, 0.133]],
  [[0.166, -0.03], [0.2, 0.15]],
  [[0.085, 0.032], [0.12, 0.168]],
  [[0.015, 0.092], [0.045, 0.165]],
];

const SHIELD: readonly Point[] = [[0.6, -0.135], [0.76, -0.14], [0.9, -0.108], [0.985, -0.075], [1.0, -0.02], [0.955, 0.045], [0.84, 0.096], [0.7, 0.105], [0.63, 0.085]];

/** All of a shrimp's shell in one line: the shield, the scalloped foot of its segments, and its back. */
const shell: Trace = (pen) => {
  pen.beginPath();
  spline(pen, SHIELD);
  for (const [i, [, [x, y]]] of RINGS.entries()) {
    if (i === 0) continue;
    const [px, py] = RINGS[i - 1]![1];
    pen.quadraticCurveTo((px + x) / 2 - 0.012, (py + y) / 2 + 0.052, x, y);
  }
  spline(pen, [...RINGS].reverse().map(([top]) => top), { move: false });
  pen.closePath();
};

const LEGS = [0, 1, 2, 3, 4] as const;

const shrimpOf = (livery: Trace): Anatomy => ({
  skin: shell,
  tall: [-0.14, 0.17],
  behind: (pen): void => {
    pen.lineCap = 'round';
    pen.lineJoin = 'round';
    const limb = (points: readonly Point[], width: number, alpha: number): void => {
      pen.beginPath();
      spline(pen, points);
      pen.strokeStyle = bone(alpha);
      pen.lineWidth = width;
      pen.stroke();
    };
    limb([[0.98, -0.045], [1.16, -0.2], [1.33, -0.2], [1.42, -0.02]], 0.005, 0.6);
    limb([[0.98, -0.03], [1.18, -0.1], [1.33, -0.03], [1.41, 0.13]], 0.005, 0.6);
    limb([[0.98, -0.06], [1.08, -0.18], [1.16, -0.33]], 0.004, 0.5);
    fin(pen, [[[1, -0.045], [1, -0.005]], [[1.07, -0.04], [1.1, -0.01], [1.05, 0.01]]], MEMBRANE, RAY, 4, 0.003);
    for (const i of LEGS) {
      const x = 0.88 - i * 0.056;
      const leg: Point[] = [[x, 0.075], [x + 0.045 - i * 0.012, 0.15], [x + 0.012 - i * 0.02, 0.2], [x - 0.012 - i * 0.026, 0.276]];
      polyline(pen, leg);
      pen.strokeStyle = MEMBRANE;
      pen.lineWidth = 0.017;
      pen.stroke();
      pen.strokeStyle = bone(0.7);
      pen.lineWidth = 0.0045;
      pen.stroke();
      for (const [jx, jy] of leg.slice(1, 3)) disc(pen, jx, jy, 0.0058, bone(0.85));
    }
    for (const [, [x, y]] of RINGS.slice(0, 5)) fin(pen, [[[x - 0.03, y + 0.004], [x - 0.066, y + 0.012]], [[x - 0.044, y + 0.062], [x - 0.082, y + 0.088], [x - 0.092, y + 0.05]]], MEMBRANE, RAY, 3, 0.0028);
    fin(pen, [[[0.05, 0.165], [0.02, 0.148]], [[0.0, 0.215], [-0.08, 0.255], [-0.14, 0.24], [-0.08, 0.186]]], MEMBRANE, RAY, 7, 0.003);
    fin(pen, [[[0.02, 0.108], [0.03, 0.138]], [[-0.07, 0.076], [-0.17, 0.086], [-0.19, 0.118], [-0.09, 0.138]]], MEMBRANE, RAY, 7, 0.003);
    fin(pen, [[[0.03, 0.118], [0.035, 0.152]], [[-0.05, 0.132], [-0.17, 0.168], [-0.16, 0.19], [-0.04, 0.178]]], 'rgba(198,222,233,.8)', RAY, 4, 0.003);
  },
  over: (pen): void => {
    pen.strokeStyle = bone(0.6);
    pen.lineCap = 'round';
    pen.lineWidth = 0.006;
    polyline(pen, [[0.88, -0.112], [1.0, -0.116], [1.11, -0.142]]);
    pen.stroke();
    pen.lineWidth = 0.0035;
    for (const x of [0.93, 0.965, 1.0, 1.035]) curve(pen, [x, -0.116], [x + 0.006, -0.128], [x + 0.016, -0.133]);
    pen.lineWidth = 0.012;
    curve(pen, [0.945, -0.062], [0.965, -0.075], [0.98, -0.082]);
    disc(pen, 0.99, -0.086, 0.024, '#0b1117');
    disc(pen, 0.996, -0.094, 0.0055, 'rgba(255,255,255,.95)');
  },
  livery,
  bones: (pen): void => {
    pen.strokeStyle = bone(0.62);
    pen.lineWidth = 0.0045;
    pen.lineCap = 'round';
    for (const [[tx, ty], [fx, fy]] of RINGS.slice(0, -1)) curve(pen, [tx, ty], [(tx + fx) / 2 - 0.05, (ty + fy) / 2], [fx, fy]);
    pen.strokeStyle = bone(0.32);
    pen.lineWidth = 0.003;
    for (const [[tx, ty], [fx, fy]] of RINGS.slice(0, -1)) curve(pen, [tx - 0.013, ty], [(tx + fx) / 2 - 0.063, (ty + fy) / 2], [fx - 0.013, fy]);
    curve(pen, [0.9, -0.07], [0.84, 0.0], [0.86, 0.075]);
    curve(pen, [0.66, 0.05], [0.78, 0.03], [0.93, 0.03]);
  },
  gut: [[0.955, 0.012], [0.92, -0.045], [0.86, -0.082], [0.76, -0.1], [0.62, -0.1], [0.485, -0.1], [0.37, -0.082], [0.262, -0.044], [0.166, 0.006], [0.085, 0.066], [0.03, 0.12]],
  bore: 0.021,
  store: (u, v) => [0.665 + u * 0.17, -0.062 + v * 0.075 + Math.abs(u - 0.5) * 0.025],
  grain: 0.0098,
  gills: { x: 0.79, y: 0.062, tall: 0.056 },
  spots: { gills: [0.77, 0.062], skin: [0.295, 0.14], body: [0.44, 0.02], reserve: [0.72, -0.03], tail: [-0.08, 0.14], gut: [0.485, -0.1], brood: [0.4, 0.1] },
});

const CHERRY = shrimpOf((pen) => scatter(70, 21, (next) => blots(pen, [[next(), -0.13 + next() * 0.26, 0.012 + next() * 0.02, 0.009 + next() * 0.012, 'rgba(217,50,44,.07)']])));
const AMANO = shrimpOf((pen) =>
  RINGS.slice(0, -1).forEach(([[tx, ty], [fx, fy]], i) => blots(pen, [0.35, 0.55, 0.75].map((down) => [tx - 0.055 + (fx - tx) * down, ty + (fy - ty) * down + i * 0.004, 0.02, 0.006, 'rgba(120,72,48,.3)'] as const)))
);

const coil = (cx: number, cy: number, r: number, turns: number, from = 0.6, tight = 0.8, steps = 14): Point[] =>
  Array.from({ length: steps + 1 }, (_, i) => {
    const along = i / steps;
    const angle = from - along * turns * TAU;
    return [cx + Math.cos(angle) * r * (1 - along * tight), cy + Math.sin(angle) * r * (1 - along * tight)];
  });

/** The foot a snail goes on, its head at the front of it with two feelers and an eye at the root of them. */
const snailFoot: Trace = (pen) => {
  pen.lineCap = 'round';
  pen.strokeStyle = bone(0.55);
  pen.lineWidth = 0.008;
  curve(pen, [0.95, 0.2], [1.01, 0.14], [1.07, 0.13]);
  curve(pen, [0.92, 0.19], [0.97, 0.11], [1.01, 0.07]);
  outline(pen, SNAIL_FOOT);
  pen.fillStyle = linear(pen, [0, 0.15], [0, 0.29], [[0, 'rgba(214,231,239,.95)'], [1, 'rgba(176,206,220,.9)']]);
  pen.fill();
  pen.strokeStyle = bone(0.6);
  pen.lineWidth = 0.006;
  pen.stroke();
  pen.lineWidth = 0.003;
  pen.strokeStyle = bone(0.3);
  for (let x = 0.12; x < 0.9; x += 0.045) curve(pen, [x, 0.262], [x + 0.012, 0.25], [x + 0.03, 0.262]);
  disc(pen, 0.915, 0.197, 0.011, '#0b1117');
};

const NERITE_SHELL = [0.48, -0.02, 0.3] as const;

const NERITE: Anatomy = {
  skin: (pen) => {
    pen.beginPath();
    pen.arc(...NERITE_SHELL, 0, TAU);
  },
  tall: [-0.32, 0.28],
  behind: snailFoot,
  over: () => {},
  livery: (pen): void => {
    pen.strokeStyle = 'rgba(70,52,26,.13)';
    pen.lineWidth = 0.022;
    for (let i = 0; i < 15; i++) {
      const angle = (i / 15) * TAU;
      curve(pen, [0.44 + Math.cos(angle) * 0.06, -0.03 + Math.sin(angle) * 0.06], [0.48 + Math.cos(angle + 0.35) * 0.2, -0.02 + Math.sin(angle + 0.35) * 0.2], [0.48 + Math.cos(angle + 0.2) * 0.31, -0.02 + Math.sin(angle + 0.2) * 0.31]);
    }
  },
  bones: (pen): void => {
    pen.strokeStyle = bone(0.6);
    pen.lineWidth = 0.007;
    pen.beginPath();
    spline(pen, coil(0.47, -0.02, 0.29, 2.1, 0.9, 0.9, 40));
    pen.stroke();
  },
  gut: [[0.93, 0.235], [0.84, 0.2], ...coil(0.5, 0.0, 0.235, 1.1)],
  bore: 0.03,
  store: (u, v) => [0.47 + Math.cos(u * TAU) * 0.1 * Math.sqrt(v), -0.03 + Math.sin(u * TAU) * 0.1 * Math.sqrt(v)],
  grain: 0.012,
  gills: { x: 0.72, y: 0.09, tall: 0.09 },
  spots: { gills: [0.7, 0.09], skin: [0.27, -0.23], body: [0.4, 0.1], reserve: [0.45, -0.05], tail: [0.1, 0.25], gut: [0.86, 0.208], brood: [0.4, 0] },
};

const PEST_SNAIL: Anatomy = {
  skin: (pen) => outline(pen, BLADDER),
  tall: [-0.22, 0.28],
  behind: snailFoot,
  over: () => {},
  livery: (pen) => scatter(26, 4, (next) => blots(pen, [[0.15 + next() * 0.75, -0.18 + next() * 0.32, 0.02, 0.013, 'rgba(110,84,40,.12)']])),
  bones: (pen): void => {
    pen.strokeStyle = bone(0.6);
    pen.lineWidth = 0.007;
    curve(pen, [0.46, -0.2], [0.33, 0], [0.43, 0.176]);
    curve(pen, [0.26, -0.13], [0.18, 0.01], [0.25, 0.14]);
    curve(pen, [0.13, -0.045], [0.09, 0.02], [0.14, 0.08]);
    curve(pen, [0.93, -0.03], [0.72, -0.02], [0.66, 0.19]);
  },
  gut: [[0.93, 0.242], [0.87, 0.212], [0.79, 0.12], ...coil(0.6, 0, 0.13, 1), [0.44, 0], [0.34, 0]],
  bore: 0.028,
  store: (u, v) => [0.14 + u * 0.28, 0.005 + (v - 0.5) * 0.2 * (0.35 + u)],
  grain: 0.0115,
  gills: { x: 0.79, y: 0.04, tall: 0.08 },
  spots: { gills: [0.77, 0.04], skin: [0.36, -0.17], body: [0.5, 0.1], reserve: [0.27, 0], tail: [0.1, 0.25], gut: [0.79, 0.12], brood: [0.4, 0] },
};

const ANATOMY: Record<AnimalSpecies, Anatomy> = {
  neon_tetra: NEON,
  betta: BETTA,
  guppy: GUPPY,
  corydoras: CORYDORAS,
  angelfish: BARRED,
  pest_snail: PEST_SNAIL,
  nerite: NERITE,
  cherry_shrimp: CHERRY,
  amano_shrimp: AMANO,
};

/** Where each part of an animal lies on the body it is drawn on. */
export const spotsOf = (species: AnimalSpecies): Record<Part, Point> => ANATOMY[species].spots;

function lengthOf(points: readonly Point[]): number {
  return points.slice(1).reduce((sum, [x, y], i) => sum + Math.hypot(x - points[i]![0], y - points[i]![1]), 0);
}

const held = (pen: Pen, { skin }: Anatomy, draw: () => void): void =>
  within(pen, () => {
    skin(pen);
    pen.clip();
    draw();
  });

/** A stain spreading from a place, within the skin. */
const bleed = (pen: Pen, own: Anatomy, [x, y]: Point, r: number, strength = 0.42): void =>
  held(pen, own, () => disc(pen, x, y, r, radial(pen, [x, y], r, [[0, stained(strength)], [1, stained(0)]])));

/** The body as glass: lit from above, thicker to its edge, with a ghost of its living colours. */
function drawGlass(pen: Pen, own: Anatomy): void {
  const [top, foot] = own.tall;
  held(pen, own, () => {
    pen.fillStyle = linear(pen, [0, top], [0, foot], [[0, 'rgba(176,206,220,.8)'], [0.35, 'rgba(236,246,250,.76)'], [0.7, 'rgba(246,251,253,.84)'], [1, 'rgba(190,216,228,.84)']]);
    pen.fillRect(-0.5, top - 0.2, 2, foot - top + 0.4);
    for (const [width, alpha] of [[0.09, 0.07], [0.055, 0.09], [0.03, 0.13], [0.012, 0.3]] as const) {
      own.skin(pen);
      pen.strokeStyle = `rgba(70,130,160,${alpha})`;
      pen.lineWidth = width;
      pen.stroke();
    }
    own.livery?.(pen);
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
  tube('rgba(120,90,40,.5)', bore * 1.18);
  tube('rgba(250,240,218,.96)', bore);
  if (full <= 0) return;
  pen.setLineDash([lengthOf(gut) * 1.04 * Math.min(1, full), 9]);
  tube('#c28f33', bore * 0.68);
  pen.setLineDash([]);
}

const GRAINS = 54;

function drawReserve(pen: Pen, own: Anatomy, full: number, isStained: boolean): void {
  const { store, grain } = own;
  if (isStained) bleed(pen, own, store(0.5, 0.5), 0.24);
  scatter(GRAINS, 3, (next, i) => {
    const [x, y] = store(next(), next());
    const r = grain * (0.55 + next() * 0.95);
    const isFull = i < GRAINS * full;
    if (isFull) disc(pen, x, y, r, radial(pen, [x + r * 0.3, y - r * 0.3], r * 1.2, [[0, '#fff3c4'], [1, 'rgba(224,170,62,.92)']]));
    pen.beginPath();
    pen.arc(x, y, r, 0, TAU);
    pen.strokeStyle = isStained ? STAIN : isFull ? 'rgba(176,120,30,.45)' : 'rgba(176,120,30,.6)';
    pen.lineWidth = grain * 0.17;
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
function drawGills(pen: Pen, own: Anatomy, load: number, isStained: boolean): void {
  const { x, y, tall } = own.gills;
  if (isStained) bleed(pen, own, [x - tall * 0.3, y], tall * 1.1);
  const filaments = 13;
  const wide = tall * 0.17;
  pen.lineCap = 'round';
  for (let arch = 0; arch < 4; arch++) {
    const from = x - arch * wide;
    pen.strokeStyle = isStained ? STAIN : BONE;
    pen.lineWidth = tall * 0.06;
    pen.beginPath();
    pen.moveTo(from, y - tall / 2);
    pen.quadraticCurveTo(from - tall * 0.24, y, from + tall * 0.03, y + tall / 2);
    pen.stroke();
    pen.lineWidth = tall * 0.02;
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

/** How far in from the skin a stain on it has faded, in body lengths, and of a slim one. */
const SKIN_DEEP = 0.06;
const OF_ITS_DEPTH = 0.16;

function stainSkin(pen: Pen, own: Anatomy): void {
  const deep = Math.min(SKIN_DEEP, (own.tall[1] - own.tall[0]) * OF_ITS_DEPTH);
  held(pen, own, () => {
    const layers = 20;
    for (let i = layers; i > 0; i--) {
      own.skin(pen);
      pen.strokeStyle = stained(0.026);
      pen.lineWidth = (2 * deep * i) / layers;
      pen.stroke();
    }
  });
}

/** An animal cleared to glass, facing right on its one-unit body, with what the engine holds of it drawn inside at its level and the part being harmed stained. */
export function drawCleared(pen: Pen, species: AnimalSpecies, { gut, reserve, load, brood, stain }: Levels): void {
  const own = ANATOMY[species];
  own.behind(pen);
  if (stain === 'tail') {
    within(pen, () => {
      pen.globalCompositeOperation = 'source-atop';
      pen.fillStyle = linear(pen, [0.04, 0], [-0.2, 0], [[0, stained(0)], [1, stained(0.5)]]);
      pen.fillRect(-1, -1, 1.04, 2);
    });
  }
  drawGlass(pen, own);
  if (stain === 'body') held(pen, own, () => {
    pen.fillStyle = stained(0.2);
    pen.fillRect(-0.5, -1, 2, 2);
  });
  if (stain === 'skin') stainSkin(pen, own);
  held(pen, own, () => own.bones?.(pen));
  drawGut(pen, own, gut);
  drawReserve(pen, own, reserve, stain === 'reserve');
  if (brood !== null && own.eggs) drawEggs(pen, own.eggs, own.grain * 0.78, brood);
  drawGills(pen, own, load, stain === 'gills');
  own.skin(pen);
  pen.lineJoin = 'round';
  pen.strokeStyle = stain === 'skin' ? STAIN : bone(0.75);
  pen.lineWidth = stain === 'skin' ? 0.005 : 0.0045;
  pen.stroke();
  own.over(pen);
}
