import { TAU, leaf, scatter, type Pen } from './pen.js';
import { random } from './random.js';

/**
 * A plant is drawn standing on the pen's origin, `inch` units to the inch at the
 * height it is drawn for. `fullness`, 0 to 1, is how much of its grown unit is
 * there: how many leaves it carries, never how tall they stand.
 */
export type PlantDraw = (pen: Pen, inch: number, seed: number, fullness: number) => void;

type LeafColors = readonly [string, string, string, string];

const outermostFirst = <T extends { lean: number }>(leaves: T[]): T[] => leaves.sort((a, b) => Math.abs(b.lean) - Math.abs(a.lean));

const FERN: readonly LeafColors[] = [
  ['#2f5a2c', '#3f7d38', '#63a04a', 'rgba(28,60,24,.65)'],
  ['#365f2c', '#4b8b3c', '#79b255', 'rgba(28,60,24,.6)'],
];

export const javaFern: PlantDraw = (pen, inch, seed, fullness) => {
  const next = random(seed);
  const count = Math.round(5 + fullness * 13);
  const fronds = outermostFirst(
    Array.from({ length: count }, (_, i) => ({
      lean: ((i + 0.5) / count - 0.5) * 2.5 + (next() - 0.5) * 0.25,
      length: (5.2 + next() * 2.6) * inch,
    }))
  );
  pen.strokeStyle = '#4a4a2c';
  pen.lineWidth = 0.4 * inch;
  pen.lineCap = 'round';
  pen.beginPath();
  pen.moveTo(-1.6 * inch, 0);
  pen.quadraticCurveTo(0, -0.3 * inch, 1.6 * inch, 0.05 * inch);
  pen.stroke();
  for (const { lean, length } of fronds) {
    leaf(
      pen,
      [lean * 0.9 * inch, 0],
      { heading: lean - Math.PI / 2, length, width: (0.85 + next() * 0.3) * inch, bend: lean * 0.62 + (next() - 0.5) * 0.3, veins: 2 },
      FERN[next() < 0.5 ? 0 : 1]!
    );
  }
};

export const anubias: PlantDraw = (pen, inch, seed, fullness) => {
  const next = random(seed);
  const count = Math.round(4 + fullness * 10);
  const leaves = outermostFirst(
    Array.from({ length: count }, (_, i) => ({
      lean: ((i + 0.5) / count - 0.5) * 2.5 + (next() - 0.5) * 0.3,
      length: (3.2 + next() * 2) * inch,
    }))
  );
  pen.strokeStyle = '#55602f';
  pen.lineWidth = 0.45 * inch;
  pen.lineCap = 'round';
  pen.beginPath();
  pen.moveTo(-1.8 * inch, 0.05 * inch);
  pen.lineTo(1.8 * inch, 0);
  pen.stroke();
  for (const { lean, length } of leaves) {
    const heading = lean - Math.PI / 2;
    const x = lean * 0.9 * inch;
    const [ex, ey] = [x + Math.cos(heading) * length * 0.55, Math.sin(heading) * length * 0.55];
    pen.strokeStyle = '#5d7a38';
    pen.lineWidth = 0.16 * inch;
    pen.beginPath();
    pen.moveTo(x, 0);
    pen.quadraticCurveTo(x, ey * 0.6, ex, ey);
    pen.stroke();
    leaf(pen, [ex, ey], { heading: heading + lean * 0.35, length: length * 0.72, width: 1.75 * inch, bend: lean * 0.4, veins: 2 }, [
      '#1f4a2a',
      '#2d6a37',
      '#4a8c48',
      'rgba(150,190,120,.55)',
    ]);
  }
};

const SWORD: readonly LeafColors[] = [
  ['#4d7d33', '#5f9c3e', '#93c65c', 'rgba(220,240,180,.5)'],
  ['#56883a', '#72ad47', '#a9d670', 'rgba(225,245,190,.5)'],
];

export const amazonSword: PlantDraw = (pen, inch, seed, fullness) => {
  const next = random(seed);
  const count = Math.round(5 + fullness * 13);
  const leaves = outermostFirst(
    Array.from({ length: count }, (_, i) => {
      const across = (i + 0.5) / count - 0.5;
      return {
        lean: across * 2.1 + (next() - 0.5) * 0.2,
        length: (9 + next() * 4.5) * inch * (1 - Math.abs(across) * 0.55),
      };
    })
  );
  for (const { lean, length } of leaves) {
    leaf(
      pen,
      [lean * 0.35 * inch, 0],
      { heading: lean * 0.5 - Math.PI / 2, length, width: 1.75 * inch * Math.sqrt(0.4 + fullness * 0.6), bend: lean * 0.62, veins: 2, stalk: 0.26 },
      SWORD[next() < 0.45 ? 0 : 1]!
    );
  }
};

export const dwarfHairgrass: PlantDraw = (pen, inch, seed, fullness) => {
  const greens = ['#6fae3f', '#86c24e', '#5a9a37', '#a3d565'];
  pen.lineCap = 'round';
  pen.lineWidth = 0.09 * inch;
  scatter(Math.round(12 + fullness * 58), seed, (next, i) => {
    const x = (next() - 0.5) * 4.6 * inch;
    const lean = (next() - 0.5) * 0.8;
    const length = (1.2 + next() * 1.5) * 0.78 * inch;
    pen.strokeStyle = greens[i % 4]!;
    pen.beginPath();
    pen.moveTo(x, 0);
    pen.quadraticCurveTo(x + lean * 0.2 * length, -length * 0.6, x + lean * length, -length);
    pen.stroke();
  });
};

export const monteCarlo: PlantDraw = (pen, inch, seed, fullness) => {
  const greens = ['#5fa53a', '#7cc04c', '#4c8f32', '#9bd866'];
  scatter(Math.round(24 + fullness * 110), seed, (next, i) => {
    const x = (next() + next() - 1) * 2.5 * inch;
    const y = -next() * 0.75 * inch * (1 - Math.abs(x) / (2.9 * inch));
    pen.fillStyle = greens[i % 4]!;
    pen.beginPath();
    pen.ellipse(x, y, 0.17 * inch, 0.12 * inch, next() * 3, 0, TAU);
    pen.fill();
  });
};
