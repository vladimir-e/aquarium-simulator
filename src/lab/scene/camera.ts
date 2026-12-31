import type { Point } from '../draw/pen.js';
import type { Box } from './box.js';

/** How a tank is looked at: where its middle lands, in pixels, and pixels to the inch there. */
export interface Shot {
  cx: number;
  cy: number;
  inch: number;
  yaw: number;
  pitch: number;
}

export type Spot3 = readonly [x: number, y: number, z: number];

/** Where a place in the tank lands on the picture, and how much larger or smaller things are there. */
export type Project = (...at: Spot3) => readonly [x: number, y: number, scale: number];

export function camera({ width, height, depth }: Box, { cx, cy, inch, yaw, pitch }: Shot): Project {
  const distance = 105 * (width / 48) ** 0.6;
  const [cosYaw, sinYaw, cosPitch, sinPitch] = [Math.cos(yaw), Math.sin(yaw), Math.cos(pitch), Math.sin(pitch)];
  return (x, y, z) => {
    const back = z - depth / 2;
    const across = x * cosYaw - back * sinYaw;
    const away = x * sinYaw + back * cosYaw;
    const up = y - height * 0.42;
    const scale = distance / (distance + away * cosPitch - up * sinPitch);
    return [cx + across * inch * scale, cy - (up * cosPitch + away * sinPitch) * inch * scale, scale];
  };
}

export const flat = ([x, y]: readonly [number, number, number]): Point => [x, y];
