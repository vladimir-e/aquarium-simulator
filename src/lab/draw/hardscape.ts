import { TAU, linear, outline, polygon, polyline, scatter, within, type Pen, type Point, type Rgb } from './pen.js';
import { random } from './random.js';

/** A piece is drawn standing on the pen's origin, `inch` units to the inch. */
export type HardscapeDraw = (pen: Pen, inch: number, seed: number) => void;

interface LimbStep {
  at: Point;
  heading: number;
  width: number;
}

export const driftwood: HardscapeDraw = (pen, inch, seed) => {
  const next = random(seed);
  const limb = ([x, y]: Point, heading: number, length: number, from: number, to: number, bend: number, index: number): LimbStep[] => {
    const steps = 26;
    const path: LimbStep[] = [];
    let [px, py, turn] = [x, y, heading];
    for (let i = 0; i <= steps; i++) {
      const along = i / steps;
      path.push({ at: [px, py], heading: turn, width: (from + (to - from) * along ** 0.8) * (1 + Math.sin(along * 9 + seed) * 0.07) });
      turn += bend / steps + Math.sin(along * 7 + seed * index) * 0.035;
      px += (Math.cos(turn) * length) / steps;
      py += (Math.sin(turn) * length) / steps;
    }
    const side = (sign: number): Point[] =>
      path.map(({ at, heading: h, width }) => [at[0] + (sign * Math.sin(h) * width) / 2, at[1] - (sign * Math.cos(h) * width) / 2]);
    const edge = [...side(1), ...side(-1).reverse()];
    outline(pen, edge);
    pen.fillStyle = '#7b5a3f';
    pen.fill();
    within(pen, () => {
      pen.clip();
      pen.globalAlpha = 0.78;
      const grains = Math.max(9, Math.floor(from * 1.4));
      pen.lineWidth = (from / grains) * 1.25;
      for (let k = 0; k < grains; k++) {
        const across = (k / (grains - 1) - 0.5) * 1.04;
        const light = Math.max(0, Math.min(1, (1 - Math.abs(across + 0.28) * 1.15) * 0.75 + next() * 0.38));
        pen.strokeStyle = `rgb(${Math.round(66 + light * 128)},${Math.round(44 + light * 104)},${Math.round(30 + light * 78)})`;
        polyline(
          pen,
          path.map(({ at, heading: h, width }, i) => {
            const offset = across * width + Math.sin(i * 0.7 + k) * width * 0.02;
            return [at[0] - Math.sin(h) * offset, at[1] + Math.cos(h) * offset];
          })
        );
        pen.stroke();
      }
    });
    outline(pen, edge);
    pen.strokeStyle = 'rgba(44,28,18,.55)';
    pen.lineWidth = 0.6;
    pen.stroke();
    return path;
  };

  const trunk = limb([-7 * inch, 0.3 * inch], -0.42, 13 * inch, 2.5 * inch, inch, 0.5, 1);
  const branch = (step: number, heading: number, length: number, from: number, to: number, bend: number, index: number): void => {
    limb(trunk[step]!.at, heading, length * inch, from * inch, to * inch, bend, index);
  };
  branch(9, -1.35, 6.4, 1.3, 0.22, 0.55, 2);
  branch(15, -1.0, 5.6, 1.05, 0.16, -0.65, 3);
  branch(20, -0.5, 4.8, 0.8, 0.14, 0.7, 4);
  branch(5, -2.3, 4.4, 1.0, 0.18, 0.6, 5);
  branch(12, 0.35, 4.6, 1.0, 0.3, 0.2, 6);
};

