import { TAU, disc, linear, outline, radial, scatter, spline, within, type Pen, type Point } from './pen.js';

/**
 * Every animal is drawn facing right with its body one unit long: the snout at
 * x 1, the tail's base at x 0. Far away it is drawn simpler, never bigger.
 */
export type Detail = 'whole' | 'far' | 'speck';
export type AnimalDraw = (pen: Pen, detail: Detail) => void;

/** A fin by where it leaves the body and the points its free edge runs through. */
export type FinShape = readonly [edge: readonly [Point, Point], tips: readonly Point[]];

/** A line by its two ends and the point it is drawn toward between them. */
type Bend = readonly [from: Point, through: Point, to: Point];

export function fin(pen: Pen, [[front, back], tips]: FinShape, fill: string | CanvasGradient, rays?: string, count = 9, width = 0.004): void {
  const edge = [front, ...tips, back];
  pen.beginPath();
  spline(pen, edge);
  pen.closePath();
  pen.fillStyle = fill;
  pen.fill();
  if (rays === undefined) return;
  within(pen, () => {
    pen.clip();
    pen.strokeStyle = rays;
    pen.lineWidth = width;
    for (let i = 0; i <= count; i++) {
      const along = i / count;
      const root: Point = [front[0] + (back[0] - front[0]) * along, front[1] + (back[1] - front[1]) * along];
      const segment = Math.min(edge.length - 2, Math.floor(along * (edge.length - 1)));
      const rest = along * (edge.length - 1) - segment;
      const [a, b] = [edge[segment]!, edge[segment + 1]!];
      const tip: Point = [a[0] + (b[0] - a[0]) * rest, a[1] + (b[1] - a[1]) * rest];
      pen.beginPath();
      pen.moveTo(...root);
      pen.quadraticCurveTo((root[0] + tip[0]) / 2 + 0.01, (root[1] + tip[1]) / 2, tip[0] + (tip[0] - root[0]) * 0.3, tip[1] + (tip[1] - root[1]) * 0.3);
      pen.stroke();
    }
  });
}

export function eye(pen: Pen, x: number, y: number, r: number, iris: string): void {
  disc(pen, x, y, r * 1.12, 'rgba(20,30,40,.35)');
  disc(pen, x, y, r, iris);
  disc(pen, x, y, r * 0.62, '#0b1117');
  disc(pen, x + r * 0.22, y - r * 0.26, r * 0.2, 'rgba(255,255,255,.95)');
}

function inside(pen: Pen, body: readonly Point[], draw: () => void): void {
  within(pen, () => {
    outline(pen, body);
    pen.clip();
    draw();
  });
}

function scales(pen: Pen, body: readonly Point[], size: Point, color: string, width: number, [x0, x1, y0, y1]: readonly [number, number, number, number]): void {
  inside(pen, body, () => {
    const [sx, sy] = size;
    pen.strokeStyle = color;
    pen.lineWidth = width;
    pen.beginPath();
    for (let x = x0, row = 0; x < x1; x += sx, row++) {
      for (let y = y0 + (row % 2 ? sy / 2 : 0); y < y1; y += sy) {
        pen.moveTo(x + sx * 0.55, y - sy * 0.5);
        pen.quadraticCurveTo(x - sx * 0.45, y, x + sx * 0.55, y + sy * 0.5);
      }
    }
    pen.stroke();
  });
}

function sheen(pen: Pen, body: readonly Point[], y0: number, y1: number, strength: number): void {
  inside(pen, body, () => {
    pen.globalCompositeOperation = 'screen';
    pen.fillStyle = linear(pen, [0, y0], [0, y1], [
      [0, 'rgba(255,255,255,0)'],
      [0.5, `rgba(255,255,255,${strength})`],
      [1, 'rgba(255,255,255,0)'],
    ]);
    pen.fillRect(-0.1, y0, 1.2, y1 - y0);
  });
}

function strokeOutline(pen: Pen, body: readonly Point[], color: string, width: number): void {
  outline(pen, body);
  pen.strokeStyle = color;
  pen.lineWidth = width;
  pen.stroke();
}

