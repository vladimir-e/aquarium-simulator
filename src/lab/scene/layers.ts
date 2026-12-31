import { ALGAE_KINDS } from '../../index.js';
import { BLOOMS, HARDSCAPE, PLANTS } from '../draw/catalogue.js';
import { greenness } from '../draw/blooms.js';
import { TAU, disc, linear, mix, polygon, polyline, radial, rgb, scatter, within, type Point, type Rgb } from '../draw/pen.js';
import { random } from '../draw/random.js';
import { flat, type Spot3 } from './camera.js';
import { canisterShadow, drawFilterBeside, drawKitInside, type Bench } from './devices.js';
import { bedHeight, type Piece, type Planted, type Scene } from './scene.js';

/** The parts of the picture that only change when the tank does, back to front. Each is painted once and kept. */
export type Paint = (bench: Bench) => void;

/** What the tank stands on: the open bench of a plate, or a board of the shelf. */
export type Footing = 'bench' | 'shelf';

const WHITE: Rgb = [255, 255, 255];
const BEDS: Record<NonNullable<Scene['bed']>, readonly [string, string, string]> = {
  sand: ['#efe0c4', '#dcc49b', '#c5a876'],
  gravel: ['#c9c1b2', '#a89f8d', '#857a68'],
  aqua_soil: ['#6e5a49', '#4b3a2e', '#33271f'],
};

interface Water {
  top: Rgb;
  middle: Rgb;
  bottom: Rgb;
}

function waterOf({ blooms }: Scene): Water {
  const green = greenness(blooms.greenWater);
  return {
    top: mix([203, 238, 243], [196, 222, 140], green),
    middle: mix([128, 202, 217], [140, 180, 84], green),
    bottom: mix([70, 146, 174], [84, 130, 52], green),
  };
}

const edges = ({ box }: Scene): readonly [left: number, right: number] => [-box.width / 2, box.width / 2];

const place = ({ at }: Bench, spots: readonly Spot3[]): Point[] => spots.map((spot) => flat(at(...spot)));

const quad = (bench: Bench, spots: readonly Spot3[]): void => polygon(bench.pen, place(bench, spots));

const line = (bench: Bench, spots: readonly Spot3[]): void => polyline(bench.pen, place(bench, spots));

const ripple = (count: number, spot: (i: number) => Spot3): Spot3[] => Array.from({ length: count }, (_, i) => spot(i));

const backWall = ({ waterline, box: { depth } }: Scene, [left, right]: readonly [number, number]): Spot3[] => [
  [left, 0, depth],
  [right, 0, depth],
  [right, waterline, depth],
  [left, waterline, depth],
];

/** The outline of the tank as it is seen, filled up to `top`. */
const silhouette = (scene: Scene, top: number): Spot3[] => {
  const [left, right] = edges(scene);
  const { depth } = scene.box;
  return [[left, 0, 0], [right, 0, 0], [right, 0, depth], [right, top, depth], [left, top, depth], [left, top, 0]];
};

/** Holds what is drawn next inside the glass. */
export const insideGlass = (bench: Bench): void => {
  quad(bench, silhouette(bench.scene, bench.scene.box.height));
  bench.pen.clip();
};

const isFilled = ({ waterline }: Scene): boolean => waterline > 0.5;

