import { describe, it, expect } from 'vitest';
import { computeFishVitality, HAZARD_SEVERITY } from './fish-health.js';
import { NO_STRESS, repairAsked, repairPrice, starvation } from './reserve.js';
import { fishParams } from './fish-body.js';
import type { VitalityResult } from './vitality.js';
import {
  ANIMAL_REPAIR,
  OXYGEN_BENEFIT_PEAK,
  OXYGEN_STRESS_SEVERITY,
  ANIMAL_PH_BENEFIT_PEAK,
  ANIMAL_STARVATION_SEVERITY,
} from './animal-health.js';
import { TOXINS, ZERO_TOXINS } from '../livestock/toxins.js';
import { hourlyDraw } from '../core/kinetics.js';
import { debParams, FISH_SPECIES_DATA, type FishSpecies } from '../livestock/species.js';
import { createSimulation } from '../create-simulation.js';
import type { Fish, Plant, Resources, SimulationState } from '../state.js';
import {
  highAmmoniaAlert,
  highCo2Alert,
  highNitrateAlert,
  highNitriteAlert,
  lowOxygenAlert,
  type Alert,
} from '../alerts/index.js';
import { withPh, type ResourceOverrides } from '../tests/resources.js';
import { ofFood } from '../tests/organics.js';
import { emptyOf, getGhMass } from '../resources/index.js';
import {
  CO2_EDGE,
  FREE_AMMONIA_EDGE,
  NITRATE_EDGE,
  NITRITE_EDGE,
  OXYGEN_COMFORT,
  OXYGEN_EDGE,
  OXYGEN_LOG_OFFSET,
  speciesHardiness,
} from '../livestock/tolerance.js';
import { HARDY_TOLERANCE, toleranceFactor, TOXIN_STRESS_SEVERITY } from '../livestock/lethal.js';
import { freeAmmoniaPpm } from '../core/acid-base.js';
import { waterToxins } from './toxicokinetics.js';
import { plantRecord } from '../tests/plant.js';
import type { Pace } from './digestion.js';
import type { FishHour } from './metabolism.js';
import { fishRecord, liveHour, saturated } from '../tests/fish.js';

const STRESSORS = [
  'ph',
  'gh',
  'ammonia',
  'nitrite',
  'nitrate',
  'co2',
  'oxygen',
  'temperature',
  'starvation',
  'waterLevel',
  'flow',
  'age',
];

const stressorAmount = (v: VitalityResult, key: string): number =>
  v.breakdown.stressors.find((s) => s.key === key)?.amount ?? 0;

/** A benefit's peak, as the breakdown reports it: what it gives at a whole deficit. */
const benefitAmount = (v: VitalityResult, key: string): number =>
  v.breakdown.benefits.find((b) => b.key === key)?.amount ?? 0;

const totalStress = (v: VitalityResult): number =>
  v.breakdown.stressors.reduce((sum, s) => sum + s.amount, 0);

function makeResources(overrides: ResourceOverrides = {}): Resources {
  return withPh({
    ...emptyOf('water'),
    water: 100,
    temperature: 25,
    food: ofFood(1),
    oxygen: 8.0,
    co2: 4.0,
    gh: getGhMass(6, 100),
  }, { ph: 7.0, ...overrides });
}

function makePlant(overrides: Partial<Omit<Plant, 'budget'>> & { size?: number } = {}): Plant {
  return plantRecord({ id: 'plant_1', species: 'java_fern', size: 100, ...overrides });
}

const REFERENCE: Pace = { tau: 1, supply: 1, omega: 1, stress: NO_STRESS };

/** Grams of reserve a fish asks to repair at this pace. */
const asked = (fish: Fish, pace: Pace): number =>
  repairAsked(fish.budget, fishParams(fish), fish.health, pace.supply, ANIMAL_REPAIR);

/** A fish's hour of budget on a full reserve and an empty gut, repairing the grams it is given to. */
const hourOf = (fish: Fish, healing = 0): FishHour => liveHour(fish, REFERENCE, healing);

