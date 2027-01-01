import { random } from './random.js';

export type Pen = CanvasRenderingContext2D;
export type Point = readonly [x: number, y: number];
type Stops = readonly (readonly [offset: number, color: string])[];

export const TAU = Math.PI * 2;

/** A smooth curve through every point. It starts a new stroke unless `move` is false, when it carries on from the pen. */
export function spline(pen: Pen, points: readonly Point[], { closed = false, move = true } = {}): void {
  const n = points.length;
  const at = (i: number): Point => (closed ? points[(i + n) % n]! : points[Math.max(0, Math.min(n - 1, i))]!);
  if (move) pen.moveTo(...at(0));
  for (let i = 0; i < (closed ? n : n - 1); i++) {
    const [before, from, to, after] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
    pen.bezierCurveTo(
      from[0] + (to[0] - before[0]) / 6,
      from[1] + (to[1] - before[1]) / 6,
      to[0] - (after[0] - from[0]) / 6,
      to[1] - (after[1] - from[1]) / 6,
      to[0],
      to[1]
    );
  }
  if (closed) pen.closePath();
}

export function outline(pen: Pen, points: readonly Point[]): void {
  pen.beginPath();
  spline(pen, points, { closed: true });
}

/** How far a point is from an outline; 0 within it. */
export function awayFrom([x, y]: Point, points: readonly Point[]): number {
  let isWithin = false;
  let nearest = Infinity;
  points.forEach(([ax, ay], i) => {
    const [bx, by] = points[(i + 1) % points.length]!;
    if (ay > y !== by > y && x < ax + ((bx - ax) * (y - ay)) / (by - ay)) isWithin = !isWithin;
    const along = Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / ((bx - ax) ** 2 + (by - ay) ** 2 || 1)));
    nearest = Math.min(nearest, Math.hypot(ax + (bx - ax) * along - x, ay + (by - ay) * along - y));
  });
  return isWithin ? 0 : nearest;
}

export function polygon(pen: Pen, points: readonly Point[]): void {
  polyline(pen, points);
  pen.closePath();
}

export function polyline(pen: Pen, points: readonly Point[]): void {
  pen.beginPath();
  points.forEach((point, i) => (i ? pen.lineTo(...point) : pen.moveTo(...point)));
}

export function within(pen: Pen, draw: () => void): void {
  pen.save();
  draw();
  pen.restore();
}

export function disc(pen: Pen, x: number, y: number, r: number, fill: string | CanvasGradient): void {
  pen.fillStyle = fill;
  pen.beginPath();
  pen.arc(x, y, r, 0, TAU);
  pen.fill();
}

function stopped(gradient: CanvasGradient, stops: Stops): CanvasGradient {
  for (const [offset, color] of stops) gradient.addColorStop(offset, color);
  return gradient;
}

export const linear = (pen: Pen, from: Point, to: Point, stops: Stops): CanvasGradient =>
  stopped(pen.createLinearGradient(...from, ...to), stops);

export const radial = (pen: Pen, [x, y]: Point, r: number, stops: Stops): CanvasGradient =>
  stopped(pen.createRadialGradient(x, y, 0, x, y, r), stops);

export type Rgb = readonly [number, number, number];

export const rgb = (color: Rgb, alpha = 1): string => `rgba(${color.map(Math.round).join(',')},${alpha})`;

export const mix = (a: Rgb, b: Rgb, share: number): Rgb => [
  a[0] + (b[0] - a[0]) * share,
  a[1] + (b[1] - a[1]) * share,
  a[2] + (b[2] - a[2]) * share,
];

/** A blade growing from (x, y) at `heading`, turning by `bend` along its length. */
export function leaf(
  pen: Pen,
  [x, y]: Point,
  blade: { heading: number; length: number; width: number; bend: number; stalk?: number; veins?: 0 | 1 | 2 },
  colors: readonly [base: string, middle: string, tip: string, vein: string]
): void {
  const { heading, length, width, bend, stalk = 0, veins = 1 } = blade;
  const steps = 10;
  const spine: { at: Point; heading: number }[] = [];
  let [px, py, turn] = [x, y, heading];
  for (let i = 0; i <= steps; i++) {
    spine.push({ at: [px, py], heading: turn });
    turn += bend / steps;
    px += (Math.cos(turn) * length) / steps;
    py += (Math.sin(turn) * length) / steps;
  }
  const side = (i: number, offset: number): Point => {
    const { at, heading: h } = spine[i]!;
    return [at[0] + Math.sin(h) * offset, at[1] - Math.cos(h) * offset];
  };
  const halfWidth = (i: number): number => {
    const along = i / steps;
    const swell = along < stalk ? 0.06 : Math.sin(Math.PI * ((along - stalk) / (1 - stalk)) ** 0.72) ** 0.85;
    return (width * Math.max(0.05, swell || 0)) / 2;
  };
  const upper = spine.map((_, i) => side(i, halfWidth(i)));
  const lower = spine.map((_, i) => side(i, -halfWidth(i))).reverse();
  const edge = [...upper, ...lower];

  outline(pen, edge);
  pen.fillStyle = linear(pen, [x, y], spine[steps]!.at, [
    [0, colors[0]],
    [0.55, colors[1]],
    [1, colors[2]],
  ]);
  pen.fill();

  within(pen, () => {
    pen.clip();
    pen.beginPath();
    spline(pen, [...spine.map(({ at }) => at), ...[...upper].reverse()]);
    pen.fillStyle = 'rgba(255,255,220,.13)';
    pen.fill();
    if (veins === 0) return;
    pen.strokeStyle = colors[3];
    pen.lineWidth = Math.max(0.5, width * 0.05);
    polyline(pen, spine.map(({ at }) => at));
    pen.stroke();
    if (veins === 1) return;
    pen.lineWidth = Math.max(0.35, width * 0.022);
    for (const offset of [-0.28, 0.28, -0.6, 0.6]) {
      const from = Math.floor((stalk + 0.04) * steps) + 1;
      polyline(
        pen,
        spine.slice(from).map((_, i) => {
          const along = (i + from) / steps;
          const swell = Math.sin(Math.PI * Math.min(1, Math.max(0.03, (along - stalk) / (1 - stalk)))) ** 0.8;
          return side(i + from, (width / 2) * offset * (swell || 0));
        })
      );
      pen.stroke();
    }
  });
  pen.strokeStyle = 'rgba(20,50,25,.28)';
  pen.lineWidth = 0.5;
  outline(pen, edge);
  pen.stroke();
}

export function scatter(count: number, seed: number, place: (next: () => number, i: number) => void): void {
  const next = random(seed);
  for (let i = 0; i < count; i++) place(next, i);
}