export function curve(pen: Pen, from: Point, through: Point, to: Point): void {
  pen.beginPath();
  pen.moveTo(...from);
  pen.quadraticCurveTo(...through, ...to);
  pen.stroke();
}

export const TETRA: readonly Point[] = [
  [1, 0.004], [0.965, -0.042], [0.9, -0.075], [0.8, -0.105], [0.66, -0.13], [0.5, -0.13], [0.3, -0.098], [0.12, -0.056], [0, -0.044],
  [0, 0.042], [0.12, 0.058], [0.27, 0.1], [0.42, 0.138], [0.6, 0.148], [0.76, 0.125], [0.88, 0.085], [0.96, 0.045],
];

export const TETRA_FINS = {
  tail: [[[0.02, -0.036], [0.02, 0.036]], [[-0.07, -0.1], [-0.19, -0.165], [-0.2, -0.13], [-0.115, -0.02], [-0.1, 0], [-0.115, 0.02], [-0.2, 0.135], [-0.19, 0.17], [-0.07, 0.1]]],
  dorsal: [[[0.56, -0.125], [0.42, -0.118]], [[0.5, -0.24], [0.42, -0.29], [0.36, -0.25], [0.36, -0.18]]],
  adipose: [[[0.19, -0.075], [0.15, -0.066]], [[0.16, -0.12], [0.12, -0.12]]],
  anal: [[[0.4, 0.13], [0.14, 0.06]], [[0.36, 0.24], [0.28, 0.21], [0.18, 0.13]]],
  pelvic: [[[0.58, 0.143], [0.53, 0.143]], [[0.55, 0.23], [0.48, 0.24]]],
  pectoral: [[[0.76, 0.045], [0.735, 0.085]], [[0.66, 0.1], [0.62, 0.15], [0.7, 0.125]]],
} as const satisfies Record<string, FinShape>;

export const NEON_RED: readonly Point[] = [[0.62, 0.02], [0.4, -0.005], [0.15, -0.02], [-0.02, -0.03], [-0.02, 0.06], [0.14, 0.075], [0.3, 0.12], [0.45, 0.16], [0.55, 0.13]];
export const NEON_BLUE: readonly Point[] = [[1.02, -0.005], [0.93, -0.035], [0.75, -0.056], [0.5, -0.066], [0.3, -0.062], [0.14, -0.052], [0.12, -0.03], [0.3, -0.018], [0.5, -0.004], [0.75, 0.004], [0.93, 0.012]];