/** The same fish with no hazard on it: a young fish in clean water takes no damage. */
const ageless = (fish: Fish): Fish => ({ ...fish, budget: { ...fish.budget, hazard: 0 } });

/** A fish's vitality in this water, carrying the water's toxin levels as its load unless it names one, harmed by age and repairing only where told to. */
function vitality(
  fish: Partial<Fish> = {},
  resources: ResourceOverrides = {},
  {
    plants = [],
    water = resources.water ?? 100,
    capacity = 100,
    flow = 100,
    repairs = false,
    ages = false,
  } = {} as {
    plants?: Plant[];
    water?: number;
    capacity?: number;
    flow?: number;
    repairs?: boolean;
    ages?: boolean;
  }
): VitalityResult {
  const tank = makeResources(resources);
  const found = fish.load ? fishRecord(fish) : saturated({ resources: tank, fish: [fishRecord(fish)] }).fish[0];
  const record = ages ? found : ageless(found);
  return computeFishVitality(
    record,
    hourOf(record, repairs ? asked(record, REFERENCE) : 0),
    { resources: tank, flow, plants, waterVolume: water, tankCapacity: capacity }
  );
}

/** The same fish read at condition 0, where every benefit earns the peak it was built at. */
const atWholeDeficit = (...[fish = {}, ...rest]: Parameters<typeof vitality>): VitalityResult =>
  vitality({ ...fish, health: 0 }, ...rest);

interface Circulating {
  flow: number;
  water: number;
  capacity?: number;
}

const flowStressOf = (species: FishSpecies, { flow, water, capacity = water }: Circulating): number =>
  stressorAmount(vitality({ species }, { water }, { water, capacity, flow }), 'flow');

describe('stressors', () => {
  it('are all zero in ideal water', () => {
    const v = vitality();
    for (const key of STRESSORS) expect(stressorAmount(v, key)).toBe(0);
    expect(totalStress(v)).toBe(0);
  });

  it.each<[string, ResourceOverrides, Partial<Fish>]>([
    ['ph', { ph: 8.5 }, {}],
    ['gh', { gh: getGhMass(FISH_SPECIES_DATA.neon_tetra.ghRange[1] + 5, 100) }, {}],
    ['ammonia', { ammonia: 2000 }, {}],
    ['nitrite', { nitrite: 100 }, {}],
    ['nitrate', { nitrate: 20000 }, {}],
    ['oxygen', { oxygen: 2 }, {}],
    ['temperature', { temperature: 17 }, {}],
    ['temperature', { temperature: 35 }, {}],
  ])('isolates %s stress to its own key', (key, resources, fish) => {
    const v = vitality(fish, resources);
    expect(stressorAmount(v, key)).toBeGreaterThan(0);
    expect(totalStress(v)).toBeCloseTo(stressorAmount(v, key), 10);
  });

  it('isolates starvation stress to its own key', () => {
    const v = vitality({ budget: { ...fishRecord().budget, reserve: 0 } });
    expect(stressorAmount(v, 'starvation')).toBeGreaterThan(0);
    expect(totalStress(v)).toBeCloseTo(stressorAmount(v, 'starvation'), 10);
  });

  it('charges water level on a low tank', () => {
    const v = vitality({}, { water: 30 });
    expect(stressorAmount(v, 'waterLevel')).toBeGreaterThan(0);
  });

  it('charges free NH3, so the same TAN hurts far more at high pH', () => {
    const low = stressorAmount(vitality({}, { ammonia: 100, ph: 6.5 }), 'ammonia');
    const high = stressorAmount(vitality({}, { ammonia: 100, ph: 8.0 }), 'ammonia');
    expect(high).toBeGreaterThan(low * 10);
  });

  it('reads its toxins off its load, not the water', () => {
    const toxic = { ammonia: 2000, nitrite: 100, nitrate: 20000, co2: 200 };
    const unloaded = vitality({ load: ZERO_TOXINS }, toxic);
    const carrying = vitality({ load: waterToxins(makeResources(toxic)) });
    for (const key of TOXINS) {
      expect(stressorAmount(unloaded, key)).toBe(0);
      expect(stressorAmount(carrying, key)).toBeGreaterThan(0);
      expect(stressorAmount(carrying, key)).toBeCloseTo(stressorAmount(vitality({}, toxic), key), 12);
    }
  });

  it('charges no toxin or flow in a drained tank', () => {
    const v = vitality({}, { ammonia: 1000, nitrite: 1000, nitrate: 1000, water: 0 }, { flow: 1000 });
    for (const key of ['ammonia', 'nitrite', 'nitrate', 'flow']) expect(stressorAmount(v, key)).toBe(0);
    expect(stressorAmount(v, 'waterLevel')).toBeGreaterThan(0);
  });

  it('sums every active stressor into the total', () => {
    const { budget } = fishRecord({ size: 20 });
    const v = vitality(
      { budget: { ...budget, reserve: 0, hazard: 1e-4 } },
      {
        ph: 8.5,
        gh: getGhMass(30, 30),
        ammonia: 2000,
        nitrite: 50,
        nitrate: 20000,
        co2: 200,
        oxygen: 2,
        temperature: 17,
        water: 30,
      },
      { ages: true, flow: 600 }
    );
    for (const key of STRESSORS) expect(stressorAmount(v, key)).toBeGreaterThan(0);
    const handSum = STRESSORS.reduce((sum, key) => sum + stressorAmount(v, key), 0);
    expect(totalStress(v)).toBeCloseTo(handSum, 10);
  });
});

