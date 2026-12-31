import { TAU, disc, linear, polyline, radial, scatter, spline, within, type Pen } from '../draw/pen.js';
import type { FilterType } from '../../index.js';
import { flat, type Project, type Spot3 } from './camera.js';
import { bedHeight, type Fitted, type Scene } from './scene.js';

export interface Bench {
  pen: Pen;
  at: Project;
  inch: number;
  scene: Scene;
  /** Whether the tank is drawn large enough for its smallest marks. */
  fine: boolean;
}

const DARK = [[0, '#26323b'], [0.3, '#51616c'], [1, '#1a242b']] as const;

function tube({ pen, at }: Bench, path: readonly Spot3[], width: number, soft = false): void {
  const points = path.map((spot) => flat(at(...spot)));
  pen.lineCap = 'round';
  pen.lineJoin = 'round';
  const stroke = (color: string, w: number): void => {
    pen.beginPath();
    spline(pen, points);
    pen.strokeStyle = color;
    pen.lineWidth = w;
    pen.stroke();
  };
  stroke('rgba(70,110,128,.42)', width + (soft ? 0.8 : 1.6));
  stroke('rgba(228,244,248,.92)', width);
  stroke('rgba(255,255,255,.95)', width * 0.26);
}

export interface CanisterBody {
  cx: number;
  base: number;
  top: number;
  radius: number;
}

const CANISTER_AT = ({ box }: Scene): { x: number; z: number; tall: number } => ({
  x: box.width / 2 + box.width * 0.045 + 4.2,
  z: box.depth * 0.42,
  tall: 11.2 * Math.sqrt(box.height / 20),
});

export function canisterBody({ at, inch, scene }: Bench): CanisterBody {
  const { x, z, tall } = CANISTER_AT(scene);
  const [cx, base, near] = at(x, 0, z);
  return { cx, base, top: at(x, tall, z)[1], radius: 3.5 * inch * near * (scene.box.height / 20) ** 0.35 };
}

function drum(pen: Pen, cx: number, radius: number, y0: number, y1: number, squash: number): void {
  pen.beginPath();
  pen.moveTo(cx - radius, y0);
  pen.lineTo(cx - radius, y1);
  pen.ellipse(cx, y1, radius, radius * squash, 0, Math.PI, 0, true);
  pen.lineTo(cx + radius, y0);
  pen.ellipse(cx, y0, radius, radius * squash, 0, 0, Math.PI);
  pen.closePath();
}

/** What fills the canister from its lid down, how far down it starts, and how much of the body's width it takes. */
const TRAYS = [['#cfd8dc', 'fine'], ['#e9dcc2', 'media'], ['#e9dcc2', 'media'], ['#b9cdd6', 'sponge']] as const;
const TRAYS_FROM = 0.16;
const TRAY_REACH = 0.86;
const trayStep = (tall: number, radius: number): number => (tall * 0.8 - radius * 0.2) / TRAYS.length;

