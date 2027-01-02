import { describe, expect, it } from 'vitest';
import { volumeScale } from './heat.js';

describe('volumeScale', () => {
  it('falls with the cube root of the volume, as area per litre does', () => {
    for (const water of [20, 100, 700]) expect(volumeScale(water) / volumeScale(8 * water)).toBeCloseTo(2, 12);
  });
});