/** The shadow, the water's far walls and the bed. */
export const ground =
  (footing: Footing): Paint =>
  (bench) => {
    const { pen, at, inch, scene, fine } = bench;
    const { width, height, depth } = scene.box;
    const [left, right] = edges(scene);
    const water = waterOf(scene);
    within(pen, () => {
      pen.translate(...flat(at(0, 0, depth * 0.3)));
      pen.scale(1, footing === 'shelf' ? 0.1 : 0.2);
      const reach = width * inch * (footing === 'shelf' ? 0.6 : 0.72);
      disc(pen, 0, 0, reach, radial(pen, [0, 0], reach, [[0, 'rgba(28,58,76,.42)'], [0.55, 'rgba(28,58,76,.2)'], [1, 'rgba(28,58,76,0)']]));
    });
    canisterShadow(bench);

    if (isFilled(scene)) {
      const [top, bottom] = [at(0, height, depth)[1], at(0, 0, 0)[1]];
      quad(bench, backWall(scene, [left, right]));
      pen.fillStyle = linear(pen, [0, top], [0, bottom], [[0, rgb(water.top, 0.9)], [0.45, rgb(water.middle, 0.9)], [1, rgb(water.bottom, 0.95)]]);
      pen.fill();
      quad(bench, [[left, 0, 0], [left, 0, depth], [left, scene.waterline, depth], [left, scene.waterline, 0]]);
      pen.fillStyle = linear(pen, [0, top], [0, bottom], [[0, rgb(mix(water.top, WHITE, 0.35), 0.9)], [1, rgb(mix(water.bottom, WHITE, 0.15), 0.9)]]);
      pen.fill();
      quad(bench, [[right, 0, 0], [right, 0, depth], [right, scene.waterline, depth], [right, scene.waterline, 0]]);
      pen.fillStyle = rgb(water.middle, 0.22);
      pen.fill();
    }

    if (scene.bed) {
      const [light, dark] = BEDS[scene.bed];
      const rim = (z: number): Spot3[] => ripple(27, (i) => [left + (width * i) / 26, bedHeight(scene, left + (width * i) / 26, z), z]);
      quad(bench, [...rim(depth), ...rim(0).reverse()]);
      pen.fillStyle = linear(pen, [0, at(0, bedHeight(scene, 0, depth), depth)[1]], [0, at(0, bedHeight(scene, 0, 0), 0)[1]], [[0, dark], [1, light]]);
      pen.fill();
      within(pen, () => {
        pen.clip();
        scatter(fine ? 3600 : 500, 80, (next) => {
          const [z, x] = [next() * depth, left + next() * width];
          const [px, py, near] = at(x, bedHeight(scene, x, z), z);
          pen.fillStyle = next() > 0.5 ? 'rgba(255,250,235,.5)' : 'rgba(80,60,36,.28)';
          const size = (0.5 + next() * 1.1) * near * (inch / 13 + 0.3);
          pen.fillRect(px, py, size * 1.4, size * 0.7);
        });
      });
    }

    const seam = (spots: readonly Spot3[]): void => {
      const weight = Math.max(1.4, 0.26 * inch) * 0.7;
      line(bench, spots);
      pen.strokeStyle = 'rgba(110,164,156,.5)';
      pen.lineWidth = weight;
      pen.stroke();
      line(bench, spots);
      pen.strokeStyle = 'rgba(240,252,249,.8)';
      pen.lineWidth = weight * 0.4;
      pen.stroke();
    };
    seam([[left, height, depth], [left, scene.bed ? bedHeight(scene, left, depth) : 0, depth]]);
    if (!scene.bed) {
      seam([[left, 0, depth], [right, 0, depth]]);
      seam([[left, 0, 0], [left, 0, depth]]);
    }
  };

/** What the lamp does behind everything alive: the glow, the net of light on the bed, and what falls through onto the bench. */
export const lightBehind =
  (footing: Footing): Paint =>
  (bench) => {
    const { pen, at, inch, scene, fine } = bench;
    const { width, depth } = scene.box;
    const [left, right] = edges(scene);
    if (footing === 'bench' && isFilled(scene)) {
      within(pen, () => {
        pen.translate(...flat(at(-width * 0.05, 0, -5)));
        pen.scale(1, 0.15);
        const reach = width * inch * 0.6;
        disc(pen, 0, 0, reach, radial(pen, [0, 0], reach, [[0, 'rgba(178,240,246,.62)'], [0.5, 'rgba(178,236,246,.3)'], [1, 'rgba(178,236,246,0)']]));
      });
      pen.strokeStyle = 'rgba(255,255,255,.75)';
      scatter(34, 78, (next, i) => {
        const [x, z] = [left * 0.9 + next() * width * 0.8, -0.8 - next() * 3.6];
        pen.lineWidth = 0.4 + next() * 0.8;
        pen.globalAlpha = (0.2 + next() * 0.5) * (1 - Math.abs(x / width) * 1.2);
        line(bench, ripple(5, (j) => [x + j * 0.55, 0, z + Math.sin(j * 1.5 + i) * 0.3]));
        pen.stroke();
      });
      pen.globalAlpha = 1;
    }
    if (isFilled(scene)) {
      within(pen, () => {
        quad(bench, backWall(scene, [left, right]));
        pen.clip();
        const [lx, ly] = at(-width * 0.02, scene.waterline, depth * 0.5);
        const reach = width * inch * 0.46;
        disc(pen, lx, ly, reach, radial(pen, [lx, ly], reach, [[0, 'rgba(255,255,255,.85)'], [0.4, 'rgba(255,255,255,.35)'], [1, 'rgba(255,255,255,0)']]));
      });
    }
    if (scene.bed && fine) {
      pen.strokeStyle = 'rgba(255,255,255,.55)';
      scatter(54, 79, (next, i) => {
        const [x, z] = [left + next() * (width - 3.2), next() * depth];
        pen.lineWidth = 0.6 + next() * 1.1;
        pen.globalAlpha = 0.25 + next() * 0.5;
        line(
          bench,
          ripple(6, (j) => [x + j * 0.62, bedHeight(scene, x, z) + 0.02, Math.max(0, Math.min(depth, z + Math.sin(j * 1.7 + i) * 0.5))])
        );
        pen.stroke();
      });
      pen.globalAlpha = 1;
    }
  };