/** The see-through canister beside the tank: water in at the bottom, up through its trays, and back. */
function canister(bench: Bench, running: boolean): void {
  const { pen, inch, scene, fine } = bench;
  const { width, height, depth } = scene.box;
  const right = width / 2;
  const { x, z, tall: top } = CANISTER_AT(scene);
  const [inZ, outZ] = [depth * 0.78, depth * 0.32];
  tube(bench, [[right - 2.2, height * 0.3, inZ], [right - 2.2, height * 0.7, inZ], [right - 2, height + 0.7, inZ], [right + 0.6, height + 2, inZ], [right + 3.4, height + 0.6, depth * 0.6], [x - 1.35, height * 0.8, depth * 0.46], [x - 1.3, top + 0.2, z]], 0.62 * inch);
  tube(bench, [[right - 3.6, scene.waterline - 1.2, outZ], [right - 2.1, scene.waterline - 1.4, outZ], [right - 1.5, height, outZ], [right + 0.8, height + 1.8, outZ], [right + 4.4, height + 0.6, depth * 0.36], [x + 1.35, height * 0.78, depth * 0.4], [x + 1.3, top + 0.2, z]], 0.62 * inch);

  const { cx, base, top: lid, radius } = canisterBody(bench);
  const tall = base - lid;
  const across = (stops: Parameters<typeof linear>[3]): CanvasGradient => linear(pen, [cx - radius, 0], [cx + radius, 0], stops);
  drum(pen, cx, radius, lid + tall * 0.13, base - radius * 0.2, 0.2);
  pen.fillStyle = across([[0, 'rgba(188,214,222,.95)'], [0.25, 'rgba(240,249,251,.92)'], [0.75, 'rgba(205,228,234,.92)'], [1, 'rgba(150,186,198,.95)']]);
  pen.fill();

  const step = trayStep(tall, radius);
  const r = radius * TRAY_REACH;
  TRAYS.forEach(([color, fill], i) => {
    const y = lid + tall * TRAYS_FROM + i * step;
    within(pen, () => {
      drum(pen, cx, r, y, y + step - 2, 0.16);
      pen.fillStyle = color;
      pen.fill();
      pen.clip();
      const grains = fill === 'media' ? (fine ? 70 : 16) : fine ? 160 : 20;
      scatter(grains, 31 + i, (next) => {
        const [gx, gy] = [cx + (next() - 0.5) * radius * 1.8, y + next() * (step + 4)];
        if (fill !== 'media') {
          pen.fillStyle = next() > 0.5 ? 'rgba(255,255,255,.5)' : 'rgba(70,96,110,.3)';
          pen.fillRect(gx, gy, 1.2, 1.2);
          return;
        }
        const size = (0.34 + next() * 0.14) * inch * Math.min(1, radius / (3.5 * inch) + 0.1);
        pen.beginPath();
        pen.ellipse(gx, gy, size, size * 0.75, next() * 3, 0, TAU);
        pen.fillStyle = next() > 0.5 ? '#f6ecd8' : '#e0cfae';
        pen.fill();
        pen.strokeStyle = 'rgba(130,104,62,.55)';
        pen.lineWidth = 0.6;
        pen.stroke();
        disc(pen, gx, gy, size * 0.35, 'rgba(130,104,62,.55)');
      });
      pen.fillStyle = across([[0, 'rgba(60,84,96,.45)'], [0.3, 'rgba(255,255,255,.18)'], [0.7, 'rgba(255,255,255,0)'], [1, 'rgba(50,74,88,.5)']]);
      pen.fillRect(cx - radius, y - 6, radius * 2, step + 12);
    });
    pen.strokeStyle = 'rgba(70,96,110,.55)';
    pen.lineWidth = 0.8;
    pen.beginPath();
    pen.ellipse(cx, y, r, radius * 0.16, 0, 0, TAU);
    pen.stroke();
  });

  pen.fillStyle = 'rgba(255,255,255,.55)';
  pen.fillRect(cx - radius * 0.72, lid + tall * 0.2, radius * 0.1, tall * 0.68);
  drum(pen, cx, radius, lid, lid + tall * 0.13, 0.2);
  pen.fillStyle = across(DARK);
  pen.fill();
  pen.fillStyle = '#3c4a54';
  pen.beginPath();
  pen.ellipse(cx, lid, radius, radius * 0.2, 0, 0, TAU);
  pen.fill();
  drum(pen, cx, radius, base - radius * 0.36, base - radius * 0.1, 0.2);
  pen.fillStyle = across(DARK);
  pen.fill();
  disc(pen, cx + radius * 0.6, lid + tall * 0.075, 1.7, running ? '#7ff0c0' : '#7d8a92');
}

const SUMP_AT = ({ box: { width, height, depth } }: Scene): { x0: number; wide: number; tall: number; z: number } => ({
  x0: width / 2 + width * 0.03 + 2,
  wide: Math.min(14, width * 0.24),
  tall: height * 0.5,
  z: depth * 0.36,
});

