import { describe, it, expect } from 'vitest';
import { produce } from 'immer';
import { calculateEvaporation, evaporationSystem, LID_TRANSMISSION } from './evaporation.js';
import { createSimulation, type LidType, type SimulationConfig, type SimulationState } from '../state.js';
import { DEFAULT_CONFIG } from '../config/index.js';
import { totalCarbon } from '../core/carbonate.js';
import { applyEffects } from '../core/effects.js';
import { calculateWaterSurface } from '../core/geometry.js';
import { getDgh, getDkh, getKhMass } from '../resources/helpers.js';

const LIDS: LidType[] = ['none', 'mesh', 'full', 'sealed'];

const tank = (config: Partial<SimulationConfig> = {}): SimulationState =>
  createSimulation({ tankCapacity: 100, initialTemperature: 25, roomTemperature: 22, ...config });

describe('calculateEvaporation', () => {
  it('goes by the open surface, not the water under it', () => {
    const big = calculateEvaporation(tank({ tankCapacity: 800 }));
    expect(big / calculateEvaporation(tank())).toBeCloseTo(calculateWaterSurface(800) / calculateWaterSurface(100), 12);
    const half = produce(tank(), (draft) => void (draft.resources.water = 50));
    expect(calculateEvaporation(half)).toBe(calculateEvaporation(tank()));
  });

  it('rises with the water’s warmth and falls with the room’s warmth and damp, to nothing in air as wet as the water', () => {
    const base = calculateEvaporation(tank());
    expect(calculateEvaporation(tank({ initialTemperature: 28 }))).toBeGreaterThan(base);
    expect(calculateEvaporation(tank({ roomTemperature: 25 }))).toBeLessThan(base);
    expect(calculateEvaporation(tank({ roomTemperature: 25, roomHumidity: 100 }))).toBe(0);
    expect(calculateEvaporation(tank({ roomTemperature: 30, roomHumidity: 100 }))).toBe(0);
    const [dry, middling, damp] = [0, 30, 60].map((roomHumidity) => calculateEvaporation(tank({ roomHumidity }))) as [number, number, number];
    expect(dry - middling).toBeCloseTo(middling - damp, 12);
    expect(damp).toBeGreaterThan(0);
  });

  it('dries water in balance with a dry room, warmer or colder than it', () => {
    for (const roomTemperature of [20, 25, 27]) expect(calculateEvaporation(tank({ roomTemperature }))).toBeGreaterThan(0);
  });

  it('passes the lid’s share, less the closer it fits', () => {
    const rates = LIDS.map((type) => calculateEvaporation(tank({ lid: { type } })));
    rates.forEach((rate, i) => expect(rate).toBeCloseTo(rates[0]! * LID_TRANSMISSION[LIDS[i]!], 12));
    rates.slice(1).forEach((rate, i) => expect(rate).toBeLessThan(rates[i]!));
    expect(rates.at(-1)).toBe(0);
  });

  it('never takes more than the water there is', () => {
    for (const water of [0, 1e-6]) {
      expect(calculateEvaporation(produce(tank(), (draft) => void (draft.resources.water = water)))).toBe(water);
    }
  });
});

describe('evaporationSystem', () => {
  it('takes pure water: every solute and the oxygen stay, and concentrate', () => {
    const before = tank();
    const { resources: b } = before;
    const { resources: a } = applyEffects(before, evaporationSystem.update(before, DEFAULT_CONFIG));
    const shrink = b.water / a.water;

    expect(shrink).toBeGreaterThan(1);
    expect(getDgh(a.gh, a.water)).toBeCloseTo(getDgh(b.gh, b.water) * shrink, 10);
    expect(getDkh(a.kh, a.water)).toBeCloseTo(getDkh(b.kh, b.water) * shrink, 10);
    expect(a.oxygen * a.water).toBeCloseTo(b.oxygen * b.water, 10);
  });

  it.each([
    ['hard water stripped of its CO₂', 10, 0.01],
    ['hard water under air', 10, 1.2],
    ['injected water', 4, 30],
    ['water without KH', 0, 1.2],
    ['water holding free acid', -0.5, 1.2],
  ])('keeps the carbon of %s, bound and free', (_name, dkh, co2) => {
    const before = produce(tank({ tankCapacity: 5 }), ({ resources }) => {
      Object.assign(resources, { co2, kh: getKhMass(dkh, resources.water) });
    });
    const carbon = ({ resources: r }: SimulationState): number => totalCarbon(r.co2, getDkh(r.kh, r.water)) * r.water;
    const after = applyEffects(before, evaporationSystem.update(before, DEFAULT_CONFIG));

    expect(after.resources.water).toBeLessThan(before.resources.water);
    expect(carbon(after) / carbon(before)).toBeCloseTo(1, 10);
  });

  it('emits nothing from an empty or sealed tank, and dries a last drop without blowing its gases up', () => {
    const holding = (water: number): SimulationState => produce(tank(), (draft) => void (draft.resources.water = water));
    expect(evaporationSystem.update(holding(0), DEFAULT_CONFIG)).toHaveLength(0);
    expect(evaporationSystem.update(tank({ lid: { type: 'sealed' } }), DEFAULT_CONFIG)).toHaveLength(0);
    const { resources } = applyEffects(holding(1e-6), evaporationSystem.update(holding(1e-6), DEFAULT_CONFIG));
    expect(resources.water).toBe(0);
    expect(Number.isFinite(resources.oxygen + resources.co2)).toBe(true);
  });
});
