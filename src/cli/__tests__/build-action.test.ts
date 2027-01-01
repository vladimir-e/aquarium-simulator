import { describe, it, expect } from 'vitest';
import { buildAction } from '../sim.js';

describe('buildAction waterChange', () => {
  it('accepts arbitrary percent (40)', () => {
    const action = buildAction('waterChange', ['40']);
    expect(action).toEqual({ type: 'waterChange', amount: 0.4 });
  });

  it('accepts arbitrary fraction (0.4)', () => {
    const action = buildAction('waterChange', ['0.4']);
    expect(action).toEqual({ type: 'waterChange', amount: 0.4 });
  });

  it('takes the steps a keeper changes water by as percentages', () => {
    for (const pct of [10, 25, 50, 90]) {
      const action = buildAction('waterChange', [String(pct)]);
      expect(action).toEqual({ type: 'waterChange', amount: pct / 100 });
    }
  });

  it('defaults to 25% when no arg is supplied', () => {
    const action = buildAction('waterChange', []);
    expect(action).toEqual({ type: 'waterChange', amount: 0.25 });
  });

  it('accepts exactly 100%', () => {
    const action = buildAction('waterChange', ['100']);
    expect(action).toEqual({ type: 'waterChange', amount: 1 });
  });

  it('rejects zero', () => {
    expect(() => buildAction('waterChange', ['0'])).toThrow(/fraction|percentage/);
  });

  it('rejects negative', () => {
    expect(() => buildAction('waterChange', ['-1'])).toThrow(/fraction|percentage/);
  });

  it('rejects values above 100%', () => {
    expect(() => buildAction('waterChange', ['150'])).toThrow(/100%/);
  });

  it('rejects non-numeric input', () => {
    expect(() => buildAction('waterChange', ['half'])).toThrow(/fraction|percentage/);
  });
});

describe('buildAction on the filter and the ammonia bottle', () => {
  it('reads the rinse water, the share of media and the ppm', () => {
    expect(buildAction('filterClean', ['tap'])).toEqual({ type: 'filterClean', water: 'tap' });
    expect(buildAction('mediaSwap', [])).toEqual({ type: 'mediaSwap', share: 1 });
    expect(buildAction('mediaSwap', ['0.5'])).toEqual({ type: 'mediaSwap', share: 0.5 });
    expect(buildAction('doseAmmonia', ['2'])).toEqual({ type: 'doseAmmonia', ppm: 2 });
  });

  it('rejects a water, a share or a dose that means nothing', () => {
    expect(() => buildAction('filterClean', [])).toThrow(/tank or tap/);
    expect(() => buildAction('mediaSwap', ['2'])).toThrow(/share/);
    expect(() => buildAction('doseAmmonia', [])).toThrow(/ppm/);
  });
});

describe('buildAction rootTab', () => {
  it('pushes one tab by default, or the count given', () => {
    expect(buildAction('rootTab', [])).toEqual({ type: 'rootTab', count: 1 });
    expect(buildAction('rootTab', ['4'])).toEqual({ type: 'rootTab', count: 4 });
  });

  it('rejects a part tab', () => {
    expect(() => buildAction('rootTab', ['1.5'])).toThrow(/whole/);
    expect(() => buildAction('rootTab', ['0'])).toThrow(/whole/);
  });
});

describe('buildAction sellFry', () => {
  it('builds a no-arg sellFry action', () => {
    expect(buildAction('sellFry', [])).toEqual({ type: 'sellFry' });
  });

  it('ignores extra args', () => {
    expect(buildAction('sellFry', ['whatever'])).toEqual({ type: 'sellFry' });
  });
});

describe('buildAction trimPlants', () => {
  it('cuts to 85 by default and passes any target on for trimPlants to judge', () => {
    expect(buildAction('trimPlants', [])).toEqual({ type: 'trimPlants', targetSize: 85 });
    for (const target of [75, 0, 150]) {
      expect(buildAction('trimPlants', [String(target)])).toEqual({ type: 'trimPlants', targetSize: target });
    }
  });
});
