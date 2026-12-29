import { describe, it, expect } from 'vitest';
import {
  calculateEvaporation,
  calculateEvaporationRatePerDay,
  evaporationSystem,
  LID_MULTIPLIERS,
  saturationVapourPressure,
  vapourDeficit,
} from './evaporation.js';
import { calculateFloorArea } from '../core/geometry.js';
import { createSimulation, type LidType, type SimulationState } from '../state.js';
import { DEFAULT_CONFIG } from '../config/index.js';
import { evaporationDefaults } from '../config/evaporation.js';
import { applyEffects } from '../core/effects.js';
import { getDgh, getDkh } from '../resources/helpers.js';

const LIDS: LidType[] = ['none', 'mesh', 'full', 'sealed'];

describe('saturationVapourPressure', () => {
  it('matches the steam tables across the aquarium band', () => {
    for (const [temperature, kPa] of [[15, 1.706], [20, 2.339], [25, 3.169], [30, 4.246]] as const) {
      expect(Math.abs(saturationVapourPressure(temperature) / kPa - 1)).toBeLessThan(0.005);
    }
  });
});

describe('vapourDeficit', () => {
  it('is the saturated film against the room air at its humidity', () => {
    const { roomHumidity } = evaporationDefaults;
    expect(vapourDeficit(26, 22)).toBeCloseTo(
      saturationVapourPressure(26) - roomHumidity * saturationVapourPressure(22),
      10
    );
  });

  it('grows with the water’s warmth and shrinks with the room’s, so direction matters', () => {
    expect(vapourDeficit(25, 22)).toBeGreaterThan(vapourDeficit(22, 22));
    expect(vapourDeficit(19, 22)).toBeLessThan(vapourDeficit(22, 22));
    expect(vapourDeficit(22, 25)).toBeLessThan(vapourDeficit(22, 22));
  });

  it('falls with humidity to nothing in saturated air at the water’s own temperature', () => {
    const at = (roomHumidity: number): number => vapourDeficit(25, 25, { ...evaporationDefaults, roomHumidity });
    expect(at(0.8)).toBeLessThan(at(0.4));
    expect(at(1)).toBe(0);
  });

  it('is zero, never negative, for water under the room’s dew point', () => {
    expect(vapourDeficit(5, 30)).toBe(0);
  });
});

describe('calculateEvaporation', () => {
  const loss = (capacity: number, water = capacity, config = evaporationDefaults): number =>
    calculateEvaporation(water, capacity, 25, 22, 'none', config);

  it('is the transfer rate times the deficit times the surface', () => {
    const squareMetres = calculateFloorArea(100) / 10_000;
    expect(loss(100) * 24).toBeCloseTo(
      evaporationDefaults.transferRate * vapourDeficit(25, 22) * squareMetres,
      10
    );
  });

  it('scales with the surface, so a small tank loses the larger share of itself', () => {
    expect(loss(160) / loss(20)).toBeCloseTo(calculateFloorArea(160) / calculateFloorArea(20), 10);
    expect(loss(20) / 20).toBeGreaterThan(loss(160) / 160);
  });

  it('is proportional to the deficit and to the transfer rate', () => {
    const doubled = { ...evaporationDefaults, transferRate: 2 * evaporationDefaults.transferRate };
    expect(loss(100, 100, doubled)).toBeCloseTo(2 * loss(100), 10);
    expect(calculateEvaporation(100, 100, 28, 22) / calculateEvaporation(100, 100, 25, 22)).toBeCloseTo(
      vapourDeficit(28, 22) / vapourDeficit(25, 22),
      10
    );
  });

  it('does not slow as the level falls, and takes no more than is left', () => {
    expect(loss(100, 50)).toBe(loss(100));
    expect(loss(100, loss(100) / 2)).toBe(loss(100) / 2);
    expect(loss(100, 0)).toBe(0);
    expect(loss(100, -10)).toBe(0);
  });

  it('scales by the lid, which only ever holds water back', () => {
    const open = calculateEvaporation(100, 100, 25, 22);

    expect(calculateEvaporation(100, 100, 25, 22, 'none')).toBe(open);
    for (const lid of LIDS) {
      expect(calculateEvaporation(100, 100, 25, 22, lid)).toBeCloseTo(open * LID_MULTIPLIERS[lid], 10);
      expect(LID_MULTIPLIERS[lid]).toBeLessThanOrEqual(1);
    }
    expect(calculateEvaporation(100, 100, 25, 22, 'sealed')).toBe(0);
  });

  it('ranks the lids from open to sealed', () => {
    const rates = LIDS.map((lid) => LID_MULTIPLIERS[lid]);
    expect([...rates].sort((a, b) => b - a)).toEqual(rates);
  });

  it('quotes the daily rate as the share of a full tank its hourly loss adds up to', () => {
    expect(calculateEvaporationRatePerDay(100, 25, 22, 'mesh')).toBeCloseTo(
      ((calculateEvaporation(100, 100, 25, 22, 'mesh') * 24) / 100) * 100,
      10
    );
  });
});

describe('evaporationSystem', () => {
  const tank = (lid: LidType = 'none'): SimulationState =>
    createSimulation({ tankCapacity: 100, initialTemperature: 25, roomTemperature: 22, lid: { type: lid } });

  it('takes water as one immediate effect', () => {
    const effects = evaporationSystem.update(tank(), DEFAULT_CONFIG);

    expect(effects).toHaveLength(1);
    expect(effects[0]).toMatchObject({ tier: 'immediate', resource: 'water', source: 'evaporation' });
    expect(effects[0].delta).toBeLessThan(0);
  });

  it('concentrates both hardnesses: the water leaves, the minerals stay', () => {
    const before = tank();
    const after = applyEffects(before, evaporationSystem.update(before, DEFAULT_CONFIG));
    const shrink = before.resources.water / after.resources.water;
    const { resources: b } = before;
    const { resources: a } = after;

    expect(a.gh).toBe(b.gh);
    expect(a.kh).toBe(b.kh);
    expect(getDgh(a.gh, a.water)).toBeCloseTo(getDgh(b.gh, b.water) * shrink, 10);
    expect(getDkh(a.kh, a.water)).toBeCloseTo(getDkh(b.kh, b.water) * shrink, 10);
  });

  it('emits nothing from an empty or sealed tank', () => {
    const empty = tank();
    expect(
      evaporationSystem.update({ ...empty, resources: { ...empty.resources, water: 0 } }, DEFAULT_CONFIG)
    ).toHaveLength(0);
    expect(evaporationSystem.update(tank('sealed'), DEFAULT_CONFIG)).toHaveLength(0);
  });
});
