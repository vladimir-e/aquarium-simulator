import { describe, it, expect } from 'vitest';
import { deltaOf } from '../tests/effects.js';
import { atRecipe } from '../core/organics.js';
import { produce } from 'immer';
import {
  aobTotalAmmoniaHalfSaturation,
  freeAmmoniaPpm,
  unionizedAmmoniaFraction,
  nitrogenCycleSystem,
  nitrifierPace,
  calculateMaxBacteria,
  calculateSeeding,
  calculateColonyFlows,
  colonyRates,
  restingColony,
  sustainedColony,
  ammoniaIn,
  mintAmmonia,
  colonyCapacity,
  colonyQuarters,
  nitrify,
  oxygenInside,
  type Nitrified,
  type NitrifierWater,
  type Quarters,
  nitrifierOxygenFactor,
  nobProcessingRateMultiplier,
} from './nitrogen-cycle.js';
import { REFERENCE_TEMPERATURE } from '../core/kinetics.js';
import { tierOxygen } from './index.js';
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
  GUILDS,
  type Colonies,
  type ColonyKey,
  type Habitat,
} from '../resources/index.js';
import { DEFAULT_CONFIG } from '../config/index.js';
import { FILTER_SURFACE } from '../equipment/filter.js';
import { AIR_SATURATED_O2, nitrogenCycleDefaults, type NitrogenCycleConfig } from '../config/nitrogen-cycle.js';

interface HourOptions {
  oxygen?: number;
  config?: NitrogenCycleConfig;
}

const REF = REFERENCE_TEMPERATURE;
const AMPLE_O2 = 8;
const W = 100;
const PH = 7.6;
const OPEN: Record<Habitat, Quarters> = {
  surface: { ceiling: 1e12, flow: Infinity },
  media: { ceiling: 0, flow: 0 },
};
const NO_COLONIES: Colonies = { surfaceAob: 0, surfaceNob: 0, mediaAob: 0, mediaNob: 0 };
const WATER: NitrifierWater = { ammonia: 0, nitrite: 0, water: W, temperature: REF, ph: PH };

/** AOB alone, on the tank's own surfaces, over an hour. */
const ammoniaHour = (
  ammonia: number,
  aob: number,
  { oxygen = AMPLE_O2, config = nitrogenCycleDefaults, ...water }: Partial<NitrifierWater> & HourOptions = {}
): Nitrified => nitrify({ ...WATER, ammonia, ...water }, { ...NO_COLONIES, surfaceAob: aob }, OPEN, oxygen, config);

/** NOB alone, on the tank's own surfaces, over an hour. */
const nitriteHour = (
  nitrite: number,
  nob: number,
  { oxygen = AMPLE_O2, config = nitrogenCycleDefaults, ...water }: Partial<NitrifierWater> & HourOptions = {}
): Nitrified => nitrify({ ...WATER, nitrite, ...water }, { ...NO_COLONIES, surfaceNob: nob }, OPEN, oxygen, config);

const SAT = { ...nitrogenCycleDefaults, aobAmmoniaHalfSaturation: 0, nobNitriteHalfSaturation: 0 };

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
      for (const stage of ['aob', 'nob'] as const) {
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
    for (const stage of ['aob', 'nob'] as const) {
      const outgrows = (t: number): boolean => {
        const { growthRate, deathRate } = colonyRates(stage, t, AIR_SATURATED_O2);
        return growthRate > deathRate;
      };
      expect([0, 10, 20, 32, 40].map(outgrows)).toEqual([false, true, true, true, false]);
    }
  });
});