export const neonTetra: AnimalDraw = (pen, detail) => {
  const membrane = 'rgba(190,206,212,.34)';
  const ray = 'rgba(110,130,140,.4)';
  const red = '#e3342f';

  if (detail === 'speck') {
    inside(pen, TETRA, () => {
      pen.fillStyle = '#4FDCFF';
      pen.fillRect(-0.3, -0.4, 1.6, 0.4);
      pen.fillStyle = '#F2231C';
      pen.fillRect(-0.3, -0.005, 1.6, 0.5);
    });
    return;
  }
  if (detail === 'far') {
    fin(pen, [[[0.02, -0.036], [0.02, 0.036]], [[-0.07, -0.1], [-0.2, -0.16], [-0.12, 0], [-0.2, 0.16], [-0.07, 0.1]]], 'rgba(196,212,218,.55)');
    fin(pen, [[[0.56, -0.12], [0.42, -0.115]], [[0.5, -0.24], [0.4, -0.27], [0.36, -0.18]]], 'rgba(196,212,218,.5)');
    fin(pen, [[[0.4, 0.12], [0.14, 0.05]], [[0.34, 0.23], [0.2, 0.15]]], 'rgba(196,212,218,.5)');
    inside(pen, TETRA, () => {
      pen.fillStyle = '#EEF3F0';
      pen.fillRect(-0.1, -0.3, 1.3, 0.6);
      pen.fillStyle = '#2F4144';
      pen.fillRect(-0.1, -0.3, 1.3, 0.235);
      pen.fillStyle = linear(pen, [1, 0], [0, 0], [[0, '#16C4FF'], [0.5, '#0A8DF0'], [1, '#0A7BE6']]);
      pen.fillRect(-0.02, -0.072, 1.05, 0.085);
      pen.fillStyle = '#EE1F1A';
      pen.fillRect(-0.1, 0.013, 0.68, 0.3);
    });
    disc(pen, 0.9, -0.02, 0.04, '#0b1117');
    return;
  }

  fin(pen, TETRA_FINS.tail, membrane, ray, 16);
  fin(pen, TETRA_FINS.dorsal, membrane, ray, 8);
  fin(pen, TETRA_FINS.adipose, membrane);
  fin(pen, TETRA_FINS.anal, membrane, ray, 12);
  fin(pen, TETRA_FINS.pelvic, membrane, ray, 5);
  inside(pen, TETRA, () => {
    pen.fillStyle = linear(pen, [0, -0.13], [0, 0.15], [[0, '#6d7550'], [0.3, '#c9d3cb'], [0.62, '#f4f3ec'], [1, '#f4f3ec']]);
    pen.fillRect(-0.1, -0.3, 1.3, 0.6);
    pen.fillStyle = linear(pen, [0.62, 0], [0.05, 0], [[0, 'rgba(227,52,47,0)'], [0.25, red], [1, red]]);
    pen.globalAlpha = 0.92;
    outline(pen, NEON_RED);
    pen.fill();
    pen.globalAlpha = 1;
    outline(pen, NEON_BLUE);
    pen.fillStyle = linear(pen, [1, 0], [0.1, 0], [[0, '#37d9f5'], [0.35, '#12b7ee'], [0.75, '#2a86ea'], [1, '#12b7ee']]);
    pen.fill();
    pen.strokeStyle = 'rgba(255,255,255,.75)';
    pen.lineWidth = 0.007;
    pen.beginPath();
    spline(pen, [[0.9, -0.03], [0.72, -0.045], [0.5, -0.05], [0.3, -0.046], [0.17, -0.044]]);
    pen.stroke();
    pen.fillStyle = linear(pen, [0.8, 0], [1, 0], [[0, 'rgba(255,255,255,0)'], [1, 'rgba(120,130,110,.35)']]);
    pen.fillRect(0.8, -0.2, 0.3, 0.4);
  });
  scales(pen, TETRA, [0.034, 0.03], 'rgba(40,60,70,.11)', 0.0035, [0, 0.8, -0.14, 0.16]);
  pen.strokeStyle = 'rgba(60,75,80,.35)';
  pen.lineWidth = 0.005;
  pen.beginPath();
  pen.arc(0.8, 0.012, 0.085, -1.15, 1.2);
  pen.stroke();
  sheen(pen, TETRA, -0.13, -0.05, 0.28);
  fin(pen, TETRA_FINS.pectoral, 'rgba(225,235,238,.5)', ray, 4);
  strokeOutline(pen, TETRA, 'rgba(50,62,58,.45)', 0.006);
  curve(pen, [1, 0.006], [0.975, 0.022], [0.955, 0.02]);
  eye(pen, 0.905, -0.018, 0.045, '#bfe9f4');
};

export const ANGEL: readonly Point[] = [
  [1, 0.02], [0.94, -0.07], [0.83, -0.21], [0.68, -0.36], [0.52, -0.43], [0.36, -0.38], [0.2, -0.24], [0.08, -0.12], [0, -0.095],
  [0, 0.095], [0.08, 0.13], [0.2, 0.27], [0.36, 0.42], [0.52, 0.46], [0.68, 0.38], [0.83, 0.22], [0.94, 0.1],
];

