import type { CarbonHour } from '../systems/gas-exchange.js';

/** An hour on `level` mg/L of CO₂ with no air over it, in water so acid that it holds no bicarbonate: the CO₂ is all its carbon. */
export const freeCarbon = (level: number, more: Partial<CarbonHour> = {}): CarbonHour => ({
  rate: 0,
  level,
  saturation: 0,
  dkh: -1e9,
  source: 0,
  ...more,
});
