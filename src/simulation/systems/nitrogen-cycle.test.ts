import { describe, it, expect } from 'vitest';
import { deltaOf } from '../tests/effects.js';
import { atRecipe } from '../core/organics.js';
import { produce } from 'immer';
import {
  nitrifierGrowthInhibition,
  nitrifierInhibition,
  nitrousAcidFraction,
  nitrousAcidPpm,
  type Inhibitors,
  totalAmmoniaHalfSaturation,
  freeAmmoniaPpm,
  unionizedAmmoniaFraction,
  nitrification,
  nitrifyAtRest,
  nitrifyTank,
  nitrifierPace,
  calculateMaxBacteria,
  calculateSeeding,
  calculateColonyFlows,
  colonyRates,
  sustainedColony,
  colonyCapacity,
  colonyHour,
  settleCells,
  shear,
  colonyQuarters,
  nitrify,
  type Nitrified,
  type NitrifierWater,
  type Quarters,
  nitrifierOxygenFactor,
  nitrifierAcidFactor,
} from './nitrogen-cycle.js';
import { ammoniaIn, mintAmmonia } from './ammonia.js';
import { monodFactor, REFERENCE_TEMPERATURE } from '../core/kinetics.js';
import { getPh } from '../core/carbonate.js';
import { sum } from '../core/sum.js';
import { tick } from '../tick.js';
import {
  CACO3_PER_EQUIVALENT,
  MW_N,
  MW_NH3,
  NH3_TO_NO2_MASS_RATIO,
  NO2_TO_NO3_MASS_RATIO,
  O2_PER_NH3_OXIDIZED,
  O2_PER_NO2_OXIDIZED,
} from '../core/chemistry.js';
import { createSimulation, type SimulationState } from '../state.js';
import { type SubstrateType } from '../equipment/substrate.js';
import { type Effect } from '../core/effects.js';
import {
  getKhMass,
  getPpm,
  getMassFromPpm,
  COLONY_KEYS,
  GUILDS,
  guildPopulation,
  kindPopulation,
  NITRIFIERS,
  HABITATS,
  mapHabitats,
  type Colonies,
  type ColonyKey,
  type Nitrifier,
  type Habitat,
} from '../resources/index.js';
import { DEFAULT_CONFIG } from '../config/index.js';
import { colonised } from '../tests/stocking.js';
import { AIR_SATURATED_O2, nitrogenCycleDefaults, type NitrogenCycleConfig } from '../config/nitrogen-cycle.js';

interface HourOptions {
  oxygen?: number;
  config?: NitrogenCycleConfig;
}

const REF = REFERENCE_TEMPERATURE;
const AMPLE_O2 = 8;
const W = 100;
const PH = 7.6;
const quartersOf = (ceiling: number, flow: number): Quarters => ({
  surface: ceiling / nitrogenCycleDefaults.bacteriaPerCm2,
  ceiling,
  flow,
});
const OPEN: Record<Habitat, Quarters> = {
  surface: quartersOf(1e12, 1e12),
  bed: quartersOf(0, 0),
  media: quartersOf(0, 0),
};
const NO_COLONIES: Colonies = { surfaceNitrosomonas: 0, surfaceComammox: 0, surfaceNob: 0, bedNitrosomonas: 0, bedComammox: 0, bedNob: 0, mediaNitrosomonas: 0, mediaComammox: 0, mediaNob: 0 };
const WATER: NitrifierWater = { ammonia: 0, nitrite: 0, water: W, temperature: REF, ph: PH };

/** AOB alone, on surfaces the tank's water reaches freely, over an hour. */
const ammoniaHour = (
  ammonia: number,
  aob: number,
  { oxygen = AMPLE_O2, config = nitrogenCycleDefaults, ...water }: Partial<NitrifierWater> & HourOptions = {}
): Nitrified => nitrify({ ...WATER, ammonia, ...water }, { ...NO_COLONIES, surfaceComammox: aob }, OPEN, oxygen, config);

/** NOB alone, on surfaces the tank's water reaches freely, over an hour. */
const nitriteHour = (
  nitrite: number,
  nob: number,
  { oxygen = AMPLE_O2, config = nitrogenCycleDefaults, ...water }: Partial<NitrifierWater> & HourOptions = {}
): Nitrified => nitrify({ ...WATER, nitrite, ...water }, { ...NO_COLONIES, surfaceNob: nob }, OPEN, oxygen, config);

/**
 * A nitrite glut stands as enough nitrous acid to slow a colony, and tank water
 * is acid enough to cost one a little of its pace, so what a glut alone does is
 * read without either.
 */
const UNSOURED = {
  ...nitrogenCycleDefaults,
  nitrosomonas: { ...nitrogenCycleDefaults.nitrosomonas, nitrousAcidInhibition: Infinity, nitrousAcidGrowthInhibition: Infinity, acidHalfPh: 0 },
  comammox: { ...nitrogenCycleDefaults.comammox, nitrousAcidInhibition: Infinity, nitrousAcidGrowthInhibition: Infinity, acidHalfPh: 0 },
  nob: { ...nitrogenCycleDefaults.nob, nitrousAcidInhibition: Infinity, acidHalfPh: 0 },
};
const SAT = {
  ...UNSOURED,
  comammox: { ...UNSOURED.comammox, halfSaturation: 0, nitriteHalfSaturation: 0 },
  nob: { ...UNSOURED.nob, halfSaturation: 0 },
};
/** Ammonia oxidisers that hand on every milligram of nitrite they make, for reading the chain's two stages apart. */
const HANDED_ON = { ...nitrogenCycleDefaults, comammox: { ...nitrogenCycleDefaults.comammox, nitriteShare: 0 } };

describe('calculateMaxBacteria', () => {
  it('returns 0 for zero surface', () => {
    expect(calculateMaxBacteria(0)).toBe(0);
  });

  it('scales linearly with surface area', () => {
    expect(calculateMaxBacteria(5000)).toBeCloseTo(calculateMaxBacteria(1000) * 5, 10);
    expect(calculateMaxBacteria(1000)).toBe(1000 * nitrogenCycleDefaults.bacteriaPerCm2);
  });
});

describe('calculateSeeding', () => {
  it('scales with the water, so a ten times bigger tank seeds ten times heavier', () => {
    expect(calculateSeeding(200)).toBeCloseTo(calculateSeeding(20) * 10, 10);
  });

  it('seeds nothing into a drained tank', () => {
    expect(calculateSeeding(0)).toBe(0);
    expect(calculateSeeding(-5)).toBe(0);
  });

  it('trickles in far below the ceiling a colony grows into', () => {
    const surface = createSimulation({ tankCapacity: 40, substrate: { type: 'none' } }).resources
      .surface;

    expect(calculateSeeding(40)).toBeLessThan(calculateMaxBacteria(surface) / 1e6);
  });
});

describe('nitrifierPace', () => {
  const temperatures = [5, 10, 15, 20, 25, 30, 32, 34, 36, 38, 40];

  it('oxidises and grows on the thermal curve and dies on its rise, both guilds alike', () => {
    for (const t of temperatures) {
      const { tau, supply } = nitrifierPace(t);
      for (const stage of NITRIFIERS) {
        const [here, reference] = [t, REF].map((at) => colonyRates(stage, at, AMPLE_O2));
        const relativeSupply = supply / nitrifierPace(REF).supply;
        expect(here.deathRate / reference.deathRate).toBeCloseTo(tau, 12);
        expect(here.growthRate / reference.growthRate).toBeCloseTo(relativeSupply, 12);
        expect(colonyCapacity(stage, 100, t, AMPLE_O2) / colonyCapacity(stage, 100, REF, AMPLE_O2)).toBeCloseTo(relativeSupply, 12);
      }
    }
  });

  it('grows faster warm up to its optimum and collapses past it, while death only climbs', () => {
    const paces = temperatures.map(nitrifierPace);
    expect(paces.every(({ tau }, i) => i === 0 || tau > paces[i - 1].tau)).toBe(true);
    expect(nitrifierPace(30).supply).toBeGreaterThan(nitrifierPace(20).supply);
    expect(nitrifierPace(38).supply).toBeLessThan(nitrifierPace(10).supply);
  });

  it('lets a glutted colony outgrow its death inside the band, and none far past either edge', () => {
    for (const stage of NITRIFIERS) {
      const outgrows = (t: number): boolean => {
        const { growthRate, deathRate } = colonyRates(stage, t, AIR_SATURATED_O2);
        return growthRate > deathRate;
      };
      expect([0, 10, 20, 32, 40].map(outgrows)).toEqual([false, true, true, true, false]);
    }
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
    expect(population).toBeCloseTo(sustainedColony('comammox', REF, AIR_SATURATED_O2, CEILING), 6);
  });
});