describe('cold and heat', () => {
  const [cold, heat] = FISH_SPECIES_DATA.neon_tetra.thermalEdges;
  const charge = (temperature: number, fish: Partial<Fish> = {}): number => stressorAmount(vitality(fish, { temperature }), 'temperature');

  it('grow by the same step a degree past each edge, from nothing at it', () => {
    for (const [edge, away] of [[cold, -1], [heat, 1]]) {
      expect(charge(edge)).toBe(0);
      expect(charge(edge - away)).toBe(0);
      expect(charge(edge + away)).toBeGreaterThan(0);
      expect(charge(edge + 3 * away)).toBeCloseTo(3 * charge(edge + away), 10);
    }
  });

  it('charge a fish hardier than its kind less, and one frailer more', () => {
    for (const temperature of [cold - 2, heat + 2]) {
      expect(charge(temperature, { hardinessOffset: 0.1 })).toBeLessThan(charge(temperature));
      expect(charge(temperature, { hardinessOffset: -0.1 })).toBeGreaterThan(charge(temperature));
    }
  });
});

describe('water quality', () => {
  const neonTolerance = toleranceFactor(FISH_SPECIES_DATA.neon_tetra.hardiness);
  const at: Record<string, (reading: number, ph: number) => ResourceOverrides> = {
    ammonia: (free, ph) => ({ ammonia: (100 * free) / freeAmmoniaPpm(makeResources({ ammonia: 100, ph })) }),
    nitrite: (ppm) => ({ nitrite: ppm * 100 }),
    nitrate: (ppm) => ({ nitrate: ppm * 100 }),
    co2: (co2) => ({ co2 }),
    oxygen: (oxygen) => ({ oxygen }),
  };
  const bandCentre = (key: string, reading: number, species: FishSpecies = 'neon_tetra'): ResourceOverrides => {
    const [lo, hi] = FISH_SPECIES_DATA[species].phRange;
    const ph = (lo + hi) / 2;
    return { ph, ...at[key](reading, ph) };
  };
  const atBandCentre = (key: string, reading: number, fish: Partial<Fish> = {}): VitalityResult =>
    vitality(fish, bandCentre(key, reading, fish.species));

  it.each<[string, number]>([
    ['nitrite', NITRITE_EDGE],
    ['nitrate', NITRATE_EDGE],
    ['co2', CO2_EDGE],
  ])('grows %s harm from the fish’s own edge by the same step per doubling', (key, edge) => {
    const own = edge * neonTolerance;
    const charge = (ppm: number): number => stressorAmount(atBandCentre(key, ppm), key);
    expect(charge(own)).toBe(0);
    expect(charge(own * 2)).toBeGreaterThan(0);
    expect(charge(own * 4)).toBeCloseTo(2 * charge(own * 2), 10);
    expect(charge(own * 8)).toBeCloseTo(3 * charge(own * 2), 10);
  });

  it('grows oxygen harm by the same step each time oxygen plus its log offset halves, finite and rising to zero', () => {
    const own = OXYGEN_EDGE / neonTolerance;
    const charge = (oxygen: number): number => stressorAmount(vitality({}, { oxygen }), 'oxygen');
    const halved = (times: number): number => (own + OXYGEN_LOG_OFFSET) / 2 ** times - OXYGEN_LOG_OFFSET;
    expect(charge(own)).toBe(0);
    expect(charge(halved(2))).toBeCloseTo(2 * charge(halved(1)), 10);
    expect(Number.isFinite(charge(0))).toBe(true);
    expect(charge(0)).toBeGreaterThan(charge(OXYGEN_LOG_OFFSET / 2));
  });

  it('moves a hardier fish’s edge out rather than flattening its slope', () => {
    const charge = (species: FishSpecies, ppm: number): number =>
      stressorAmount(vitality({ species }, { nitrate: ppm * 100 }), 'nitrate');
    const hardy = toleranceFactor(FISH_SPECIES_DATA.guppy.hardiness);
    expect(charge('guppy', NITRATE_EDGE * hardy)).toBe(0);
    expect(charge('neon_tetra', NITRATE_EDGE * hardy)).toBeGreaterThan(0);
    expect(charge('guppy', 1000) - charge('guppy', 500)).toBeCloseTo(
      charge('neon_tetra', 1000) - charge('neon_tetra', 500),
      10
    );
  });

  it('raises the oxygen benefit from nothing at the edge to full at comfort', () => {
    const benefit = (oxygen: number): number => benefitAmount(atWholeDeficit({}, { oxygen }), 'oxygen');
    const peak = OXYGEN_BENEFIT_PEAK;
    expect(benefit(OXYGEN_EDGE * 0.9)).toBe(0);
    expect(benefit(OXYGEN_EDGE)).toBe(0);
    expect(benefit(Math.sqrt(OXYGEN_EDGE * OXYGEN_COMFORT))).toBeCloseTo(peak / 2, 10);
    expect(benefit(OXYGEN_COMFORT)).toBeCloseTo(peak, 10);
    expect(benefit(OXYGEN_COMFORT * 2)).toBeCloseTo(peak, 10);
  });

  const channels: [string, number, number][] = [
    ['ammonia', FREE_AMMONIA_EDGE, TOXIN_STRESS_SEVERITY.ammonia],
    ['nitrite', NITRITE_EDGE, TOXIN_STRESS_SEVERITY.nitrite],
    ['nitrate', NITRATE_EDGE, TOXIN_STRESS_SEVERITY.nitrate],
    ['co2', CO2_EDGE, TOXIN_STRESS_SEVERITY.co2],
    ['oxygen', OXYGEN_EDGE, OXYGEN_STRESS_SEVERITY],
  ];
  const past = (key: string, edge: number, factor: number): number =>
    key === 'oxygen' ? edge / factor : edge * factor;

  const budget = (key: string): number =>
    ANIMAL_PH_BENEFIT_PEAK + (key === 'oxygen' ? 0 : OXYGEN_BENEFIT_PEAK);

  /** Where the channel's charge meets the most a whole deficit can earn back: past it nothing settles. */
  const breakEven = (key: string, edge: number, severity: number): number => {
    const ratio = Math.exp(budget(key) / severity);
    return key === 'oxygen'
      ? (edge / neonTolerance + OXYGEN_LOG_OFFSET) / ratio - OXYGEN_LOG_OFFSET
      : edge * neonTolerance * ratio;
  };

  it.each(channels)('leaves a fish nowhere to settle on %s past where its charge meets a whole deficit', (key, edge, severity) => {
    const level = breakEven(key, edge, severity);
    const whole = atBandCentre(key, level, { health: 0 });
    expect(whole.breakdown.benefitRate).toBeCloseTo(budget(key), 10);
    expect(whole.breakdown.net).toBeCloseTo(0, 10);
    for (const health of [25, 50, 75, 100]) expect(atBandCentre(key, level, { health }).breakdown.net).toBeLessThan(0);
  });

  it.each(channels)('settles a fish short of full, and alive, on %s under that level', (key, edge, severity) => {
    const own = key === 'oxygen' ? edge / neonTolerance : edge * neonTolerance;
    const level = Math.sqrt(own * breakEven(key, edge, severity));
    const charged = stressorAmount(atBandCentre(key, level), key);
    expect(charged).toBeGreaterThan(0);
    expect(atBandCentre(key, level, { health: 100 }).breakdown.net).toBeLessThan(0);
    expect(atBandCentre(key, level, { health: 0 }).breakdown.net).toBeGreaterThan(0);
  });

  const alertOn: Record<string, Alert> = {
    ammonia: highAmmoniaAlert,
    nitrite: highNitriteAlert,
    nitrate: highNitrateAlert,
    co2: highCo2Alert,
    oxygen: lowOxygenAlert,
  };

  it.each(channels)('alerts on %s at a reading that spares even the frailest fish', (key, edge) => {
    const reading = past(key, edge, 1.01);
    const tank: SimulationState = {
      ...createSimulation({ tankCapacity: 100 }),
      resources: makeResources(bandCentre(key, reading)),
    };
    expect(alertOn[key].check(tank).log).not.toBeNull();
    expect(stressorAmount(atBandCentre(key, reading, { hardinessOffset: -1 }), key)).toBe(0);
  });

  it.each(channels)('still harms the hardiest fish the clamp allows on %s, where hardiness 1 would start', (key, edge) => {
    const hardiest = atBandCentre(key, past(key, edge, HARDY_TOLERANCE), { species: 'neon_tetra', hardinessOffset: 1 });
    expect(stressorAmount(hardiest, key)).toBeGreaterThan(0);
  });
});

