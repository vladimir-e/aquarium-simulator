import type { Point } from '../draw/pen.js';

/** One stretch of a ribbon: where it starts, the two points that bend it, where it ends. */
export type Curve = readonly [Point, Point, Point, Point];

/** A ribbon as it runs, stretch by stretch. */
export type Path = readonly Curve[];

const mix = (a: Point, b: Point, t: number): Point => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];

/** From one point to another, bowing to its left by a share of its length. */
export function bowed(from: Point, to: Point, bow: number): Path {
  const middle = mix(from, to, 0.5);
  const bend: Point = [middle[0] + (to[1] - from[1]) * bow, middle[1] - (to[0] - from[0]) * bow];
  return [[from, mix(from, bend, 2 / 3), mix(to, bend, 2 / 3), to]];
}

const onCurve = ([a, b, c, d]: Curve, t: number): Point => {
  const [ab, bc, cd] = [mix(a, b, t), mix(b, c, t), mix(c, d, t)];
  return mix(mix(ab, bc, t), mix(bc, cd, t), t);
};

/** The point a share of the way along, each stretch counted alike. */
export function alongPath(path: Path, share: number): Point {
  const at = Math.min(path.length - 1e-9, Math.max(0, share * path.length));
  return onCurve(path[Math.floor(at)]!, at % 1);
}

/** Where the line from the middle of a glass toward a point leaves it. */
export function rimOf([x, y]: Point, radius: number, toward: Point): Point {
  const [dx, dy] = [toward[0] - x, toward[1] - y];
  const far = Math.hypot(dx, dy) || 1;
  return [x + (dx / far) * radius, y + (dy / far) * radius];
}

/** A path with one end carried off by some way. The rest gives by the square of how near it is to that end, so what is written by the other stays on it. */
export function carriedBy(path: Path, end: 'from' | 'to', [dx, dy]: Point): Path {
  const last = path.length - 1;
  const moved = ([x, y]: Point, share: number): Point => [x + dx * share, y + dy * share];
  return path.map((curve, i): Curve => {
    const [a, b, c, d] = curve;
    if (end === 'from' && i === 0) return [moved(a, 1), moved(b, 1 / 3), c, d];
    if (end === 'to' && i === last) return [a, b, moved(c, 1 / 3), moved(d, 1)];
    return curve;
  });
}