const rock =
  (stone: Rgb): HardscapeDraw =>
  (pen, inch, seed) => {
    const next = random(seed);
    const facets = 9;
    const edge: Point[] = Array.from({ length: facets }, (_, i) => {
      const angle = Math.PI + (i / (facets - 1)) * Math.PI;
      return [Math.cos(angle) * (2.6 + next() * 1.1) * inch, Math.sin(angle) * (2 + next() * 1.5) * inch];
    });
    edge.push([2.9 * inch, 0.4 * inch], [-2.9 * inch, 0.4 * inch]);
    const shade = (by: (v: number) => number): string => `rgb(${stone.map((v) => Math.round(by(v))).join(',')})`;
    polygon(pen, edge);
    pen.fillStyle = linear(pen, [-2 * inch, -3 * inch], [2 * inch, inch], [
      [0, shade((v) => v + 58)],
      [0.5, shade((v) => v)],
      [1, shade((v) => v * 0.6)],
    ]);
    pen.fill();
    within(pen, () => {
      pen.clip();
      const peak: Point = [-0.4 * inch, -1.6 * inch];
      for (let i = 0; i < facets; i++) {
        const tone = next();
        polygon(pen, [peak, edge[i]!, edge[i + 1]!]);
        pen.fillStyle = tone > 0.5 ? `rgba(255,255,255,${(tone - 0.5) * 0.42})` : `rgba(20,28,36,${(0.5 - tone) * 0.42})`;
        pen.fill();
      }
      pen.strokeStyle = 'rgba(255,255,255,.2)';
      pen.lineWidth = 0.5;
      for (let i = 0; i < 14; i++) {
        const y = (-3.4 + i * 0.3) * inch;
        polyline(pen, [[-3 * inch, y + next() * 3], [3 * inch, y + 0.9 * inch + next() * 3]]);
        pen.stroke();
      }
      for (let i = 0; i < 90; i++) {
        pen.fillStyle = next() > 0.5 ? 'rgba(255,255,255,.25)' : 'rgba(20,28,36,.2)';
        pen.fillRect((next() - 0.5) * 6 * inch, -next() * 3.6 * inch, 1, 1);
      }
    });
    polygon(pen, edge);
    pen.strokeStyle = 'rgba(40,50,58,.5)';
    pen.lineWidth = 0.6;
    pen.stroke();
  };

export const neutralRock = rock([126, 134, 140]);
export const calciteRock = rock([196, 190, 176]);

/** A moulded arch, the one thing in the tank nobody would take for real. */
export const plasticDecoration: HardscapeDraw = (pen, inch) => {
  const block = (x: number, y: number, width: number, height: number): void => {
    pen.fillStyle = linear(pen, [x, y], [x + width, y], [[0, '#c9cfd6'], [0.35, '#e4e8ec'], [1, '#8f9aa6']]);
    pen.beginPath();
    pen.roundRect(x, y, width, height, 0.18 * inch);
    pen.fill();
    pen.strokeStyle = 'rgba(60,72,84,.45)';
    pen.lineWidth = 0.6;
    pen.stroke();
  };
  for (const x of [-2.5, 1.3]) for (let i = 0; i < 4; i++) block(x * inch, (-0.7 - i * 0.72) * inch, 1.2 * inch, 0.74 * inch);
  pen.fillStyle = linear(pen, [0, -5 * inch], [0, -2.9 * inch], [[0, '#e4e8ec'], [1, '#a4aeb8']]);
  pen.beginPath();
  pen.arc(0, -2.9 * inch, 2.5 * inch, Math.PI, 0);
  pen.arc(0, -2.9 * inch, 1.3 * inch, 0, Math.PI, true);
  pen.closePath();
  pen.fill();
  pen.stroke();
  scatter(6, 1, (_, i) => {
    const angle = Math.PI + ((i + 0.5) / 6) * Math.PI;
    polyline(pen, [
      [Math.cos(angle) * 1.3 * inch, -2.9 * inch + Math.sin(angle) * 1.3 * inch],
      [Math.cos(angle) * 2.5 * inch, -2.9 * inch + Math.sin(angle) * 2.5 * inch],
    ]);
    pen.stroke();
  });
  pen.fillStyle = 'rgba(40,52,64,.18)';
  pen.beginPath();
  pen.ellipse(0, 0, 2.8 * inch, 0.3 * inch, 0, 0, TAU);
  pen.fill();
};