export const ANGEL_BARS: readonly (readonly Point[])[] = [
  [[0.885, -0.16], [0.915, -0.1], [0.905, 0.02], [0.895, 0.16], [0.865, 0.2], [0.855, 0.02], [0.86, -0.14]],
  [[0.6, -0.4], [0.63, -0.2], [0.62, 0.1], [0.6, 0.43], [0.545, 0.47], [0.535, 0.1], [0.54, -0.2], [0.55, -0.44]],
  [[0.2, -0.62], [0.24, -0.4], [0.26, 0], [0.24, 0.42], [0.18, 0.7], [0.13, 0.66], [0.175, 0.3], [0.175, -0.3], [0.13, -0.66]],
  [[0.045, -0.1], [0.05, 0], [0.045, 0.1], [-0.01, 0.1], [-0.015, 0], [-0.01, -0.1]],
];

export const ANGEL_FINS = {
  dorsal: [[[0.66, -0.37], [0.1, -0.13]], [[0.5, -0.62], [0.27, -0.92], [0.06, -1.1], [0.02, -1.06], [0.1, -0.74], [0.1, -0.42]]],
  anal: [[[0.6, 0.43], [0.1, 0.14]], [[0.46, 0.68], [0.24, 0.98], [0.06, 1.12], [0.02, 1.07], [0.1, 0.76], [0.1, 0.44]]],
  tail: [[[0.02, -0.09], [0.02, 0.09]], [[-0.1, -0.17], [-0.32, -0.3], [-0.25, -0.12], [-0.23, 0], [-0.25, 0.12], [-0.32, 0.3], [-0.1, 0.17]]],
  pectoral: [[[0.7, 0.06], [0.68, 0.14]], [[0.56, 0.06], [0.5, 0.14], [0.6, 0.18]]],
} as const satisfies Record<string, FinShape>;

/** The two long rays an angelfish trails under it. */
export const ANGEL_FEELERS: readonly [Bend, Bend] = [[[0.62, 0.42], [0.5, 0.8], [0.26, 1.2]], [[0.6, 0.42], [0.44, 0.78], [0.17, 1.1]]];

export const angelfish: AnimalDraw = (pen, detail) => {
  const ray = 'rgba(70,80,90,.28)';
  pen.lineCap = 'round';
  pen.strokeStyle = 'rgba(235,235,226,.95)';
  pen.lineWidth = 0.016;
  for (const feeler of ANGEL_FEELERS) curve(pen, ...feeler);
  pen.strokeStyle = 'rgba(70,80,90,.35)';
  pen.lineWidth = 0.005;
  curve(pen, ...ANGEL_FEELERS[0]);
  const dorsal = linear(pen, [0.4, -1], [0.4, -0.2], [[0, 'rgba(232,232,222,.62)'], [1, 'rgba(240,238,226,.98)']]);
  const anal = linear(pen, [0.4, 1.05], [0.4, 0.2], [[0, 'rgba(232,232,222,.55)'], [1, 'rgba(240,238,226,.98)']]);
  fin(pen, ANGEL_FINS.dorsal, dorsal, ray, 20, 0.005);
  fin(pen, ANGEL_FINS.anal, anal, ray, 20, 0.005);
  fin(pen, ANGEL_FINS.tail, 'rgba(236,236,226,.72)', ray, 14, 0.005);
  inside(pen, ANGEL, () => {
    pen.fillStyle = linear(pen, [0.4, -0.45], [0.5, 0.48], [[0, '#cfc6a4'], [0.3, '#f7f4ea'], [0.7, '#ffffff'], [1, '#d9d6c6']]);
    pen.fillRect(-0.1, -0.6, 1.2, 1.2);
    pen.fillStyle = radial(pen, [0.72, -0.3], 0.4, [[0, 'rgba(214,176,92,.55)'], [1, 'rgba(214,176,92,0)']]);
    pen.fillRect(0, -0.6, 1.1, 1);
  });
  pen.fillStyle = 'rgba(26,28,34,.86)';
  for (const bar of ANGEL_BARS) {
    outline(pen, bar);
    pen.fill();
  }
  if (detail === 'whole') {
    scales(pen, ANGEL, [0.036, 0.036], 'rgba(90,110,130,.16)', 0.004, [0.05, 0.84, -0.46, 0.5]);
    inside(pen, ANGEL, () => {
      pen.globalCompositeOperation = 'screen';
      pen.fillStyle = radial(pen, [0.55, 0.05], 0.42, [[0, 'rgba(150,205,235,.35)'], [1, 'rgba(150,205,235,0)']]);
      pen.fillRect(0, -0.5, 1, 1);
    });
  }
  pen.strokeStyle = 'rgba(70,80,90,.35)';
  pen.lineWidth = 0.007;
  pen.beginPath();
  pen.arc(0.76, 0.04, 0.15, -1, 1.15);
  pen.stroke();
  strokeOutline(pen, ANGEL, 'rgba(60,70,80,.5)', 0.007);
  curve(pen, [1, 0.03], [0.965, 0.055], [0.945, 0.05]);
  fin(pen, ANGEL_FINS.pectoral, 'rgba(240,244,246,.55)', 'rgba(70,80,90,.25)', 6);
  eye(pen, 0.875, -0.035, 0.05, '#d9483b');
};

