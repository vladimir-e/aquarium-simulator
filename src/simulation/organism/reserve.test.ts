import { describe, it, expect } from 'vitest';
import { pointsHealed, repairAsked, repairPrice } from './reserve.js';
import { stocked } from '../flora/flora-budget.js';
import { plantParams } from '../flora/params.js';
import { FLORA_REPAIR } from '../flora/flora.js';
import { hourlyDraw } from '../base/kinetics.js';

describe('repair', () => {
  const p = plantParams('amazon_sword');
  const budget = stocked(2, p);

  it('prices a point at healingCost hours of the upkeep its structure owes', () => {
    expect(repairPrice(budget, p, FLORA_REPAIR)).toBeCloseTo(FLORA_REPAIR.healingCost * p.pM * 2, 15);
    expect(repairPrice(stocked(4, p), p, FLORA_REPAIR)).toBeCloseTo(2 * repairPrice(budget, p, FLORA_REPAIR), 15);
  });

  it('asks its deficit closing first order at healingRate × its pace, and nothing at full condition', () => {
    expect(repairAsked(budget, p, 100, 1, FLORA_REPAIR)).toBe(0);
    expect(repairAsked(budget, p, 60, 2, FLORA_REPAIR)).toBeCloseTo(
      repairPrice(budget, p, FLORA_REPAIR) * hourlyDraw(2 * FLORA_REPAIR.healingRate) * 40,
      15
    );
  });

  it('heals a point for every price’s worth burned, and nothing on no structure', () => {
    expect(pointsHealed(3 * repairPrice(budget, p, FLORA_REPAIR), budget, p, FLORA_REPAIR)).toBeCloseTo(3, 12);
    expect(pointsHealed(1, stocked(0, p), p, FLORA_REPAIR)).toBe(0);
  });
});
