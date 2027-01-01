import { describe, it, expect } from 'vitest';
import { REFERENCE_TEMPERATURE } from '../core/kinetics.js';
import { sum } from '../core/sum.js';
import { createSimulation } from '../create-simulation.js';
import { calculateSurface } from '../equipment/surface.js';
import { COLONY_KEYS, HABITATS, mapHabitats, NITRIFIERS, type Colonies, type ColonyKey, type Habitat } from '../resources/index.js';
import { AMPLE_O2, nitrify, NO_COLONIES, OPEN, quartersOf, WATER } from '../tests/nitrifiers.js';
import { calculateColonyFlows, calculateSeeding, colonyHour, colonyRates, landCells } from './nitrifier-colonies.js';
import { calculateMaxBacteria, type Quarters } from './nitrifier-quarters.js';
import { AIR_SATURATED_O2 } from './nitrifiers.js';
import type { NitrifierWater } from './nitrogen-cycle.js';

const REF = REFERENCE_TEMPERATURE;
const { water: W } = WATER;

describe('calculateSeeding', () => {
  it('scales with the water, so a ten times bigger tank seeds ten times heavier', () => {
    expect(calculateSeeding(200)).toBeCloseTo(calculateSeeding(20) * 10, 10);
  });

  it('seeds nothing into a drained tank', () => {
    expect(calculateSeeding(0)).toBe(0);
    expect(calculateSeeding(-5)).toBe(0);
  });

  it('trickles in far below the ceiling a colony grows into', () => {
    const surface = calculateSurface(createSimulation({ tankCapacity: 40, substrate: { type: 'none' } }));

    expect(calculateSeeding(40)).toBeLessThan(calculateMaxBacteria(surface) / 1e6);
  });
});

describe('calculateColonyFlows', () => {
  const RATES = colonyRates('comammox', REF, AIR_SATURATED_O2);
  const { growthRate, deathRate, anoxicDeathRate } = RATES;
  const CEILING = 1000;
  const flows = (population: number, utilization: number, ceiling = CEILING): { growth: number; death: number } =>
    calculateColonyFlows(population, utilization, RATES, ceiling);

  it('grows in proportion to the work it did, on the room it has left', () => {
    expect(flows(100, 0).growth).toBe(0);
    expect(flows(100, 0.5).growth).toBeCloseTo(flows(100, 1).growth / 2, 12);
    expect(flows(100, 1).growth).toBeCloseTo(100 * growthRate * 0.9, 12);
  });

  it('tapers growth to nothing as the colony fills its surface', () => {
    const gains = [100, 500, 900, 999, CEILING].map((population) => flows(population, 1).growth / population);
    expect(gains.every((gain, i) => i === 0 || gain < gains[i - 1]!)).toBe(true);
    expect(gains[gains.length - 1]).toBe(0);
  });

  it('thins the same fraction whatever the colony is eating', () => {
    for (const utilization of [0, 0.5, 1]) expect(flows(100, utilization).death).toBeCloseTo(100 * deathRate, 12);
  });

  it('shrinks a colony past its surface at a rate, the excess alone at the anoxic one, with no step at the ceiling', () => {
    const over = flows(3 * CEILING, 1);
    expect(over.growth).toBe(0);
    expect(over.death).toBeCloseTo(CEILING * deathRate + 2 * CEILING * anoxicDeathRate, 9);
    expect(over.death).toBeLessThan(2 * CEILING);

    const nudge = 1e-6;
    expect(flows(CEILING + nudge, 1).death - flows(CEILING - nudge, 1).death).toBeLessThan(1e-6);
    expect(flows(100, 1, 0)).toEqual({ growth: 0, death: 100 * anoxicDeathRate });
  });

  it('settles toward the ceiling from below and never crosses it', () => {
    let population = 1;
    for (let hour = 0; hour < 5000; hour++) {
      const { growth, death } = flows(population, 1);
      population += growth - death;
      expect(population).toBeLessThan(CEILING);
    }
    const { growth, death } = flows(population, 1);
    expect(growth / death).toBeCloseTo(1, 6);
  });
});

describe('colonyRates in thinning water', () => {
  const levels = [8.38, 2, 0.5, 0.1, 0.01, 0.001, 0];

  it('grows slower the less oxygen there is, its death sliding from maintenance to the anoxic pace', () => {
    for (const kind of NITRIFIERS) {
      const rates = levels.map((oxygen) => colonyRates(kind, 25, oxygen));
      const short = rates.map(({ deathRate, anoxicDeathRate }) => Math.abs(deathRate - anoxicDeathRate));
      rates.slice(1).forEach((rate, i) => {
        expect(short[i + 1]).toBeLessThan(short[i]!);
        expect(rate.growthRate).toBeLessThan(rates[i]!.growthRate);
      });
      expect(rates[rates.length - 1]).toMatchObject({ growthRate: 0, deathRate: rates[0]!.anoxicDeathRate });
    }
  });
});

describe('a colony over its ceiling', () => {
  const quarters: Record<Habitat, Quarters> = { ...OPEN, media: quartersOf(1e4, 50) };
  const water: NitrifierWater = { ...WATER, ammonia: 50, nitrite: 50 };
  const filled = (times: number): Colonies => ({ ...NO_COLONIES, mediaComammox: times * 1e4, mediaNob: times * 1e4 });

  it('oxidises, breathes and sheds as a full one does, its excess dying at the anoxic pace', () => {
    const [full, over] = [1, 2].map((times) => {
      const hour = nitrify(water, filled(times), quarters, AMPLE_O2);
      return { hour, cells: colonyHour(hour, { ...water, colonies: filled(times), quarters }) };
    });
    expect(over!.hour).toEqual(full!.hour);
    for (const kind of ['comammox', 'nob'] as const) {
      const [one, two] = [full!, over!].map(({ cells }) => cells.find(({ key }) => key === COLONY_KEYS.media[kind])!);
      expect(two!.growth).toBe(0);
      expect(two!.drift).toBe(one!.drift);
      expect(two!.death - one!.death).toBeCloseTo(1e4 * colonyRates(kind, REF, 0).deathRate, 9);
    }
  });
});