export const isNear = ({ box }: Scene, { z }: { z: number }): boolean => z < box.depth * 0.45;

/** Everything rooted or set down in one half of the tank that never sways: stone, wood and carpets. */
export const settled =
  (near: boolean): Paint =>
  (bench) => {
    const { pen, at, inch, scene } = bench;
    const { hardscape, plants } = scene;
    const carpets = plants.filter(({ form }) => form === 'carpet').slice(0, 60);
    const items: ({ z: number } & ({ piece: Piece } | { plant: Planted; x: number; patch: number }))[] = [
      ...hardscape.map((piece) => ({ z: piece.z, piece })),
      ...carpets.flatMap((plant) =>
        [0, 1, 2].map((patch) => {
          const across = (plant.x / scene.box.width + 0.5 + patch * 0.33) % 1;
          const back = 0.08 + ((plant.z / scene.box.depth + patch * 0.29) % 0.72);
          return { x: (across - 0.5) * 0.92 * scene.box.width, z: back * scene.box.depth, plant, patch };
        })
      ),
    ];
    for (const item of items.filter((one) => isNear(scene, one) === near).sort((a, b) => b.z - a.z)) {
      within(pen, () => {
        if ('piece' in item) {
          const { piece } = item;
          const [x, y, scale] = at(piece.x, piece.y, piece.z);
          pen.translate(x, y);
          if (piece.flipped) pen.scale(-1, 1);
          HARDSCAPE[piece.type](pen, inch * scale * 0.93 * piece.scale, piece.seed);
          return;
        }
        const { plant, patch } = item;
        const [x, y, scale] = at(item.x, bedHeight(scene, item.x, item.z) - 0.15, item.z);
        pen.translate(x, y);
        PLANTS[plant.species].draw(pen, inch * scale, plant.seed + patch, plant.fullness);
      });
    }
    if (near) return;
    drawKitInside(bench);
    if (!isFilled(scene)) return;
    const [left, right] = edges(scene);
    const { depth } = scene.box;
    quad(bench, [[left, bedHeight(scene, left, depth), depth], [right, bedHeight(scene, right, depth), depth], [right, scene.waterline, depth], [left, scene.waterline, depth]]);
    pen.fillStyle = rgb(waterOf(scene).middle, 0.12);
    pen.fill();
  };