describe('hardiness', () => {
  const alkaline = { ph: 9 };

  it('spares a hardier species', () => {
    expect(totalStress(vitality({ species: 'guppy' }, alkaline))).toBeLessThan(
      totalStress(vitality({ species: 'angelfish' }, alkaline))
    );
  });

  it('moves stress against the per-fish offset', () => {
    const base = totalStress(vitality({ hardinessOffset: 0 }, alkaline));
    expect(totalStress(vitality({ hardinessOffset: -0.075 }, alkaline))).toBeGreaterThan(base);
    expect(totalStress(vitality({ hardinessOffset: 0.075 }, alkaline))).toBeLessThan(base);
  });

  it('clamps an extreme offset so no fish is invincible or made of glass', () => {
    const invincible = totalStress(vitality({ hardinessOffset: 5 }, alkaline));
    const glass = totalStress(vitality({ hardinessOffset: -5 }, alkaline));
    expect(invincible).toBeGreaterThan(0);
    expect(invincible).toBe(totalStress(vitality({ hardinessOffset: 50 }, alkaline)));
    expect(glass).toBe(totalStress(vitality({ hardinessOffset: -50 }, alkaline)));
  });
});

describe('flow is a turnover', () => {
  it('charges the same damage at any volume, given the same turnover', () => {
    const stress = [20, 40, 150, 300].map((water) =>
      flowStressOf('neon_tetra', { flow: 12 * water, water })
    );

    expect(stress.every((s) => s > 0)).toBe(true);
    expect(new Set(stress).size).toBe(1);
  });

  it('is gentler in a bigger tank for the same pump', () => {
    const stress = [20, 40, 75, 150, 300].map((water) =>
      flowStressOf('neon_tetra', { flow: 908, water })
    );

    expect(stress[0]).toBeGreaterThan(0);
    expect(stress.at(-1)).toBe(0);
    for (let i = 1; i < stress.length; i++) {
      if (stress[i - 1]! > 0) expect(stress[i]).toBeLessThan(stress[i - 1]!);
      else expect(stress[i]).toBe(0);
    }
  });

  it('doubles when the excess over tolerance doubles', () => {
    const { maxTurnover } = FISH_SPECIES_DATA.neon_tetra;
    const single = flowStressOf('neon_tetra', { flow: (maxTurnover + 3) * 100, water: 100 });
    const double = flowStressOf('neon_tetra', { flow: (maxTurnover + 6) * 100, water: 100 });

    expect(double).toBeCloseTo(2 * single, 10);
  });

  it('switches on exactly at each species’ own tolerance', () => {
    for (const species of Object.keys(FISH_SPECIES_DATA) as FishSpecies[]) {
      const { maxTurnover } = FISH_SPECIES_DATA[species];
      expect(flowStressOf(species, { flow: maxTurnover * 100, water: 100 })).toBe(0);
      expect(flowStressOf(species, { flow: (maxTurnover + 1) * 100, water: 100 })).toBeGreaterThan(
        0
      );
    }
  });

  it('divides by the water in the tank, so half of it is the same as twice the pump', () => {
    const evaporated = flowStressOf('neon_tetra', { flow: 600, water: 50, capacity: 100 });
    const doubled = flowStressOf('neon_tetra', { flow: 1200, water: 100, capacity: 100 });

    expect(evaporated).toBeGreaterThan(0);
    expect(evaporated).toBe(doubled);
  });
});

