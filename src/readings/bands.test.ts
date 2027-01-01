import { describe, expect, it } from 'vitest';
import {
  ALGAE_KINDS,
  BLOOM_COVERAGE_LINE,
  COLONY_SPECIES,
  COLONY_SPECIES_DATA,
  FISH_SPECIES_DATA,
  OXYGEN_EDGE,
  WATER_LEVEL_STRESS_THRESHOLD,
  alertLines,
  type FishSpecies,
} from '../simulation/index.js';
import { comfortRange, type AnimalSpecies } from './bands.js';
import { BLOOM_READING, bandsFor, edgesFor, type Household } from './index.js';

const FISH = Object.keys(FISH_SPECIES_DATA) as FishSpecies[];

const home = (animals: readonly AnimalSpecies[], plants = 0): Household => ({
  fish: FISH.filter((species) => animals.includes(species)).map((species) => ({ species, hardinessOffset: 0 })),
  colonies: COLONY_SPECIES.filter((species) => animals.includes(species)).map((species) => ({ species })),
  plants: Array.from({ length: plants }),
  tank: { capacity: 100 },
});

const edges = (household: Household): ReturnType<typeof edgesFor> => edgesFor(household);

describe('the comfort range', () => {
  it('is a shrimp’s own where only shrimp live', () => {
    const { temperatureRange, phRange, ghRange } = COLONY_SPECIES_DATA.cherry_shrimp;
    for (const [reading, [low, high]] of [['temp', temperatureRange], ['ph', phRange], ['gh', ghRange]] as const) {
      const who = ['cherry_shrimp'];
      expect(comfortRange(reading, home(['cherry_shrimp']))).toEqual({ low: { at: low, who }, high: { at: high, who } });
    }
  });

  it('is narrowed by each species that stands less, fish and colonies alike', () => {
    const [neon, shrimp] = [FISH_SPECIES_DATA.neon_tetra.ghRange, COLONY_SPECIES_DATA.cherry_shrimp.ghRange];
    const shared = comfortRange('gh', home(['neon_tetra', 'cherry_shrimp']))!;
    expect([shared.low.at, shared.high.at]).toEqual([Math.max(neon[0], shrimp[0]), Math.min(neon[1], shrimp[1])]);
    expect(shared.high.at - shared.low.at).toBeLessThan(Math.min(neon[1] - neon[0], shrimp[1] - shrimp[0]));
  });

  it('is nobody’s where no animal lives', () => {
    expect(comfortRange('gh', home([], 3))).toBeNull();
  });
});

describe('the bands', () => {
  it('end where the engine does, for the most sensitive animal here', () => {
    for (const household of [home([]), home(['neon_tetra']), home(['cherry_shrimp']), home(['angelfish', 'guppy'])]) {
      const [bands, lines] = [bandsFor(household), alertLines(household)];
      expect([bands.nh3!.alarm, bands.no2!.amber[1], bands.no3!.amber[1], bands.co2!.amber[1]]).toEqual([lines.ammonia, lines.nitrite, lines.nitrate, lines.co2]);
      expect(bands.o2!.amber[0]).toBe(OXYGEN_EDGE);
    }
  });

  it('keep green inside amber, and an alarm between their ends', () => {
    for (const household of [home([]), home([...FISH, ...COLONY_SPECIES])]) {
      for (const { green, amber, alarm = amber[1] } of Object.values(bandsFor(household))) {
        const ends = [amber[0], green[0], green[1], alarm, amber[1]];
        expect(ends).toEqual([...ends].sort((a, b) => a - b));
      }
    }
  });
});

describe('the edges of a tank', () => {
  it('hold warmth, pH and hardness to the range its animals share', () => {
    const household = home(['guppy', 'cherry_shrimp']);
    for (const reading of ['temp', 'ph', 'gh'] as const) {
      const [{ low, high }, shared] = [edges(household)[reading]!, comfortRange(reading, household)!];
      expect([low!.watch, high!.watch]).toEqual([shared.low.at, shared.high.at]);
      expect(low!.alert).toBeLessThanOrEqual(low!.watch);
      expect(high!.alert).toBeGreaterThanOrEqual(high!.watch);
    }
  });

  it('alert to a bloom where the engine does', () => {
    for (const kind of ALGAE_KINDS) {
      expect(edges(home(['guppy']))[BLOOM_READING[kind]]!.high!.alert).toBe(BLOOM_COVERAGE_LINE);
    }
  });

  it('alert to a falling waterline where the engine does, whoever lives there', () => {
    for (const household of [home([]), home([], 3), home(['guppy'])]) {
      expect(edges(household).level!.low!.alert).toBe(WATER_LEVEL_STRESS_THRESHOLD);
    }
  });

  it('mind nothing only animals would where only plants live, and the waterline alone where nobody does', () => {
    const planted = edges(home([], 3));
    expect([planted.nh3?.high, planted.no2?.high, planted.co2?.high, planted.o2?.low, planted.temp, planted.ph, planted.gh]).toEqual(Array(7).fill(undefined));
    expect(planted.no3?.high).toBeDefined();
    expect(Object.keys(edges(home([])))).toEqual(['level']);
  });
});
