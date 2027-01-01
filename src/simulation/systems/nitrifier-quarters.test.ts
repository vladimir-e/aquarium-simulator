import { describe, it, expect } from 'vitest';
import { tankConditions } from '../conditions.js';
import { createSimulation } from '../create-simulation.js';
import type { SubstrateType } from '../equipment/substrate.js';
import type { Habitat } from '../resources/index.js';
import { quartersOf } from '../tests/nitrifiers.js';
import { calculateMaxBacteria, colonyQuarters, shear, type Quarters } from './nitrifier-quarters.js';
import { BACTERIA_PER_CM2 } from './nitrifiers.js';

describe('calculateMaxBacteria', () => {
  it('returns 0 for zero surface', () => {
    expect(calculateMaxBacteria(0)).toBe(0);
  });

  it('scales linearly with surface area', () => {
    expect(calculateMaxBacteria(5000)).toBeCloseTo(calculateMaxBacteria(1000) * 5, 10);
    expect(calculateMaxBacteria(1000)).toBe(1000 * BACTERIA_PER_CM2);
  });
});

describe('shear', () => {
  const at = (flow: number, ceiling = 1e5): number => shear(quartersOf(ceiling, flow));

  it('is none in still water and climbs with the flow, by less each step, toward 1', () => {
    expect(at(0)).toBe(0);
    const steps = [0, 50, 100, 150, 200].map((flow) => at(flow));
    const gains = steps.slice(1).map((value, i) => value - steps[i]!);
    expect(gains.every((gain, i) => gain > 0 && (i === 0 || gain < gains[i - 1]!))).toBe(true);
    expect(at(1e9)).toBeCloseTo(1, 4);
    expect(at(1e9)).toBeLessThan(1);
  });

  it('reads the flow over each cm², so twice the surface on twice the flow is sheared alike', () => {
    expect(at(100, 2e5)).toBeCloseTo(at(50), 12);
    expect(at(50, 0)).toBe(0);
  });
});

describe('quarters', () => {
  it('feed the bed far less per cm² than the open surfaces, and a bare floor has none', () => {
    const bedded = (type: SubstrateType): Record<Habitat, Quarters> => {
      const state = createSimulation({ tankCapacity: 100, substrate: { type } });
      return colonyQuarters(state, tankConditions(state));
    };
    for (const type of ['sand', 'gravel', 'aqua_soil'] as const) {
      const { surface, bed } = bedded(type);
      expect(bed.flow).toBeGreaterThan(0);
      expect(bed.flow / bed.ceiling).toBeLessThan(surface.flow / surface.ceiling / 10);
    }
    expect(bedded('none').bed).toEqual(quartersOf(0, 0));
  });
});
