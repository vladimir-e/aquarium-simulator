import { describe, it, expect } from 'vitest';
import { Co2Resource } from './co2.js';
import { getKhMass } from './index.js';
import { KhResource } from './kh.js';

describe('a stock as it prints', () => {
  it('has KH in degrees, 0 once acid has outrun the buffer', () => {
    expect(KhResource.format(getKhMass(4, 50), 50)).toBe('4.0 dKH');
    expect(KhResource.format(-getKhMass(4, 50), 50)).toBe('0.0 dKH');
  });

  it('has CO₂ as the level it is kept at', () => {
    expect(Co2Resource.format(12.34)).toBe('12.3 mg/L');
  });
});