/** A glass sump on the bench: down through a sponge and a bed of media, and pumped back up. */
function sump(bench: Bench, running: boolean): void {
  const { pen, at, inch, scene } = bench;
  const { width, height, depth } = scene.box;
  const { x0, wide, tall, z } = SUMP_AT(scene);
  const x1 = x0 + wide;
  tube(bench, [[width / 2 - 1.6, scene.waterline - 0.6, depth * 0.7], [width / 2 - 1.4, height + 1, depth * 0.7], [width / 2 + 1.4, height + 1, depth * 0.6], [x0 + wide * 0.16, tall + 1, z], [x0 + wide * 0.16, tall * 0.7, z]], 0.8 * inch);
  tube(bench, [[width / 2 - 3, scene.waterline - 1, depth * 0.3], [width / 2 - 2.4, height + 1.6, depth * 0.3], [x1 - wide * 0.1, height * 0.86, z], [x1 - wide * 0.14, tall * 0.2, z]], 0.62 * inch);
  const [left, floor] = at(x0, 0, z);
  const [right, floorRight] = at(x1, 0, z);
  const top = at(x0, tall, z)[1];
  const [w, h, lean] = [right - left, floor - top, floorRight - floor];
  within(pen, () => {
    pen.transform(1, lean / w, 0, 1, left, top);
    pen.fillStyle = 'rgba(150,212,224,.55)';
    pen.fillRect(0, h * 0.22, w, h * 0.78);
    pen.fillStyle = 'rgba(70,96,110,.75)';
    pen.fillRect(w * 0.28, h * 0.16, w * 0.08, h * 0.84);
    within(pen, () => {
      pen.beginPath();
      pen.rect(w * 0.4, h * 0.36, w * 0.3, h * 0.6);
      pen.clip();
      pen.fillStyle = '#e9dcc2';
      pen.fillRect(0, 0, w, h);
      scatter(60, 41, (next) => disc(pen, w * (0.4 + next() * 0.3), h * (0.36 + next() * 0.6), 0.3 * inch, next() > 0.5 ? '#f6ecd8' : '#d5c19a'));
    });
    pen.fillStyle = '#33414b';
    pen.beginPath();
    pen.roundRect(w * 0.78, h * 0.76, w * 0.16, h * 0.22, 2);
    pen.fill();
    disc(pen, w * 0.86, h * 0.82, 1.7, running ? '#7ff0c0' : '#7d8a92');
    pen.strokeStyle = 'rgba(86,150,140,.7)';
    pen.lineWidth = Math.max(1.2, inch * 0.16);
    pen.strokeRect(0, 0, w, h);
    pen.strokeStyle = 'rgba(255,255,255,.9)';
    pen.lineWidth = 1;
    polyline(pen, [[0, h * 0.22], [w, h * 0.22]]);
    pen.stroke();
  });
}

const SPONGE_AT = (scene: Scene): readonly [number, number] => [scene.box.width / 2 - scene.box.width * 0.13, scene.box.depth * 0.7];

function sponge({ pen, at, inch, scene }: Bench): void {
  const [x, z] = SPONGE_AT(scene);
  const [px, py, near] = at(x, bedHeight(scene, x, z), z);
  const u = inch * near * Math.min(1, scene.box.height / 13);
  pen.fillStyle = linear(pen, [px - 1.3 * u, 0], [px + 1.3 * u, 0], [[0, '#3a4650'], [0.4, '#66737d'], [1, '#29333b']]);
  pen.beginPath();
  pen.roundRect(px - 1.3 * u, py - 3.4 * u, 2.6 * u, 3.2 * u, 0.5 * u);
  pen.fill();
  pen.fillStyle = 'rgba(10,16,20,.35)';
  scatter(60, 17, (next) => pen.fillRect(px - 1.2 * u + next() * 2.3 * u, py - 3.2 * u + next() * 2.9 * u, 1.1, 1.1));
  const lift = at(x, Math.max(scene.waterline - 0.6, 0), z)[1];
  if (lift > py - 3.3 * u) return;
  pen.strokeStyle = 'rgba(230,240,244,.9)';
  pen.lineCap = 'butt';
  pen.lineWidth = 0.5 * u;
  polyline(pen, [[px, py - 3.3 * u], [px, lift]]);
  pen.stroke();
  pen.strokeStyle = 'rgba(60,80,92,.4)';
  pen.lineWidth = 0.8;
  pen.strokeRect(px - 0.25 * u, lift, 0.5 * u, py - 3.3 * u - lift);
}

const HOB_AT = ({ box }: Scene): Spot3 => [box.width / 2 - box.width * 0.2, box.height + 0.7, box.depth];