export const FANTAIL: readonly Point[] = [
  [1, -0.012], [0.95, -0.05], [0.84, -0.09], [0.68, -0.115], [0.5, -0.115], [0.3, -0.1], [0.1, -0.075], [0, -0.07],
  [0, 0.07], [0.1, 0.075], [0.3, 0.1], [0.5, 0.135], [0.68, 0.14], [0.84, 0.1], [0.95, 0.04],
];

export const FANTAIL_FINS = {
  tail: [[[0.02, -0.066], [0.02, 0.066]], [[-0.16, -0.16], [-0.42, -0.3], [-0.66, -0.34], [-0.72, -0.2], [-0.69, 0], [-0.72, 0.2], [-0.66, 0.34], [-0.42, 0.3], [-0.16, 0.16]]],
  longDorsal: [[[0.5, -0.11], [0.16, -0.085]], [[0.42, -0.3], [0.14, -0.42], [-0.12, -0.36], [0.04, -0.2]]],
  longAnal: [[[0.6, 0.13], [0.06, 0.07]], [[0.46, 0.3], [0.16, 0.42], [-0.14, 0.38], [-0.04, 0.2]]],
  dorsal: [[[0.42, -0.108], [0.26, -0.095]], [[0.32, -0.24], [0.12, -0.33], [-0.02, -0.3], [0.12, -0.2]]],
  anal: [[[0.44, 0.12], [0.32, 0.1]], [[0.34, 0.2], [0.26, 0.17]]],
  pectoral: [[[0.72, 0.02], [0.7, 0.07]], [[0.6, 0.04], [0.58, 0.1]]],
} as const satisfies Record<string, FinShape>;

interface FantailLivery {
  tail: readonly [middle: string, root: string, edge: string];
  body: string;
  spot: string;
  longFins: boolean;
}