describe('benefits', () => {
  it('lists every benefit key every tick, even at zero', () => {
    const v = vitality();
    expect(v.breakdown.benefits.map((b) => b.key).sort()).toEqual([
      'oxygen',
      'ph',
      'plants',
    ]);
    expect(benefitAmount(v, 'plants')).toBe(0);
  });

  it('swaps the pH benefit for the pH stressor outside the species range', () => {
    const v = vitality({}, { ph: 8.5 });
    expect(benefitAmount(v, 'ph')).toBe(0);
    expect(stressorAmount(v, 'ph')).toBeGreaterThan(0);
  });

  it('grades the pH benefit from nothing at the edge to its peak at the band centre', () => {
    const [lo, hi] = FISH_SPECIES_DATA.neon_tetra.phRange;
    const earned = (ph: number): number => benefitAmount(atWholeDeficit({}, { ph }), 'ph');
    expect(earned(hi)).toBe(0);
    expect(stressorAmount(vitality({}, { ph: hi }), 'ph')).toBe(0);
    expect(earned((lo + hi) / 2)).toBeCloseTo(ANIMAL_PH_BENEFIT_PEAK, 12);
    expect(earned((lo + 3 * hi) / 4)).toBeCloseTo(0.75 * ANIMAL_PH_BENEFIT_PEAK, 12);
  });
});