/** The front pane and everything on it, the surface, the cut face of the bed, the filter beside the tank and the lamp. */
export const glass: Paint = (bench) => {
  const { pen, at, inch, scene, fine } = bench;
  const { box, waterline, bed, kit } = scene;
  const { width, height, depth } = box;
  const [left, right] = edges(scene);
  const water = waterOf(scene);
  drawFilterBeside(bench);

  if (isFilled(scene)) {
    const [top, bottom] = [at(0, waterline, 0)[1], at(0, 0, 0)[1]];
    quad(bench, [[left, 0, 0], [right, 0, 0], [right, waterline, 0], [left, waterline, 0]]);
    pen.fillStyle = linear(pen, [0, top], [0, bottom], [[0, rgb(water.top, 0.03)], [1, rgb(water.bottom, 0.07)]]);
    pen.fill();
    quad(bench, [[left, waterline, 0], [right, waterline, 0], [right, waterline, depth], [left, waterline, depth]]);
    pen.fillStyle = linear(pen, [0, at(0, waterline, depth)[1]], [0, top], [
      [0, 'rgba(255,255,255,.82)'],
      [0.55, rgb(mix(water.top, WHITE, 0.4), 0.62)],
      [1, rgb(water.top, 0.5)],
    ]);
    pen.fill();
    within(pen, () => {
      pen.clip();
      pen.strokeStyle = 'rgba(255,255,255,.85)';
      scatter(fine ? 26 : 6, 81, (next, i) => {
        const [z, x] = [next() * depth, left + next() * width];
        pen.lineWidth = 0.4 + next() * 0.8;
        pen.globalAlpha = 0.35 + next() * 0.5;
        line(bench, ripple(8, (j) => [x + j * 0.8, waterline, z + Math.sin(j + i) * 0.22]));
        pen.stroke();
      });
    });
    line(bench, [[left, waterline, 0], [right, waterline, 0], [right, waterline, depth]]);
    pen.strokeStyle = 'rgba(255,255,255,.95)';
    pen.lineWidth = fine ? 1.8 : 1;
    pen.stroke();
    line(bench, [[left, waterline - 0.2, 0], [right, waterline - 0.2, 0], [right, waterline - 0.2, depth]]);
    pen.strokeStyle = rgb(mix(water.bottom, [20, 60, 80], 0.4), 0.5);
    pen.lineWidth = 0.9;
    pen.stroke();
  }

  if (bed) {
    const [light, middle, dark] = BEDS[bed];
    const [top, bottom] = [at(0, bedHeight(scene, 0, 0), 0)[1], at(0, 0, 0)[1]];
    const rim = ripple(27, (i) => [left + (width * i) / 26, bedHeight(scene, left + (width * i) / 26, 0), 0]);
    quad(bench, [...rim, [right, 0.25, 0], [left, 0.25, 0]]);
    pen.fillStyle = linear(pen, [0, top], [0, bottom], [[0, light], [0.45, middle], [1, dark]]);
    pen.fill();
    within(pen, () => {
      pen.clip();
      const grains = ['rgba(255,250,236,.55)', 'rgba(104,78,44,.36)', 'rgba(70,52,30,.3)'];
      scatter(fine ? 1900 : 160, 82, (next) => {
        const [px, py] = at(left + next() * width, next() * bedHeight(scene, 0, 0), 0);
        const size = ((0.5 + next() * 1.3) * inch) / 13;
        pen.fillStyle = grains[Math.floor(next() * 3)]!;
        pen.beginPath();
        pen.ellipse(px, py, size, size * 0.75, 0, 0, TAU);
        pen.fill();
      });
      pen.fillStyle = 'rgba(74,50,26,.5)';
      scatter(fine ? Math.round(scene.mulm * 220) : 0, 83, (next) => {
        const x = left + next() * width;
        const [px, py] = at(x, bedHeight(scene, x, 0) - 0.1 - next() ** 2 * 0.9, 0);
        pen.beginPath();
        pen.ellipse(px, py, 1.3 + next() * 2, 0.7, 0, 0, TAU);
        pen.fill();
      });
    });
    quad(bench, [[right, bedHeight(scene, right, 0), 0], [right, bedHeight(scene, right, depth), depth], [right, 0.25, depth], [right, 0.25, 0]]);
    pen.fillStyle = linear(pen, [0, top], [0, bottom], [[0, middle], [1, dark]]);
    pen.fill();
    pen.fillStyle = 'rgba(40,40,30,.14)';
    pen.fill();
  }

  within(pen, () => {
    const pane = place(bench, [[left, 0.3, 0], [right, 0.3, 0], [right, waterline, 0], [left, waterline, 0]]);
    polygon(pen, pane);
    pen.clip();
    const [xs, ys] = [pane.map(([x]) => x), pane.map(([, y]) => y)];
    const [x, y] = [Math.min(...xs), Math.min(...ys)];
    const area = { x, y, width: Math.max(...xs) - x, height: Math.max(...ys) - y, inch };
    for (const kind of ALGAE_KINDS) if (scene.blooms[kind] > 0) BLOOMS[kind](pen, area, scene.blooms[kind], 84);
  });

  quad(bench, [[right, 0, 0], [right, 0, depth], [right, height, depth], [right, height, 0]]);
  pen.fillStyle = linear(pen, [at(right, 0, 0)[0], 0], [at(right, 0, depth)[0], 0], [
    [0, 'rgba(255,255,255,.3)'],
    [0.5, 'rgba(255,255,255,.1)'],
    [1, 'rgba(190,226,230,.34)'],
  ]);
  pen.fill();
  within(pen, () => {
    quad(bench, [[left, 0, 0], [right, 0, 0], [right, height, 0], [left, height, 0]]);
    pen.clip();
    const [[x0, y0], [x1], [, y1]] = [at(left, height, 0), at(right, height, 0), at(left, 0, 0)];
    const across = x1 - x0;
    for (const [start, wide, strength] of [[0.06, 0.1, 0.2], [0.19, 0.03, 0.13], [0.78, 0.07, 0.1]] as const) {
      const [a, b, lean] = [x0 + across * start, x0 + across * (start + wide), across * 0.13];
      polygon(pen, [[a, y0 - 20], [b, y0 - 20], [b - lean, y1], [a - lean, y1]]);
      pen.fillStyle = linear(pen, [0, y0], [0, y1], [[0, `rgba(255,255,255,${strength * 1.7})`], [0.8, 'rgba(255,255,255,0)']]);
      pen.fill();
    }
  });

  const weight = Math.max(1.4, 0.26 * inch);
  const edge = (spots: readonly Spot3[], heavier: number, alpha = 1): void => {
    pen.lineCap = 'butt';
    line(bench, spots);
    pen.strokeStyle = `rgba(86,150,140,${0.62 * alpha})`;
    pen.lineWidth = weight * heavier;
    pen.stroke();
    line(bench, spots);
    pen.strokeStyle = `rgba(226,250,244,${0.95 * alpha})`;
    pen.lineWidth = weight * heavier * 0.42;
    pen.stroke();
  };
  edge([[left, height, depth], [right, height, depth]], 0.8, 0.8);
  edge([[left, height, 0], [left, height, depth]], 0.85, 0.9);
  edge([[right, height, 0], [right, height, depth]], 0.95);
  edge([[right, 0, 0], [right, 0, depth]], 0.95);
  edge([[right, 0, depth], [right, height, depth]], 0.8, 0.7);
  edge([[left, 0, 0], [right, 0, 0]], 1.1);
  edge([[left, height, 0], [right, height, 0]], 1.05);
  edge([[left, 0, 0], [left, height, 0]], 1.05);
  edge([[right, 0, 0], [right, height, 0]], 1.2);

  if (kit.lid) {
    quad(bench, [[left, height + 0.2, 0], [right, height + 0.2, 0], [right, height + 0.2, depth], [left, height + 0.2, depth]]);
    pen.fillStyle = 'rgba(225,242,244,.5)';
    pen.fill();
    pen.strokeStyle = 'rgba(86,150,140,.6)';
    pen.lineWidth = 1;
    pen.stroke();
  }
  if (kit.lamp) lampBody(bench);
};

