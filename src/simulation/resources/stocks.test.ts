import { describe, expect, it } from 'vitest';
import { applyEffects, type Effect } from '../core/effects.js';
import { createSimulation } from '../state.js';
import { ofFood } from '../tests/organics.js';
import { getKhMass, isOrganicStock, STOCK_KEYS, stockHeld, STOCKS } from './index.js';

describe('a stock', () => {
  const tank = createSimulation({ tankCapacity: 50, substrate: { type: 'gravel' }, hardscape: { items: [{ id: 'wood', type: 'driftwood' }] } });

  it.each(STOCK_KEYS)('%s is moved where its record keeps it, and nothing else with it', (stock) => {
    const delta = stock === 'water' ? -1 : 1;
    const moved = applyEffects(tank, [{ tier: 'active', resource: stock, delta: isOrganicStock(stock) ? ofFood(delta) : delta, cause: 'keeper', part: 'feed' } as Effect]);
    for (const other of STOCK_KEYS.filter((key) => key !== stock)) expect(stockHeld(moved, other), other).toEqual(stockHeld(tank, other));
    const [before, after] = [tank, moved].map((state) => stockHeld(state, stock)).map((held) => (typeof held === 'number' ? held : held.grams));
    expect(after! - before!).toBeCloseTo(delta, 9);
  });

  it('gives no tannins to a tank with no wood left to hold them, and says so', () => {
    const rising: Effect = { tier: 'active', resource: 'tannins', delta: 5, cause: 'driftwood-acid' };
    expect(() => applyEffects(createSimulation({ tankCapacity: 50 }), [rising])).toThrow(RangeError);
    expect(stockHeld(applyEffects(tank, [rising]), 'tannins')).toBeCloseTo(stockHeld(tank, 'tannins') + 5, 9);
  });

  it('prints KH in degrees, 0 once acid has outrun the buffer', () => {
    expect(STOCKS.kh.format(getKhMass(4, 50), 50)).toBe('4.0 dKH');
    expect(STOCKS.kh.format(-getKhMass(4, 50), 50)).toBe('0.0 dKH');
  });

  it('prints CO₂ as the level it is kept at, and a solute as its concentration', () => {
    expect(STOCKS.co2.format(12.34)).toBe('12.3 mg/L');
    expect(STOCKS.nitrate.format(500, 50)).toBe('10.0 ppm');
  });
});
