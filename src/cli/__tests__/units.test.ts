import { describe, it, expect } from 'vitest';
import { cellCount } from '../units.js';

describe('a colony in cells', () => {
  it('goes to the prefix of its size', () => {
    expect([0, 0.648, 1, 1e3, 1e6].map(cellCount)).toEqual(['0', '648.0 k', '1.0 M', '1.0 G', '1.0 T']);
  });

  it('takes the next prefix where it would print as 1000', () => {
    expect([999_900, 999_999].map(cellCount)).toEqual(['999.9 G', '1.0 T']);
  });
});
