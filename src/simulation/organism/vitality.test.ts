import { describe, it, expect } from 'vitest';
import {
  bandComfort,
  computeVitality,
  eFoldsPast,
  eFoldsUnder,
  hardened,
  HARDY_TOLERANCE,
  toleranceFactor,
  shortfall,
  worstHarm,
  type VitalityFactor,
  type VitalityInput,
} from './vitality.js';

function stressor(key: string, amount: number, label = key): VitalityFactor {
  return { key, label, amount };
}

function benefit(key: string, amount: number, label = key): VitalityFactor {
  return { key, label, amount };
}

function input(partial: Partial<VitalityInput> & Pick<VitalityInput, 'condition'>): VitalityInput {
  return { stressors: [], benefits: [], healed: 0, ...partial };
}

it('names the harm that did the most of an hour’s damage, the first of two alike, and its condition where there was none', () => {
  const worst = (...amounts: number[]): string =>
    worstHarm(computeVitality(input({ stressors: amounts.map((amount, i) => stressor(`harm-${i}`, amount)), condition: 50 })));
  expect(worst(0.1, 0.4, 0.3)).toBe('harm-1');
  expect(worst(0.1, 0.4, 0.4)).toBe('harm-1');
  expect(worst(0, 0)).toBe('condition');
  expect(worst()).toBe('condition');
});

describe('computeVitality', () => {
  it('subtracts stressors as charged and adds the repair healed, the benefits earning their share of the deficit', () => {
    const result = computeVitality(
      input({ stressors: [stressor('temp', 1.0)], benefits: [benefit('food', 0.4)], condition: 80, healed: 0.3 })
    );
    expect(result.breakdown.damageRate).toBeCloseTo(1.0, 12);
    expect(result.breakdown.benefitRate).toBeCloseTo(0.4 * 0.2, 12);
    expect(result.breakdown.net).toBeCloseTo(0.08 - 1.0, 12);
    expect(result.breakdown.healed).toBe(0.3);
    expect(result.newCondition).toBeCloseTo(80 - 1.0 + 0.08 + 0.3, 12);
  });

  it('earns a benefit in proportion to the deficit, and nothing at full condition', () => {
    const earns = (condition: number): number =>
      computeVitality(input({ benefits: [benefit('b', 5)], condition })).breakdown.benefitRate;
    expect(earns(100)).toBe(0);
    expect(earns(50)).toBeCloseTo(earns(0) / 2, 12);
    expect(earns(0)).toBeCloseTo(5, 12);
  });

  it('settles where the damage meets what the deficit earns, however long it runs', () => {
    const damage = 1.0;
    const peak = 4.0;
    let condition = 100;
    for (let hour = 0; hour < 5000; hour++) {
      condition = computeVitality(
        input({ stressors: [stressor('s', damage)], benefits: [benefit('b', peak)], condition })
      ).newCondition;
    }
    expect(condition).toBeCloseTo(100 * (1 - damage / peak), 6);
  });

  it('never settles where the damage outruns every benefit at a whole deficit', () => {
    let condition = 100;
    for (let hour = 0; hour < 500; hour++) {
      condition = computeVitality(
        input({ stressors: [stressor('s', 2)], benefits: [benefit('b', 1.5)], condition })
      ).newCondition;
    }
    expect(condition).toBe(0);
  });

  it('brings condition toward 100 on a benefit alone, and never past it', () => {
    let condition = 99;
    for (let hour = 0; hour < 2000; hour++) {
      condition = computeVitality(input({ benefits: [benefit('b', 5)], condition })).newCondition;
      expect(condition).toBeLessThanOrEqual(100);
    }
    expect(condition).toBeCloseTo(100, 6);
  });

  it('floors condition at 0', () => {
    expect(computeVitality(input({ stressors: [stressor('s', 50)], condition: 10 })).newCondition).toBe(0);
  });

  it('keeps every factor in the breakdown, zero amounts included', () => {
    const result = computeVitality(
      input({ stressors: [stressor('a', 1), stressor('quiet', 0)], benefits: [benefit('c', 3)], condition: 80 })
    );
    expect(result.breakdown.stressors.map((f) => f.key)).toEqual(['a', 'quiet']);
    expect(result.breakdown.benefits.map((f) => f.key)).toEqual(['c']);
    expect(result.breakdown.damageRate).toBe(1);
    expect(result.breakdown.benefitRate).toBeCloseTo(0.6, 12);
  });
});

