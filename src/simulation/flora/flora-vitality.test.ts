import { describe, it, expect } from 'vitest';
import {
  computeBloomVitality,
  computePlantVitality,
  floraBenefits,
  floraStressors,
  floraWater,
  CO2_BENEFIT_PEAK,
  DROOP_EDGE,
  FLORA_STARVATION_SEVERITY,
  NUTRIENT_DEFICIENCY_SEVERITY,
  PLANT_NITRATE_EDGE,
  PLANT_NITRATE_STRESS_SEVERITY,
  type FloraExposure,
  type FloraHour,
} from './flora-vitality.js';
import { FLORA_REPAIR } from './flora.js';
import { droopFactor, fullDroopFactor, stocked, type FloraFluxes } from './flora-budget.js';
import { maxReserveDensity, repairPrice } from '../organism/reserve.js';
import type { VitalityFactor, VitalityResult } from '../organism/vitality.js';
import { ALGAE, ALGAE_KINDS } from './algae/traits.js';
import { mapKinds } from './algae/blooms.js';
import { monodFactor } from '../base/kinetics.js';
import { createSimulation } from '../create-simulation.js';
import { parHoursToDli } from '../equipment/light.js';
import { bloomParams, plantParams } from './params.js';
import { toleranceFactor } from '../organism/vitality.js';
import { lightAtHeight, unitOf } from './plants/canopy.js';
import type { CanopyLight, FloorLight } from '../tank/conditions.js';
import { PLANT_SPECIES_DATA, getCo2HalfSaturation, plantTraits } from './plants/species.js';
import type { PlantSpecies } from '../tank/species.js';
import { getGhMass, getKhMass, getMassFromPpm } from '../base/concentration.js';
import { emptyOf } from '../tank/resources/index.js';
import type { AlgaeState, Plant, Resources } from '../tank/state.js';
import { plantRecord, withBudget, withStores } from '../tests/plant.js';
import { withPh, type ResourceOverrides } from '../tests/resources.js';

describe('the channels a plant and a bloom share', () => {
  const resources = { ...createSimulation({ tankCapacity: 100 }).resources, temperature: 25, co2: 4 };
  const input = (overrides: Partial<FloraExposure> = {}, water = resources): FloraExposure => ({
    traits: plantTraits('amazon_sword'),
    ...floraWater(water),
    wellFed: 1,
    droop: 1,
    fullDroop: 1,
    starvation: 0,
    co2HalfSaturation: 3,
    ...overrides,
  });
  const amount = (factors: { key: string; amount: number }[], key: string): number =>
    factors.find((f) => f.key === key)!.amount;

  it('charges starvation in proportion to the share of upkeep unpaid', () => {
    expect(amount(floraStressors(input()), 'starvation')).toBe(0);
    expect(amount(floraStressors(input({ starvation: 0.4 })), 'starvation')).toBeCloseTo(0.4 * FLORA_STARVATION_SEVERITY, 15);
  });

  it('charges nutrient deficiency on the Droop limit under its edge’s share of full stores’, linear to full at an empty store', () => {
    const full = 0.8;
    const edge = DROOP_EDGE * full;
    const charged = (droop: number): number => amount(floraStressors(input({ droop, fullDroop: full })), 'nutrients');
    expect(charged(full)).toBe(0);
    expect(charged(edge)).toBe(0);
    expect(charged(edge / 2)).toBeCloseTo(NUTRIENT_DEFICIENCY_SEVERITY / 2, 15);
    expect(charged(0)).toBeCloseTo(NUTRIENT_DEFICIENCY_SEVERITY, 15);
  });

  it('earns on reserve density and the share of its full stores’ Droop limit, and CO₂ on the feeder’s own half-saturation', () => {
    const acid = { ...resources, kh: -1e15 };
    const earned = (overrides: Partial<FloraExposure>): number =>
      amount(floraBenefits(input(overrides, acid)), 'co2');
    expect(earned({})).toBeCloseTo(CO2_BENEFIT_PEAK * monodFactor(4, 3), 12);
    expect(earned({ wellFed: 0.5, droop: 0.6 })).toBeCloseTo(earned({}) * 0.5 * 0.6, 12);
    for (const full of [0.57, 0.73]) {
      expect(earned({ droop: full, fullDroop: full })).toBeCloseTo(earned({}), 12);
      expect(earned({ droop: full / 2, fullDroop: full })).toBeCloseTo(earned({}) / 2, 12);
    }
    expect(earned({ co2HalfSaturation: 0.3 })).toBeCloseTo((earned({}) * monodFactor(4, 0.3)) / monodFactor(4, 3), 12);
    expect(earned({ wellFed: 0 })).toBe(0);
  });

  it('earns on bicarbonate at the feeder’s affinity for it, and a feeder without one on free CO₂ alone', () => {
    const earned = (bicarbonateAffinity: number, dkh: number): number =>
      amount(
        floraBenefits(
          input(
            { traits: { ...plantTraits('amazon_sword'), bicarbonateAffinity } },
            { ...resources, kh: getKhMass(dkh, resources.water) }
          )
        ),
        'co2'
      );
    expect(earned(0, 10)).toBeCloseTo(earned(0, 0), 12);
    expect(earned(0.05, 10)).toBeGreaterThan(earned(0.05, 2));
    expect(earned(0.05, 2)).toBeGreaterThan(earned(0, 2));
  });
});

