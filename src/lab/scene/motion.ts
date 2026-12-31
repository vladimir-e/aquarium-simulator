import type { Animal, Scene } from './scene.js';

const wave = (t: number, pace: number, phase: number): number => Math.sin(t * pace + phase);

/**
 * How far an animal is from its place `t` seconds on, in inches. A school moves
 * as one with each fish loose in it; every other animal goes its own way. All
 * of them start from their place.
 */
export function drift({ level, seed }: Animal, t: number, { width, height }: Scene['box']): readonly [x: number, y: number] {
  const pace = 0.6 + (seed % 80) / 100;
  const [a, b] = [(seed % 628) / 100, ((seed >>> 8) % 628) / 100];
  const wander = (rate: number): number => wave(t, rate * pace, a) - Math.sin(a);
  const rise = (rate: number): number => wave(t, rate * pace, b) - Math.sin(b);
  switch (level) {
    case 'school':
      return [
        (wave(t, 0.11, 0) * 0.15 + (wave(t, 0.043, 1) - Math.sin(1)) * 0.05) * width + wander(0.5) * 0.5,
        wave(t, 0.09, 0) * 0.05 * height + rise(0.6) * 0.35,
      ];
    case 'open':
      return [wander(0.07) * 0.13 * width, rise(0.12) * 0.045 * height];
    case 'surface':
      return [wander(0.16) * 0.12 * width, rise(0.4) * 0.025 * height];
    case 'bed':
      return [(wave(t, 0.09 * pace, a) ** 3 - Math.sin(a) ** 3) * 0.1 * width, 0];
    case 'glass':
      return [wander(0.012) * 0.03 * width, rise(0.01) * 0.03 * height];
  }
}