function hangOnBack({ pen, at, inch: u, scene }: Bench): void {
  const [x, y] = at(...HOB_AT(scene));
  pen.fillStyle = 'rgba(60,74,84,.9)';
  pen.beginPath();
  pen.roundRect(x - 3 * u, y - 1.2 * u, 6 * u, 3.4 * u, 0.5 * u);
  pen.fill();
  pen.fillStyle = 'rgba(255,255,255,.18)';
  pen.fillRect(x - 2.6 * u, y - 0.9 * u, 5.2 * u, 0.5 * u);
  pen.fillStyle = 'rgba(235,250,252,.75)';
  pen.fillRect(x - 2.2 * u, y + 2 * u, 4.4 * u, 1.1 * u);
}

interface FilterDrawing {
  /** In the water behind the plants, or on the bench in front of the glass. */
  stands: 'inside' | 'beside';
  draw: (bench: Bench, running: boolean) => void;
  media: (scene: Scene) => Spot3;
  /** Traces its media as they are drawn, for a stain to be laid over them. */
  trace: (bench: Bench) => void;
}

export const FILTERS: Record<FilterType, FilterDrawing> = {
  sponge: {
    stands: 'inside',
    draw: sponge,
    media: (scene) => {
      const [x, z] = SPONGE_AT(scene);
      return [x, bedHeight(scene, x, z) + 1.8 * Math.min(1, scene.box.height / 13), z];
    },
    trace: ({ pen, at, inch, scene }) => {
      const [x, z] = SPONGE_AT(scene);
      const [px, py, near] = at(x, bedHeight(scene, x, z), z);
      const u = inch * near * Math.min(1, scene.box.height / 13);
      pen.roundRect(px - 1.3 * u, py - 3.4 * u, 2.6 * u, 3.2 * u, 0.5 * u);
    },
  },
  hob: {
    stands: 'inside',
    draw: hangOnBack,
    media: HOB_AT,
    trace: ({ pen, at, inch, scene }) => {
      const [x, y] = at(...HOB_AT(scene));
      pen.roundRect(x - 3 * inch, y - 1.2 * inch, 6 * inch, 3.4 * inch, 0.5 * inch);
    },
  },
  canister: {
    stands: 'beside',
    draw: canister,
    media: (scene) => {
      const { x, z, tall } = CANISTER_AT(scene);
      return [x, tall * 0.48, z];
    },
    trace: (bench) => {
      const { cx, base, top, radius } = canisterBody(bench);
      const tall = base - top;
      const step = trayStep(tall, radius);
      TRAYS.forEach(([, fill], i) => {
        if (fill !== 'media') return;
        const y = top + tall * TRAYS_FROM + i * step;
        const r = radius * TRAY_REACH;
        bench.pen.moveTo(cx - r, y);
        bench.pen.lineTo(cx - r, y + step - 2);
        bench.pen.ellipse(cx, y + step - 2, r, radius * 0.16, 0, Math.PI, 0, true);
        bench.pen.lineTo(cx + r, y);
        bench.pen.ellipse(cx, y, r, radius * 0.16, 0, 0, Math.PI);
      });
    },
  },
  sump: {
    stands: 'beside',
    draw: sump,
    media: (scene) => {
      const { x0, wide, tall, z } = SUMP_AT(scene);
      return [x0 + wide * 0.55, tall * 0.34, z];
    },
    trace: ({ pen, at, scene }) => {
      const { x0, wide, tall, z } = SUMP_AT(scene);
      const [[x, y], [x1, y1]] = [at(x0 + wide * 0.4, tall * 0.64, z), at(x0 + wide * 0.7, tall * 0.04, z)];
      pen.rect(x, y, x1 - x, y1 - y);
    },
  },
};

export const HEATER_AT = ({ box }: Scene): Record<'top' | 'bottom', Spot3> => {
  const [x, z] = [box.width / 2 - box.width * 0.045, box.depth * 0.94];
  return { top: [x, box.height * 0.86, z], bottom: [x, box.height * 0.42, z] };
};

function heater({ pen, at, inch, scene }: Bench): void {
  const { top, bottom } = HEATER_AT(scene);
  const [[x, y0], [x1, y1]] = [at(...top), at(...bottom)];
  pen.lineCap = 'round';
  pen.lineWidth = 0.95 * inch;
  pen.strokeStyle = 'rgba(246,250,252,.88)';
  polyline(pen, [[x, y0], [x1, y1]]);
  pen.stroke();
  pen.lineWidth = 1.05 * inch;
  pen.strokeStyle = '#2b3640';
  polyline(pen, [[x, y0], [x, y0 + inch]]);
  pen.stroke();
  pen.lineWidth = 0.7;
  pen.strokeStyle = 'rgba(40,60,74,.4)';
  pen.strokeRect(x - 0.48 * inch, y0 - 0.4 * inch, 0.96 * inch, y1 - y0 + 0.8 * inch);
}