function lampAt({ box: { width, height, depth } }: Scene): { y: number; half: number; thick: number; front: number; back: number } {
  return {
    y: height + Math.max(3.2, height * 0.21),
    half: width * 0.4,
    thick: Math.max(0.5, (0.62 * width) / 48),
    front: depth * 0.34,
    back: depth * 0.66,
  };
}

/** One machined bar on two wires. */
function lampBody(bench: Bench): void {
  const { pen, at, scene, fine } = bench;
  const { y, half, thick, front, back } = lampAt(scene);
  if (fine) {
    pen.lineWidth = 0.8;
    for (const x of [-half * 0.72, half * 0.72]) {
      const [px, py] = at(x, y, scene.box.depth * 0.5);
      pen.strokeStyle = linear(pen, [0, py - 46], [0, py], [[0, 'rgba(70,88,100,0)'], [1, 'rgba(70,88,100,.6)']]);
      polyline(pen, [[px, py], [px, py - 46]]);
      pen.stroke();
    }
  }
  quad(bench, [[-half, y + thick, front], [half, y + thick, front], [half, y + thick, back], [-half, y + thick, back]]);
  pen.fillStyle = '#f4f7f8';
  pen.fill();
  quad(bench, [[-half, y, front], [half, y, front], [half, y + thick, front], [-half, y + thick, front]]);
  pen.fillStyle = linear(pen, [0, at(0, y + thick, front)[1]], [0, at(0, y, front)[1]], [[0, '#dfe5e8'], [1, '#a9b5bc']]);
  pen.fill();
  quad(bench, [[half, y, front], [half, y, back], [half, y + thick, back], [half, y + thick, front]]);
  pen.fillStyle = '#93a1a9';
  pen.fill();
  line(bench, [[-half, y, front], [half, y, front]]);
  pen.strokeStyle = '#6b7780';
  pen.lineWidth = fine ? 2.2 : 1;
  pen.stroke();
}