describe('calculateColonyFlows', () => {
  const RATES = colonyRates('aob', REF, AIR_SATURATED_O2);
  const { growthRate, deathRate, anoxicDeathRate } = RATES;
  const CEILING = 1000;
  const flows = (population: number, utilization: number, settling = 0, ceiling = CEILING): { growth: number; death: number } =>
    calculateColonyFlows(population, utilization, RATES, ceiling, settling);

  it('starts an empty colony on what settles, and has nothing without it', () => {
    expect(flows(0, 1)).toEqual({ growth: 0, death: 0 });
    expect(flows(0, 1, 0.5)).toEqual({ growth: 0.5, death: 0 });
  });

  it('grows in proportion to the work it did, on the room it has left', () => {
    expect(flows(100, 0).growth).toBe(0);
    expect(flows(100, 0.5).growth).toBeCloseTo(flows(100, 1).growth / 2, 12);
    expect(flows(100, 1).growth).toBeCloseTo(100 * growthRate * 0.9, 12);
  });

  it('tapers growth and settling to nothing as the colony fills its surface', () => {
    const gains = [100, 500, 900, 999, CEILING].map((population) => flows(population, 1, 0.5).growth / population);
    expect(gains.every((gain, i) => i === 0 || gain < gains[i - 1]!)).toBe(true);
    expect(gains[gains.length - 1]).toBe(0);
  });

  it('thins the same fraction whatever the colony is eating', () => {
    for (const utilization of [0, 0.5, 1]) expect(flows(100, utilization).death).toBeCloseTo(100 * deathRate, 12);
  });

  it('shrinks a colony past its surface at a rate, the excess alone at the anoxic one, with no step at the ceiling', () => {
    const over = flows(3 * CEILING, 1, 0.5);
    expect(over.growth).toBe(0);
    expect(over.death).toBeCloseTo(CEILING * deathRate + 2 * CEILING * anoxicDeathRate, 9);
    expect(over.death).toBeLessThan(2 * CEILING);

    const nudge = 1e-6;
    expect(flows(CEILING + nudge, 1).death - flows(CEILING - nudge, 1).death).toBeLessThan(1e-6);
    expect(flows(100, 1, 0.5, 0)).toEqual({ growth: 0, death: 100 * anoxicDeathRate });
  });

  it('settles toward the ceiling from below and never crosses it', () => {
    let population = 1;
    for (let hour = 0; hour < 5000; hour++) {
      const { growth, death } = flows(population, 1);
      population += growth - death;
      expect(population).toBeLessThan(CEILING);
    }
    expect(population).toBeCloseTo(sustainedColony('aob', REF, AIR_SATURATED_O2, CEILING), 6);
  });
});

describe('colonyRates in thinning water', () => {
  const levels = [8.38, 2, 0.5, 0.1, 0.01, 0.001, 0];

  it('dies faster and grows slower the less oxygen there is, from maintenance to the anoxic pace', () => {
    for (const guild of GUILDS) {
      const rates = levels.map((oxygen) => colonyRates(guild, 25, oxygen));
      rates.slice(1).forEach((rate, i) => {
        expect(rate.deathRate).toBeGreaterThan(rates[i]!.deathRate);
        expect(rate.growthRate).toBeLessThan(rates[i]!.growthRate);
      });
      expect(rates[rates.length - 1]).toMatchObject({ growthRate: 0, deathRate: rates[0]!.anoxicDeathRate });
    }
  });
});

describe('oxygenInside', () => {
  const colony = { aob: 50000, nob: 50000 };
  const inside = (flow: number, population = colony): number => oxygenInside(population, flow, 25, AMPLE_O2);

  it('climbs with the flow from none in still media to the tank’s own', () => {
    const levels = [0, 0.1, 1, 10, 100, 1000, Infinity].map((flow) => inside(flow));
    expect(levels.every((level, i) => i === 0 || level > levels[i - 1]!)).toBe(true);
    expect(levels[0]).toBe(0);
    expect(levels[levels.length - 1]).toBe(AMPLE_O2);
  });

  it('falls as more bacteria breathe the same flow', () => {
    expect(inside(20, { aob: 100000, nob: 100000 })).toBeLessThan(inside(20));
  });

  it('settles where what the flow brings pays what the colony breathes', () => {
    const flow = 20;
    const level = inside(flow);
    const breathed =
      colonyCapacity('aob', colony.aob, 25, level) * O2_PER_NH3_OXIDIZED +
      colonyCapacity('nob', colony.nob, 25, level) * O2_PER_NO2_OXIDIZED;
    expect(flow * (AMPLE_O2 - level)).toBeCloseTo(breathed, 8);
  });
});