export function heaterElement({ pen, at, inch, scene }: Bench, heating: boolean): void {
  const { top, bottom } = HEATER_AT(scene);
  const [[x, y0], [x1, y1]] = [at(...top), at(...bottom)];
  pen.lineCap = 'round';
  pen.lineWidth = 0.38 * inch;
  pen.strokeStyle = heating ? '#e26a3c' : 'rgba(120,130,140,.7)';
  polyline(pen, [[x, y0 + 2.4 * inch], [x1, y1 - 0.6 * inch]]);
  pen.stroke();
}

const STONE_AT = ({ box }: Scene): readonly [number, number] => [-box.width * 0.33, box.depth * 0.8];
export const DIFFUSER_AT = ({ box }: Scene): readonly [number, number] => [-box.width * 0.38, box.depth * 0.7];

function airStone({ pen, at, inch, scene }: Bench): void {
  const [x, z] = STONE_AT(scene);
  const [px, py, near] = at(x, bedHeight(scene, x, z), z);
  pen.fillStyle = '#5c6a74';
  pen.beginPath();
  pen.roundRect(px - 1.2 * inch * near, py - 0.7 * inch * near, 2.4 * inch * near, 0.7 * inch * near, 2);
  pen.fill();
  const [tx, ty] = at(x, scene.box.height + 0.4, scene.box.depth * 0.98);
  pen.strokeStyle = 'rgba(240,246,248,.85)';
  pen.lineWidth = 0.22 * inch;
  pen.beginPath();
  pen.moveTo(px, py - 0.4 * inch);
  pen.quadraticCurveTo(px - 1.6 * inch, (py + ty) / 2, tx, ty);
  pen.stroke();
}

function diffuser(bench: Bench): void {
  const { pen, at, inch, scene } = bench;
  const [x, z] = DIFFUSER_AT(scene);
  const [px, py] = at(x, bedHeight(scene, x, z) + 1, z);
  pen.fillStyle = 'rgba(240,248,250,.95)';
  pen.beginPath();
  pen.ellipse(px, py, inch, 0.35 * inch, 0, 0, TAU);
  pen.fill();
  pen.strokeStyle = 'rgba(60,90,104,.5)';
  pen.lineWidth = 0.8;
  pen.stroke();
  const [tx, ty] = at(x, scene.box.height + 0.3, z);
  pen.strokeStyle = 'rgba(240,248,250,.9)';
  pen.lineWidth = 0.3 * inch;
  polyline(pen, [[px, py], [tx, ty]]);
  pen.stroke();
}

function powerhead({ pen, at, inch: u, scene: { box } }: Bench): void {
  const [x, y] = at(-box.width / 2 + 1.6, box.height * 0.68, box.depth * 0.8);
  pen.fillStyle = linear(pen, [x, y - u], [x, y + u], [[0, '#51616c'], [1, '#1f2a32']]);
  pen.beginPath();
  pen.roundRect(x - 1.3 * u, y - 0.9 * u, 2 * u, 1.8 * u, 0.4 * u);
  pen.fill();
  pen.fillStyle = '#33414b';
  pen.beginPath();
  pen.ellipse(x + 1.1 * u, y, 0.45 * u, u, 0, 0, TAU);
  pen.fill();
  pen.strokeStyle = 'rgba(220,234,240,.5)';
  pen.lineWidth = 0.8;
  for (const lean of [-0.6, 0, 0.6]) {
    polyline(pen, [[x + 1.1 * u, y - u * 0.9], [x + 1.1 * u + lean * u * 0.4, y + u * 0.9]]);
    pen.stroke();
  }
}