describe('toleranceFactor', () => {
  it('runs from the edge itself at hardiness 0 to the hardy span at 1', () => {
    expect(toleranceFactor(0)).toBe(1);
    expect(toleranceFactor(1)).toBe(HARDY_TOLERANCE);
    expect(toleranceFactor(0.8)).toBeGreaterThan(toleranceFactor(0.5));
  });
});

describe('hardened', () => {
  const temp = [stressor('temp', 4)];

  it('scales every factor by one minus hardiness', () => {
    expect(hardened(temp, 0)[0].amount).toBe(4);
    expect(hardened(temp, 0.5)[0].amount).toBe(2);
    expect(hardened(temp, 1)[0].amount).toBe(0);
  });

  it('clamps hardiness into [0, 1]', () => {
    expect(hardened(temp, 1.5)[0].amount).toBe(0);
    expect(hardened(temp, -0.5)[0].amount).toBe(4);
  });
});

describe('eFoldsPast', () => {
  it('is zero up to the edge and the log of the ratio past it', () => {
    expect(eFoldsPast(3, 4)).toBe(0);
    expect(eFoldsPast(4, 4)).toBe(0);
    expect(eFoldsPast(4 * Math.E, 4)).toBeCloseTo(1, 12);
  });

  it('adds the same amount for every doubling, wherever it starts', () => {
    expect(eFoldsPast(160, 80) - eFoldsPast(80, 80)).toBeCloseTo(eFoldsPast(640, 80) - eFoldsPast(320, 80), 12);
  });
});

describe('eFoldsUnder', () => {
  it('is zero at or above the edge and the log of the offset ratio under it', () => {
    expect(eFoldsUnder(5, 4, 0.1)).toBe(0);
    expect(eFoldsUnder(4, 4, 0.1)).toBe(0);
    expect(eFoldsUnder(4.1 / Math.E - 0.1, 4, 0.1)).toBeCloseTo(1, 12);
  });

  it('stays finite at zero and still rises toward it', () => {
    expect(Number.isFinite(eFoldsUnder(0, 4, 0.1))).toBe(true);
    expect(eFoldsUnder(0, 4, 0.1)).toBeGreaterThan(eFoldsUnder(0.05, 4, 0.1));
    expect(eFoldsUnder(0.05, 4, 0.1)).toBeGreaterThan(eFoldsUnder(0.1, 4, 0.1));
  });
});

describe('shortfall', () => {
  it('is 0 at or over the edge, 1 at nothing, and linear between', () => {
    expect(shortfall(2, 1)).toBe(0);
    expect(shortfall(1, 1)).toBe(0);
    expect(shortfall(0, 1)).toBe(1);
    expect(shortfall(0.25, 1)).toBeCloseTo(0.75, 12);
  });

  it('asks nothing of an edge at 0', () => {
    expect(shortfall(0, 0)).toBe(0);
  });
});

describe('bandComfort', () => {
  const band = [20, 28] as const;

  it('is zero at both edges and outside, and one at the centre', () => {
    expect(bandComfort(20, band)).toBe(0);
    expect(bandComfort(28, band)).toBe(0);
    expect(bandComfort(15, band)).toBe(0);
    expect(bandComfort(35, band)).toBe(0);
    expect(bandComfort(24, band)).toBe(1);
  });

  it('leaves each edge continuously and is symmetric about the centre', () => {
    expect(bandComfort(20 + 1e-9, band)).toBeLessThan(1e-9);
    expect(bandComfort(22, band)).toBeCloseTo(bandComfort(26, band), 12);
    expect(bandComfort(22, band)).toBeCloseTo(0.75, 12);
  });

  it('earns nothing from a band with no width', () => {
    expect(bandComfort(5, [5, 5])).toBe(0);
  });
});
