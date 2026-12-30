import { describe, it, expect } from 'vitest';
import { createSimulation, type Clutch, type Resources } from '../state.js';
import { createRng } from '../core/rng.js';
import { hourlyDraw } from '../core/kinetics.js';
import { DEFAULT_CONFIG } from '../config/index.js';
import { getMassFromPpm } from '../resources/index.js';
import { FISH_SPECIES_DATA, incubation, midRangeTemperature, speciesPace, type FishSpecies } from '../livestock/species.js';
import { developmentRate, eggHarmRate, eggPredationRate, embryoShortfallRate, settleClutch } from './clutch.js';
import { waterStressors } from './fish-health.js';
import { speciesHardiness } from '../livestock/tolerance.js';
import { waterToxins } from './toxicokinetics.js';

const ROSTER = Object.keys(FISH_SPECIES_DATA) as FishSpecies[];
const config = DEFAULT_CONFIG.livestock;
const clean = createSimulation({ tankCapacity: 100, tapKh: 0.5 }).resources;
const volume = clean.water;

const withNitrite = (ppm: number): Resources => ({ ...clean, nitrite: getMassFromPpm(ppm, volume) });
const laid = { species: 'neon_tetra' } as const;
const neon = speciesHardiness('neon_tetra');

const harmIn = (water: Resources, clutch: Pick<Clutch, 'species' | 'motherId'> = laid, hardiness = neon): number =>
  eggHarmRate(clutch, hardiness, waterToxins(water), water, volume, config);

describe('eggHarmRate', () => {
  it('is nothing in clean water', () => {
    expect(harmIn(clean)).toBe(0);
  });

  it('is the fish water channel at the species hardiness, eggSensitivity times as hard, as a share an hour', () => {
    const water = withNitrite(8);
    const damage = waterStressors('neon_tetra', neon, waterToxins(water), water, volume, config).reduce(
      (sum, f) => sum + f.amount,
      0
    );
    expect(damage).toBeGreaterThan(0);
    expect(harmIn(water)).toBeCloseTo((config.eggSensitivity * damage) / 100, 12);
  });

  it('harms a brood its mother carries as hard as her, at her hardiness', () => {
    const water = withNitrite(8);
    const damage = waterStressors('guppy', speciesHardiness('guppy'), waterToxins(water), water, volume, config).reduce(
      (sum, f) => sum + f.amount,
      0
    );
    expect(harmIn(water, { species: 'guppy', motherId: 'mother' }, speciesHardiness('guppy'))).toBeCloseTo(damage / 100, 12);
  });

  it('costs the same for every doubling of a toxin past the edge', () => {
    const [a, b, c] = [4, 8, 16].map((ppm) => harmIn(withNitrite(ppm)));
    expect(b - a).toBeGreaterThan(0);
    expect(c - b).toBeCloseTo(b - a, 10);
  });
});

describe('eggPredationRate', () => {
  it('scales with the mass of fish per litre', () => {
    const one = eggPredationRate(laid, 1, volume, config);
    expect(one).toBeGreaterThan(0);
    expect(eggPredationRate(laid, 3, volume, config)).toBeCloseTo(3 * one, 12);
    expect(eggPredationRate(laid, 1, 2 * volume, config)).toBeCloseTo(one / 2, 12);
  });

  it('reaches a clutch in proportion to its exposure, and never a carried one', () => {
    const open = eggPredationRate(laid, 5, volume, config);
    expect(eggPredationRate({ species: 'betta' }, 5, volume, config)).toBeCloseTo(
      open * FISH_SPECIES_DATA.betta.breeding.clutchExposure,
      12
    );
    expect(eggPredationRate({ species: 'guppy', motherId: 'mother' }, 5, volume, config)).toBe(0);
  });

  it('is nothing without fish or water', () => {
    expect(eggPredationRate(laid, 0, volume, config)).toBe(0);
    expect(eggPredationRate(laid, 5, 0, config)).toBe(0);
  });
});

describe('developmentRate', () => {
  it.each(ROSTER)('completes a %s clutch in its incubation at the supply pace', (species) => {
    for (const t of [18, 25, 32]) {
      expect(developmentRate(species, t) * incubation(species)).toBeCloseTo(speciesPace(species, t).supply, 12);
    }
  });

  it('runs faster warm inside the band, and slower again past it', () => {
    const [low, high] = FISH_SPECIES_DATA.corydoras.temperatureRange;
    expect(developmentRate('corydoras', high)).toBeGreaterThan(developmentRate('corydoras', low));
    expect(developmentRate('corydoras', high + 6)).toBeLessThan(developmentRate('corydoras', high));
  });
});

describe('embryoShortfallRate', () => {
  const hatching = (species: FishSpecies, t: number): number =>
    Math.exp(-embryoShortfallRate(species, t) / developmentRate(species, t));

  it.each(ROSTER)('all but spares a %s clutch mid-band, and thins it harder the further past either edge', (species) => {
    const [low, high] = FISH_SPECIES_DATA[species].temperatureRange;
    expect(hatching(species, midRangeTemperature(species))).toBeGreaterThan(0.9);
    for (const past of [(d: number): number => low - d, (d: number): number => high + d]) {
      const rates = [0, 2, 4, 6].map((d) => embryoShortfallRate(species, past(d)));
      expect(rates.every((rate, i) => i === 0 || rate > rates[i - 1])).toBe(true);
      expect(hatching(species, past(6))).toBeLessThan(0.1);
    }
  });
});

describe('settleClutch', () => {
  const clutch: Clutch = { id: 'c', species: 'neon_tetra', eggs: 50, development: 0.2 };

  it('loses whole eggs, on average the first-order share of them', () => {
    const rng = createRng(7);
    const runs = 5000;
    let lost = 0;
    for (let i = 0; i < runs; i++) {
      const { eggs } = settleClutch(clutch, 0.004, 0.003, 0, rng).clutch;
      expect(Number.isInteger(eggs)).toBe(true);
      lost += clutch.eggs - eggs;
    }
    expect(lost / runs / (clutch.eggs * hourlyDraw(0.007))).toBeCloseTo(1, 1);
  });

  it('splits the dead between the two rates in proportion, losing none', () => {
    const hour = settleClutch(clutch, 0.1, 0.3, 0, createRng(1));
    expect(hour.eaten / hour.spoiled).toBeCloseTo(3, 10);
    expect(hour.clutch.eggs + hour.eaten + hour.spoiled).toBeCloseTo(clutch.eggs, 12);
  });

  it('keeps every egg at no harm and no predators, and develops', () => {
    const hour = settleClutch(clutch, 0, 0, 0.05, createRng(1));
    expect(hour.clutch.eggs).toBe(50);
    expect(hour.eaten).toBe(0);
    expect(hour.spoiled).toBe(0);
    expect(hour.clutch.development).toBeCloseTo(0.25, 12);
  });

  it('never goes negative or off the number line, at any rate', () => {
    const rng = createRng(1);
    for (const rate of [0, 1e-9, 1, 1e3, 1e9]) {
      const hour = settleClutch(clutch, rate, rate, 0, rng);
      expect(hour.clutch.eggs).toBeGreaterThanOrEqual(0);
      for (const n of [hour.clutch.eggs, hour.eaten, hour.spoiled]) expect(Number.isNaN(n)).toBe(false);
    }
  });
});