/** A box clipped on the back rim, its line running down into the water. */
function onTheRim({ pen, at, inch: u, scene: { box, waterline } }: Bench, across: number, fill: string, draw: (x: number, y: number) => void): void {
  const [x, y] = at(across * box.width, box.height, box.depth);
  const [, water] = at(across * box.width, waterline - 0.8, box.depth);
  pen.strokeStyle = 'rgba(236,246,248,.9)';
  pen.lineCap = 'round';
  pen.lineWidth = 0.22 * u;
  polyline(pen, [[x + 1.2 * u, y], [x + 1.2 * u, water]]);
  pen.stroke();
  pen.fillStyle = fill;
  pen.beginPath();
  pen.roundRect(x - 1.5 * u, y - 2.4 * u, 3 * u, 2.7 * u, 0.35 * u);
  pen.fill();
  draw(x, y);
}

const autoDoser = (bench: Bench): void =>
  onTheRim(bench, -0.18, '#aebbc2', (x, y) => {
    const { pen, inch: u } = bench;
    [['#5fa53a', -0.85], ['#8a5a3a', 0], ['#c9a467', 0.85]].forEach(([color, shift]) => {
      pen.fillStyle = color as string;
      pen.fillRect(x + (shift as number) * u - 0.3 * u, y - 1.7 * u, 0.6 * u, 1.5 * u);
    });
  });

const autoFeeder = (bench: Bench): void =>
  onTheRim(bench, 0.08, '#3c4a54', (x, y) => {
    const { pen, inch: u } = bench;
    disc(pen, x, y - 1.1 * u, u, 'rgba(232,240,244,.9)');
    disc(pen, x, y - 0.9 * u, 0.7 * u, '#b98a4a');
  });

function autoTopOff({ pen, at, inch: u, scene: { box, waterline } }: Bench): void {
  const [x, y] = at(-box.width * 0.47, waterline, box.depth * 0.9);
  const [, rim] = at(-box.width * 0.47, box.height + 0.5, box.depth * 0.9);
  pen.strokeStyle = 'rgba(236,246,248,.95)';
  pen.lineCap = 'round';
  pen.lineWidth = 0.28 * u;
  polyline(pen, [[x, rim], [x, y]]);
  pen.stroke();
  disc(pen, x, y, 0.42 * u, '#0b1117');
  disc(pen, x, y, 0.24 * u, '#7ff0c0');
}

export const FITTED: Record<Fitted, (bench: Bench) => void> = {
  heater,
  airPump: airStone,
  co2Generator: diffuser,
  powerhead,
  ato: autoTopOff,
  autoDoser,
  autoFeeder,
};

export function drawKitInside(bench: Bench): void {
  const { filter, devices } = bench.scene.kit;
  for (const [device, draw] of Object.entries(FITTED)) if (devices[device as Fitted]) draw(bench);
  if (filter && FILTERS[filter.type].stands === 'inside') FILTERS[filter.type].draw(bench, filter.running);
}

export function drawFilterBeside(bench: Bench): void {
  const { filter } = bench.scene.kit;
  if (filter && FILTERS[filter.type].stands === 'beside') FILTERS[filter.type].draw(bench, filter.running);
}

/** Where bubbles rise from, and how many are in the water at once. */
export function bubbling(scene: Scene): { from: Spot3; count: number }[] {
  const { kit, waterline } = scene;
  const streams: { from: Spot3; count: number }[] = [];
  if (kit.filter?.type === 'sponge' && kit.filter.running) {
    const [x, z] = SPONGE_AT(scene);
    streams.push({ from: [x, waterline - 0.9, z], count: 5 });
  }
  if (kit.devices.airPump?.running) {
    const [x, z] = STONE_AT(scene);
    streams.push({ from: [x, bedHeight(scene, x, z), z], count: 14 });
  }
  if (kit.devices.co2Generator?.running) {
    const [x, z] = DIFFUSER_AT(scene);
    streams.push({ from: [x, bedHeight(scene, x, z) + 1, z], count: 12 });
  }
  return streams;
}

export function canisterShadow(bench: Bench): void {
  const { pen, scene } = bench;
  if (scene.kit.filter?.type !== 'canister') return;
  const { cx, base, radius } = canisterBody(bench);
  within(pen, () => {
    pen.translate(cx + radius * 0.3, base);
    pen.scale(1, 0.2);
    disc(pen, 0, 0, radius * 2, radial(pen, [0, 0], radius * 2, [[0, 'rgba(28,58,76,.42)'], [1, 'rgba(28,58,76,0)']]));
  });
}
