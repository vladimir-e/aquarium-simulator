import { calculateTankHeight } from '../../index.js';

const CM_PER_INCH = 2.54;
export const inches = (cm: number): number => cm / CM_PER_INCH;

const CUBIC_INCHES_PER_LITER = 1000 / CM_PER_INCH ** 3;

/** A tank's glass in inches, front left corner of the floor at (−width/2, 0, 0). */
export interface Box {
  width: number;
  height: number;
  depth: number;
}

/** The standard tanks a shop sells, smallest first, each up to a capacity in liters. */
const SHAPES: readonly { upTo: number; shape: readonly [number, number, number] }[] = [
  { upTo: 30, shape: [16, 10, 8] },
  { upTo: 50, shape: [20, 12, 10] },
  { upTo: 70, shape: [24, 14, 12] },
  { upTo: 90, shape: [24, 16, 12] },
  { upTo: 130, shape: [36, 16, 13] },
  { upTo: 200, shape: [36, 18, 18] },
  { upTo: 400, shape: [48, 20, 18] },
  { upTo: Infinity, shape: [72, 24, 24] },
];

/** The shop tank nearest a capacity, sized to hold exactly it. */
export function boxOf(capacity: number): Box {
  const [width, height, depth] = SHAPES.find(({ upTo }) => capacity < upTo)!.shape;
  const scale = Math.cbrt((capacity * CUBIC_INCHES_PER_LITER) / (width * height * depth));
  return { width: width * scale, height: height * scale, depth: depth * scale };
}

/** cm of water the engine reads its plants against. */
export const engineDepth = calculateTankHeight;
