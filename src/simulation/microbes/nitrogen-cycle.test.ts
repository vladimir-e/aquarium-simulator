import { describe, it, expect } from 'vitest';
import { produce } from 'immer';
import { tankConditions } from '../hour/conditions.js';
import { freeAmmoniaPpm, nitrousAcidPpm, unionizedAmmoniaFraction } from '../base/acid-base.js';
import { getPh } from '../base/carbonate.js';
import {
  CACO3_PER_EQUIVALENT,
  MW_N,
  MW_NH3,
  MW_NO3,
  NH3_TO_NO2_MASS_RATIO,
  NO2_TO_NO3_MASS_RATIO,
  O2_PER_NH3_OXIDIZED,
  O2_PER_NO2_OXIDIZED,
} from '../base/chemistry.js';
import type { Effect } from '../tank/effects.js';
import { monodFactor, REFERENCE_TEMPERATURE } from '../base/kinetics.js';
import { FOOD_RECIPE, portion } from '../base/organics.js';
import { sum } from '../base/sum.js';
import { createSimulation } from '../create-simulation.js';
import type { SubstrateType } from '../tank/fittings.js';
import { calculateSurface } from '../equipment/surface.js';
import { getKhMass, getMassFromPpm, getPpm } from '../base/concentration.js';
import {
  COLONY_KEYS,
  GUILDS,
  guildPopulation,
  HABITATS,
  kindPopulation,
  NITRIFIERS,
  type Colonies,
  type ColonyKey,
  type Guild,
  type Habitat,
  type Nitrifier,
  type ScalarStock,
} from '../tank/resources/index.js';
import type { SimulationState } from '../tank/state.js';
import { deltaOf } from '../tests/effects.js';
import { AMPLE_O2, nitrify, NO_COLONIES, OPEN, quartersIn, quartersOf, WATER } from '../tests/nitrifiers.js';
import { LEAN } from '../tests/organics.js';
import { colonised } from '../tests/stocking.js';
import { tick } from '../hour/tick.js';
import { ammoniaIn, mintAmmonia } from './ammonia.js';
import { calculateSeeding, colonyHour, colonyRates, turnover } from './nitrifier-colonies.js';
import {
  nitrifierAcidFactor,
  nitrifierGrowthInhibition,
  nitrifierOxygenFactor,
  nitrifierPace,
  totalAmmoniaHalfSaturation,
  type Inhibitors,
} from './nitrifier-pace.js';
import type { Quarters } from './nitrifier-quarters.js';
import {
  ACID_SLOPE,
  AIR_SATURATED_O2,
  BACTERIA_DEATH_RATE,
  BACTERIA_OXYGEN_DEMAND,
  BACTERIA_PROCESSING_RATE,
  NITRIFIER_TRAITS,
  SURVIVAL_OXYGEN_HALF_SATURATION,
} from './nitrifiers.js';
import { nitrifyAtRest, nitrifyTank } from './index.js';
import { oxidation, type Nitrified, type NitrifierWater } from './nitrogen-cycle.js';

interface HourOptions {
  oxygen?: number;
}

const REF = REFERENCE_TEMPERATURE;
const { water: W, ph: PH } = WATER;

/** mg of NO₂⁻ the ammonia oxidisers of a habitat carried on to nitrate themselves. */
const carriedIn = ({ taken }: Nitrified, habitat: Habitat): number => taken[habitat].cleared.comammox;

/** mg of O₂ a guild breathed, its upkeep and its oxidation together. */
const breathedBy = ({ taken }: Nitrified, guild: Guild): number =>
  sum(HABITATS.map((habitat) => taken[habitat].breathed[guild] + (guild === 'aob' ? taken[habitat].breathed.comammox : 0)));

/** What the hour moved of a stock. */
const movedOf = (hour: Nitrified, resource: ScalarStock): number =>
  sum(oxidation(hour, W).filter((effect) => effect.resource === resource).map(deltaOf));

/** AOB alone, on surfaces the tank's water reaches freely, over an hour. */
const ammoniaHour = (
  ammonia: number,
  aob: number,
  { oxygen = AMPLE_O2, ...water }: Partial<NitrifierWater> & HourOptions = {}
): Nitrified => nitrify({ ...WATER, ammonia, ...water }, { ...NO_COLONIES, surfaceComammox: aob }, OPEN, oxygen);

/** NOB alone, on surfaces the tank's water reaches freely, over an hour. */
const nitriteHour = (
  nitrite: number,
  nob: number,
  { oxygen = AMPLE_O2, ...water }: Partial<NitrifierWater> & HourOptions = {}
): Nitrified => nitrify({ ...WATER, nitrite, ...water }, { ...NO_COLONIES, surfaceNob: nob }, OPEN, oxygen);

/**
 * A nitrite glut stands as enough nitrous acid to slow a colony, and tank water
 * is acid enough to cost one a little of its pace, so what a glut alone does is
 * read in water no acid reaches.
 */
const UNSOURED = { ph: Infinity };
/** mg past any half-saturation. */
const GLUTTED = 1e13;