function makePlant(species: PlantSpecies, overrides: Partial<Omit<Plant, 'budget'>> = {}): Plant {
  return plantRecord({ id: `plant_${species}`, species, size: 50, ...overrides });
}

function makeResources(overrides: ResourceOverrides = {}): Resources {
  return withPh({
    ...emptyOf('water'),
    water: 100,
    temperature: 25,
    nitrate: getMassFromPpm(15, 100),
    phosphate: getMassFromPpm(1, 100),
    potassium: getMassFromPpm(7, 100),
    iron: getMassFromPpm(0.15, 100),
    oxygen: 8.0,
    co2: 20.0,
    gh: getGhMass(6, 100),
  }, { ph: 6.8, ...overrides });
}

const FULL_LIGHT: CanopyLight = { leaf: 1, top: 1, path: { water: 1, canopy: 1, blooms: mapKinds(() => 1) } };

/** The floor under this much PAR now, on a day of eight hours at 40. */
const under = (par: number): FloorLight => ({ par, dailyLight: parHoursToDli(40, 8) });

/** An hour its budget paid in full and repaired nothing. */
const PAID: FloraFluxes = {
  assimilated: 0,
  burned: { maintenance: 1, growth: 0, starvation: 0, healing: 0 },
  owed: 1,
  shortfall: 0,
};

/** A plant's condition over an hour that ran so, in this water and this light. */
const lived = (
  plant: Plant,
  resources: Resources,
  fluxes: FloraFluxes = PAID,
  canopy: CanopyLight = FULL_LIGHT,
  floor = under(40)
): VitalityResult =>
  computePlantVitality(plant, { params: plantParams(plant.species), fluxes, ...floraWater(resources) }, lightAtHeight(unitOf(plant), canopy, floor, 50));

const stressors = (...hour: Parameters<typeof lived>): VitalityFactor[] => lived(...hour).breakdown.stressors;
const benefits = (...hour: Parameters<typeof lived>): VitalityFactor[] => lived(...hour).breakdown.benefits;

const factor = (factors: VitalityFactor[], key: string): number => factors.find((f) => f.key === key)?.amount ?? 0;

/** The plant with its reserve at this density. */
function fedAt(plant: Plant, e: number): Plant {
  const p = plantParams(plant.species);
  return withBudget(plant, { reserve: e * maxReserveDensity(p) * plant.budget.structure });
}