describe('two habitats on one water', () => {
  const colonies: Colonies = { surfaceAob: 3000, surfaceNob: 3000, mediaAob: 1000, mediaNob: 1000 };
  const water: NitrifierWater = { ...WATER, ammonia: 20, nitrite: 20 };
  const through = (flow: number, population = colonies): Nitrified =>
    nitrify(water, population, { surface: OPEN.surface, media: { ceiling: 1e6, flow } }, AMPLE_O2);

  it('oxidise what one colony of their size would, where the media see the tank’s water', () => {
    const merged = through(0, { surfaceAob: 4000, surfaceNob: 4000, mediaAob: 0, mediaNob: 0 });
    const split = through(Infinity);
    expect(split.ammoniaConsumed).toBeCloseTo(merged.ammoniaConsumed, 9);
    expect(split.nitriteConsumed).toBeCloseTo(merged.nitriteConsumed, 9);
    expect(split.utilization.aob.media).toBeCloseTo(split.utilization.aob.surface, 9);
  });

  it('do more the more flow the media get, and none on the media without it', () => {
    const clearing = [0, 0.01, 0.1, 1, 10, 1000].map((flow) => through(flow).ammoniaConsumed);
    expect(clearing.every((mass, i) => i === 0 || mass > clearing[i - 1]!)).toBe(true);
    expect(through(0).utilization.aob.media).toBe(0);
    expect(through(0).capacity.nob.media).toBe(0);
  });

  it('never draw more than the water holds between them', () => {
    const { ammoniaConsumed, nitriteProduced, nitriteConsumed } = through(1000, {
      surfaceAob: 1e9,
      surfaceNob: 1e9,
      mediaAob: 1e9,
      mediaNob: 1e9,
    });
    expect(ammoniaConsumed).toBeLessThanOrEqual(water.ammonia);
    expect(nitriteConsumed).toBeLessThanOrEqual(water.nitrite + nitriteProduced);
  });
});

describe('restingColony', () => {
  const temperature = 24;
  const maxPopulation = 1e6;

  it.each([
    ['aob', AIR_SATURATED_O2],
    ['nob', AIR_SATURATED_O2],
    ['aob', 2],
    ['nob', 2],
  ] as const)('balances %s growth against decay on the supply it is sized to, at %s mg/L O₂', (stage, oxygen) => {
    const supply = 2;
    const population = restingColony(stage, supply, temperature, oxygen, maxPopulation);
    const capacity = colonyCapacity(stage, population, temperature, oxygen);
    const { growth, death } = calculateColonyFlows(
      population,
      supply / capacity,
      colonyRates(stage, temperature, oxygen),
      maxPopulation,
      0
    );

    expect(growth).toBeCloseTo(death, 9);
  });

  it('grows with the supply and stays under the ceiling', () => {
    const rest = (supply: number): number =>
      restingColony('aob', supply, temperature, AIR_SATURATED_O2, maxPopulation);

    expect(rest(0)).toBe(0);
    expect(rest(2)).toBeGreaterThan(rest(1));
    expect(rest(1e9)).toBeLessThan(maxPopulation);
  });

  it('rests at what the water sustains on a supply past use, and at nothing where decay outruns growth', () => {
    for (const stage of ['aob', 'nob'] as const) {
      expect(restingColony(stage, 1e9, 35, AIR_SATURATED_O2, maxPopulation)).toBe(sustainedColony(stage, 35, AIR_SATURATED_O2, maxPopulation));
      expect(sustainedColony(stage, 35, AIR_SATURATED_O2, maxPopulation)).toBeLessThan(sustainedColony(stage, 25, AIR_SATURATED_O2, maxPopulation));
      expect(restingColony(stage, 1, 40, AIR_SATURATED_O2, maxPopulation)).toBe(0);
    }
  });

  it('needs a larger colony in a cold tank for the same supply', () => {
    expect(restingColony('aob', 1, 18, AIR_SATURATED_O2, maxPopulation)).toBeGreaterThan(
      restingColony('aob', 1, 28, AIR_SATURATED_O2, maxPopulation)
    );
  });
});