/** mg an hour a kind could clear on surfaces the tank's water reaches freely, as the hour tells it. */
const capacityOf = (
  kind: Nitrifier,
  { population = 100, oxygen = AMPLE_O2, ...water }: Partial<NitrifierWater> & HourOptions & { population?: number } = {}
): number => nitrify({ ...WATER, ...water }, { ...NO_COLONIES, [COLONY_KEYS.surface[kind]]: population }, OPEN, oxygen).capacity[kind].surface;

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
        expect(capacityOf(stage, { temperature: t }) / capacityOf(stage)).toBeCloseTo(relativeSupply, 12);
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

const MEDIA = 1e5;
/** mg of O₂ `population` units breathe in an hour at 20 °C to stay alive on this much oxygen. */
const upkeep = (population: number, oxygen: number): number => {
  return population * BACTERIA_DEATH_RATE * BACTERIA_OXYGEN_DEMAND * monodFactor(oxygen, SURVIVAL_OXYGEN_HALF_SATURATION);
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
          carriedIn(hour, 'media') * O2_PER_NO2_OXIDIZED +
          upkeep(colonies.mediaComammox + colonies.mediaNob, hour.inside.media);
        expect(spent).toBeGreaterThan(0);
        expect((flow * (AMPLE_O2 - hour.inside.media)) / spent).toBeCloseTo(1, 4);
      }
    }
  });

  it('smothers a colony without a step as its flow runs down to none, fed or idle', () => {
    for (const ammonia of [0, 50]) {
      const at = (flow: number): { oxygen: number; death: number } => {
        const oxygen = on(flow, { ammonia }).inside.media;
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
    for (const guild of GUILDS) expect(breathedBy(idle, guild) / upkeep(guildPopulation(colonies, guild), AMPLE_O2)).toBeCloseTo(1, 4);
  });

  it('holds less oxygen inside than the tank, climbing toward it with the flow', () => {
    const inside = FLOWS.map((flow) => on(flow, { ammonia: 500 }).inside.media);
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

    expect(hour.ammoniaConsumed / (taken('nitrosomonas') + taken('comammox'))).toBeCloseTo(1, 10);
    expect(hour.nitriteProduced / NH3_TO_NO2_MASS_RATIO).toBeCloseTo(hour.ammoniaConsumed, 12);
    const across = (of: (taken: Nitrified['taken'][Habitat]) => number): number => sum(HABITATS.map((habitat) => of(hour.taken[habitat])));
    expect(across(({ ammonia }) => ammonia)).toBeCloseTo(hour.ammoniaConsumed, 12);
    expect(across(({ cleared }) => cleared.nob + cleared.comammox)).toBeCloseTo(hour.nitriteConsumed, 12);
    const inside = (kind: Nitrifier, habitat: Habitat, k: number): number => {
      const u = hour.utilization[kind][habitat];
      return (k * u) / (1 - u);
    };
    for (const habitat of HABITATS) {
      const { flow } = quarters[habitat];
      const { ammonia: ammoniaTaken, breathed: breathedHere } = hour.taken[habitat];
      expect(ammoniaTaken / (took('nitrosomonas', habitat) + took('comammox', habitat))).toBeCloseTo(1, 10);
      expect((flow * (AMPLE_O2 - hour.inside[habitat])) / sum(Object.values(breathedHere))).toBeCloseTo(1, 6);
      const breathed =
        sum(
          NITRIFIERS.map(
            (kind) => took(kind, habitat) * OXYGEN_PER[kind] + upkeep(everywhere[COLONY_KEYS[habitat][kind]], hour.inside[habitat])
          )
        ) + carriedIn(hour, habitat) * O2_PER_NO2_OXIDIZED;
      expect(took('comammox', habitat)).toBeGreaterThan(0);
      expect((flow * (AMPLE_O2 - hour.inside[habitat])) / breathed).toBeCloseTo(1, 6);

      const ammonia = getPpm(water.ammonia - hour.ammoniaConsumed, W);
      const nitrite = getPpm(water.nitrite + hour.nitriteProduced - hour.nitriteConsumed, W);
      const ammoniaInside = inside('comammox', habitat, totalAmmoniaHalfSaturation('comammox', PH, REF));
      const nitriteInside = inside('nob', habitat, NITRIFIER_TRAITS.nob.halfSaturation);
      expect((flow * (ammonia - ammoniaInside)) / took('comammox', habitat)).toBeCloseTo(1, 6);
      expect(
        (flow * (nitrite - nitriteInside) + took('comammox', habitat) * NH3_TO_NO2_MASS_RATIO) /
          sum(Object.values(hour.taken[habitat].cleared))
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
  const water: NitrifierWater = { ...WATER, ammonia: 30, nitrite: 10 };
  const both = (nitrosomonas: number, comammox: number): Colonies => ({
    ...NO_COLONIES,
    surfaceNitrosomonas: nitrosomonas,
    mediaNitrosomonas: nitrosomonas,
    surfaceComammox: comammox,
    mediaComammox: comammox,
    surfaceNob: 500,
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
        for (const { key, growth, death, drift } of colonyHour(chain, { ...meets, colonies, quarters })) colonies[key] += growth - death + drift;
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

describe('mintAmmonia', () => {
  it('pairs the ammonia with an equivalent of KH per mole, by the cause it was minted at', () => {
    const [ammonia, kh] = mintAmmonia(2 * MW_NH3, { cause: 'gill-excretion', part: 'fish' });

    expect(ammonia).toEqual({ resource: 'ammonia', delta: 2 * MW_NH3, cause: 'gill-excretion', part: 'fish' });
    expect(kh).toEqual({ resource: 'kh', delta: 2 * CACO3_PER_EQUIVALENT, cause: 'gill-excretion', part: 'fish' });
  });
});

describe('ammoniaIn', () => {
  it('mints the nitrogen the organics carry, whatever their composition', () => {
    for (const organics of [LEAN, FOOD_RECIPE]) {
      expect(ammoniaIn(portion(organics, 10)) / MW_NH3).toBeCloseTo((10 * organics.nutrients.nitrate) / MW_NO3 / organics.grams, 12);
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

  it('reports no utilization where no oxygen leaves it no capacity at all', () => {
    const result = ammoniaHour(1.0, 100, { oxygen: 0 });

    expect(result.ammoniaConsumed).toBe(0);
    expect(result.utilization.comammox.surface).toBe(0);
  });

  it('spends alkalinity in proportion to the nitrogen it oxidises — 7.14 mg CaCO3 per mg N', () => {
    const glut = GLUTTED;
    const one = ammoniaHour(glut, 100, UNSOURED);
    const two = ammoniaHour(glut, 200, UNSOURED);
    const nitrogen = one.ammoniaConsumed * (MW_N / MW_NH3);

    expect(movedOf(one, 'kh') / nitrogen).toBeCloseTo(-7.14, 2);
    expect(movedOf(two, 'kh') / movedOf(one, 'kh')).toBeCloseTo(2, 10);
  });

  it('doubles the mass it clears when the colony doubles', () => {
    const glut = GLUTTED;
    const one = ammoniaHour(glut, 100, UNSOURED).ammoniaConsumed;
    const two = ammoniaHour(glut, 200, UNSOURED).ammoniaConsumed;

    expect(one).toBeGreaterThan(0);
    expect(two).toBeCloseTo(one * 2, 10);
  });

  it('clears mg per bacteria unit — the rate carries no litres', () => {
    const bacteria = 100;
    const { ammoniaConsumed } = ammoniaHour(GLUTTED, bacteria, UNSOURED);

    expect(ammoniaConsumed).toBeCloseTo(
      bacteria *
        BACTERIA_PROCESSING_RATE *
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
    const hour = ammoniaHour(100, 100);
    const carried = carriedIn(hour, 'surface');
    const paid = hour.ammoniaConsumed * O2_PER_NH3_OXIDIZED + carried * O2_PER_NO2_OXIDIZED;

    expect(carried).toBeGreaterThan(0);
    expect(breathedBy(hour, 'aob') - upkeep(100, AMPLE_O2)).toBeCloseTo(paid, 12);
  });

  it('breathes nothing with no colony or no oxygen, and its upkeep alone with nothing to eat', () => {
    expect(breathedBy(ammoniaHour(0, 100), 'aob')).toBeCloseTo(upkeep(100, AMPLE_O2), 12);
    expect(breathedBy(ammoniaHour(100, 0), 'aob')).toBe(0);
    expect(breathedBy(ammoniaHour(100, 100, { oxygen: 0 }), 'aob')).toBe(0);
  });
});

describe('a colony’s capacity', () => {
  it('is 0.125 pg of ammonia an hour to a comammox cell at 20 °C in air-saturated water, and in proportion to the cells', () => {
    const saturated = { oxygen: AIR_SATURATED_O2, ...UNSOURED };

    expect(capacityOf('comammox', { population: 1, ...saturated }) / 0.000125).toBeCloseTo(1, 3);
    for (const kind of NITRIFIERS) expect(capacityOf(kind, { population: 250, ...saturated }) / capacityOf(kind, { population: 1, ...saturated })).toBeCloseTo(250, 9);
  });

  it('is what a glut has the colony clear, in cold water as in warm', () => {
    for (const temperature of [18, REF]) {
      const water = { temperature, ...UNSOURED };
      expect(ammoniaHour(GLUTTED, 250, water).ammoniaConsumed).toBeCloseTo(capacityOf('comammox', { population: 250, ...water }), 10);
      expect(nitriteHour(GLUTTED, 250, water).nitriteConsumed).toBeCloseTo(capacityOf('nob', { population: 250, ...water }), 10);
    }
  });
});

describe('nitrify, nitrite to nitrate', () => {
  it('returns zero consumption and production for no nitrite', () => {
    const result = nitriteHour(0, 100);
    expect(result.nitriteConsumed).toBe(0);
    expect(movedOf(result, 'nitrate')).toBe(0);
  });

  it('returns zero for no bacteria', () => {
    const result = nitriteHour(1.0, 0);
    expect(result.nitriteConsumed).toBe(0);
    expect(movedOf(result, 'nitrate')).toBe(0);
  });

  it('reports no utilization where no oxygen leaves it no capacity at all', () => {
    const result = nitriteHour(1.0, 100, { oxygen: 0 });

    expect(result.nitriteConsumed).toBe(0);
    expect(result.utilization.nob.surface).toBe(0);
  });

  it('runs at the processing rate times a cell’s own throughput, per bacteria unit', () => {
    const bacteria = 100;
    const { nitriteConsumed } = nitriteHour(GLUTTED, bacteria, UNSOURED);

    expect(nitriteConsumed).toBeCloseTo(
      bacteria *
        BACTERIA_PROCESSING_RATE *
        NITRIFIER_TRAITS.nob.throughput *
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
    const hour = nitriteHour(1000, 100);
    const { nitriteConsumed } = hour;
    const nitrateProduced = movedOf(hour, 'nitrate');

    expect(nitriteConsumed).toBeGreaterThan(0);
    expect(nitrateProduced).toBeCloseTo(nitriteConsumed * NO2_TO_NO3_MASS_RATIO, 10);
    expect(nitrateProduced * (14.01 / 62.0)).toBeCloseTo(nitriteConsumed * (14.01 / 46.01), 10);
  });

  it('pays for the nitrite it oxidises at the reaction rate, on top of its upkeep', () => {
    const hour = nitriteHour(1000, 100);

    expect(breathedBy(hour, 'nob') - upkeep(100, AMPLE_O2)).toBeCloseTo(hour.nitriteConsumed * O2_PER_NO2_OXIDIZED, 12);
  });

  it('breathes nothing with no colony or no oxygen, and its upkeep alone with nothing to eat', () => {
    expect(breathedBy(nitriteHour(0, 100), 'nob')).toBeCloseTo(upkeep(100, AMPLE_O2), 12);
    expect(breathedBy(nitriteHour(1000, 0), 'nob')).toBe(0);
    expect(breathedBy(nitriteHour(1000, 100, { oxygen: 0 }), 'nob')).toBe(0);
  });

  it('clears exactly what AOB produce at population parity, in the water both rates are quoted in', () => {
    const bacteria = 100;
    const saturated = AIR_SATURATED_O2;
    const { ammoniaConsumed, nitriteProduced } = ammoniaHour(GLUTTED, bacteria, { oxygen: saturated, ...UNSOURED });
    const { nitriteConsumed } = nitriteHour(GLUTTED, bacteria, { oxygen: saturated, ...UNSOURED });

    expect(nitriteConsumed).toBeCloseTo(nitriteProduced, 10);

    const nFromAob = ammoniaConsumed * (14.01 / 17.03);
    const nFromNob = nitriteConsumed * (14.01 / 46.01);
    expect(nFromNob).toBeCloseTo(nFromAob, 10);
  });

  it('falls behind that parity in every thinner water, and by more the thinner it gets', () => {
    const bacteria = 100;
    const shortfall = (oxygen: number): number =>
      nitriteHour(GLUTTED, bacteria, { oxygen, ...UNSOURED }).nitriteConsumed /
      ammoniaHour(GLUTTED, bacteria, { oxygen, ...UNSOURED }).nitriteProduced;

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
      k: totalAmmoniaHalfSaturation('comammox', Infinity, REF),
      capacity: (bacteria: number): number => capacityOf('comammox', { population: bacteria, ...UNSOURED }),
      consumed: (mass: number, bacteria: number): number =>
        ammoniaHour(mass, bacteria, UNSOURED).ammoniaConsumed,
    },
    {
      name: 'NOB on nitrite',
      k: NITRIFIER_TRAITS.nob.halfSaturation,
      capacity: (bacteria: number): number => capacityOf('nob', { population: bacteria, ...UNSOURED }),
      consumed: (mass: number, bacteria: number): number =>
        nitriteHour(mass, bacteria, UNSOURED).nitriteConsumed,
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
        expect(stage.consumed(leftAtK + capacity / 2, bacteria)).toBeCloseTo(capacity / 2, 11);
      });
    });
  }
});

describe('AOB on free ammonia', () => {
  const oxidised = (ph: number, temperature = REF, ppm = 1): number =>
    ammoniaHour(getMassFromPpm(ppm, W), 1000, { temperature, ph }).ammoniaConsumed;

  it('slows as the pH falls and quickens as it rises, on the same total ammonia', () => {
    const rates = [4.5, 5, 6, 7, 8, 9].map((ph) => oxidised(ph));
    expect(rates.every((rate, i) => i === 0 || rate > rates[i - 1])).toBe(true);
    expect(rates[0]).toBeGreaterThan(0);
  });

  it('reads the free share and nothing else: the same free NH₃ feeds a colony alike at any pH', () => {
    const { halfSaturation } = NITRIFIER_TRAITS.comammox;
    for (const ph of [5, 6.5, 8]) {
      const total = totalAmmoniaHalfSaturation('comammox', ph, REF);
      expect(total * unionizedAmmoniaFraction(ph, REF)).toBeCloseTo(halfSaturation, 12);
    }
  });

  it('falls in proportion to the free share where ammonia is scarce, the cells’ own answer to acid apart', () => {
    const scarce = (ph: number): number => oxidised(ph, REF, 0.01) / nitrifierAcidFactor('comammox', ph);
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
    expect(nitrifierOxygenFactor('comammox', NITRIFIER_TRAITS.comammox.oxygenHalfSaturation)).toBeCloseTo(
      0.5,
      12
    );
    expect(nitrifierOxygenFactor('nob', NITRIFIER_TRAITS.nob.oxygenHalfSaturation)).toBeCloseTo(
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

describe('nitrifierAcidFactor', () => {
  it('leaves a guild its whole pace in alkaline water and half of it at its own half-pace pH', () => {
    for (const kind of NITRIFIERS) {
      const halfPh = NITRIFIER_TRAITS[kind].acidHalfPh;
      expect(nitrifierAcidFactor(kind, 9)).toBeCloseTo(1, 4);
      expect(nitrifierAcidFactor(kind, halfPh)).toBeCloseTo(0.5, 12);
      expect(nitrifierAcidFactor(kind, halfPh - 1)).toBeCloseTo(1 / (1 + 10 ** ACID_SLOPE), 12);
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
    const fed = (ph: number): number => monodFactor(50, totalAmmoniaHalfSaturation('comammox', ph, REF));
    const [slowed, open] = [6, 8].map((ph) => ammoniaHour(glut, 1000, { ph }));

    expect(fed(6) / fed(8)).toBeGreaterThan(0.9);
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

    expect(hour.nitriteConsumed).toBeGreaterThan(0);
    expect(movedOf(hour, 'nitrate')).toBeCloseTo(hour.nitriteConsumed * NO2_TO_NO3_MASS_RATIO, 12);
    expect(hour.nitriteConsumed).toBeLessThan(hour.nitriteProduced);
  });

  it('runs at its share of what the same cells oxidise, on its own nitrite curve', () => {
    const { nitriteShare, nitriteHalfSaturation } = NITRIFIER_TRAITS.comammox;
    const hour = ammoniaHour(GLUT, 1000, { nitrite: getMassFromPpm(500, W) });
    const paid = hour.ammoniaConsumed * NH3_TO_NO2_MASS_RATIO * nitriteShare;

    expect(hour.nitriteConsumed / paid).toBeCloseTo(1, 2);
    const half = ammoniaHour(GLUT, 1000, { nitrite: getMassFromPpm(nitriteHalfSaturation, W) });
    expect(half.nitriteConsumed / (half.ammoniaConsumed * NH3_TO_NO2_MASS_RATIO * nitriteShare)).toBeCloseTo(0.5, 2);
  });

  it('hands every milligram on where the cells carry none, and leaves the chain to the nitrite oxidisers', () => {
    const handed = nitrify({ ...WATER, ammonia: GLUT }, { ...NO_COLONIES, surfaceNitrosomonas: 1000 }, OPEN, AMPLE_O2);

    expect(handed.nitriteConsumed).toBe(0);
    expect(handed.nitriteProduced).toBeGreaterThan(0);
  });

  it('leaves less nitrite standing than a colony of the same capacity that hands it on', () => {
    const same = (1000 * capacityOf('comammox', UNSOURED)) / capacityOf('nitrosomonas', UNSOURED);
    const standing = (oxidisers: Partial<Colonies>): number => {
      const hour = nitrify({ ...WATER, ammonia: GLUT, nitrite: getMassFromPpm(1, W) }, { ...NO_COLONIES, ...oxidisers, surfaceNob: 200 }, OPEN, AMPLE_O2);
      return hour.nitriteProduced - hour.nitriteConsumed;
    };
    expect(standing({ surfaceComammox: 1000 })).toBeLessThan(standing({ surfaceNitrosomonas: same }));
  });
});

describe('a colony’s inhibitors', () => {
  const ammonia = (freeAmmonia: number): Inhibitors => ({ freeAmmonia, nitrousAcid: 0, ph: Infinity });
  const acid = (nitrousAcid: number): Inhibitors => ({ freeAmmonia: 0, nitrousAcid, ph: Infinity });

  /** Water too alkaline to cost any kind its pace, where nitrous acid can still be made to stand. */
  const ALKALINE = { ph: 9 };
  const nitriteFor = (nitrousAcid: number): number => nitrousAcid / nitrousAcidPpm({ ...WATER, ...ALKALINE, nitrite: 1 });
  const ammoniaFor = (freeAmmonia: number): number => getMassFromPpm(freeAmmonia / unionizedAmmoniaFraction(ALKALINE.ph, REF), W);
  const keptBeside = (kind: Nitrifier, substrates: Partial<NitrifierWater>): number =>
    capacityOf(kind, { ...ALKALINE, ...substrates }) / capacityOf(kind, UNSOURED);
  const keptBesideAcid = (kind: Nitrifier, nitrousAcid: number): number => keptBeside(kind, { nitrite: nitriteFor(nitrousAcid) });
  const keptBesideAmmonia = (kind: Nitrifier, freeAmmonia: number): number => keptBeside(kind, { ammonia: ammoniaFor(freeAmmonia) });
  const LEVELS = [0, 0.001, 0.01, 0.1, 1, 10];
  const falls = (shares: number[]): boolean => shares.every((share, i) => share > 0 && (i === 0 || share < shares[i - 1]!));

  it.each(NITRIFIERS)('slows what %s oxidise by the nitrous acid: not at all at none, by half at the halving level, without a step', (kind) => {
    expect(keptBesideAcid(kind, 0)).toBeCloseTo(1, 4);
    expect(keptBesideAcid(kind, NITRIFIER_TRAITS[kind].nitrousAcidInhibition)).toBeCloseTo(0.5, 4);
    expect(falls(LEVELS.map((level) => keptBesideAcid(kind, level)))).toBe(true);
  });

  it('costs the nitrite oxidisers more than the comammox beside the same nitrous acid', () => {
    for (const level of LEVELS.slice(1)) expect(keptBesideAcid('nob', level)).toBeLessThan(keptBesideAcid('comammox', level));
  });

  it('slows the nitrite oxidisers by free NH₃, to half at the halving level, and the ammonia oxidisers not at all', () => {
    expect(keptBesideAmmonia('nob', 0)).toBeCloseTo(1, 4);
    expect(keptBesideAmmonia('nob', NITRIFIER_TRAITS.nob.ammoniaInhibition)).toBeCloseTo(0.5, 4);
    expect(falls(LEVELS.map((level) => keptBesideAmmonia('nob', level)))).toBe(true);
    for (const kind of ['nitrosomonas', 'comammox'] as const) {
      for (const level of LEVELS) {
        expect(keptBesideAmmonia(kind, level)).toBeCloseTo(1, 4);
        expect(nitrifierGrowthInhibition(kind, ammonia(level))).toBe(1);
      }
    }
  });

  it('stops the ammonia oxidisers growing at less nitrous acid than it stops them oxidising, and NOB at the same', () => {
    for (const kind of ['nitrosomonas', 'comammox'] as const) {
      const { nitrousAcidInhibition, nitrousAcidGrowthInhibition } = NITRIFIER_TRAITS[kind];
      expect(nitrousAcidGrowthInhibition).toBeLessThan(nitrousAcidInhibition);
      expect(nitrifierGrowthInhibition(kind, acid(nitrousAcidGrowthInhibition))).toBe(0.5);
      const [clear, soured] = [0, 0.5].map((level) => colonyRates(kind, 25, AMPLE_O2, acid(level)).growthRate);
      expect(soured! / clear!).toBeCloseTo(nitrifierGrowthInhibition(kind, acid(0.5)), 12);
      expect(soured! / clear!).toBeLessThan(keptBesideAcid(kind, 0.5));
    }
    expect(nitrifierGrowthInhibition('nob', acid(0.1))).toBeCloseTo(keptBesideAcid('nob', 0.1), 4);
  });

  it('slows what the nitrite oxidisers grow by free NH₃ as it slows their oxidising, and their death not at all', () => {
    const halving = NITRIFIER_TRAITS.nob.ammoniaInhibition;
    const clear = colonyRates('nob', 25, AMPLE_O2);
    const beside = colonyRates('nob', 25, AMPLE_O2, ammonia(halving));
    expect(beside.growthRate / clear.growthRate).toBeCloseTo(0.5, 12);
    expect(beside.deathRate).toBe(clear.deathRate);
  });

  it('stalls both stages on nitrite in acid water, and hardly in alkaline', () => {
    const kept = (kind: Nitrifier, ph: number): number => capacityOf(kind, { ph, nitrite: getMassFromPpm(10, W) }) / capacityOf(kind, { ph });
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
      nitriteHour(GLUTTED, 100, { oxygen, ...UNSOURED }).nitriteConsumed / ammoniaHour(GLUTTED, 100, { oxygen, ...UNSOURED }).nitriteProduced;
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
        expect(nitrifyAtRest(held, tankConditions(held), load, AIR_SATURATED_O2).ammoniaConsumed).toBeCloseTo(load, 4);
      }
    }
  });

  it('takes it too on a few cells in acid water, where a small load rests on a great deal of ammonia', () => {
    const tank = produce(colonised(createSimulation({ tankCapacity: 100 }), 1e-4), ({ resources }) => {
      resources.kh = getKhMass(0.1, resources.water);
    });
    const holding = (ammonia: number): SimulationState => produce(tank, (draft) => void (draft.resources.ammonia = ammonia));
    const consumed = (state: SimulationState): number => nitrifyTank(state, tankConditions(state), AIR_SATURATED_O2).ammoniaConsumed;
    for (const ppm of [30, 100]) {
      const load = consumed(holding(getMassFromPpm(ppm, tank.resources.water)));
      expect(nitrifyAtRest(tank, tankConditions(tank), load, AIR_SATURATED_O2).ammoniaConsumed / load).toBeCloseTo(1, 4);
    }
  });
});

describe('nitrification', () => {
  const nitrifiersHour = (state: SimulationState, surface = calculateSurface(state)): Effect[] => {
    const conditions = { ...tankConditions(state), surface };
    const hour = nitrifyTank(state, conditions, state.resources.oxygen);
    return [...oxidation(hour, state.resources.water), ...turnover({ ...state.resources, colonies: state.resources, quarters: quartersIn(state, conditions) }, hour)];
  };

  function createTestState(
    overrides: Partial<{
      ammonia: number;
      nitrite: number;
      nitrate: number;
      surfaceComammox: number;
      surfaceNob: number;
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
      if (overrides.water !== undefined) draft.resources.water = overrides.water;
    });
  }

  function ppmToMass(ppm: number, water: number = 40): number {
    return getMassFromPpm(ppm, water);
  }

  describe('AOB Processing', () => {
    it('processes ammonia mass when AOB present', () => {
      const state = createTestState({ ammonia: ppmToMass(1.0), surfaceComammox: 100 });
      const effects = nitrifiersHour(state);

      const ammoniaEffect = effects.find(
        (e) => e.resource === 'ammonia' && e.cause === 'nitrogen-cycle-aob'
      );
      const nitriteEffect = effects.find(
        (e) => e.resource === 'nitrite' && e.cause === 'nitrogen-cycle-aob'
      );

      expect(ammoniaEffect).toBeDefined();
      expect(ammoniaEffect!.delta).toBeLessThan(0);
      expect(nitriteEffect).toBeDefined();
      expect(nitriteEffect!.delta).toBeGreaterThan(0);
      expect(nitriteEffect!.delta).toBeCloseTo(-ammoniaEffect!.delta * NH3_TO_NO2_MASS_RATIO, 10);
    });

    it('spends two equivalents of KH per mole of ammonia it oxidises', () => {
      const state = createTestState({ ammonia: ppmToMass(1.0), surfaceComammox: 100 });
      const effects = nitrifiersHour(state);

      const ammonia = effects.find((e) => e.resource === 'ammonia' && e.cause === 'nitrogen-cycle-aob');
      const kh = effects.filter((e) => e.resource === 'kh');

      expect(kh).toHaveLength(1);
      expect(deltaOf(kh[0]!)).toBeCloseTo((2 * deltaOf(ammonia!) * CACO3_PER_EQUIVALENT) / MW_NH3, 10);
    });

    it('does not process ammonia when AOB is 0', () => {
      const state = createTestState({ ammonia: ppmToMass(1.0), surfaceComammox: 0 });
      const effects = nitrifiersHour(state);

      const ammoniaEffect = effects.find(
        (e) => e.resource === 'ammonia' && e.cause === 'nitrogen-cycle-aob'
      );
      expect(ammoniaEffect).toBeUndefined();
    });
  });

  describe('NOB Processing', () => {
    it('processes nitrite mass when NOB present', () => {
      const state = createTestState({ nitrite: ppmToMass(1.0), surfaceNob: 100 });
      const effects = nitrifiersHour(state);

      const nitriteEffect = effects.find(
        (e) => e.resource === 'nitrite' && e.cause === 'nitrogen-cycle-nob'
      );
      const nitrateEffect = effects.find(
        (e) => e.resource === 'nitrate' && e.cause === 'nitrogen-cycle-nob'
      );

      expect(nitriteEffect).toBeDefined();
      expect(nitriteEffect!.delta).toBeLessThan(0);
      expect(nitrateEffect).toBeDefined();
      expect(nitrateEffect!.delta).toBeGreaterThan(0);
      expect(nitrateEffect!.delta).toBeCloseTo(-nitriteEffect!.delta * NO2_TO_NO3_MASS_RATIO, 10);
    });

    it('does not process nitrite when NOB is 0', () => {
      const state = createTestState({ nitrite: ppmToMass(1.0), surfaceNob: 0 });
      const effects = nitrifiersHour(state);

      const nitriteEffect = effects.find(
        (e) => e.resource === 'nitrite' && e.cause === 'nitrogen-cycle-nob'
      );
      expect(nitriteEffect).toBeUndefined();
    });
  });

  describe('A drained tank', () => {
    const COLONY = 1000;
    const dry = (): Effect[] =>
      nitrifiersHour(createTestState({ ammonia: 100, nitrite: 100, surfaceComammox: COLONY, surfaceNob: COLONY, water: 0 }));

    it('oxidises neither the ammonia nor the nitrite standing in it', () => {
      expect(dry().filter((e) => e.cause === 'nitrogen-cycle-aob')).toEqual([]);
      expect(dry().filter((e) => e.cause === 'nitrogen-cycle-nob')).toEqual([]);
    });

    it('grows no colony on work it did not do', () => {
      expect(dry().filter((e) => e.cause === 'nitrogen-cycle-growth')).toEqual([]);
    });

    it('still thins both colonies — a dry bed dies off rather than waiting', () => {
      const thinned = dry().filter((e) => e.cause === 'nitrogen-cycle-death');
      expect(thinned.map((e) => e.resource)).toEqual(['surfaceComammox', 'surfaceNob']);
      for (const effect of thinned) expect(deltaOf(effect)).toBeLessThan(0);
    });
  });

  describe('Seeding', () => {
    const gain = (state: SimulationState, resource: ColonyKey, surface?: number): number =>
      sum(
        nitrifiersHour(state, surface)
          .filter((e) => e.resource === resource && ['nitrogen-cycle-growth', 'nitrogen-cycle-drift'].includes(e.cause))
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
      expect(gain(createTestState({ surfaceComammox: 0, surfaceNob: 0 }), 'surfaceComammox', 0)).toBe(0);
      expect(gain(createTestState({ surfaceComammox: 0, surfaceNob: 0 }), 'surfaceNob', 0)).toBe(0);
    });

    it('grows a colony with no step at any ammonia level, from the seed alone at none', () => {
      const aob = 100;
      const state = createTestState({ surfaceComammox: aob });
      const { temperature, oxygen } = state.resources;
      const capacity = capacityOf('comammox', { population: aob, temperature, oxygen, ...UNSOURED });
      const at = (ammonia: number): number =>
        gain(produce(state, (draft) => void (draft.resources.ammonia = ammonia)), 'surfaceComammox', 100000);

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
      const effect = nitrifiersHour(state, ROOMY)
        .find((e) => e.resource === resource && e.cause === 'nitrogen-cycle-growth');
      return effect && deltaOf(effect);
    }

    it('grows AOB on the ammonia it oxidised', () => {
      expect(
        growth('surfaceComammox', createTestState({ ammonia: ppmToMass(0.5), surfaceComammox: 100 }))
      ).toBeGreaterThan(0);
    });

    it('grows NOB on the nitrite it oxidised', () => {
      expect(
        growth('surfaceNob', createTestState({ nitrite: ppmToMass(0.5), surfaceNob: 100 }))
      ).toBeGreaterThan(0);
    });

    it('grows on the ammonia it oxidises', () => {
      const aob = 100;
      const state = createTestState({ ammonia: aob * BACTERIA_PROCESSING_RATE, surfaceComammox: aob });

      const effects = nitrifiersHour(state, ROOMY);
      const consumed = effects.find(
        (e) => e.resource === 'ammonia' && e.cause === 'nitrogen-cycle-aob'
      )!.delta;

      expect(consumed).toBeLessThan(0);
      expect(growth('surfaceComammox', state)).toBeGreaterThan(0);
    });

    it('grows harder for a heavier load', () => {
      const capacity = 100 * BACTERIA_PROCESSING_RATE;
      const light = growth('surfaceComammox', createTestState({ ammonia: capacity * 0.1, surfaceComammox: 100 }));
      const heavy = growth('surfaceComammox', createTestState({ ammonia: capacity * 0.9, surfaceComammox: 100 }));

      expect(light).toBeGreaterThan(0);
      expect(heavy!).toBeGreaterThan(light!);
    });

    it('grows a colony slower in cold water than in warm', () => {
      const at = (temperature: number): number | undefined =>
        growth(
          'surfaceComammox',
          produce(createTestState({ ammonia: ppmToMass(0.5), surfaceComammox: 100 }), (draft) => {
            draft.resources.temperature = temperature;
          })
        );

      expect(at(18)!).toBeLessThan(at(25)!);
      expect(at(30)!).toBeGreaterThan(at(25)!);
    });

    it('grows no colony with nothing to eat', () => {
      expect(growth('surfaceComammox', createTestState({ ammonia: 0, surfaceComammox: 100 }))).toBeUndefined();
      expect(growth('surfaceNob', createTestState({ nitrite: 0, surfaceNob: 100 }))).toBeUndefined();
    });
  });

  describe('Bacteria Death (unconditional maintenance)', () => {
    const thinned = (state: SimulationState): number =>
      deltaOf(nitrifiersHour(state).find((e) => e.resource === 'surfaceComammox' && e.cause === 'nitrogen-cycle-death')!);

    it('thins the colony at the rate the oxygen the hour leaves where it sits gives it, fed or starving', () => {
      for (const ammonia of [0, ppmToMass(5)]) {
        const state = createTestState({ ammonia, surfaceComammox: 100 });
        const { temperature, water } = state.resources;
        const { inside } = nitrify(
          { ammonia, nitrite: 0, water, temperature, ph: getPh(state.resources) },
          state.resources,
          quartersIn(state, tankConditions(state)),
          state.resources.oxygen
        );
        expect(thinned(state)).toBeCloseTo(-100 * colonyRates('comammox', temperature, inside.surface).deathRate, 12);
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
        nitrifiersHour(createSimulation({ tankCapacity: 100, filter: { enabled, type: 'canister' } }))
          .filter((e) => e.resource === 'mediaComammox' && e.cause === 'nitrogen-cycle-drift')
          .reduce((sum, e) => sum + deltaOf(e), 0);
      expect(bare(false)).toBe(0);
      expect(bare(true)).toBeGreaterThan(0);
    });

    it('slackens the delivery to every open surface, and stops it to the media alone', () => {
      const [on, off] = [settled(true), settled(false)].map((state) => quartersIn(state, tankConditions(state))) as [Record<Habitat, Quarters>, Record<Habitat, Quarters>];
      expect(off.media).toEqual({ ...on.media, flow: 0 });
      expect(off.surface.flow).toBeLessThan(on.surface.flow);
      expect(off.surface.flow).toBeGreaterThan(0);
    });
  });

});
