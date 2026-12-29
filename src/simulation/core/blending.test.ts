import { describe, it, expect } from 'vitest';
import { blendTemperature, blendConcentration } from './blending.js';

describe.each([
  ['blendTemperature', blendTemperature],
  ['blendConcentration', blendConcentration],
])('%s', (_, blend) => {
  it('is the volume-weighted mean', () => {
    expect(blend(26, 50, 20, 50)).toBe(23);
    expect(blend(28, 75, 20, 25)).toBe(26);
    expect(blend(26, 99, 20, 1)).toBeCloseTo(25.94, 12);
  });

  it('keeps the existing value with nothing added, and takes the added value into an empty tank', () => {
    expect(blend(25, 100, 20, 0)).toBe(25);
    expect(blend(25, 0, 20, 0)).toBe(25);
    expect(blend(25, 0, 20, 100)).toBe(20);
  });

  it('conserves what the two waters held: the blend over the whole volume is their sum, to no rounding', () => {
    for (const [held, volume, added, more] of [[26, 66.67, 20, 33.33], [20, 105, 1.3706, 45], [3.2, 17, 9.1, 0.3]] as const) {
      expect(blend(held, volume, added, more) * (volume + more)).toBeCloseTo(held * volume + added * more, 10);
    }
  });
});