const fantail =
  ({ tail, body, spot, longFins }: FantailLivery): AnimalDraw =>
  (pen, detail) => {
    const ray = 'rgba(120,30,10,.32)';
    fin(pen, FANTAIL_FINS.tail,
      linear(pen, [0, 0], [-0.7, 0], [[0, tail[1]], [0.45, tail[0]], [0.86, tail[0]], [1, tail[2]]]), ray, 26, 0.006);
    if (detail === 'whole') {
      pen.fillStyle = 'rgba(20,28,60,.5)';
      scatter(20, 5, (next) => {
        const x = -0.2 - next() * 0.42;
        pen.beginPath();
        pen.ellipse(x, (next() - 0.5) * (0.2 - x * 0.62), 0.018, 0.011, 0, 0, TAU);
        pen.fill();
      });
    }
    const flowing = linear(pen, [0.3, -0.1], [0, -0.3], [[0, tail[1]], [1, tail[0]]]);
    if (longFins) {
      fin(pen, FANTAIL_FINS.longDorsal, flowing, ray, 12, 0.006);
      fin(pen, FANTAIL_FINS.longAnal, flowing, ray, 16, 0.006);
    } else {
      fin(pen, FANTAIL_FINS.dorsal, flowing, ray, 8, 0.006);
      fin(pen, FANTAIL_FINS.anal, 'rgba(200,205,200,.5)');
    }
    inside(pen, FANTAIL, () => {
      pen.fillStyle = linear(pen, [0, -0.12], [0, 0.14], [[0, longFins ? '#2f3778' : '#7e8570'], [0.35, body], [1, longFins ? body : '#f1efe4']]);
      pen.fillRect(-0.1, -0.3, 1.3, 0.6);
      const marks: readonly (readonly [number, number, number, number, string])[] = [
        [0.36, -0.01, 0.1, 0.06, spot],
        [0.16, 0.02, 0.09, 0.05, '#2f63d8'],
        [0.56, -0.03, 0.05, 0.03, '#1b2230'],
        [0.08, -0.03, 0.07, 0.04, spot],
        [0.6, 0.05, 0.07, 0.04, 'rgba(80,190,210,.8)'],
      ];
      for (const [x, y, a, b, color] of marks) {
        pen.fillStyle = radial(pen, [x, y], a, [[0, color], [0.6, color], [1, 'rgba(255,255,255,0)']]);
        pen.beginPath();
        pen.ellipse(x, y, a, b, 0, 0, TAU);
        pen.fill();
      }
    });
    if (detail === 'whole') {
      scales(pen, FANTAIL, [0.04, 0.036], 'rgba(40,60,70,.14)', 0.004, [0, 0.8, -0.13, 0.15]);
      sheen(pen, FANTAIL, -0.11, -0.03, 0.3);
    }
    strokeOutline(pen, FANTAIL, 'rgba(50,62,58,.45)', 0.008);
    fin(pen, FANTAIL_FINS.pectoral, 'rgba(235,240,238,.6)', 'rgba(110,130,140,.4)', 4);
    eye(pen, 0.9, -0.022, 0.045, '#d7dcc9');
  };

export const guppy = fantail({ tail: ['#ff8a1f', '#f2542b', '#2f63d8'], body: '#b9c0b4', spot: '#e8492c', longFins: false });
export const betta = fantail({ tail: ['#3b49c9', '#8a2fb0', '#1f9fd0'], body: '#4c56b8', spot: '#8a2fb0', longFins: true });

export const CORY: readonly Point[] = [
  [1, 0.055], [0.965, -0.02], [0.89, -0.12], [0.78, -0.2], [0.64, -0.235], [0.48, -0.2], [0.3, -0.135], [0.12, -0.09], [0, -0.075],
  [0, 0.06], [0.14, 0.095], [0.35, 0.135], [0.58, 0.155], [0.8, 0.15], [0.94, 0.125],
];

export const CORY_FINS = {
  tail: [[[0.02, -0.07], [0.02, 0.056]], [[-0.1, -0.13], [-0.27, -0.2], [-0.24, -0.09], [-0.18, 0], [-0.23, 0.09], [-0.26, 0.19], [-0.1, 0.12]]],
  dorsal: [[[0.68, -0.23], [0.46, -0.195]], [[0.62, -0.42], [0.55, -0.46], [0.44, -0.36], [0.42, -0.24]]],
  adipose: [[[0.2, -0.11], [0.13, -0.09]], [[0.15, -0.18], [0.1, -0.16]]],
  anal: [[[0.3, 0.13], [0.2, 0.11]], [[0.22, 0.22], [0.14, 0.19]]],
  pectoral: [[[0.76, 0.12], [0.7, 0.14]], [[0.62, 0.17], [0.5, 0.25], [0.6, 0.24]]],
} as const satisfies Record<string, FinShape>;

export const CORY_BARBELS: readonly [Bend, Bend] = [[[0.985, 0.09], [1.03, 0.13], [1.05, 0.19]], [[0.97, 0.1], [0.99, 0.16], [1, 0.2]]];