describe('plant-presence benefit', () => {
  const net = (plants: Plant[]): number => atWholeDeficit({}, {}, { plants }).breakdown.net;
  const baseline = net([]);
  const lift = (plants: Plant[]): number => net(plants) - baseline;
  const plants = (count: number, overrides: Partial<Omit<Plant, 'budget'>> & { size?: number } = {}): Plant[] =>
    Array.from({ length: count }, (_, i) => makePlant({ id: `p_${i}`, ...overrides }));
  const peak = lift(plants(10));

  it('grows with the plants and saturates', () => {
    expect(lift(plants(1))).toBeGreaterThan(0);
    expect(lift(plants(2))).toBeGreaterThan(lift(plants(1)));
    expect(lift(plants(20))).toBeCloseTo(peak, 10);
  });

  it('counts biomass by size and condition, summed across plants', () => {
    expect(lift(plants(1, { condition: 0 }))).toBeCloseTo(0, 10);
    expect(lift(plants(1, { size: 10 }))).toBeCloseTo(lift(plants(1)) / 10, 10);
    expect(lift(plants(10, { size: 10 }))).toBeCloseTo(lift(plants(1)), 10);
  });
});

describe('starvation', () => {
  it('is the share of its upkeep the hour left unpaid', () => {
    const empty = fishRecord({ budget: { ...fishRecord().budget, reserve: 0 } });
    expect(starvation(hourOf(empty))).toBeCloseTo(1, 12);
    expect(starvation(hourOf(fishRecord()))).toBe(0);
  });

  it('charges starvationSeverity at a wholly unpaid upkeep, before hardiness', () => {
    const empty = { ...fishRecord(), budget: { ...fishRecord().budget, reserve: 0 } };
    const charged = stressorAmount(vitality(empty), 'starvation');
    expect(charged).toBeCloseTo(ANIMAL_STARVATION_SEVERITY * (1 - speciesHardiness('neon_tetra')), 12);
  });

  it('earns its benefits on its reserve density: in full on a full reserve, none on an empty one', () => {
    const full = fishRecord();
    const empty = { ...full, budget: { ...full.budget, reserve: 0 } };
    expect(atWholeDeficit(full).breakdown.benefitRate).toBeGreaterThan(0);
    expect(atWholeDeficit(empty).breakdown.benefitRate).toBe(0);
  });
});