describe('what a plant is charged', () => {
  const amount = (species: PlantSpecies, key: string, resources: ResourceOverrides): number =>
    factor(stressors(makePlant(species), makeResources(resources)), key);

  it('charges a fed Anubias in good conditions nothing', () => {
    for (const s of stressors(makePlant('anubias'), makeResources())) expect(s.amount).toBe(0);
  });

  it.each<[string, PlantSpecies, (gap: number) => ResourceOverrides]>([
    ['ph', 'monte_carlo', (gap): ResourceOverrides => ({ ph: PLANT_SPECIES_DATA.monte_carlo.tolerablePH[1] + gap / 4 })],
    ['gh', 'amazon_sword', (gap): Partial<Resources> => ({ gh: getGhMass(PLANT_SPECIES_DATA.amazon_sword.tolerableGH[1] + gap, 100) })],
  ])('charges %s on %s in proportion to the gap outside its range', (key, species, at) => {
    expect(amount(species, key, at(0))).toBe(0);
    const one = amount(species, key, at(1));
    expect(one).toBeGreaterThan(0);
    expect(amount(species, key, at(2))).toBeCloseTo(2 * one, 10);
  });

  it('charges starvation on the share of upkeep the hour left unpaid, hardened', () => {
    const plant = makePlant('monte_carlo');
    const starved = (shortfall: number): number =>
      factor(stressors(plant, makeResources(), { ...PAID, shortfall }), 'starvation');
    expect(starved(0)).toBe(0);
    expect(starved(0.5)).toBeCloseTo(
      0.5 * FLORA_STARVATION_SEVERITY * (1 - PLANT_SPECIES_DATA.monte_carlo.hardiness),
      12
    );
  });

  it('charges deficiency on its stores’ Droop limit under the edge, whatever the water holds', () => {
    const p = plantParams('monte_carlo');
    const charged = (fill: number, resources: ResourceOverrides = {}): number =>
      factor(stressors(withStores(makePlant('monte_carlo'), fill), makeResources(resources)), 'nutrients');
    expect(charged(1, { potassium: 0 })).toBe(0);
    const empty = charged(0);
    expect(empty).toBeCloseTo(
      NUTRIENT_DEFICIENCY_SEVERITY * (1 - PLANT_SPECIES_DATA.monte_carlo.hardiness),
      12
    );
    const lean = withStores(makePlant('monte_carlo'), 0.05);
    const droop = droopFactor(lean.budget, p);
    const edge = DROOP_EDGE * fullDroopFactor(p);
    expect(droop).toBeLessThan(edge);
    expect(charged(0.05)).toBeCloseTo(empty * (1 - droop / edge), 12);
  });

  describe('nitrate, on log dose past an edge hardiness carries out', () => {
    const at = (species: PlantSpecies, ppm: number): number =>
      amount(species, 'nitrate', { nitrate: getMassFromPpm(ppm, 100) });
    const edge = (species: PlantSpecies): number =>
      PLANT_NITRATE_EDGE * toleranceFactor(PLANT_SPECIES_DATA[species].hardiness);

    it('is zero up to the edge and adds the same for every doubling past it', () => {
      const e = edge('amazon_sword');
      expect(at('amazon_sword', e)).toBe(0);
      expect(at('amazon_sword', 2 * e)).toBeCloseTo(PLANT_NITRATE_STRESS_SEVERITY * Math.LN2, 10);
      expect(at('amazon_sword', 4 * e) - at('amazon_sword', 2 * e)).toBeCloseTo(at('amazon_sword', 2 * e), 10);
    });

    it('moves the edge with hardiness rather than scaling the harm', () => {
      expect(edge('anubias')).toBeGreaterThan(edge('monte_carlo'));
      expect(at('anubias', 2 * edge('anubias'))).toBeCloseTo(at('monte_carlo', 2 * edge('monte_carlo')), 10);
    });
  });

  it('charges no damage for low CO2: carbon is income, not a threshold', () => {
    expect(amount('monte_carlo', 'co2', { co2: 0.5 })).toBe(0);
  });

  it('burns on the PAR at its crown top, whatever reaches its mean leaf', () => {
    const plant = makePlant('amazon_sword');
    const edge = PLANT_SPECIES_DATA.amazon_sword.tolerableLight[1];
    const burnt = (light: number, canopy: Pick<CanopyLight, 'leaf' | 'top'>): number =>
      factor(stressors(plant, makeResources(), PAID, { ...FULL_LIGHT, ...canopy }, under(light)), 'light');

    expect(burnt(edge, { leaf: 2, top: 1 })).toBe(0);
    expect(burnt(edge + 2, { leaf: 1, top: 1 })).toBeCloseTo(2 * burnt(edge + 1, { leaf: 1, top: 1 }), 10);
    expect(burnt(edge, { leaf: 0.5, top: 1.2 })).toBeCloseTo(burnt(edge * 1.2, { leaf: 1, top: 1 }), 12);
    expect(burnt(edge, { leaf: 0.5, top: 1.2 })).toBeCloseTo(burnt(edge, { leaf: 3, top: 1.2 }), 12);
  });
});

describe('what a plant earns', () => {
  const total = (plant: Plant, resources = makeResources(), floor = under(40)): number =>
    benefits(plant, resources, PAID, FULL_LIGHT, floor).reduce((sum, f) => sum + f.amount, 0);

  it('earns on its reserve density and its stores’ Droop limit, and nothing on a burned reserve', () => {
    const plant = makePlant('amazon_sword');
    const p = plantParams('amazon_sword');
    expect(total(fedAt(plant, 0.5))).toBeCloseTo(total(plant) / 2, 12);
    expect(total(fedAt(plant, 0))).toBe(0);
    const lean = withStores(plant, 0.2);
    expect(total(lean) / total(plant)).toBeCloseTo(droopFactor(lean.budget, p) / droopFactor(plant.budget, p), 12);
  });

  it('earns the same in the dark as in the light: the reserve carries the day', () => {
    expect(total(makePlant('anubias'), makeResources(), under(0))).toBeCloseTo(total(makePlant('anubias')), 12);
  });

  it('earns the CO2 channel on the species carbon Monod, so a carpet earns less of it', () => {
    const co2Benefit = (species: PlantSpecies, co2: number): number =>
      factor(benefits(makePlant(species), makeResources({ co2 })), 'co2');
    expect(co2Benefit('monte_carlo', 25)).toBeGreaterThan(co2Benefit('monte_carlo', 4));
    expect(co2Benefit('monte_carlo', 4)).toBeLessThan(co2Benefit('anubias', 4));
    expect(co2Benefit('monte_carlo', 4) / co2Benefit('monte_carlo', 25)).toBeCloseTo(
      monodFactor(4, getCo2HalfSaturation('monte_carlo')) / monodFactor(25, getCo2HalfSaturation('monte_carlo')),
      12
    );
  });
});