export const corydoras: AnimalDraw = (pen, detail) => {
  const ray = 'rgba(80,80,60,.5)';
  fin(pen, CORY_FINS.tail, 'rgba(214,206,182,.72)', ray, 12);
  fin(pen, CORY_FINS.dorsal, 'rgba(200,192,164,.75)', ray, 8, 0.006);
  fin(pen, CORY_FINS.adipose, 'rgba(200,192,164,.7)');
  fin(pen, CORY_FINS.anal, 'rgba(214,206,182,.7)', ray, 4);
  inside(pen, CORY, () => {
    pen.fillStyle = linear(pen, [0, -0.24], [0, 0.16], [[0, '#6e6b52'], [0.35, '#8a7f5e'], [0.62, '#c0b89a'], [0.8, '#eadcc0'], [1, '#fbf5e6']]);
    pen.fillRect(-0.1, -0.4, 1.3, 0.7);
    pen.fillStyle = radial(pen, [0.6, -0.05], 0.4, [[0, 'rgba(120,190,150,.2)'], [1, 'rgba(120,190,150,0)']]);
    pen.fillRect(0, -0.3, 1, 0.5);
    pen.fillStyle = 'rgba(40,40,34,.62)';
    scatter(46, 9, (next) => {
      pen.beginPath();
      pen.ellipse(next() * 0.82, -0.2 + next() * 0.22, 0.012 + next() * 0.012, 0.01, 0, 0, TAU);
      pen.fill();
    });
    pen.strokeStyle = 'rgba(50,48,34,.34)';
    pen.lineWidth = 0.006;
    for (let x = 0.06; x < 0.74; x += 0.045) {
      pen.beginPath();
      pen.moveTo(x + 0.03, -0.25);
      pen.quadraticCurveTo(x - 0.02, -0.1, x + 0.02, 0);
      pen.quadraticCurveTo(x - 0.02, 0.08, x + 0.02, 0.17);
      pen.stroke();
    }
    pen.beginPath();
    pen.moveTo(0, -0.005);
    pen.lineTo(0.74, 0);
    pen.stroke();
  });
  if (detail === 'whole') sheen(pen, CORY, -0.22, -0.08, 0.22);
  strokeOutline(pen, CORY, 'rgba(56,54,40,.6)', 0.008);
  pen.beginPath();
  pen.arc(0.8, -0.02, 0.11, -1, 1.1);
  pen.stroke();
  pen.lineWidth = 0.011;
  pen.strokeStyle = '#b9ab86';
  for (const barbel of CORY_BARBELS) curve(pen, ...barbel);
  fin(pen, CORY_FINS.pectoral, 'rgba(222,212,186,.85)', ray, 5);
  eye(pen, 0.865, -0.075, 0.036, '#d9b25c');
};

/** A shrimp from its snout round its tail. */
export const SHRIMP: readonly Point[] = [
  [1.06, -0.05], [0.92, -0.1], [0.76, -0.14], [0.5, -0.13], [0.2, -0.04], [0.04, 0.06], [-0.1, 0.1], [-0.16, 0.18], [-0.08, 0.2], [0.02, 0.17], [0.2, 0.15], [0.5, 0.1], [0.84, 0.1], [0.96, 0.02],
];

