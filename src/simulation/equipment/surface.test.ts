import { describe, it, expect } from 'vitest';
import { createSimulation, type SimulationConfig } from '../create-simulation.js';
import type { SimulationState } from '../tank/state.js';
import { FILTER_SURFACE } from './filter.js';
import { calculateHardscapeTotalSurface, createHardscapeItem } from './hardscape.js';
import { getSubstrateSurface } from './substrate.js';
import { calculateSurface, colonisableSurface } from './surface.js';

const tank = (overrides: Partial<SimulationConfig> = {}): SimulationState =>
  createSimulation({ tankCapacity: 100, filter: { enabled: false }, substrate: { type: 'none' }, ...overrides });

describe('the open surfaces', () => {
  it('are the glass and the hardscape, the bed’s grains and the filter media apart', () => {
    const items = [createHardscapeItem('1', 'neutral_rock'), createHardscapeItem('2', 'driftwood')];
    const full = tank({ filter: { enabled: true, type: 'hob' }, substrate: { type: 'sand' }, hardscape: { items } });

    expect(calculateSurface(tank())).toBeGreaterThan(0);
    expect(calculateSurface(full)).toBe(calculateSurface(tank()) + calculateHardscapeTotalSurface(items));
  });
});

describe('colonisableSurface', () => {
  it('counts the grains and the media with the open surfaces, filter running or not', () => {
    for (const enabled of [true, false]) {
      const state = tank({ filter: { enabled, type: 'canister' }, substrate: { type: 'gravel' } });
      expect(colonisableSurface(state)).toBe(calculateSurface(state) + getSubstrateSurface('gravel', 100) + FILTER_SURFACE.canister);
    }
  });
});