describe('a plant’s condition', () => {
  it('holds a fed plant at full condition at 100', () => {
    expect(lived(makePlant('anubias'), makeResources()).newCondition).toBe(100);
  });

  it('heals the points its reserve paid for, at its price per point', () => {
    const plant = makePlant('amazon_sword', { condition: 50 });
    const price = repairPrice(plant.budget, plantParams('amazon_sword'), FLORA_REPAIR);
    const paid = { ...PAID, burned: { ...PAID.burned, healing: 3 * price } };
    const healed = lived(plant, makeResources(), paid);
    expect(healed.breakdown.healed).toBeCloseTo(3, 12);
    const unhealed = lived(plant, makeResources());
    expect(healed.newCondition - unhealed.newCondition).toBeCloseTo(3, 12);
  });

  it('costs a fed plant nothing through a scheduled night', () => {
    const night = { par: 0, dailyLight: parHoursToDli(90, 12) };
    const result = lived(makePlant('monte_carlo'), makeResources(), PAID, FULL_LIGHT, night);
    expect(result.breakdown.damageRate).toBe(0);
    expect(result.newCondition).toBe(100);
  });

  it('Anubias holds at 100 even with low CO2 (low-tech tolerance)', () => {
    expect(lived(makePlant('anubias'), makeResources({ co2: 2 })).newCondition).toBe(100);
  });
});

describe.each(ALGAE_KINDS)('the condition of %s', (kind) => {
  const traits = ALGAE[kind];
  const params = bloomParams(kind);

  const fed: AlgaeState = { budget: stocked(2, params), condition: 100 };
  const water = { ...createSimulation({ tankCapacity: 100 }).resources, temperature: 25, co2: 4 };
  const lived = (bloom = fed, { fluxes = PAID, resources = water }: Partial<FloraHour> = {}): VitalityResult =>
    computeBloomVitality(bloom, { params, fluxes, ...floraWater(resources) }, traits);

  const sum = (factors: { amount: number }[]): number => factors.reduce((total, f) => total + f.amount, 0);

  describe('income', () => {
    it('runs on its reserve density, and is nothing on a burned reserve', () => {
      const earned = (reserve: number): number =>
        sum(lived({ ...fed, budget: { ...fed.budget, reserve } }).breakdown.benefits);
      const full = fed.budget.reserve;
      expect(earned(full / 2)).toBeCloseTo(earned(full) / 2, 12);
      expect(earned(0)).toBe(0);
    });

    it('earns CO₂ on its own half-saturation, in water without bicarbonate', () => {
      const co2Income = (co2: number): number =>
        factor(lived(fed, { resources: { ...water, co2, kh: -1e15 } }).breakdown.benefits, 'co2');

      expect(co2Income(25) / co2Income(4)).toBeCloseTo(
        monodFactor(25, traits.co2HalfSaturation) / monodFactor(4, traits.co2HalfSaturation),
        12
      );
    });
  });

  it('starves on the share of its upkeep the hour left unpaid, hardened', () => {
    const starved = factor(lived(fed, { fluxes: { ...PAID, shortfall: 1 } }).breakdown.stressors, 'starvation');
    expect(starved).toBeCloseTo(FLORA_STARVATION_SEVERITY * (1 - traits.hardiness), 12);
    expect(factor(lived().breakdown.stressors, 'starvation')).toBe(0);
  });

  it('heals the points its reserve paid for, and holds a fed bloom at full condition at 100', () => {
    const price = repairPrice(fed.budget, params, FLORA_REPAIR);
    const hurt = lived({ ...fed, condition: 60 }, { fluxes: { ...PAID, burned: { ...PAID.burned, healing: 2 * price } } });
    expect(hurt.breakdown.healed).toBeCloseTo(2, 12);
    expect(lived().newCondition).toBe(100);
  });
});