const shrimp =
  (dark: string, light: string, seam: string): AnimalDraw =>
  (pen, detail) => {
    pen.lineCap = 'round';
    pen.strokeStyle = dark;
    if (detail !== 'speck') {
      pen.lineWidth = 0.012;
      for (let i = 0; i < 6; i++) curve(pen, [0.72 - i * 0.055, 0.1], [0.74 - i * 0.06, 0.2], [0.68 - i * 0.07, 0.27]);
      for (let i = 0; i < 5; i++) curve(pen, [0.4 - i * 0.06, 0.09], [0.38 - i * 0.06, 0.13], [0.36 - i * 0.06, 0.17]);
      pen.lineWidth = 0.007;
      curve(pen, [1, -0.02], [1.25, -0.25], [1.38, -0.05]);
      curve(pen, [1, 0], [1.28, -0.08], [1.42, 0.12]);
      curve(pen, [1, -0.01], [1.15, -0.2], [1.2, -0.32]);
    }
    pen.fillStyle = linear(pen, [0, -0.2], [0, 0.12], [[0, dark], [0.6, light], [1, dark]]);
    outline(pen, [[1.06, -0.05], [0.92, -0.1], [0.76, -0.14], [0.6, -0.12], [0.58, 0.02], [0.64, 0.1], [0.84, 0.1], [0.96, 0.02]]);
    pen.fill();
    pen.strokeStyle = seam;
    pen.lineWidth = 0.006;
    for (let i = 0; i < 6; i++) {
      pen.beginPath();
      pen.ellipse(0.56 - i * 0.09, -0.02 + (i / 6) ** 2 * 0.16, 0.066, 0.105 - i * 0.008, -0.25 - i * 0.06, 0, TAU);
      pen.fill();
      pen.stroke();
    }
    outline(pen, [[0.06, 0.08], [-0.1, 0.1], [-0.16, 0.18], [-0.08, 0.2], [0.02, 0.17]]);
    pen.fill();
    disc(pen, 0.95, -0.06, 0.025, '#14191d');
  };

export const cherryShrimp = shrimp('#d9322c', '#f07a66', 'rgba(120,10,10,.4)');
export const amanoShrimp = shrimp('rgba(150,140,120,.9)', 'rgba(226,220,204,.9)', 'rgba(96,84,60,.45)');

export const SNAIL_FOOT: readonly Point[] = [[1, 0.24], [0.8, 0.16], [0.3, 0.16], [0, 0.24], [0.2, 0.28], [0.9, 0.28]];

function snailFoot(pen: Pen): void {
  pen.fillStyle = 'rgba(120,110,90,.9)';
  outline(pen, SNAIL_FOOT);
  pen.fill();
}

/** A nerite from the front of its foot round its shell. */
export const NERITE: readonly Point[] = [[1, 0.24], [0.8, 0.16], [0.78, -0.02], [0.69, -0.23], [0.48, -0.32], [0.27, -0.23], [0.18, -0.02], [0.2, 0.17], [0, 0.24], [0.2, 0.28], [0.9, 0.28]];

export const nerite: AnimalDraw = (pen, detail) => {
  snailFoot(pen);
  disc(pen, 0.48, -0.02, 0.3, radial(pen, [0.5, -0.1], 0.45, [[0, '#c9a467'], [1, '#6b5233']]));
  if (detail === 'speck') return;
  pen.strokeStyle = 'rgba(40,26,10,.65)';
  pen.lineWidth = 0.03;
  pen.beginPath();
  for (let a = 0; a < 13; a += 0.2) {
    const r = 0.28 * (1 - a / 14);
    pen.lineTo(0.48 + Math.cos(a + 1) * r, -0.02 + Math.sin(a + 1) * r);
  }
  pen.stroke();
};

export const BLADDER: readonly Point[] = [[0.98, 0.04], [0.86, -0.14], [0.62, -0.22], [0.3, -0.16], [0.02, 0.02], [0.24, 0.14], [0.6, 0.2], [0.9, 0.18]];

export const bladderSnail: AnimalDraw = (pen, detail) => {
  snailFoot(pen);
  outline(pen, BLADDER);
  pen.fillStyle = radial(pen, [0.62, -0.08], 0.6, [[0, '#c8a46a'], [0.7, '#7d6238'], [1, '#4a3a24']]);
  pen.fill();
  if (detail === 'speck') return;
  pen.strokeStyle = 'rgba(40,26,10,.55)';
  pen.lineWidth = 0.022;
  curve(pen, [0.44, -0.19], [0.34, 0], [0.42, 0.17]);
  curve(pen, [0.25, -0.12], [0.18, 0.01], [0.24, 0.13]);
  strokeOutline(pen, BLADDER, 'rgba(40,26,10,.5)', 0.02);
};