describe('repair', () => {
  it('asks its deficit closing first order at healingRate × its supply pace, at healingCost hours of its upkeep a point', () => {
    const fish = fishRecord({ health: 60 });
    const price = repairPrice(fish.budget, fishParams(fish), ANIMAL_REPAIR);
    expect(price).toBeCloseTo(ANIMAL_REPAIR.healingCost * debParams('neon_tetra').pM * fish.budget.structure, 15);
    expect(asked(fish, { ...REFERENCE, supply: 1.5 })).toBeCloseTo(
      price * hourlyDraw(ANIMAL_REPAIR.healingRate * 1.5) * 40,
      15
    );
    expect(asked(fishRecord(), REFERENCE)).toBe(0);
  });

  it('heals the points its reserve paid for, on top of what it earns', () => {
    const fish = fishRecord({ health: 60 });
    const v = vitality(fish, {}, { repairs: true });
    expect(v.breakdown.healed).toBeCloseTo(hourlyDraw(ANIMAL_REPAIR.healingRate) * 40, 9);
    expect(v.newCondition).toBeCloseTo(60 + v.breakdown.net + v.breakdown.healed, 12);
  });

  it('heals nothing from an empty reserve, nor at no oxygen', () => {
    const fish = fishRecord({ health: 60 });
    expect(vitality({ ...fish, budget: { ...fish.budget, reserve: 0 } }, {}, { repairs: true }).breakdown.healed).toBe(0);
    const record = fishRecord(fish);
    const breathless = liveHour(record, { ...REFERENCE, omega: 0 }, asked(record, REFERENCE));
    const v = computeFishVitality(record, breathless, { resources: makeResources(), flow: 100, plants: [], waterVolume: 100, tankCapacity: 100 });
    expect(v.breakdown.healed).toBe(0);
  });
});

describe('age', () => {
  it('damages health at hazardSeverity times the hazard, shielded by no hardiness', () => {
    const fish = fishRecord({ budget: { ...fishRecord().budget, hazard: 2e-5 } });
    const v = vitality(fish, {}, { ages: true });
    expect(stressorAmount(v, 'age')).toBeCloseTo(HAZARD_SEVERITY * 2e-5, 15);
    const hardy = vitality({ ...fish, hardinessOffset: 0.3 }, {}, { ages: true });
    expect(stressorAmount(hardy, 'age')).toBe(stressorAmount(v, 'age'));
  });
});