/** The lamp burning: its lit edge and the light between it and the water. */
export const lampLight: Paint = (bench) => {
  const { pen, at, scene, fine } = bench;
  const { depth } = scene.box;
  const [left, right] = edges(scene);
  const { y, half, front } = lampAt(scene);
  const [[x0, top], [x1], [w0, water], [w1]] = [at(-half, y, depth * 0.5), at(half, y, depth * 0.5), at(left * 0.96, scene.waterline, depth * 0.5), at(right * 0.96, scene.waterline, depth * 0.5)];
  for (let i = 0; i < 7; i++) {
    const inset = (i / 6) * 0.09 * (x1 - x0);
    polygon(pen, [[x0 + inset, top], [x1 - inset, top], [w1 - inset * 1.2, water], [w0 + inset * 1.2, water]]);
    pen.fillStyle = linear(pen, [0, top], [0, water], [[0, 'rgba(255,249,224,.2)'], [1, 'rgba(255,249,224,.015)']]);
    pen.fill();
  }
  line(bench, [[-half, y, front], [half, y, front]]);
  pen.strokeStyle = '#fff8dc';
  pen.lineWidth = fine ? 2.2 : 1;
  pen.stroke();
};

/** One set of shafts falling through the water. Two of them fade in and out of each other. */
export const shafts =
  (set: number): Paint =>
  (bench) => {
    const { pen, at, inch, scene } = bench;
    if (scene.waterline < 1) return;
    const { width, depth } = scene.box;
    const [left, right] = edges(scene);
    const floor = bedHeight(scene, 0, 0);
    quad(bench, [[left, floor, 0], [right, floor, 0], [right, scene.waterline, 0], [left, scene.waterline, 0]]);
    pen.clip();
    const next = random(9 + set * 31);
    for (let i = 0; i < 9; i++) {
      const across = -0.42 + next() * 0.84;
      const wide = (0.012 + next() * 0.05) * width * inch;
      const [ax, ay] = at(across * width, scene.waterline, depth * 0.5);
      const [bx, by] = at(across * 1.28 * width, 1, depth * 0.5);
      polygon(pen, [[ax - wide / 2, ay], [ax + wide / 2, ay], [bx + wide * 1.5, by], [bx - wide * 1.5, by]]);
      pen.fillStyle = linear(pen, [0, ay], [0, by], [[0, `rgba(255,255,255,${0.1 + next() * 0.15})`], [0.85, 'rgba(255,255,255,0)']]);
      pen.fill();
    }
  };

/** What the dark takes from the tank with the lamp off. */
export const nightfall: Paint = (bench) => {
  const { pen, at, scene } = bench;
  const { height, depth } = scene.box;
  quad(bench, silhouette(scene, scene.waterline));
  pen.fillStyle = linear(pen, [0, at(0, height, depth)[1]], [0, at(0, 0, 0)[1]], [[0, 'rgba(24,46,74,.5)'], [1, 'rgba(14,30,52,.62)']]);
  pen.fill();
};