describe('landCells', () => {
  const quarters: Record<Habitat, Quarters> = {
    surface: quartersOf(1e5, 20),
    bed: quartersOf(1e6, 0.5),
    media: quartersOf(1e5, 500),
  };
  const ROOM = { surface: 5e4, bed: 9e5, media: 5e4 };
  const landed = (cells: Record<Habitat, number>): number => sum(Object.values(cells));

  it('lands every cell where there is room for them all', () => {
    expect(landed(landCells(1, ROOM, quarters, W))).toBeCloseTo(1, 4);
  });

  it('favours the habitat with more room, and of two alike the one more water reaches', () => {
    const cells = landCells(10, ROOM, quarters, W);
    expect(cells.media).toBeGreaterThan(cells.surface);
    const crowded = landCells(10, { ...ROOM, media: 5e3 }, quarters, W);
    expect(crowded.media).toBeLessThan(cells.media / 2);
    expect(crowded.surface).toBeGreaterThan(cells.surface);
  });

  it('lands none where no water reaches, nor where there is no room, and loses what finds nowhere', () => {
    const still = landCells(10, ROOM, { ...quarters, media: quartersOf(1e5, 0) }, W);
    expect(still.media).toBe(0);
    expect(landed(still)).toBeCloseTo(10, 2);
    expect(landCells(10, { ...ROOM, media: 0 }, quarters, W).media).toBe(0);
    expect(landed(landCells(10, { surface: 0, bed: 0, media: 0 }, quarters, W))).toBe(0);
    expect(landed(landCells(10, ROOM, quarters, 0))).toBe(0);
  });

  it('never fills a habitat past its room, and fades to none without a step as the room goes', () => {
    const fading = [100, 10, 1, 0.1, 1e-3, 1e-6].map((room) => landCells(50, { surface: room, bed: room, media: room }, quarters, W));
    fading.forEach((each, i) => {
      const room = [100, 10, 1, 0.1, 1e-3, 1e-6][i]!;
      for (const habitat of HABITATS) expect(each[habitat]).toBeLessThanOrEqual(room);
      expect(i === 0 || landed(each) < landed(fading[i - 1]!)).toBe(true);
    });
  });
});

describe('cells drifting between habitats', () => {
  const quarters: Record<Habitat, Quarters> = {
    surface: quartersOf(1e5, 20),
    bed: quartersOf(1e6, 0.5),
    media: quartersOf(1e5, 500),
  };
  const lived: Colonies = { ...NO_COLONIES, surfaceNitrosomonas: 2000, surfaceComammox: 6000, surfaceNob: 3000, bedComammox: 2000, bedNob: 1000, mediaNitrosomonas: 0, mediaComammox: 0, mediaNob: 0 };
  const live = (hours: number, from: Colonies): Colonies => {
    const colonies = { ...from };
    const tank = { ...WATER };
    for (let hour = 0; hour < hours; hour++) {
      const meets = { ...tank, ammonia: tank.ammonia + 2 };
      const chain = nitrify(meets, colonies, quarters, AMPLE_O2);
      tank.ammonia = meets.ammonia - chain.ammoniaConsumed;
      tank.nitrite += chain.nitriteProduced - chain.nitriteConsumed;
      for (const { key, growth, death, drift } of colonyHour(chain, { ...meets, colonies, quarters })) colonies[key] += growth - death + drift;
    }
    return colonies;
  };

  it('moves each kind’s cells without making or losing any while there is room', () => {
    const hour = colonyHour(nitrify(WATER, lived, quarters, AMPLE_O2), { ...WATER, colonies: lived, quarters });
    for (const kind of NITRIFIERS) {
      const drift = mapHabitats((habitat) => hour.find(({ key }) => key === COLONY_KEYS[habitat][kind])!.drift);
      expect(drift.media).toBeGreaterThan(0);
      expect(drift.surface).toBeLessThan(0);
      expect((sum(Object.values(drift)) - calculateSeeding(W)) / drift.media).toBeCloseTo(0, 4);
    }
  });

  it('takes none off a habitat no water reaches, and more off one the faster it is swept', () => {
    const held: Colonies = { ...NO_COLONIES, mediaComammox: 5000 };
    const lost = [0, 5, 50, 500].map((flow) => {
      const swept = { ...quarters, media: quartersOf(5000, flow) };
      const drift = (colonies: Colonies, key: ColonyKey): number =>
        colonyHour(nitrify(WATER, colonies, swept, AMPLE_O2), { ...WATER, colonies, quarters: swept }).find((hour) => hour.key === key)!.drift;
      expect(drift(held, 'surfaceComammox') > drift(NO_COLONIES, 'surfaceComammox')).toBe(flow > 0);
      return -drift(held, 'mediaComammox');
    });
    expect(lost[0]).toBeCloseTo(0, 12);
    expect(lost.slice(1).every((cells, i) => cells > lost[i]!)).toBe(true);
  });

  it('keeps filling it over weeks, faster than the seeding trickle alone', () => {
    const held = [1, 7, 14, 28].map((days) => live(24 * days, lived).mediaComammox);
    expect(held.every((count, i) => i === 0 || count > held[i - 1]!)).toBe(true);
    expect(held[3]).toBeGreaterThan(10 * live(24 * 28, NO_COLONIES).mediaComammox);
  });
});