describe('sustainedColony', () => {
  it('is where a glutted colony stops growing against all it loses, shedding and inhibitors counted', () => {
    const [beside, shedRate] = [{ freeAmmonia: 0.1, nitrousAcid: 0.01, ph: PH }, 0.001];
    const held = sustainedColony('nob', REF, AMPLE_O2, 1000, beside, shedRate);
    const { growth, death } = calculateColonyFlows(held, 1, colonyRates('nob', REF, AMPLE_O2, beside), 1000);
    expect(growth / (death + held * shedRate)).toBeCloseTo(1, 9);
    expect(sustainedColony('nob', REF, AMPLE_O2, 1000, beside, 1)).toBe(0);
    expect(sustainedColony('nob', 35, AMPLE_O2, 1000)).toBeLessThan(sustainedColony('nob', 25, AMPLE_O2, 1000));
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

const MEDIA = 1e5;
/** mg of O₂ `population` units breathe in an hour at 20 °C to stay alive on this much oxygen. */
const upkeep = (population: number, oxygen: number): number => {
  const { bacteriaDeathRate, bacteriaOxygenDemand, survivalOxygenHalfSaturation } = nitrogenCycleDefaults;
  return population * bacteriaDeathRate * bacteriaOxygenDemand * monodFactor(oxygen, survivalOxygenHalfSaturation);
};
const OXYGEN_PER: Record<Nitrifier, number> = { nitrosomonas: O2_PER_NH3_OXIDIZED, comammox: O2_PER_NH3_OXIDIZED, nob: O2_PER_NO2_OXIDIZED };

describe('a habitat on a finite delivery', () => {
  const colonies: Colonies = { ...NO_COLONIES, surfaceComammox: 3000, surfaceNob: 3000, mediaComammox: 5000, mediaNob: 5000 };
  const on = (flow: number, water: Partial<NitrifierWater>, population = colonies): Nitrified =>
    nitrify({ ...WATER, ...water }, population, { ...OPEN, media: quartersOf(MEDIA, flow) }, AMPLE_O2);
  const drawn = (hour: Nitrified, kind: Nitrifier, habitat: Habitat): number =>
    hour.capacity[kind][habitat] * hour.utilization[kind][habitat];
  const FLOWS = [0.05, 0.5, 5, 50, 5000];

  it('pays from its flow exactly the oxygen its colony spends, at a trace of substrate as in a glut', () => {
    for (const mass of [0.5, 50, 500]) {
      for (const flow of FLOWS) {
        const hour = on(flow, { ammonia: mass, nitrite: mass });
        const spent =
          sum(NITRIFIERS.map((kind) => drawn(hour, kind, 'media') * OXYGEN_PER[kind])) +
          hour.carried.media * O2_PER_NO2_OXIDIZED +
          upkeep(colonies.mediaComammox + colonies.mediaNob, hour.oxygen.media);
        expect(spent).toBeGreaterThan(0);
        expect((flow * (AMPLE_O2 - hour.oxygen.media)) / spent).toBeCloseTo(1, 4);
      }
    }
  });

  it('smothers a colony without a step as its flow runs down to none, fed or idle', () => {
    for (const ammonia of [0, 50]) {
      const at = (flow: number): { oxygen: number; death: number } => {
        const oxygen = on(flow, { ammonia }).oxygen.media;
        return { oxygen, death: colonyRates('comammox', REF, oxygen).deathRate };
      };
      const still = at(0);
      expect(still).toEqual({ oxygen: 0, death: colonyRates('comammox', REF, 0).deathRate });

      const hours = Array.from({ length: 121 }, (_, i) => at(10 ** (-10 + i / 10)));
      expect(hours[0]!.oxygen).toBeLessThan(1e-5);
      expect(hours[0]!.death / still.death).toBeCloseTo(1, 3);
      const short = hours.map(({ death }) => Math.abs(death - still.death));
      hours.slice(1).forEach(({ oxygen }, i) => {
        expect(oxygen).toBeGreaterThan(hours[i]!.oxygen);
        expect(short[i + 1]).toBeGreaterThan(short[i]!);
        expect(short[i + 1]! - short[i]!).toBeLessThan(short[short.length - 1]! / 5);
      });
    }
  });

  it('breathes for its upkeep in proportion to its size, whatever it is fed', () => {
    const idle = on(50, {});
    for (const guild of GUILDS) expect(idle.oxygenConsumed[guild] / upkeep(guildPopulation(colonies, guild), AMPLE_O2)).toBeCloseTo(1, 4);
  });

  it('holds less oxygen inside than the tank, climbing toward it with the flow', () => {
    const inside = FLOWS.map((flow) => on(flow, { ammonia: 500 }).oxygen.media);
    expect(inside.every((level, i) => level < AMPLE_O2 && (i === 0 || level > inside[i - 1]!))).toBe(true);
  });

  it('takes no more substrate than its flow carries', () => {
    for (const flow of FLOWS) {
      const hour = on(flow, { ammonia: 20 }, { ...NO_COLONIES, mediaComammox: 1e6 });
      expect(hour.ammoniaConsumed).toBeLessThanOrEqual(flow * getPpm(20 - hour.ammoniaConsumed, W) * (1 + 1e-9));
    }
  });

  it('feeds its NOB the nitrite its AOB make before the flow carries it off', () => {
    const beside = on(0.5, { ammonia: 500 }, { ...NO_COLONIES, mediaComammox: 5000, mediaNob: 5000 });
    const apart = on(0.5, { ammonia: 500 }, { ...NO_COLONIES, surfaceComammox: 5000, mediaNob: 5000 });
    expect(beside.nitriteConsumed / beside.nitriteProduced).toBeGreaterThan(apart.nitriteConsumed / apart.nitriteProduced);
    expect(beside.nitriteConsumed).toBeLessThanOrEqual(beside.nitriteProduced);
  });
});

describe('a colony over its ceiling', () => {
  const quarters: Record<Habitat, Quarters> = { ...OPEN, media: quartersOf(1e4, 50) };
  const water: NitrifierWater = { ...WATER, ammonia: 50, nitrite: 50 };
  const filled = (times: number): Colonies => ({ ...NO_COLONIES, mediaComammox: times * 1e4, mediaNob: times * 1e4 });

  it('oxidises, breathes and sheds as a full one does, its excess dying at the anoxic pace', () => {
    const [full, over] = [1, 2].map((times) => {
      const hour = nitrify(water, filled(times), quarters, AMPLE_O2);
      return { hour, cells: colonyHour(hour, filled(times), quarters, water) };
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

describe('habitats on one water', () => {
  const colonies: Colonies = { ...NO_COLONIES, surfaceComammox: 3000, surfaceNob: 3000, mediaComammox: 1000, mediaNob: 1000 };
  const water: NitrifierWater = { ...WATER, ammonia: 20, nitrite: 20 };
  const through = (flow: number, population = colonies): Nitrified =>
    nitrify(water, population, { ...OPEN, media: quartersOf(MEDIA, flow) }, AMPLE_O2);

  it('oxidise what one colony of their size would, where every one sees the tank’s water', () => {
    const merged = through(0, { ...NO_COLONIES, surfaceComammox: 4000, surfaceNob: 4000 });
    const split = through(1e12);
    expect(split.ammoniaConsumed).toBeCloseTo(merged.ammoniaConsumed, 8);
    expect(split.nitriteConsumed).toBeCloseTo(merged.nitriteConsumed, 8);
    expect(split.utilization.comammox.media).toBeCloseTo(split.utilization.comammox.surface, 8);
  });

  it('do more the more flow the media get, and none on the media without it', () => {
    const clearing = [0, 0.01, 0.1, 1, 10, 1000].map((flow) => through(flow).ammoniaConsumed);
    expect(clearing.every((mass, i) => i === 0 || mass > clearing[i - 1]!)).toBe(true);
    expect(through(0).utilization.comammox.media).toBe(0);
    expect(through(0).capacity.nob.media).toBe(0);
  });

  it('spend the oxygen and pass on the nitrogen of what each took, media, surfaces and bed together', () => {
    const everywhere: Colonies = { ...NO_COLONIES, surfaceComammox: 3000, surfaceNob: 2000, bedComammox: 4000, bedNob: 3000, mediaComammox: 5000, mediaNob: 4000 };
    const quarters: Record<Habitat, Quarters> = {
      surface: quartersOf(MEDIA, 20),
      bed: quartersOf(10 * MEDIA, 0.5),
      media: quartersOf(MEDIA, 500),
    };
    const hour = nitrify(water, everywhere, quarters, AMPLE_O2);
    const took = (kind: Nitrifier, habitat: Habitat): number => hour.capacity[kind][habitat] * hour.utilization[kind][habitat];
    const taken = (kind: Nitrifier): number => sum(HABITATS.map((habitat) => took(kind, habitat)));

    const carried = sum(HABITATS.map((habitat) => hour.carried[habitat]));
    expect(hour.ammoniaConsumed / (taken('nitrosomonas') + taken('comammox'))).toBeCloseTo(1, 10);
    expect(hour.nitriteConsumed / (taken('nob') + carried)).toBeCloseTo(1, 10);
    expect(hour.nitriteProduced / NH3_TO_NO2_MASS_RATIO).toBeCloseTo(hour.ammoniaConsumed, 12);
    const across = (of: (taken: Nitrified['taken'][Habitat]) => number): number => sum(HABITATS.map((habitat) => of(hour.taken[habitat])));
    expect(across(({ ammonia }) => ammonia)).toBeCloseTo(hour.ammoniaConsumed, 12);
    expect(across(({ nitrite }) => nitrite)).toBeCloseTo(hour.nitriteConsumed, 12);
    for (const guild of GUILDS) expect(across(({ oxygen }) => oxygen[guild])).toBeCloseTo(hour.oxygenConsumed[guild], 12);
    const inside = (kind: Nitrifier, habitat: Habitat, k: number): number => {
      const u = hour.utilization[kind][habitat];
      return (k * u) / (1 - u);
    };
    for (const habitat of HABITATS) {
      const { flow } = quarters[habitat];
      const { ammonia: ammoniaTaken, nitrite: nitriteTaken, oxygen: breathedHere } = hour.taken[habitat];
      expect(ammoniaTaken / (took('nitrosomonas', habitat) + took('comammox', habitat))).toBeCloseTo(1, 10);
      expect(nitriteTaken / (took('nob', habitat) + hour.carried[habitat])).toBeCloseTo(1, 10);
      expect((flow * (AMPLE_O2 - hour.oxygen[habitat])) / (breathedHere.aob + breathedHere.nob)).toBeCloseTo(1, 6);
      const breathed =
        sum(
          NITRIFIERS.map(
            (kind) => took(kind, habitat) * OXYGEN_PER[kind] + upkeep(everywhere[COLONY_KEYS[habitat][kind]], hour.oxygen[habitat])
          )
        ) + hour.carried[habitat] * O2_PER_NO2_OXIDIZED;
      expect(took('comammox', habitat)).toBeGreaterThan(0);
      expect((flow * (AMPLE_O2 - hour.oxygen[habitat])) / breathed).toBeCloseTo(1, 6);

      const ammonia = getPpm(water.ammonia - hour.ammoniaConsumed, W);
      const nitrite = getPpm(water.nitrite + hour.nitriteProduced - hour.nitriteConsumed, W);
      const ammoniaInside = inside('comammox', habitat, totalAmmoniaHalfSaturation('comammox', PH, REF));
      const nitriteInside = inside('nob', habitat, nitrogenCycleDefaults.nob.halfSaturation);
      expect((flow * (ammonia - ammoniaInside)) / took('comammox', habitat)).toBeCloseTo(1, 6);
      expect(
        (flow * (nitrite - nitriteInside) + took('comammox', habitat) * NH3_TO_NO2_MASS_RATIO) /
          (took('nob', habitat) + hour.carried[habitat])
      ).toBeCloseTo(1, 6);
    }
  });

  it('never draw more than the water holds between them', () => {
    const { ammoniaConsumed, nitriteProduced, nitriteConsumed } = through(1000, {
      ...NO_COLONIES,
      surfaceComammox: 1e9,
      surfaceNob: 1e9,
      mediaComammox: 1e9,
      mediaNob: 1e9,
    });
    expect(ammoniaConsumed).toBeLessThanOrEqual(water.ammonia);
    expect(nitriteConsumed).toBeLessThanOrEqual(water.nitrite + nitriteProduced);
  });
});

describe('two kinds of ammonia oxidiser', () => {
  const quarters: Record<Habitat, Quarters> = { ...OPEN, surface: quartersOf(1e4, 1e3), media: quartersOf(1e4, 100) };
  const alike: NitrogenCycleConfig = { ...HANDED_ON, nitrosomonas: { ...HANDED_ON.comammox, throughput: 1 } };
  const water: NitrifierWater = { ...WATER, ammonia: 30, nitrite: 10 };
  const both = (nitrosomonas: number, comammox: number): Colonies => ({
    ...NO_COLONIES,
    surfaceNitrosomonas: nitrosomonas,
    mediaNitrosomonas: nitrosomonas,
    surfaceComammox: comammox,
    mediaComammox: comammox,
    surfaceNob: 500,
  });

  it('are one colony of their size where nothing sets them apart, over their surface as under it', () => {
    for (const size of [400, 3e4]) {
      const [split, whole] = [both(0.3 * size, 0.7 * size), both(0, size)].map((colonies) => {
        const hour = nitrify(water, colonies, quarters, AMPLE_O2, alike);
        const cells = colonyHour(hour, colonies, quarters, water, { ...alike, seedingRate: 0 });
        const moved = (kinds: string): number =>
          sum(cells.filter(({ key }) => new RegExp(kinds).test(key)).map(({ growth, death, drift }) => growth - death + drift));
        return { hour, gained: moved('Nitrosomonas|Comammox') };
      });
      expect(split!.hour.ammoniaConsumed).toBeCloseTo(whole!.hour.ammoniaConsumed, 8);
      expect(split!.hour.nitriteConsumed).toBeCloseTo(whole!.hour.nitriteConsumed, 8);
      expect(split!.hour.oxygenConsumed.aob).toBeCloseTo(whole!.hour.oxygenConsumed.aob, 8);
      expect(split!.gained).toBeCloseTo(whole!.gained, 8);
    }
  });

  it('share the ammonia, each taking less beside the other than alone', () => {
    const took = (kind: 'nitrosomonas' | 'comammox', colonies: Colonies): number => {
      const { capacity, utilization } = nitrify(water, colonies, quarters, AMPLE_O2);
      return sum(HABITATS.map((habitat) => capacity[kind][habitat] * utilization[kind][habitat]));
    };
    expect(took('nitrosomonas', both(500, 5000))).toBeLessThan(took('nitrosomonas', both(500, 0)));
    expect(took('comammox', both(500, 5000))).toBeLessThan(took('comammox', both(0, 5000)));
  });

  it('hand on every milligram of nitrite as Nitrosomonas, and finish some as comammox', () => {
    const passedOn = (colonies: Colonies): number => {
      const { nitriteProduced, nitriteConsumed } = nitrify({ ...WATER, ammonia: 30 }, colonies, OPEN, AMPLE_O2);
      return 1 - nitriteConsumed / nitriteProduced;
    };
    expect(passedOn({ ...NO_COLONIES, surfaceNitrosomonas: 1000 })).toBe(1);
    expect(passedOn({ ...NO_COLONIES, surfaceComammox: 1e5 })).toBeLessThan(0.9);
  });

  it('take a tank over in turn: the fast kind while its ammonia stands, the thrifty one on the trace it leaves', () => {
    const colonies = { ...NO_COLONIES };
    const tank = { ...WATER, temperature: 25 };
    const days = Array.from({ length: 150 }, () => {
      for (let hour = 0; hour < 24; hour++) {
        const meets = { ...tank, ammonia: tank.ammonia + 0.2 };
        const chain = nitrify(meets, colonies, quarters, AMPLE_O2);
        tank.ammonia = meets.ammonia - chain.ammoniaConsumed;
        tank.nitrite += chain.nitriteProduced - chain.nitriteConsumed;
        for (const { key, growth, death, drift } of colonyHour(chain, colonies, quarters, meets)) colonies[key] += growth - death + drift;
      }
      return { ammonia: tank.ammonia, share: kindPopulation(colonies, 'comammox') / guildPopulation(colonies, 'aob') };
    });
    const peak = days.indexOf(days.reduce((most, day) => (day.ammonia > most.ammonia ? day : most)));
    expect(peak).toBeLessThan(30);
    expect(days[peak]!.share).toBeLessThan(0.25);
    expect(days[149]!.share).toBeGreaterThan(0.9);
    expect(days[149]!.ammonia).toBeLessThan(days[peak + 20]!.ammonia);
  });
});

describe('settleCells', () => {
  const quarters: Record<Habitat, Quarters> = {
    surface: quartersOf(1e5, 20),
    bed: quartersOf(1e6, 0.5),
    media: quartersOf(1e5, 500),
  };
  const ROOM = { surface: 5e4, bed: 9e5, media: 5e4 };
  const landed = (settled: Record<Habitat, number>): number => sum(Object.values(settled));

  it('lands every cell where there is room for them all', () => {
    expect(landed(settleCells(1, ROOM, quarters, W))).toBeCloseTo(1, 4);
  });

  it('favours the habitat with more room, and of two alike the one more water reaches', () => {
    const settled = settleCells(10, ROOM, quarters, W);
    expect(settled.media).toBeGreaterThan(settled.surface);
    const crowded = settleCells(10, { ...ROOM, media: 5e3 }, quarters, W);
    expect(crowded.media).toBeLessThan(settled.media / 2);
    expect(crowded.surface).toBeGreaterThan(settled.surface);
  });

  it('lands none where no water reaches, nor where there is no room, and loses what finds nowhere', () => {
    const still = settleCells(10, ROOM, { ...quarters, media: quartersOf(1e5, 0) }, W);
    expect(still.media).toBe(0);
    expect(landed(still)).toBeCloseTo(10, 2);
    expect(settleCells(10, { ...ROOM, media: 0 }, quarters, W).media).toBe(0);
    expect(landed(settleCells(10, { surface: 0, bed: 0, media: 0 }, quarters, W))).toBe(0);
    expect(landed(settleCells(10, ROOM, quarters, 0))).toBe(0);
  });

  it('never fills a habitat past its room, and fades to none without a step as the room goes', () => {
    const settled = [100, 10, 1, 0.1, 1e-3, 1e-6].map((room) => settleCells(50, { surface: room, bed: room, media: room }, quarters, W));
    settled.forEach((each, i) => {
      const room = [100, 10, 1, 0.1, 1e-3, 1e-6][i]!;
      for (const habitat of HABITATS) expect(each[habitat]).toBeLessThanOrEqual(room);
      expect(i === 0 || landed(each) < landed(settled[i - 1]!)).toBe(true);
    });
  });
});

describe('shear', () => {
  const at = (flow: number, ceiling = 1e5): number => shear(quartersOf(ceiling, flow));

  it('is none in still water and climbs with the flow, by less each step, toward 1', () => {
    expect(at(0)).toBe(0);
    const steps = [0, 50, 100, 150, 200].map((flow) => at(flow));
    const gains = steps.slice(1).map((value, i) => value - steps[i]!);
    expect(gains.every((gain, i) => gain > 0 && (i === 0 || gain < gains[i - 1]!))).toBe(true);
    expect(at(1e9)).toBeCloseTo(1, 4);
    expect(at(1e9)).toBeLessThan(1);
  });

  it('reads the flow over each cm², so twice the surface on twice the flow is sheared alike', () => {
    expect(at(100, 2e5)).toBeCloseTo(at(50), 12);
    expect(at(50, 0)).toBe(0);
  });
});

describe('cells drifting between habitats', () => {
  const quarters: Record<Habitat, Quarters> = {
    surface: quartersOf(1e5, 20),
    bed: quartersOf(1e6, 0.5),
    media: quartersOf(1e5, 500),
  };
  const lived: Colonies = { ...NO_COLONIES, surfaceNitrosomonas: 2000, surfaceComammox: 6000, surfaceNob: 3000, bedComammox: 2000, bedNob: 1000, mediaNitrosomonas: 0, mediaComammox: 0, mediaNob: 0 };
  const shedding = (detachmentRate: number, seedingRate = 0): NitrogenCycleConfig => ({
    ...nitrogenCycleDefaults,
    detachmentRate,
    seedingRate,
  });
  const live = (hours: number, config: NitrogenCycleConfig): Colonies => {
    const colonies = { ...lived };
    const tank = { ...WATER };
    for (let hour = 0; hour < hours; hour++) {
      const meets = { ...tank, ammonia: tank.ammonia + 2 };
      const chain = nitrify(meets, colonies, quarters, AMPLE_O2, config);
      tank.ammonia = meets.ammonia - chain.ammoniaConsumed;
      tank.nitrite += chain.nitriteProduced - chain.nitriteConsumed;
      for (const { key, growth, death, drift } of colonyHour(chain, colonies, quarters, meets, config)) colonies[key] += growth - death + drift;
    }
    return colonies;
  };

  it('moves each kind’s cells without making or losing any while there is room', () => {
    const config = shedding(nitrogenCycleDefaults.detachmentRate);
    const hour = colonyHour(nitrify(WATER, lived, quarters, AMPLE_O2, config), lived, quarters, WATER, config);
    for (const kind of NITRIFIERS) {
      const drift = mapHabitats((habitat) => hour.find(({ key }) => key === COLONY_KEYS[habitat][kind])!.drift);
      expect(drift.media).toBeGreaterThan(0);
      expect(drift.surface).toBeLessThan(0);
      expect(sum(Object.values(drift)) / drift.media).toBeCloseTo(0, 4);
    }
  });

  it('takes none off a habitat no water reaches, and more off one the faster it is swept', () => {
    const held: Colonies = { ...NO_COLONIES, mediaComammox: 5000 };
    const lost = [0, 5, 50, 500].map((flow) => {
      const swept = { ...quarters, media: quartersOf(5000, flow) };
      const hour = colonyHour(nitrify(WATER, held, swept, AMPLE_O2), held, swept, WATER, shedding(0.001));
      const [drift, landed] = [hour.find(({ key }) => key === 'mediaComammox')!.drift, hour.find(({ key }) => key === 'surfaceComammox')!.drift];
      expect(landed > 0).toBe(flow > 0);
      return -drift;
    });
    expect(lost[0]).toBeCloseTo(0, 12);
    expect(lost.slice(1).every((cells, i) => cells > lost[i]!)).toBe(true);
  });

  it('fills an empty habitat sooner the more the others shed, and never without', () => {
    const [none, some, more] = [0, 0.001, 0.004].map((rate) => live(24 * 14, shedding(rate)).mediaComammox);
    expect(none).toBe(0);
    expect(some).toBeGreaterThan(0);
    expect(more).toBeGreaterThan(some!);
  });

  it('keeps filling it over weeks, faster than the seeding trickle alone', () => {
    const config = shedding(nitrogenCycleDefaults.detachmentRate, nitrogenCycleDefaults.seedingRate);
    const held = [1, 7, 14, 28].map((days) => live(24 * days, config).mediaComammox);
    expect(held.every((count, i) => i === 0 || count > held[i - 1]!)).toBe(true);
    expect(held[3]).toBeGreaterThan(10 * live(24 * 28, { ...config, detachmentRate: 0 }).mediaComammox);
  });
});

describe('mintAmmonia', () => {
  it('pairs the ammonia with an equivalent of KH per mole, on the tier and source it was minted at', () => {
    const [ammonia, kh] = mintAmmonia(2 * MW_NH3, 'active', 'gill-excretion');

    expect(ammonia).toEqual({ tier: 'active', resource: 'ammonia', delta: 2 * MW_NH3, source: 'gill-excretion' });
    expect(kh).toEqual({ tier: 'active', resource: 'kh', delta: 2 * CACO3_PER_EQUIVALENT, source: 'gill-excretion' });
  });
});

describe('ammoniaIn', () => {
  it('mints the nitrogen the organics carry, however the food they came from was tuned', () => {
    for (const foodNitrogenFraction of [0.03, 0.05, 0.12]) {
      const config = {
        ...DEFAULT_CONFIG,
        livestock: { ...DEFAULT_CONFIG.livestock, foodNitrogenFraction },
      };
      expect((ammoniaIn(atRecipe(10, config)) * MW_N) / MW_NH3 / 1000).toBeCloseTo(10 * foodNitrogenFraction, 12);
    }
  });
});

describe('nitrify, ammonia to nitrite', () => {
  it('returns zero consumption and production for no ammonia', () => {
    const result = ammoniaHour(0, 100);
    expect(result.ammoniaConsumed).toBe(0);
    expect(result.nitriteProduced).toBe(0);
  });

  it('returns zero for no bacteria', () => {
    const result = ammoniaHour(1.0, 0);
    expect(result.ammoniaConsumed).toBe(0);
    expect(result.nitriteProduced).toBe(0);
  });

  it('reports no utilization when a tuned-down rate leaves no capacity at all', () => {
    const noRate = { ...nitrogenCycleDefaults, bacteriaProcessingRate: 0 };
    const result = ammoniaHour(1.0, 100, { config: noRate });

    expect(result.ammoniaConsumed).toBe(0);
    expect(result.utilization.comammox.surface).toBe(0);
  });

  it('spends alkalinity in proportion to the nitrogen it oxidises — 7.14 mg CaCO3 per mg N', () => {
    const glut = 1e6;
    const one = ammoniaHour(glut, 100, { config: SAT });
    const two = ammoniaHour(glut, 200, { config: SAT });
    const nitrogen = one.ammoniaConsumed * (MW_N / MW_NH3);

    expect(one.alkalinityMoved / nitrogen).toBeCloseTo(-7.14, 2);
    expect(two.alkalinityMoved).toBeCloseTo(2 * one.alkalinityMoved, 10);
  });

  it('doubles the mass it clears when the colony doubles', () => {
    const glut = 1e6;
    const one = ammoniaHour(glut, 100, { config: SAT }).ammoniaConsumed;
    const two = ammoniaHour(glut, 200, { config: SAT }).ammoniaConsumed;

    expect(one).toBeGreaterThan(0);
    expect(two).toBeCloseTo(one * 2, 10);
  });

  it('clears mg per bacteria unit — the rate carries no litres', () => {
    const bacteria = 100;
    const { ammoniaConsumed } = ammoniaHour(1e6, bacteria, { config: SAT });

    expect(ammoniaConsumed).toBeCloseTo(
      bacteria *
        nitrogenCycleDefaults.bacteriaProcessingRate *
        nitrifierPace(REF).supply *
        nitrifierOxygenFactor('comammox', AMPLE_O2),
      10
    );
  });

  it('never takes more ammonia than the water holds, however large the colony', () => {
    const ammoniaMass = 0.001;
    for (const bacteria of [1e3, 1e6, 1e9]) {
      const { ammoniaConsumed } = ammoniaHour(ammoniaMass, bacteria);
      expect(ammoniaConsumed).toBeLessThan(ammoniaMass);
    }
  });

  it('scales nitrite produced by MW_NO2 / MW_NH3 (N-mass conserved)', () => {
    const { ammoniaConsumed, nitriteProduced } = ammoniaHour(100, 100);

    expect(ammoniaConsumed).toBeGreaterThan(0);
    expect(nitriteProduced).toBeCloseTo(ammoniaConsumed * NH3_TO_NO2_MASS_RATIO, 10);
    expect(nitriteProduced * (14.01 / 46.01)).toBeCloseTo(ammoniaConsumed * (14.01 / 17.03), 10);
  });

  it('pays for the ammonia it oxidises at the reaction rate, and for the nitrite it carries on, on top of its upkeep', () => {
    const { ammoniaConsumed, carried, oxygenConsumed } = ammoniaHour(100, 100);
    const paid = ammoniaConsumed * O2_PER_NH3_OXIDIZED + sum(HABITATS.map((habitat) => carried[habitat])) * O2_PER_NO2_OXIDIZED;

    expect(carried.surface).toBeGreaterThan(0);
    expect(oxygenConsumed.aob - upkeep(100, AMPLE_O2)).toBeCloseTo(paid, 12);
  });

  it('breathes nothing with no colony or no oxygen, and its upkeep alone with nothing to eat', () => {
    expect(ammoniaHour(0, 100).oxygenConsumed.aob).toBeCloseTo(upkeep(100, AMPLE_O2), 12);
    expect(ammoniaHour(100, 0).oxygenConsumed.aob).toBe(0);
    expect(ammoniaHour(100, 100, { oxygen: 0 }).oxygenConsumed.aob).toBe(0);
  });
});

describe('colonyCapacity', () => {
  it('is exactly what its stage saturates at, so a readout can speak for the engine', () => {
    const glut = 1e6;
    const cold = 18;

    expect(ammoniaHour(glut, 250, { temperature: cold, config: SAT }).ammoniaConsumed).toBeCloseTo(colonyCapacity('comammox', 250, cold, AMPLE_O2), 10);
    expect(nitriteHour(glut, 250, { temperature: cold, config: SAT }).nitriteConsumed).toBeCloseTo(colonyCapacity('nob', 250, cold, AMPLE_O2), 10);
  });

  it('scales with the colony and with how fast the water lets it work', () => {
    expect(colonyCapacity('comammox', 200, REF, AMPLE_O2)).toBeCloseTo(colonyCapacity('comammox', 100, REF, AMPLE_O2) * 2, 12);
    expect(colonyCapacity('comammox', 100, 18, AMPLE_O2)).toBeLessThan(colonyCapacity('comammox', 100, REF, AMPLE_O2));
    expect(colonyCapacity('comammox', 100, REF, 1)).toBeLessThan(colonyCapacity('comammox', 100, REF, AMPLE_O2));
    expect(colonyCapacity('nob', 100, REF, AMPLE_O2) / colonyCapacity('comammox', 100, REF, AMPLE_O2)).toBeCloseTo(
      (nitrogenCycleDefaults.nob.throughput * nitrifierOxygenFactor('nob', AMPLE_O2)) /
        nitrifierOxygenFactor('comammox', AMPLE_O2),
      12
    );
  });
});

describe('nitrify, nitrite to nitrate', () => {
  it('returns zero consumption and production for no nitrite', () => {
    const result = nitriteHour(0, 100);
    expect(result.nitriteConsumed).toBe(0);
    expect(result.nitrateProduced).toBe(0);
  });

  it('returns zero for no bacteria', () => {
    const result = nitriteHour(1.0, 0);
    expect(result.nitriteConsumed).toBe(0);
    expect(result.nitrateProduced).toBe(0);
  });

  it('reports no utilization when a tuned-down rate leaves no capacity at all', () => {
    const noRate = { ...nitrogenCycleDefaults, bacteriaProcessingRate: 0 };
    const result = nitriteHour(1.0, 100, { config: noRate });

    expect(result.nitriteConsumed).toBe(0);
    expect(result.utilization.nob.surface).toBe(0);
  });

  it('runs at the processing rate times a cell’s own throughput, per bacteria unit', () => {
    const bacteria = 100;
    const { nitriteConsumed } = nitriteHour(1e6, bacteria, { config: SAT });

    expect(nitriteConsumed).toBeCloseTo(
      bacteria *
        nitrogenCycleDefaults.bacteriaProcessingRate *
        nitrogenCycleDefaults.nob.throughput *
        nitrifierPace(REF).supply *
        nitrifierOxygenFactor('nob', AMPLE_O2),
      10
    );
  });

  it('never takes more nitrite than the water holds, however large the colony', () => {
    const nitriteMass = 0.001;
    for (const bacteria of [1e3, 1e6, 1e9]) {
      const { nitriteConsumed } = nitriteHour(nitriteMass, bacteria);
      expect(nitriteConsumed).toBeLessThan(nitriteMass);
    }
  });

  it('scales nitrate produced by MW_NO3 / MW_NO2 (N-mass conserved)', () => {
    const { nitriteConsumed, nitrateProduced } = nitriteHour(1000, 100);

    expect(nitriteConsumed).toBeGreaterThan(0);
    expect(nitrateProduced).toBeCloseTo(nitriteConsumed * NO2_TO_NO3_MASS_RATIO, 10);
    expect(nitrateProduced * (14.01 / 62.0)).toBeCloseTo(nitriteConsumed * (14.01 / 46.01), 10);
  });

  it('pays for the nitrite it oxidises at the reaction rate, on top of its upkeep', () => {
    const { nitriteConsumed, oxygenConsumed } = nitriteHour(1000, 100);

    expect(oxygenConsumed.nob - upkeep(100, AMPLE_O2)).toBeCloseTo(nitriteConsumed * O2_PER_NO2_OXIDIZED, 12);
  });

  it('breathes nothing with no colony or no oxygen, and its upkeep alone with nothing to eat', () => {
    expect(nitriteHour(0, 100).oxygenConsumed.nob).toBeCloseTo(upkeep(100, AMPLE_O2), 12);
    expect(nitriteHour(1000, 0).oxygenConsumed.nob).toBe(0);
    expect(nitriteHour(1000, 100, { oxygen: 0 }).oxygenConsumed.nob).toBe(0);
  });

  it('clears exactly what AOB produce at population parity, in the water both rates are quoted in', () => {
    const bacteria = 100;
    const saturated = AIR_SATURATED_O2;
    const { ammoniaConsumed, nitriteProduced } = ammoniaHour(1e6, bacteria, { oxygen: saturated, config: SAT });
    const { nitriteConsumed } = nitriteHour(1e6, bacteria, { oxygen: saturated, config: SAT });

    expect(nitriteConsumed).toBeCloseTo(nitriteProduced, 10);

    const nFromAob = ammoniaConsumed * (14.01 / 17.03);
    const nFromNob = nitriteConsumed * (14.01 / 46.01);
    expect(nFromNob).toBeCloseTo(nFromAob, 10);
  });

  it('falls behind that parity in every thinner water, and by more the thinner it gets', () => {
    const bacteria = 100;
    const shortfall = (oxygen: number): number =>
      nitriteHour(1e6, bacteria, { oxygen, config: SAT }).nitriteConsumed /
      ammoniaHour(1e6, bacteria, { oxygen, config: SAT }).nitriteProduced;

    let previous = 1;
    for (const oxygen of [8, 4, 2, 1, 0.5, 0.25, 0.1]) {
      const behind = shortfall(oxygen);
      expect(behind).toBeLessThan(previous);
      previous = behind;
    }
  });
});

describe('substrate saturation', () => {
  const stages = [
    {
      name: 'AOB on ammonia',
      k: totalAmmoniaHalfSaturation('comammox', PH, REF),
      capacity: (bacteria: number): number => colonyCapacity('comammox', bacteria, REF, AMPLE_O2),
      consumed: (mass: number, bacteria: number): number =>
        ammoniaHour(mass, bacteria, { config: UNSOURED }).ammoniaConsumed,
    },
    {
      name: 'NOB on nitrite',
      k: nitrogenCycleDefaults.nob.halfSaturation,
      capacity: (bacteria: number): number => colonyCapacity('nob', bacteria, REF, AMPLE_O2),
      consumed: (mass: number, bacteria: number): number =>
        nitriteHour(mass, bacteria, { config: UNSOURED }).nitriteConsumed,
    },
  ];

  for (const stage of stages) {
    describe(stage.name, () => {
      const bacteria = 1000;
      const capacity = stage.capacity(bacteria);

      it('oxidises nothing with no substrate in the water', () => {
        expect(stage.consumed(0, bacteria)).toBe(0);
      });

      it('rises with substrate and saturates at capacity', () => {
        let previous = 0;
        for (const ppm of [0.01, 0.1, 1, 10, 100]) {
          const rate = stage.consumed(getMassFromPpm(ppm, W), bacteria);
          expect(rate).toBeGreaterThan(previous);
          previous = rate;
        }
        expect(stage.consumed(getMassFromPpm(1e5, W), bacteria)).toBeCloseTo(capacity, 4);
      });

      it('runs at half capacity when the water holds its half-saturation constant', () => {
        const leftAtK = getMassFromPpm(stage.k, W);
        expect(stage.consumed(leftAtK + capacity / 2, bacteria)).toBeCloseTo(capacity / 2, 12);
      });
    });
  }
});

describe('AOB on free ammonia', () => {
  const oxidised = (ph: number, temperature = REF, ppm = 1, config = nitrogenCycleDefaults): number =>
    ammoniaHour(getMassFromPpm(ppm, W), 1000, { temperature, ph, config }).ammoniaConsumed;

  it('slows as the pH falls and quickens as it rises, on the same total ammonia', () => {
    const rates = [4.5, 5, 6, 7, 8, 9].map((ph) => oxidised(ph));
    expect(rates.every((rate, i) => i === 0 || rate > rates[i - 1])).toBe(true);
    expect(rates[0]).toBeGreaterThan(0);
  });

  it('reads the free share and nothing else: the same free NH₃ feeds a colony alike at any pH', () => {
    const { halfSaturation } = nitrogenCycleDefaults.comammox;
    for (const ph of [5, 6.5, 8]) {
      const total = totalAmmoniaHalfSaturation('comammox', ph, REF);
      expect(total * unionizedAmmoniaFraction(ph, REF)).toBeCloseTo(halfSaturation, 12);
    }
  });

  it('falls in proportion to the free share where ammonia is scarce, the cells’ own answer to acid apart', () => {
    const scarce = (ph: number): number => oxidised(ph, REF, 0.01, UNSOURED);
    expect(scarce(5) / scarce(6)).toBeCloseTo(unionizedAmmoniaFraction(5, REF) / unionizedAmmoniaFraction(6, REF), 2);
  });

  const soured = (kh: number): SimulationState =>
    produce(createSimulation({ tankCapacity: 100, tapKh: 0, substrate: { type: 'none' } }), (draft) => {
      draft.resources.kh = getKhMass(kh, draft.resources.water);
      draft.resources.ammonia = getMassFromPpm(5, draft.resources.water);
      draft.resources.surfaceComammox = 20000;
      draft.resources.surfaceNob = 20000;
    });
  const spentIn = (days: number, start: SimulationState): SimulationState => {
    let state = start;
    for (let hour = 0; hour < days * 24; hour++) state = tick(state);
    return state;
  };

  it('stalls as the KH runs out, the ammonia left standing as ammonium, where a buffered tank clears it', () => {
    const buffered = spentIn(20, soured(10)).resources;
    const spent = spentIn(20, soured(0.5)).resources;

    expect(getPpm(buffered.ammonia, buffered.water)).toBeLessThan(0.1);
    expect(getPpm(spent.ammonia, spent.water)).toBeGreaterThan(1);
    expect(freeAmmoniaPpm(spent)).toBeLessThan(0.01);
  });

  it('stays finite however little KH the water holds', () => {
    for (const kh of [-1, -1e-9, 0, 1e-9, 0.01]) {
      const { ammonia, nitrite, nitrate, surfaceComammox, mediaNob, kh: left } = spentIn(2, soured(kh)).resources;
      expect([ammonia, nitrite, nitrate, surfaceComammox, mediaNob, left].every(Number.isFinite)).toBe(true);
    }
  });
});

describe('nitrifierOxygenFactor', () => {
  it('runs each guild at half rate at its own half-saturation constant', () => {
    expect(nitrifierOxygenFactor('comammox', nitrogenCycleDefaults.comammox.oxygenHalfSaturation)).toBeCloseTo(
      0.5,
      12
    );
    expect(nitrifierOxygenFactor('nob', nitrogenCycleDefaults.nob.oxygenHalfSaturation)).toBeCloseTo(
      0.5,
      12
    );
  });

  it('stops both guilds dead in water with no oxygen', () => {
    expect(nitrifierOxygenFactor('comammox', 0)).toBe(0);
    expect(nitrifierOxygenFactor('nob', 0)).toBe(0);
  });

  it('holds NOB back harder than AOB, and by more the less oxygen there is', () => {
    let previous = 1;
    for (const oxygen of [8, 4, 2, 1, 0.5, 0.25]) {
      const gap = nitrifierOxygenFactor('nob', oxygen) / nitrifierOxygenFactor('comammox', oxygen);
      expect(gap).toBeLessThan(previous);
      previous = gap;
    }
  });
});

describe('nitrousAcidFraction', () => {
  it('rises tenfold for each unit the pH falls while nearly all of it is nitrite, to half at its pKa', () => {
    expect(nitrousAcidFraction(6, 25) / nitrousAcidFraction(7, 25)).toBeCloseTo(10, 1);
    const pKa = 2300 / (25 + 273.15) / Math.LN10;
    expect(nitrousAcidFraction(pKa, 25)).toBeCloseTo(0.5, 12);
  });

  it('falls as the water warms', () => {
    expect(nitrousAcidFraction(6, 30)).toBeLessThan(nitrousAcidFraction(6, 20));
  });
});

describe('nitrifierAcidFactor', () => {
  it('leaves a guild its whole pace in alkaline water and half of it at its own half-pace pH', () => {
    for (const kind of NITRIFIERS) {
      const halfPh = nitrogenCycleDefaults[kind].acidHalfPh;
      expect(nitrifierAcidFactor(kind, 9)).toBeCloseTo(1, 4);
      expect(nitrifierAcidFactor(kind, halfPh)).toBeCloseTo(0.5, 12);
      expect(nitrifierAcidFactor(kind, halfPh - 1)).toBeCloseTo(1 / (1 + 10 ** nitrogenCycleDefaults.acidSlope), 12);
    }
  });

  it('rises with the pH without a step, and costs the comammox most and the nitrite oxidisers least', () => {
    const climbs = (kind: Nitrifier): boolean => {
      const kept = [4, 5, 6, 6.5, 7, 7.5, 8, 8.5].map((ph) => nitrifierAcidFactor(kind, ph));
      return kept.every((share, i) => share > 0 && (i === 0 || share > kept[i - 1]!));
    };
    expect(NITRIFIERS.every(climbs)).toBe(true);
    for (const ph of [5, 5.5, 6, 6.5, 7]) {
      expect(nitrifierAcidFactor('comammox', ph)).toBeLessThan(nitrifierAcidFactor('nitrosomonas', ph));
      expect(nitrifierAcidFactor('nitrosomonas', ph)).toBeLessThan(nitrifierAcidFactor('nob', ph));
    }
  });

  it('slows what a guild oxidises and what it grows by that one factor, and its death not at all', () => {
    for (const kind of NITRIFIERS) {
      const beside = (ph: number): Inhibitors => ({ freeAmmonia: 0, nitrousAcid: 0, ph });
      const [clear, acid] = [Infinity, 6.4].map((ph) => colonyRates(kind, 25, AMPLE_O2, beside(ph)));
      const kept = nitrifierAcidFactor(kind, 6.4);
      expect(kept).toBeLessThan(1);
      expect(acid.growthRate / clear.growthRate).toBeCloseTo(kept, 12);
      expect(acid.deathRate).toBe(clear.deathRate);
    }
  });

  it('holds a colony back in acid water the free-NH\u2083 curve alone would feed', () => {
    const glut = getMassFromPpm(50, W);
    const [acid, alkaline] = [6, 8].map((ph) => ammoniaHour(glut, 1000, { ph, config: SAT }).ammoniaConsumed);
    const [slowed, open] = [6, 8].map((ph) => ammoniaHour(glut, 1000, { ph }));

    expect(acid / alkaline).toBeCloseTo(1, 6);
    expect(slowed.capacity.comammox.surface / open.capacity.comammox.surface).toBeCloseTo(
      nitrifierAcidFactor('comammox', 6) / nitrifierAcidFactor('comammox', 8),
      12
    );
    expect(slowed.ammoniaConsumed).toBeLessThan(open.ammoniaConsumed / 5);
  });
});

describe('the ammonia oxidisers\u2019 own second step', () => {
  const GLUT = getMassFromPpm(50, W);

  it('carries on to nitrate what the cells make, so a colony with no NOB beside it still clears nitrite', () => {
    const hour = ammoniaHour(GLUT, 1000);
    const carried = sum(HABITATS.map((habitat) => hour.carried[habitat]));

    expect(carried).toBeGreaterThan(0);
    expect(hour.nitriteConsumed).toBeCloseTo(carried, 12);
    expect(hour.nitrateProduced).toBeCloseTo(carried * NO2_TO_NO3_MASS_RATIO, 12);
    expect(carried).toBeLessThan(hour.nitriteProduced);
  });

  it('runs at its share of what the same cells oxidise, on its own nitrite curve', () => {
    const { nitriteShare, nitriteHalfSaturation } = nitrogenCycleDefaults.comammox;
    const hour = ammoniaHour(GLUT, 1000, { nitrite: getMassFromPpm(500, W) });
    const paid = hour.ammoniaConsumed * NH3_TO_NO2_MASS_RATIO * nitriteShare;

    expect(hour.carried.surface / paid).toBeCloseTo(1, 2);
    const half = ammoniaHour(GLUT, 1000, { nitrite: getMassFromPpm(nitriteHalfSaturation, W), config: UNSOURED });
    expect(half.carried.surface / (half.ammoniaConsumed * NH3_TO_NO2_MASS_RATIO * nitriteShare)).toBeCloseTo(0.5, 2);
  });

  it('hands every milligram on where the cells carry none, and leaves the chain to the nitrite oxidisers', () => {
    const handed = ammoniaHour(GLUT, 1000, { config: HANDED_ON });

    expect(handed.carried.surface).toBe(0);
    expect(handed.nitriteConsumed).toBe(0);
    expect(handed.nitriteProduced).toBeCloseTo(ammoniaHour(GLUT, 1000).nitriteProduced, 12);
  });

  it('leaves less nitrite standing than the same two colonies would with it handed on', () => {
    const both = (config: NitrogenCycleConfig): number => {
      const hour = nitrify({ ...WATER, ammonia: GLUT, nitrite: getMassFromPpm(1, W) }, { ...NO_COLONIES, surfaceComammox: 1000, surfaceNob: 200 }, OPEN, AMPLE_O2, config);
      return hour.nitriteProduced - hour.nitriteConsumed;
    };
    expect(both(nitrogenCycleDefaults)).toBeLessThan(both(HANDED_ON));
  });
});

describe('nitrifierInhibition', () => {
  const { nitrosomonas, comammox, nob } = nitrogenCycleDefaults;
  const levels = [0, 0.001, 0.01, 0.1, 1, 10];
  const ammonia = (freeAmmonia: number): Inhibitors => ({ freeAmmonia, nitrousAcid: 0, ph: Infinity });
  const acid = (nitrousAcid: number): Inhibitors => ({ freeAmmonia: 0, nitrousAcid, ph: Infinity });

  it.each([
    ['NOB by free NH₃', 'nob', ammonia, nob.ammoniaInhibition],
    ['NOB by nitrous acid', 'nob', acid, nob.nitrousAcidInhibition],
    ['Nitrosomonas by nitrous acid', 'nitrosomonas', acid, nitrosomonas.nitrousAcidInhibition],
    ['comammox by nitrous acid', 'comammox', acid, comammox.nitrousAcidInhibition],
  ] as const)('slows %s: not at all beside none, more the more there is, without a step', (_, kind, beside, halving) => {
    const left = levels.map((level) => nitrifierInhibition(kind, beside(level)));
    expect(left[0]).toBe(1);
    expect(left.every((share, i) => share > 0 && (i === 0 || share < left[i - 1]!))).toBe(true);
    expect(nitrifierInhibition(kind, beside(halving))).toBe(0.5);
  });

  it('leaves AOB alone beside free NH₃, and costs NOB more than AOB beside nitrous acid', () => {
    for (const level of levels) expect(nitrifierInhibition('comammox', ammonia(level))).toBe(1);
    expect(nitrifierInhibition('nob', acid(0.1))).toBeLessThan(nitrifierInhibition('comammox', acid(0.1)));
  });

  it('stops the ammonia oxidisers growing at less nitrous acid than it stops them oxidising, and NOB at the same', () => {
    for (const kind of ['nitrosomonas', 'comammox'] as const) {
      const { nitrousAcidInhibition, nitrousAcidGrowthInhibition } = nitrogenCycleDefaults[kind];
      expect(nitrousAcidGrowthInhibition).toBeLessThan(nitrousAcidInhibition);
      expect(nitrifierGrowthInhibition(kind, acid(nitrousAcidGrowthInhibition))).toBe(0.5);
      const [clear, soured] = [0, 0.5].map((level) => colonyRates(kind, 25, AMPLE_O2, acid(level)).growthRate);
      expect(soured! / clear!).toBeCloseTo(nitrifierGrowthInhibition(kind, acid(0.5)), 12);
      expect(soured! / clear!).toBeLessThan(nitrifierInhibition(kind, acid(0.5)));
    }
    expect(nitrifierGrowthInhibition('nob', acid(0.1))).toBe(nitrifierInhibition('nob', acid(0.1)));
  });

  it('slows what a guild oxidises and what it grows by one factor beside free NH₃, and its death not at all', () => {
    const clear = colonyRates('nob', 25, AMPLE_O2);
    const beside = colonyRates('nob', 25, AMPLE_O2, ammonia(0.3));
    const hour = nitriteHour(200, 100, { ammonia: 1000 });
    const kept = nitrifierInhibition('nob', ammonia(hour.inhibitors.surface.freeAmmonia));
    expect(kept).toBeLessThan(0.9);
    expect(hour.capacity.nob.surface / nitriteHour(200, 100).capacity.nob.surface).toBeCloseTo(kept, 6);
    expect(beside.growthRate / clear.growthRate).toBeCloseTo(nitrifierInhibition('nob', ammonia(0.3)), 12);
    expect(beside.deathRate).toBe(clear.deathRate);
  });

  it('stalls both stages on nitrite in acid water, and hardly in alkaline', () => {
    const nitrite = getMassFromPpm(10, W);
    const kept = (kind: Nitrifier, ph: number): number => {
      const hour = nitrify({ ...WATER, ammonia: 100, nitrite, ph }, { ...NO_COLONIES, surfaceComammox: 100, surfaceNob: 100 }, OPEN, AMPLE_O2);
      return nitrifierInhibition(kind, { ...hour.inhibitors.surface, freeAmmonia: 0 });
    };
    expect(kept('nob', 5)).toBeLessThan(0.5);
    expect(kept('comammox', 5)).toBeLessThan(kept('comammox', 8));
    expect(kept('nob', 8)).toBeGreaterThan(0.99);
  });

  it('reads the ammonia inside the habitat, under the tank’s where AOB sit beside them', () => {
    const quarters = { ...OPEN, media: quartersOf(1e5, 0.5) };
    const free = (mediaComammox: number): number =>
      nitrify({ ...WATER, ammonia: 100 }, { ...NO_COLONIES, mediaComammox, mediaNob: 100 }, quarters, AMPLE_O2).inhibitors.media.freeAmmonia;
    expect(free(0)).toBeCloseTo(unionizedAmmoniaFraction(PH, REF), 12);
    expect(free(5000)).toBeLessThan(free(0));
  });

  it('reads the nitrous acid the hour opens on', () => {
    const water = { ...WATER, nitrite: 1000, ph: 5.5 };
    const { inhibitors } = nitrify(water, { ...NO_COLONIES, surfaceNob: 1e5 }, OPEN, AMPLE_O2);
    expect(inhibitors.surface.nitrousAcid).toBe(nitrousAcidPpm(water));
  });
});

describe('a NOB cell beside a comammox one', () => {
  it('puts through an atom of nitrogen for an atom in air-saturated water, and less in any thinner', () => {
    const balance = (oxygen: number): number =>
      nitriteHour(1e6, 100, { oxygen, config: SAT }).nitriteConsumed / ammoniaHour(1e6, 100, { oxygen, config: SAT }).nitriteProduced;
    expect(balance(AIR_SATURATED_O2)).toBeCloseTo(1, 10);
    expect(balance(1)).toBeLessThan(balance(4));
    expect(balance(4)).toBeLessThan(1);
  });
});

describe('getPpm', () => {
  it('returns 0 for zero water', () => {
    expect(getPpm(10, 0)).toBe(0);
  });

  it('returns 0 for negative water', () => {
    expect(getPpm(10, -5)).toBe(0);
  });

  it('calculates ppm correctly', () => {
    expect(getPpm(40, 40)).toBe(1);
    expect(getPpm(80, 40)).toBe(2);
    expect(getPpm(10, 100)).toBe(0.1);
  });
});

describe('getMassFromPpm', () => {
  it('returns 0 for zero water', () => {
    expect(getMassFromPpm(1, 0)).toBe(0);
  });

  it('returns 0 for negative water', () => {
    expect(getMassFromPpm(1, -5)).toBe(0);
  });

  it('calculates mass correctly', () => {
    expect(getMassFromPpm(1, 40)).toBe(40);
    expect(getMassFromPpm(2, 40)).toBe(80);
    expect(getMassFromPpm(0.1, 100)).toBe(10);
  });

  it('round-trips with getPpm', () => {
    const mass = 50;
    const water = 40;
    const ppm = getPpm(mass, water);
    expect(getMassFromPpm(ppm, water)).toBeCloseTo(mass, 10);
  });
});

describe('nitrifyAtRest', () => {
  it('is the hour that takes just what arrives, whatever ammonia the tank holds', () => {
    const tank = colonised(createSimulation({ tankCapacity: 100 }));
    for (const load of [0, 0.1, 1]) {
      for (const ammonia of [0, 50]) {
        const held = produce(tank, (draft) => void (draft.resources.ammonia = ammonia));
        expect(nitrifyAtRest(held, load, DEFAULT_CONFIG, AIR_SATURATED_O2).ammoniaConsumed).toBeCloseTo(load, 4);
      }
    }
  });
});

describe('nitrification', () => {
  const passive = (state: SimulationState): Effect[] =>
    nitrification(state, DEFAULT_CONFIG, nitrifyTank(state, DEFAULT_CONFIG, state.resources.oxygen), colonyQuarters(state));

  function createTestState(
    overrides: Partial<{
      ammonia: number;
      nitrite: number;
      nitrate: number;
      surfaceComammox: number;
      surfaceNob: number;
      surface: number;
      water: number;
      substrate: SubstrateType;
    }> = {}
  ): SimulationState {
    const state = createSimulation({
      tankCapacity: 40,
      substrate: { type: overrides.substrate ?? 'none' },
      filter: { enabled: false },
    });
    return produce(state, (draft) => {
      if (overrides.ammonia !== undefined) draft.resources.ammonia = overrides.ammonia;
      if (overrides.nitrite !== undefined) draft.resources.nitrite = overrides.nitrite;
      if (overrides.nitrate !== undefined) draft.resources.nitrate = overrides.nitrate;
      if (overrides.surfaceComammox !== undefined) draft.resources.surfaceComammox = overrides.surfaceComammox;
      if (overrides.surfaceNob !== undefined) draft.resources.surfaceNob = overrides.surfaceNob;
      if (overrides.surface !== undefined) draft.resources.surface = overrides.surface;
      if (overrides.water !== undefined) draft.resources.water = overrides.water;
    });
  }

  function ppmToMass(ppm: number, water: number = 40): number {
    return getMassFromPpm(ppm, water);
  }

  describe('AOB Processing', () => {
    it('processes ammonia mass when AOB present', () => {
      const state = createTestState({ ammonia: ppmToMass(1.0), surfaceComammox: 100 });
      const effects = passive(state);

      const ammoniaEffect = effects.find(
        (e) => e.resource === 'ammonia' && e.source === 'nitrogen-cycle-aob'
      );
      const nitriteEffect = effects.find(
        (e) => e.resource === 'nitrite' && e.source === 'nitrogen-cycle-aob'
      );

      expect(ammoniaEffect).toBeDefined();
      expect(ammoniaEffect!.delta).toBeLessThan(0);
      expect(nitriteEffect).toBeDefined();
      expect(nitriteEffect!.delta).toBeGreaterThan(0);
      expect(nitriteEffect!.delta).toBeCloseTo(-ammoniaEffect!.delta * NH3_TO_NO2_MASS_RATIO, 10);
    });

    it('spends two equivalents of KH per mole of ammonia it oxidises', () => {
      const state = createTestState({ ammonia: ppmToMass(1.0), surfaceComammox: 100 });
      const effects = passive(state);

      const ammonia = effects.find((e) => e.resource === 'ammonia' && e.source === 'nitrogen-cycle-aob');
      const kh = effects.filter((e) => e.resource === 'kh');

      expect(kh).toHaveLength(1);
      expect(deltaOf(kh[0]!)).toBeCloseTo((2 * deltaOf(ammonia!) * CACO3_PER_EQUIVALENT) / MW_NH3, 10);
    });

    it('does not process ammonia when AOB is 0', () => {
      const state = createTestState({ ammonia: ppmToMass(1.0), surfaceComammox: 0 });
      const effects = passive(state);

      const ammoniaEffect = effects.find(
        (e) => e.resource === 'ammonia' && e.source === 'nitrogen-cycle-aob'
      );
      expect(ammoniaEffect).toBeUndefined();
    });
  });

  describe('NOB Processing', () => {
    it('processes nitrite mass when NOB present', () => {
      const state = createTestState({ nitrite: ppmToMass(1.0), surfaceNob: 100 });
      const effects = passive(state);

      const nitriteEffect = effects.find(
        (e) => e.resource === 'nitrite' && e.source === 'nitrogen-cycle-nob'
      );
      const nitrateEffect = effects.find(
        (e) => e.resource === 'nitrate' && e.source === 'nitrogen-cycle-nob'
      );

      expect(nitriteEffect).toBeDefined();
      expect(nitriteEffect!.delta).toBeLessThan(0);
      expect(nitrateEffect).toBeDefined();
      expect(nitrateEffect!.delta).toBeGreaterThan(0);
      expect(nitrateEffect!.delta).toBeCloseTo(-nitriteEffect!.delta * NO2_TO_NO3_MASS_RATIO, 10);
    });

    it('does not process nitrite when NOB is 0', () => {
      const state = createTestState({ nitrite: ppmToMass(1.0), surfaceNob: 0 });
      const effects = passive(state);

      const nitriteEffect = effects.find(
        (e) => e.resource === 'nitrite' && e.source === 'nitrogen-cycle-nob'
      );
      expect(nitriteEffect).toBeUndefined();
    });
  });

  describe('A drained tank', () => {
    const COLONY = 1000;
    const dry = (): Effect[] =>
      passive(createTestState({ ammonia: 100, nitrite: 100, surfaceComammox: COLONY, surfaceNob: COLONY, water: 0 }));

    it('oxidises neither the ammonia nor the nitrite standing in it', () => {
      expect(dry().filter((e) => e.source === 'nitrogen-cycle-aob')).toEqual([]);
      expect(dry().filter((e) => e.source === 'nitrogen-cycle-nob')).toEqual([]);
    });

    it('grows no colony on work it did not do', () => {
      expect(dry().filter((e) => e.source === 'nitrogen-cycle-growth')).toEqual([]);
    });

    it('still thins both colonies — a dry bed dies off rather than waiting', () => {
      const thinned = dry().filter((e) => e.source === 'nitrogen-cycle-death');
      expect(thinned.map((e) => e.resource)).toEqual(['surfaceComammox', 'surfaceNob']);
      for (const effect of thinned) expect(deltaOf(effect)).toBeLessThan(0);
    });
  });

  describe('Seeding', () => {
    const gain = (state: SimulationState, resource: ColonyKey): number =>
      sum(
        passive(state)
          .filter((e) => e.resource === resource && ['nitrogen-cycle-growth', 'nitrogen-cycle-drift'].includes(e.source))
          .map(deltaOf)
      );

    it('seeds both guilds with nothing yet to feed them', () => {
      const state = createTestState({ surfaceComammox: 0, surfaceNob: 0 });

      expect(gain(state, 'surfaceComammox') / calculateSeeding(state.resources.water)).toBeCloseTo(1, 6);
      expect(gain(state, 'surfaceNob') / calculateSeeding(state.resources.water)).toBeCloseTo(1, 6);
    });

    it('seeds every scape alike, bare bottom included', () => {
      const onEach = (substrate: SubstrateType): number => {
        const state = createTestState({ substrate });
        return gain(state, 'surfaceComammox') + gain(state, 'bedComammox');
      };
      for (const substrate of ['sand', 'gravel', 'aqua_soil'] as SubstrateType[]) {
        expect(onEach(substrate) / onEach('none')).toBeCloseTo(1, 6);
      }
      expect(onEach('none')).toBeGreaterThan(0);
    });

    it('settles nothing onto a tank with no surface to hold it', () => {
      expect(gain(createTestState({ surfaceComammox: 0, surfaceNob: 0, surface: 0 }), 'surfaceComammox')).toBe(0);
      expect(gain(createTestState({ surfaceComammox: 0, surfaceNob: 0, surface: 0 }), 'surfaceNob')).toBe(0);
    });

    it('grows a colony with no step at any ammonia level, from the seed alone at none', () => {
      const aob = 100;
      const state = createTestState({ surfaceComammox: aob, surface: 100000 });
      const { temperature, oxygen } = state.resources;
      const capacity = colonyCapacity('comammox', aob, temperature, oxygen);
      const at = (ammonia: number): number =>
        gain(produce(state, (draft) => void (draft.resources.ammonia = ammonia)), 'surfaceComammox');

      const growths = Array.from({ length: 41 }, (_, i) => at((i / 20) * capacity));
      const steps = growths.slice(1).map((g, i) => g - growths[i]);
      const span = growths[growths.length - 1] - growths[0];

      expect(growths[0]! / calculateSeeding(state.resources.water)).toBeCloseTo(1, 2);
      expect(Math.min(...steps)).toBeGreaterThanOrEqual(0);
      expect(Math.max(...steps)).toBeLessThanOrEqual(span / 20 + 1e-12);
    });
  });

  describe('Bacteria Growth (proportional to work done)', () => {
    const ROOMY = 100000;

    function growth(resource: ColonyKey, state: SimulationState): number | undefined {
      const effect = passive(state)
        .find((e) => e.resource === resource && e.source === 'nitrogen-cycle-growth');
      return effect && deltaOf(effect);
    }

    it('grows AOB on the ammonia it oxidised', () => {
      expect(
        growth('surfaceComammox', createTestState({ ammonia: ppmToMass(0.5), surfaceComammox: 100, surface: ROOMY }))
      ).toBeGreaterThan(0);
    });

    it('grows NOB on the nitrite it oxidised', () => {
      expect(
        growth('surfaceNob', createTestState({ nitrite: ppmToMass(0.5), surfaceNob: 100, surface: ROOMY }))
      ).toBeGreaterThan(0);
    });

    it('grows on the ammonia it oxidises', () => {
      const aob = 100;
      const state = createTestState({ ammonia: aob * nitrogenCycleDefaults.bacteriaProcessingRate, surfaceComammox: aob, surface: ROOMY });

      const effects = passive(state);
      const consumed = effects.find(
        (e) => e.resource === 'ammonia' && e.source === 'nitrogen-cycle-aob'
      )!.delta;

      expect(consumed).toBeLessThan(0);
      expect(growth('surfaceComammox', state)).toBeGreaterThan(0);
    });

    it('grows harder for a heavier load', () => {
      const capacity = 100 * nitrogenCycleDefaults.bacteriaProcessingRate;
      const light = growth('surfaceComammox', createTestState({ ammonia: capacity * 0.1, surfaceComammox: 100, surface: ROOMY }));
      const heavy = growth('surfaceComammox', createTestState({ ammonia: capacity * 0.9, surfaceComammox: 100, surface: ROOMY }));

      expect(light).toBeGreaterThan(0);
      expect(heavy!).toBeGreaterThan(light!);
    });

    it('grows a colony slower in cold water than in warm', () => {
      const at = (temperature: number): number | undefined =>
        growth(
          'surfaceComammox',
          produce(createTestState({ ammonia: ppmToMass(0.5), surfaceComammox: 100, surface: ROOMY }), (draft) => {
            draft.resources.temperature = temperature;
          })
        );

      expect(at(18)!).toBeLessThan(at(25)!);
      expect(at(30)!).toBeGreaterThan(at(25)!);
    });

    it('grows no colony with nothing to eat', () => {
      expect(growth('surfaceComammox', createTestState({ ammonia: 0, surfaceComammox: 100, surface: ROOMY }))).toBeUndefined();
      expect(growth('surfaceNob', createTestState({ nitrite: 0, surfaceNob: 100, surface: ROOMY }))).toBeUndefined();
    });
  });

  describe('Bacteria Death (unconditional maintenance)', () => {
    const thinned = (state: SimulationState): number =>
      deltaOf(passive(state).find((e) => e.resource === 'surfaceComammox' && e.source === 'nitrogen-cycle-death')!);

    it('thins the colony at the rate the oxygen the hour leaves where it sits gives it, fed or starving', () => {
      for (const ammonia of [0, ppmToMass(5)]) {
        const state = createTestState({ ammonia, surfaceComammox: 100 });
        const { temperature, water } = state.resources;
        const { oxygen } = nitrify(
          { ammonia, nitrite: 0, water, temperature, ph: getPh(state.resources) },
          state.resources,
          colonyQuarters(state),
          state.resources.oxygen
        );
        expect(thinned(state)).toBeCloseTo(-100 * colonyRates('comammox', temperature, oxygen.surface).deathRate, 12);
      }
    });
  });

  describe('a filter left off', () => {
    const settled = (enabled = true): SimulationState =>
      colonised(createSimulation({ tankCapacity: 100, filter: { enabled, type: 'canister' } }));
    const switched = (state: SimulationState, enabled: boolean): SimulationState =>
      produce(state, (draft) => void (draft.equipment.filter.enabled = enabled));
    const run = (state: SimulationState, hours: number): SimulationState[] => {
      const seen = [state];
      for (let hour = 0; hour < hours; hour++) seen.push(tick(seen[hour]!));
      return seen;
    };

    it('thins the media’s colony each hour by what dies without oxygen, and sheds none into still water', () => {
      const hours = run(switched(settled(), false), 24).map(({ resources }) => resources);
      hours.slice(1).forEach(({ mediaComammox }, i) => {
        const { deathRate } = colonyRates('comammox', hours[i]!.temperature, 0);
        expect(mediaComammox / hours[i]!.mediaComammox).toBeCloseTo(1 - deathRate, 12);
      });
    });

    it('costs more of the media’s colony the longer it lasts', () => {
      const left = run(switched(settled(), false), 72).map(({ resources }) => resources.mediaComammox);
      expect(left.every((held, hour) => hour === 0 || held < left[hour - 1]!)).toBe(true);
      expect(left[72]).toBeGreaterThan(0);
    });

    it('grows the media’s colony back from what is left once the water runs again', () => {
      const fed = (state: SimulationState): SimulationState =>
        produce(state, (draft) => void (draft.resources.ammonia = 1000));
      const stopped = run(switched(settled(), false), 24)[24]!;
      const restarted = run(fed(switched(stopped, true)), 24 * 7)[24 * 7]!;
      expect(restarted.resources.mediaComammox).toBeGreaterThan(stopped.resources.mediaComammox);
    });

    it('settles cells on the media only as water reaches them', () => {
      const bare = (enabled: boolean): number =>
        passive(createSimulation({ tankCapacity: 100, filter: { enabled, type: 'canister' } }))
          .filter((e) => e.resource === 'mediaComammox' && e.source === 'nitrogen-cycle-drift')
          .reduce((sum, e) => sum + deltaOf(e), 0);
      expect(bare(false)).toBe(0);
      expect(bare(true)).toBeGreaterThan(0);
    });

    it('slackens the delivery to every open surface, and stops it to the media alone', () => {
      const [on, off] = [colonyQuarters(settled(true)), colonyQuarters(settled(false))];
      expect({ ...off.media, rot: undefined }).toEqual({ ...on.media, rot: undefined, flow: 0 });
      expect(off.surface.flow).toBeLessThan(on.surface.flow);
      expect(off.surface.flow).toBeGreaterThan(0);
    });
  });

  describe('quarters', () => {
    it('feed the bed far less per cm² than the open surfaces, and a bare floor has none', () => {
      const bedded = (type: SubstrateType): Record<Habitat, Quarters> =>
        colonyQuarters(createSimulation({ tankCapacity: 100, substrate: { type } }));
      for (const type of ['sand', 'gravel', 'aqua_soil'] as const) {
        const { surface, bed } = bedded(type);
        expect(bed.flow).toBeGreaterThan(0);
        expect(bed.flow / bed.ceiling).toBeLessThan(surface.flow / surface.ceiling / 10);
      }
      expect(bedded('none').bed).toEqual(quartersOf(0, 0));
    });
  });
});