describe('mintAmmonia', () => {
  it('pairs the ammonia with an equivalent of KH per mole, on the tier and source it was minted at', () => {
    const [ammonia, kh] = mintAmmonia(2 * MW_NH3, 'active', 'fish-gill-excretion');

    expect(ammonia).toEqual({ tier: 'active', resource: 'ammonia', delta: 2 * MW_NH3, source: 'fish-gill-excretion' });
    expect(kh).toEqual({ tier: 'active', resource: 'kh', delta: 2 * CACO3_PER_EQUIVALENT, source: 'fish-gill-excretion' });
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
    expect(result.utilization.aob.surface).toBe(0);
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
        nitrifierOxygenFactor('aob', AMPLE_O2),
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

  it('pays for the ammonia it oxidises at the reaction rate, not at a rate of its own', () => {
    const { ammoniaConsumed, oxygenConsumed } = ammoniaHour(100, 100);

    expect(oxygenConsumed.aob).toBeCloseTo(ammoniaConsumed * O2_PER_NH3_OXIDIZED, 12);
  });

  it('spends nothing on an hour it converts nothing in', () => {
    expect(ammoniaHour(0, 100).oxygenConsumed.aob).toBe(0);
    expect(ammoniaHour(100, 0).oxygenConsumed.aob).toBe(0);
    expect(ammoniaHour(100, 100, { oxygen: 0 }).oxygenConsumed.aob).toBe(0);
  });
});

describe('colonyCapacity', () => {
  it('is exactly what its stage saturates at, so a readout can speak for the engine', () => {
    const glut = 1e6;
    const cold = 18;

    expect(ammoniaHour(glut, 250, { temperature: cold, config: SAT }).ammoniaConsumed).toBeCloseTo(colonyCapacity('aob', 250, cold, AMPLE_O2), 10);
    expect(nitriteHour(glut, 250, { temperature: cold, config: SAT }).nitriteConsumed).toBeCloseTo(colonyCapacity('nob', 250, cold, AMPLE_O2), 10);
  });

  it('scales with the colony and with how fast the water lets it work', () => {
    expect(colonyCapacity('aob', 200, REF, AMPLE_O2)).toBeCloseTo(colonyCapacity('aob', 100, REF, AMPLE_O2) * 2, 12);
    expect(colonyCapacity('aob', 100, 18, AMPLE_O2)).toBeLessThan(colonyCapacity('aob', 100, REF, AMPLE_O2));
    expect(colonyCapacity('aob', 100, REF, 1)).toBeLessThan(colonyCapacity('aob', 100, REF, AMPLE_O2));
    expect(colonyCapacity('nob', 100, REF, AMPLE_O2) / colonyCapacity('aob', 100, REF, AMPLE_O2)).toBeCloseTo(
      (nobProcessingRateMultiplier() * nitrifierOxygenFactor('nob', AMPLE_O2)) /
        nitrifierOxygenFactor('aob', AMPLE_O2),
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

  it('runs at the AOB rate times the NOB multiplier, per bacteria unit', () => {
    const bacteria = 100;
    const { nitriteConsumed } = nitriteHour(1e6, bacteria, { config: SAT });

    expect(nitriteConsumed).toBeCloseTo(
      bacteria *
        nitrogenCycleDefaults.bacteriaProcessingRate *
        nobProcessingRateMultiplier() *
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

  it('pays for the nitrite it oxidises at the reaction rate, not at a rate of its own', () => {
    const { nitriteConsumed, oxygenConsumed } = nitriteHour(1000, 100);

    expect(oxygenConsumed.nob).toBeCloseTo(nitriteConsumed * O2_PER_NO2_OXIDIZED, 12);
  });

  it('spends nothing on an hour it converts nothing in', () => {
    expect(nitriteHour(0, 100).oxygenConsumed.nob).toBe(0);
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
      k: aobTotalAmmoniaHalfSaturation(PH, REF),
      capacity: (bacteria: number): number => colonyCapacity('aob', bacteria, REF, AMPLE_O2),
      consumed: (mass: number, bacteria: number): number =>
        ammoniaHour(mass, bacteria).ammoniaConsumed,
    },
    {
      name: 'NOB on nitrite',
      k: nitrogenCycleDefaults.nobNitriteHalfSaturation,
      capacity: (bacteria: number): number => colonyCapacity('nob', bacteria, REF, AMPLE_O2),
      consumed: (mass: number, bacteria: number): number =>
        nitriteHour(mass, bacteria).nitriteConsumed,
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
  const AMMONIA = getMassFromPpm(1, W);
  const oxidised = (ph: number, temperature = REF): number =>
    ammoniaHour(AMMONIA, 1000, { temperature, ph }).ammoniaConsumed;

  it('slows as the pH falls and quickens as it rises, on the same total ammonia', () => {
    const rates = [4.5, 5, 6, 7, 8, 9].map((ph) => oxidised(ph));
    expect(rates.every((rate, i) => i === 0 || rate > rates[i - 1])).toBe(true);
    expect(rates[0]).toBeGreaterThan(0);
  });

  it('reads the free share and nothing else: the same free NH₃ feeds a colony alike at any pH', () => {
    const { aobAmmoniaHalfSaturation } = nitrogenCycleDefaults;
    for (const ph of [5, 6.5, 8]) {
      const total = aobTotalAmmoniaHalfSaturation(ph, REF);
      expect(total * unionizedAmmoniaFraction(ph, REF)).toBeCloseTo(aobAmmoniaHalfSaturation, 12);
    }
  });

  it('falls in proportion to the free share where ammonia is scarce', () => {
    expect(oxidised(5) / oxidised(6)).toBeCloseTo(unionizedAmmoniaFraction(5, REF) / unionizedAmmoniaFraction(6, REF), 2);
  });

  const soured = (kh: number): SimulationState =>
    produce(createSimulation({ tankCapacity: 100, tapKh: 0, substrate: { type: 'none' } }), (draft) => {
      draft.resources.kh = getKhMass(kh, draft.resources.water);
      draft.resources.ammonia = getMassFromPpm(5, draft.resources.water);
      draft.resources.surfaceAob = 20000;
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
      const { ammonia, nitrite, nitrate, surfaceAob, mediaNob, kh: left } = spentIn(2, soured(kh)).resources;
      expect([ammonia, nitrite, nitrate, surfaceAob, mediaNob, left].every(Number.isFinite)).toBe(true);
    }
  });
});

describe('nitrifierOxygenFactor', () => {
  it('runs each guild at half rate at its own half-saturation constant', () => {
    expect(nitrifierOxygenFactor('aob', nitrogenCycleDefaults.aobOxygenHalfSaturation)).toBeCloseTo(
      0.5,
      12
    );
    expect(nitrifierOxygenFactor('nob', nitrogenCycleDefaults.nobOxygenHalfSaturation)).toBeCloseTo(
      0.5,
      12
    );
  });

  it('stops both guilds dead in water with no oxygen', () => {
    expect(nitrifierOxygenFactor('aob', 0)).toBe(0);
    expect(nitrifierOxygenFactor('nob', 0)).toBe(0);
  });

  it('holds NOB back harder than AOB, and by more the less oxygen there is', () => {
    let previous = 1;
    for (const oxygen of [8, 4, 2, 1, 0.5, 0.25]) {
      const gap = nitrifierOxygenFactor('nob', oxygen) / nitrifierOxygenFactor('aob', oxygen);
      expect(gap).toBeLessThan(previous);
      previous = gap;
    }
  });
});

describe('nobProcessingRateMultiplier', () => {
  const airless = {
    ...nitrogenCycleDefaults,
    aobOxygenHalfSaturation: 0,
    nobOxygenHalfSaturation: 0,
  };

  it('is the mass a milligram of NH3 gains on its way to NO2, once the air is out of it', () => {
    expect(nobProcessingRateMultiplier(airless)).toBeCloseTo(46.01 / 17.03, 10);
  });

  it('is that mass as `chemistry.ts` states it, so the two cannot drift apart', () => {
    expect(nobProcessingRateMultiplier(airless)).toBeCloseTo(NH3_TO_NO2_MASS_RATIO, 12);
  });

  it('lifts NOB above it in real water, because their own costs them more', () => {
    expect(nobProcessingRateMultiplier()).toBeGreaterThan(NH3_TO_NO2_MASS_RATIO);
  });

  it('balances the chain at air saturation whatever the two constants are', () => {
    for (const [aobK, nobK] of [
      [0.3, 1.1],
      [0.6, 0.6],
      [1.5, 0.2],
    ]) {
      const config = {
        ...SAT,
        aobOxygenHalfSaturation: aobK,
        nobOxygenHalfSaturation: nobK,
      };
      const { nitriteProduced } = ammoniaHour(1e6, 100, { oxygen: AIR_SATURATED_O2, config });
      const { nitriteConsumed } = nitriteHour(1e6, 100, { oxygen: AIR_SATURATED_O2, config });

      expect(nitriteConsumed).toBeCloseTo(nitriteProduced, 10);
    }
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

describe('nitrogenCycleSystem', () => {
  const passive = (state: SimulationState): Effect[] =>
    nitrogenCycleSystem.update(state, DEFAULT_CONFIG, tierOxygen(state, 'passive', DEFAULT_CONFIG));

  function createTestState(
    overrides: Partial<{
      ammonia: number;
      nitrite: number;
      nitrate: number;
      surfaceAob: number;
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
      if (overrides.surfaceAob !== undefined) draft.resources.surfaceAob = overrides.surfaceAob;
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
      const state = createTestState({ ammonia: ppmToMass(1.0), surfaceAob: 100 });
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
      const state = createTestState({ ammonia: ppmToMass(1.0), surfaceAob: 100 });
      const effects = passive(state);

      const ammonia = effects.find((e) => e.resource === 'ammonia' && e.source === 'nitrogen-cycle-aob');
      const kh = effects.filter((e) => e.resource === 'kh');

      expect(kh).toHaveLength(1);
      expect(deltaOf(kh[0]!)).toBeCloseTo((2 * deltaOf(ammonia!) * CACO3_PER_EQUIVALENT) / MW_NH3, 10);
    });

    it('does not process ammonia when AOB is 0', () => {
      const state = createTestState({ ammonia: ppmToMass(1.0), surfaceAob: 0 });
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
      passive(createTestState({ ammonia: 100, nitrite: 100, surfaceAob: COLONY, surfaceNob: COLONY, water: 0 }));

    it('oxidises neither the ammonia nor the nitrite standing in it', () => {
      expect(dry().filter((e) => e.source === 'nitrogen-cycle-aob')).toEqual([]);
      expect(dry().filter((e) => e.source === 'nitrogen-cycle-nob')).toEqual([]);
    });

    it('grows no colony on work it did not do', () => {
      expect(dry().filter((e) => e.source === 'nitrogen-cycle-growth')).toEqual([]);
    });

    it('still thins both colonies — a dry bed dies off rather than waiting', () => {
      const thinned = dry().filter((e) => e.source === 'nitrogen-cycle-death');
      expect(thinned.map((e) => e.resource)).toEqual(['surfaceAob', 'surfaceNob']);
      for (const effect of thinned) expect(deltaOf(effect)).toBeLessThan(0);
    });
  });

  describe('Seeding', () => {
    const gain = (state: SimulationState, resource: ColonyKey): number =>
      passive(state)
        .filter((e) => e.resource === resource && e.source === 'nitrogen-cycle-growth')
        .reduce((sum, e) => sum + deltaOf(e), 0);

    it('seeds both guilds with nothing yet to feed them', () => {
      const state = createTestState({ surfaceAob: 0, surfaceNob: 0 });

      expect(gain(state, 'surfaceAob')).toBeCloseTo(calculateSeeding(state.resources.water), 12);
      expect(gain(state, 'surfaceNob')).toBeCloseTo(calculateSeeding(state.resources.water), 12);
    });

    it('seeds every scape alike, bare bottom included', () => {
      const onEach = (substrate: SubstrateType): number =>
        gain(createTestState({ substrate, surfaceAob: 0 }), 'surfaceAob');

      for (const substrate of ['sand', 'gravel', 'aqua_soil'] as SubstrateType[]) {
        expect(onEach(substrate)).toBe(onEach('none'));
      }
      expect(onEach('none')).toBeGreaterThan(0);
    });

    it('settles nothing onto a tank with no surface to hold it', () => {
      expect(gain(createTestState({ surfaceAob: 0, surfaceNob: 0, surface: 0 }), 'surfaceAob')).toBe(0);
      expect(gain(createTestState({ surfaceAob: 0, surfaceNob: 0, surface: 0 }), 'surfaceNob')).toBe(0);
    });

    it('grows a colony with no step at any ammonia level, from the seed alone at none', () => {
      const aob = 100;
      const state = createTestState({ surfaceAob: aob, surface: 100000 });
      const { temperature, oxygen } = state.resources;
      const capacity = colonyCapacity('aob', aob, temperature, oxygen);
      const at = (ammonia: number): number =>
        gain(produce(state, (draft) => void (draft.resources.ammonia = ammonia)), 'surfaceAob');

      const growths = Array.from({ length: 41 }, (_, i) => at((i / 20) * capacity));
      const steps = growths.slice(1).map((g, i) => g - growths[i]);
      const span = growths[growths.length - 1] - growths[0];

      expect(growths[0]! / calculateSeeding(state.resources.water)).toBeCloseTo(1, 3);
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
        growth('surfaceAob', createTestState({ ammonia: ppmToMass(0.5), surfaceAob: 100, surface: ROOMY }))
      ).toBeGreaterThan(0);
    });

    it('grows NOB on the nitrite it oxidised', () => {
      expect(
        growth('surfaceNob', createTestState({ nitrite: ppmToMass(0.5), surfaceNob: 100, surface: ROOMY }))
      ).toBeGreaterThan(0);
    });

    it('grows on the ammonia it oxidises', () => {
      const aob = 100;
      const state = createTestState({ ammonia: aob * nitrogenCycleDefaults.bacteriaProcessingRate, surfaceAob: aob, surface: ROOMY });

      const effects = passive(state);
      const consumed = effects.find(
        (e) => e.resource === 'ammonia' && e.source === 'nitrogen-cycle-aob'
      )!.delta;

      expect(consumed).toBeLessThan(0);
      expect(growth('surfaceAob', state)).toBeGreaterThan(0);
    });

    it('grows harder for a heavier load', () => {
      const capacity = 100 * nitrogenCycleDefaults.bacteriaProcessingRate;
      const light = growth('surfaceAob', createTestState({ ammonia: capacity * 0.1, surfaceAob: 100, surface: ROOMY }));
      const heavy = growth('surfaceAob', createTestState({ ammonia: capacity * 0.9, surfaceAob: 100, surface: ROOMY }));

      expect(light).toBeGreaterThan(0);
      expect(heavy!).toBeGreaterThan(light!);
    });

    it('grows a colony slower in cold water than in warm', () => {
      const at = (temperature: number): number | undefined =>
        growth(
          'surfaceAob',
          produce(createTestState({ ammonia: ppmToMass(0.5), surfaceAob: 100, surface: ROOMY }), (draft) => {
            draft.resources.temperature = temperature;
          })
        );

      expect(at(18)!).toBeLessThan(at(25)!);
      expect(at(30)!).toBeGreaterThan(at(25)!);
    });

    it('adds only the seed to a colony with nothing to eat', () => {
      const aob = createTestState({ ammonia: 0, surfaceAob: 100, surface: ROOMY });
      const nob = createTestState({ nitrite: 0, surfaceNob: 100, surface: ROOMY });

      expect(growth('surfaceAob', aob)! / calculateSeeding(aob.resources.water)).toBeCloseTo(1, 3);
      expect(growth('surfaceNob', nob)! / calculateSeeding(nob.resources.water)).toBeCloseTo(1, 3);
    });
  });

  describe('Bacteria Death (unconditional maintenance)', () => {
    const thinned = (state: SimulationState): number =>
      deltaOf(passive(state).find((e) => e.resource === 'surfaceAob' && e.source === 'nitrogen-cycle-death')!);

    it('thins the colony at the rate the oxygen the hour leaves gives it, fed or starving', () => {
      for (const ammonia of [0, ppmToMass(5)]) {
        const state = createTestState({ ammonia, surfaceAob: 100 });
        const oxygen = tierOxygen(state, 'passive', DEFAULT_CONFIG);
        expect(thinned(state)).toBeCloseTo(-100 * colonyRates('aob', state.resources.temperature, oxygen).deathRate, 12);
      }
    });
  });

  describe('a filter left off', () => {
    const settled = (enabled = true): SimulationState =>
      createSimulation({ tankCapacity: 100, filter: { enabled, type: 'canister' } }, { bacteria: 'cycled' });
    const switched = (state: SimulationState, enabled: boolean): SimulationState =>
      produce(state, (draft) => void (draft.equipment.filter.enabled = enabled));
    const run = (state: SimulationState, hours: number): SimulationState[] => {
      const seen = [state];
      for (let hour = 0; hour < hours; hour++) seen.push(tick(seen[hour]!));
      return seen;
    };

    it('thins the media’s colony by the same share each hour, none of it at once, and leaves the tank’s own standing', () => {
      const hours = run(switched(settled(), false), 24).map(({ resources }) => resources);
      const kept = hours.slice(1).map(({ mediaAob }, i) => mediaAob / hours[i]!.mediaAob);
      for (const share of kept) {
        expect(share).toBeGreaterThan(0.85);
        expect(share).toBeCloseTo(kept[0]!, 2);
      }
      expect(hours[24]!.surfaceAob / hours[0]!.surfaceAob).toBeGreaterThan(0.9);
    });

    it('costs a night’s outage most of the media’s colony and an hour’s next to nothing', () => {
      const states = run(switched(settled(), false), 12);
      const left = (hours: number): number => states[hours]!.resources.mediaAob / states[0]!.resources.mediaAob;
      expect(left(1)).toBeGreaterThan(0.9);
      expect(left(12)).toBeLessThan(0.5);
    });

    it('grows the media’s colony back from what is left once the water runs again', () => {
      const fed = (state: SimulationState): SimulationState =>
        produce(state, (draft) => void (draft.resources.ammonia = 1000));
      const stopped = run(switched(settled(), false), 24)[24]!;
      const restarted = run(fed(switched(stopped, true)), 24 * 7)[24 * 7]!;
      expect(restarted.resources.mediaAob).toBeGreaterThan(2 * stopped.resources.mediaAob);
    });

    it('settles cells on the media only as water reaches them', () => {
      const bare = (enabled: boolean): number =>
        passive(createSimulation({ tankCapacity: 100, filter: { enabled, type: 'canister' } }))
          .filter((e) => e.resource === 'mediaAob' && e.source === 'nitrogen-cycle-growth')
          .reduce((sum, e) => sum + deltaOf(e), 0);
      expect(bare(false)).toBe(0);
      expect(bare(true)).toBeGreaterThan(0);
    });

    it('quarters each colony on its own surface', () => {
      const { surface, media } = colonyQuarters(settled(false));
      expect(surface).toEqual({ ceiling: calculateMaxBacteria(settled().resources.surface), flow: Infinity });
      expect(media).toEqual({ ceiling: calculateMaxBacteria(FILTER_SURFACE.canister), flow: 0 });
      expect(colonyQuarters(settled(true)).media.flow).toBeGreaterThan(0);
    });
  });
});
