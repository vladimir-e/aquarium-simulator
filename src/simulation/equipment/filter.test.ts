import { describe, it, expect } from 'vitest';
import { ofFood } from '../tests/organics.js';
import { NO_ORGANICS } from '../core/organics.js';
import { DEFAULT_FILTER, filterFlow, getFilterFlow, isFilterAirDriven, FILTER_SPECS } from './filter.js';
import type { FilterType } from '../tank/fittings.js';

const TYPES = Object.keys(FILTER_SPECS) as FilterType[];

describe('getFilterFlow', () => {
  it('turns the tank over at the filter’s target rate until it hits its ceiling', () => {
    for (const type of TYPES) {
      const { targetTurnover, maxFlowLph } = FILTER_SPECS[type];
      for (const capacity of [20, 100, 400, 2000]) {
        expect(getFilterFlow(type, capacity)).toBe(Math.min(capacity * targetTurnover, maxFlowLph));
      }
    }
  });

  it('doubles with the tank while under its ceiling', () => {
    for (const type of TYPES) {
      expect(getFilterFlow(type, 20)).toBe(2 * getFilterFlow(type, 10));
    }
  });
});

describe('isFilterAirDriven', () => {
  it('is true only for the sponge', () => {
    expect(TYPES.filter(isFilterAirDriven)).toEqual(['sponge']);
  });
});

describe('filterFlow', () => {
  const holding = (grams: number, enabled = true): number =>
    filterFlow({ ...DEFAULT_FILTER, enabled, type: 'hob', debris: grams > 0 ? ofFood(grams) : NO_ORGANICS }, 100);

  it('is the rating through clean media, falls smoothly as they clog, and never stops', () => {
    expect(holding(0)).toBe(getFilterFlow('hob', 100));
    const flows = [0, 1, 10, 100, 1000].map((grams) => holding(grams));
    expect(flows.every((flow, i) => flow > 0 && (i === 0 || flow < flows[i - 1]!))).toBe(true);
  });

  it('is none switched off', () => {
    expect(holding(1, false)).toBe(0);
  });
});
